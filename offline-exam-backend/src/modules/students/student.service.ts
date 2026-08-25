import { ConflictException, Injectable, NotFoundException, Optional } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import * as argon2 from 'argon2';
import { AuditService } from '../../common/audit.service';
import { PrismaService } from '../../database/prisma.service';
import {
  CreateStudentDto,
  ResultPaginationQueryDto,
  StudentListQueryDto,
  UpdateStudentDto,
  UpdateStudentPinDto,
} from './student.dto';
import { normalizeRegistrationNumber } from './student.utils';
import { AttemptsService } from '../attempts/attempt.service';

const STUDENT_SELECT = {
  id: true,
  registrationNumber: true,
  firstName: true,
  lastName: true,
  classLevel: true,
  pinHash: true,
  isActive: true,
  createdAt: true,
  updatedAt: true,
} satisfies Prisma.StudentSelect;

type SelectedStudent = Prisma.StudentGetPayload<{ select: typeof STUDENT_SELECT }>;

@Injectable()
export class StudentService {
  constructor(
    private readonly db: PrismaService,
    private readonly audit: AuditService,
    @Optional() private readonly attempts?: AttemptsService,
  ) {}

  private safe(student: SelectedStudent) {
    const { pinHash, ...profile } = student;
    return { ...profile, pinConfigured: Boolean(pinHash) };
  }

  private async requireStudent(id: string) {
    const student = await this.db.student.findUnique({ where: { id }, select: STUDENT_SELECT });
    if (!student) {
      throw new NotFoundException({ message: 'Student not found.', code: 'RESOURCE_NOT_FOUND' });
    }
    return student;
  }

  private async ensureRegistrationAvailable(registrationNumber: string, excludingId?: string) {
    const existing = await this.db.student.findUnique({ where: { registrationNumber }, select: { id: true } });
    if (existing && existing.id !== excludingId) {
      throw new ConflictException({
        message: 'A student with that registration number already exists.',
        code: 'REGISTRATION_NUMBER_EXISTS',
      });
    }
  }

  async create(dto: CreateStudentDto, adminId: string) {
    const registrationNumber = normalizeRegistrationNumber(dto.registrationNumber);
    await this.ensureRegistrationAvailable(registrationNumber);
    const student = await this.db.student.create({
      data: {
        registrationNumber,
        firstName: dto.firstName,
        lastName: dto.lastName,
        classLevel: dto.classLevel,
        isActive: dto.isActive ?? true,
        pinHash: dto.pin ? await argon2.hash(dto.pin) : null,
      },
      select: STUDENT_SELECT,
    });
    await this.audit.record(adminId, 'STUDENT_CREATE', 'Student', student.id, {
      pinConfigured: Boolean(dto.pin),
    });
    if (dto.pin) {
      await this.audit.record(adminId, 'STUDENT_PIN_RESET', 'Student', student.id, { operation: 'SET' });
    }
    return this.safe(student);
  }

  async list(query: StudentListQueryDto) {
    const search = query.search?.trim();
    const where: Prisma.StudentWhereInput = {
      ...(query.classLevel ? { classLevel: query.classLevel } : {}),
      ...(query.isActive === undefined ? {} : { isActive: query.isActive }),
      ...(search
        ? {
            OR: [
              { registrationNumber: { contains: normalizeRegistrationNumber(search) } },
              { firstName: { contains: search } },
              { lastName: { contains: search } },
            ],
          }
        : {}),
    };
    const [students, total] = await this.db.$transaction([
      this.db.student.findMany({
        where,
        select: STUDENT_SELECT,
        orderBy: [{ [query.sortBy]: query.sortDirection }, { id: 'asc' }],
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
      }),
      this.db.student.count({ where }),
    ]);
    return {
      items: students.map((student) => this.safe(student)),
      pagination: {
        page: query.page,
        pageSize: query.pageSize,
        total,
        totalPages: Math.ceil(total / query.pageSize),
      },
    };
  }

  async get(id: string) {
    return this.safe(await this.requireStudent(id));
  }

  async update(id: string, dto: UpdateStudentDto, adminId: string) {
    const existing = await this.requireStudent(id);
    const registrationNumber = dto.registrationNumber
      ? normalizeRegistrationNumber(dto.registrationNumber)
      : undefined;
    if (registrationNumber) await this.ensureRegistrationAvailable(registrationNumber, id);

    const changedFields: string[] = [];
    const data: Prisma.StudentUpdateInput = {};
    for (const [key, value] of Object.entries({
      registrationNumber,
      firstName: dto.firstName,
      lastName: dto.lastName,
      classLevel: dto.classLevel,
    })) {
      if (value !== undefined) {
        Object.assign(data, { [key]: value });
        changedFields.push(key);
      }
    }
    if (dto.pin) {
      data.pinHash = await argon2.hash(dto.pin);
      changedFields.push('pin');
    }
    if (!changedFields.length) return this.safe(existing);

    const updated = await this.db.student.update({ where: { id }, data, select: STUDENT_SELECT });
    const profileFields = changedFields.filter((field) => field !== 'pin');
    if (profileFields.length) {
      await this.audit.record(adminId, 'STUDENT_UPDATE', 'Student', id, { fields: profileFields });
    }
    if (dto.pin) {
      await this.audit.record(adminId, 'STUDENT_PIN_RESET', 'Student', id, { operation: 'SET' });
    }
    return this.safe(updated);
  }

  async updatePin(id: string, dto: UpdateStudentPinDto, adminId: string) {
    await this.requireStudent(id);
    const pinHash = dto.operation === 'SET' ? await argon2.hash(dto.pin!) : null;
    const student = await this.db.student.update({ where: { id }, data: { pinHash }, select: STUDENT_SELECT });
    await this.audit.record(adminId, 'STUDENT_PIN_RESET', 'Student', id, { operation: dto.operation });
    return this.safe(student);
  }

  async setActive(id: string, isActive: boolean, adminId: string) {
    await this.requireStudent(id);
    const student = await this.db.student.update({ where: { id }, data: { isActive }, select: STUDENT_SELECT });
    await this.audit.record(
      adminId,
      isActive ? 'STUDENT_ACTIVATE' : 'STUDENT_DEACTIVATE',
      'Student',
      id,
    );
    return this.safe(student);
  }

  async results(id: string, query: ResultPaginationQueryDto) {
    await this.requireStudent(id);
    await this.attempts?.finalizeExpiredForResults({ sub: id, role: 'STUDENT' });
    const where: Prisma.ResultWhereInput = { attempt: { studentId: id } };
    const [results, total] = await this.db.$transaction([
      this.db.result.findMany({
        where,
        select: {
          id: true,
          correctAnswers: true,
          incorrectAnswers: true,
          unansweredQuestions: true,
          score: true,
          percentage: true,
          createdAt: true,
          updatedAt: true,
          attempt: {
            select: {
              id: true,
              status: true,
              totalQuestions: true,
              startedAt: true,
              submittedAt: true,
              durationSeconds: true,
              examination: { select: { id: true, code: true, name: true } },
              subject: { select: { id: true, code: true, name: true } },
            },
          },
        },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
      }),
      this.db.result.count({ where }),
    ]);
    return {
      items: results,
      pagination: {
        page: query.page,
        pageSize: query.pageSize,
        total,
        totalPages: Math.ceil(total / query.pageSize),
      },
    };
  }
}
