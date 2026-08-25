import { INestApplication, ValidationPipe } from '@nestjs/common';
import { JwtModule, JwtService } from '@nestjs/jwt';
import { Test } from '@nestjs/testing';
import * as argon2 from 'argon2';
import cookieParser from 'cookie-parser';
import request from 'supertest';
import { ApiExceptionFilter, ResponseInterceptor } from '../src/common/api';
import { AuditService } from '../src/common/audit.service';
import { AuthGuard } from '../src/common/guards/auth.guard';
import { PasswordChangeRequiredGuard } from '../src/common/guards/password-change-required.guard';
import { RolesGuard } from '../src/common/guards/roles.guard';
import { StudentOwnershipGuard } from '../src/common/guards/student-ownership.guard';
import { PrismaService } from '../src/database/prisma.service';
import { StudentController } from '../src/modules/students/student.controller';
import { StudentService } from '../src/modules/students/student.service';

type StudentRecord = {
  id: string;
  registrationNumber: string;
  firstName: string;
  lastName: string;
  classLevel: string;
  pinHash: string | null;
  isActive: boolean;
  createdAt: Date;
  updatedAt: Date;
};

const STUDENT_1 = 'cstudent000000000000000001';
const STUDENT_2 = 'cstudent000000000000000002';
const STUDENT_3 = 'cstudent000000000000000003';
const UNKNOWN_STUDENT = 'cunknown000000000000000001';

function selected<T extends object>(record: T, select?: Record<string, boolean>) {
  if (!select) return record;
  return Object.fromEntries(Object.keys(select).filter((key) => select[key]).map((key) => [key, record[key as keyof T]]));
}

describe('student management', () => {
  let app: INestApplication;
  let jwt: JwtService;
  let students: StudentRecord[];
  let audits: Array<Record<string, unknown>>;
  let initialPinHash: string;

  const adminCookie = () => `access_token=${jwt.sign({ sub: 'admin-1', role: 'ADMIN', version: 1 })}`;
  const studentCookie = (id: string) => `access_token=${jwt.sign({ sub: id, role: 'STUDENT' })}`;

  beforeAll(async () => {
    initialPinHash = await argon2.hash('2468');
    const matchingStudents = (where: Record<string, unknown>) =>
      students.filter((student) => {
        if (typeof where.classLevel === 'string' && student.classLevel !== where.classLevel) return false;
        if (typeof where.isActive === 'boolean' && student.isActive !== where.isActive) return false;
        const choices = where.OR as Array<Record<string, { contains: string }>> | undefined;
        if (!choices) return true;
        return choices.some((choice) => {
          const [field, condition] = Object.entries(choice)[0];
          return String(student[field as keyof StudentRecord]).toLowerCase().includes(condition.contains.toLowerCase());
        });
      });
    const database = {
      admin: {
        findUnique: jest.fn(({ where, select }: { where: { id: string }; select?: Record<string, boolean> }) => {
          if (where.id !== 'admin-1') return null;
          return selected({ isActive: true, sessionVersion: 1, mustChangePassword: false }, select);
        }),
      },
      student: {
        findUnique: jest.fn(
          ({ where, select }: { where: { id?: string; registrationNumber?: string }; select?: Record<string, boolean> }) => {
            const record = students.find((student) =>
              where.id ? student.id === where.id : student.registrationNumber === where.registrationNumber,
            );
            return record ? selected(record, select) : null;
          },
        ),
        findMany: jest.fn(
          ({ where, orderBy, skip, take }: { where: Record<string, unknown>; orderBy: Array<Record<string, string>>; skip: number; take: number }) => {
            let records = matchingStudents(where);
            records = records.sort((left, right) => {
              for (const order of orderBy) {
                const [field, direction] = Object.entries(order)[0];
                const a = left[field as keyof StudentRecord];
                const b = right[field as keyof StudentRecord];
                const comparison = a instanceof Date && b instanceof Date ? a.getTime() - b.getTime() : String(a).localeCompare(String(b));
                if (comparison) return direction === 'desc' ? -comparison : comparison;
              }
              return 0;
            });
            return records.slice(skip, skip + take);
          },
        ),
        count: jest.fn(({ where }: { where: Record<string, unknown> }) => matchingStudents(where).length),
        create: jest.fn(({ data }: { data: Omit<StudentRecord, 'id' | 'createdAt' | 'updatedAt'> }) => {
          const now = new Date('2026-07-13T10:00:00.000Z');
          const student = { ...data, id: 'cstudent000000000000000099', createdAt: now, updatedAt: now };
          students.push(student);
          return student;
        }),
        update: jest.fn(({ where, data }: { where: { id: string }; data: Partial<StudentRecord> }) => {
          const student = students.find((candidate) => candidate.id === where.id);
          if (!student) throw new Error('Student not found');
          Object.assign(student, data, { updatedAt: new Date('2026-07-13T11:00:00.000Z') });
          return student;
        }),
      },
      result: {
        findMany: jest.fn(({ where, skip, take }: { where: { attempt: { studentId: string } }; skip: number; take: number }) => {
          if (where.attempt.studentId !== STUDENT_1) return [];
          return [
            {
              id: 'cresult0000000000000000001',
              correctAnswers: 8,
              incorrectAnswers: 2,
              unansweredQuestions: 0,
              score: 8,
              percentage: 80,
              createdAt: new Date('2026-07-12T10:00:00.000Z'),
              updatedAt: new Date('2026-07-12T10:00:00.000Z'),
              attempt: {
                id: 'cattempt000000000000000001',
                status: 'SUBMITTED',
                totalQuestions: 10,
                startedAt: new Date('2026-07-12T09:30:00.000Z'),
                submittedAt: new Date('2026-07-12T10:00:00.000Z'),
                durationSeconds: 1800,
                examination: { id: 'cexam00000000000000000001', code: 'JAMB', name: 'JAMB' },
                subject: { id: 'csubject00000000000000001', code: 'MATH', name: 'Mathematics' },
              },
            },
          ].slice(skip, skip + take);
        }),
        count: jest.fn(({ where }: { where: { attempt: { studentId: string } } }) =>
          where.attempt.studentId === STUDENT_1 ? 1 : 0,
        ),
      },
      auditLog: {
        create: jest.fn(({ data }: { data: Record<string, unknown> }) => {
          audits.push(data);
          return data;
        }),
      },
      $transaction: jest.fn((operations: Array<Promise<unknown>>) => Promise.all(operations)),
    };

    const module = await Test.createTestingModule({
      imports: [JwtModule.register({ secret: 'test-jwt-secret-that-is-at-least-32-characters', signOptions: { expiresIn: '1h' } })],
      controllers: [StudentController],
      providers: [
        { provide: PrismaService, useValue: database },
        AuditService,
        StudentService,
        AuthGuard,
        PasswordChangeRequiredGuard,
        RolesGuard,
        StudentOwnershipGuard,
      ],
    }).compile();

    app = module.createNestApplication();
    app.setGlobalPrefix('api/v1');
    app.use(cookieParser());
    app.useGlobalPipes(
      new ValidationPipe({
        whitelist: true,
        forbidNonWhitelisted: true,
        transform: true,
        transformOptions: { enableImplicitConversion: false },
      }),
    );
    app.useGlobalFilters(new ApiExceptionFilter());
    app.useGlobalInterceptors(new ResponseInterceptor());
    app.useGlobalGuards(module.get(AuthGuard), module.get(PasswordChangeRequiredGuard), module.get(RolesGuard));
    await app.init();
    jwt = module.get(JwtService);
  });

  beforeEach(() => {
    const createdAt = new Date('2026-07-01T10:00:00.000Z');
    students = [
      {
        id: STUDENT_1,
        registrationNumber: 'STU001',
        firstName: 'Ada',
        lastName: 'Okafor',
        classLevel: 'SS2',
        pinHash: initialPinHash,
        isActive: true,
        createdAt,
        updatedAt: createdAt,
      },
      {
        id: STUDENT_2,
        registrationNumber: 'STU002',
        firstName: 'Musa',
        lastName: 'Bello',
        classLevel: 'SS3',
        pinHash: null,
        isActive: true,
        createdAt,
        updatedAt: createdAt,
      },
      {
        id: STUDENT_3,
        registrationNumber: 'STU003',
        firstName: 'Zara',
        lastName: 'Ali',
        classLevel: 'SS2',
        pinHash: null,
        isActive: false,
        createdAt,
        updatedAt: createdAt,
      },
    ];
    audits = [];
  });

  afterAll(() => app.close());

  it('creates a normalized student, hashes the PIN, audits safely, and serializes safely', async () => {
    const response = await request(app.getHttpServer())
      .post('/api/v1/students')
      .set('Cookie', adminCookie())
      .send({ registrationNumber: ' stu 099 ', firstName: 'Chioma', lastName: 'Eze', classLevel: 'SS1', pin: '8642' })
      .expect(201);
    expect(response.body.data).toMatchObject({ registrationNumber: 'STU099', pinConfigured: true, isActive: true });
    expect(JSON.stringify(response.body)).not.toContain('pinHash');
    expect(JSON.stringify(response.body)).not.toContain('8642');
    const created = students.find((student) => student.registrationNumber === 'STU099')!;
    expect(await argon2.verify(created.pinHash!, '8642')).toBe(true);
    expect(audits.map((audit) => audit.action)).toEqual(['STUDENT_CREATE', 'STUDENT_PIN_RESET']);
    expect(JSON.stringify(audits)).not.toContain('8642');
  });

  it('returns a conflict for a duplicate normalized registration number', async () => {
    await request(app.getHttpServer())
      .post('/api/v1/students')
      .set('Cookie', adminCookie())
      .send({ registrationNumber: ' stu 001 ', firstName: 'Other', lastName: 'Student', classLevel: 'SS1' })
      .expect(409)
      .expect(({ body }) => expect(body.code).toBe('REGISTRATION_NUMBER_EXISTS'));
  });

  it('lists with stable sorting, search, filters, pagination, and compatibility headers', async () => {
    const paged = await request(app.getHttpServer())
      .get('/api/v1/students?page=1&pageSize=1&sortBy=lastName&sortDirection=asc')
      .set('Cookie', adminCookie())
      .expect(200);
    expect(paged.body.data).toHaveLength(1);
    expect(paged.body.data[0].lastName).toBe('Ali');
    expect(paged.headers).toMatchObject({ 'x-page': '1', 'x-page-size': '1', 'x-total-count': '3', 'x-total-pages': '3' });

    const filtered = await request(app.getHttpServer())
      .get('/api/v1/students?search=ada&classLevel=SS2&isActive=true')
      .set('Cookie', adminCookie())
      .expect(200);
    expect(filtered.body.data.map((student: StudentRecord) => student.id)).toEqual([STUDENT_1]);
  });

  it('updates profile fields while an empty PIN cannot erase the existing hash', async () => {
    const response = await request(app.getHttpServer())
      .patch(`/api/v1/students/${STUDENT_1}`)
      .set('Cookie', adminCookie())
      .send({ firstName: 'Adanna', classLevel: 'SS3', pin: '' })
      .expect(200);
    expect(response.body.data).toMatchObject({ firstName: 'Adanna', classLevel: 'SS3', pinConfigured: true });
    expect(students[0].pinHash).toBe(initialPinHash);
    expect(audits.at(-1)).toMatchObject({ action: 'STUDENT_UPDATE', metadata: { fields: ['firstName', 'classLevel'] } });
  });

  it('explicitly sets and removes a PIN without exposing or auditing its raw value', async () => {
    const set = await request(app.getHttpServer())
      .patch(`/api/v1/students/${STUDENT_2}/pin`)
      .set('Cookie', adminCookie())
      .send({ operation: 'SET', pin: '9753' })
      .expect(200);
    expect(set.body.data.pinConfigured).toBe(true);
    expect(await argon2.verify(students[1].pinHash!, '9753')).toBe(true);
    expect(JSON.stringify(set.body)).not.toContain('9753');

    const remove = await request(app.getHttpServer())
      .patch(`/api/v1/students/${STUDENT_2}/pin`)
      .set('Cookie', adminCookie())
      .send({ operation: 'REMOVE' })
      .expect(200);
    expect(remove.body.data.pinConfigured).toBe(false);
    expect(students[1].pinHash).toBeNull();
    expect(audits.map((audit) => audit.metadata)).toEqual([{ operation: 'SET' }, { operation: 'REMOVE' }]);
    expect(JSON.stringify(audits)).not.toContain('9753');
  });

  it('deactivates and reactivates without deleting a student with historical results', async () => {
    await request(app.getHttpServer())
      .patch(`/api/v1/students/${STUDENT_1}/deactivate`)
      .set('Cookie', adminCookie())
      .expect(200)
      .expect(({ body }) => expect(body.data.isActive).toBe(false));
    expect(students.some((student) => student.id === STUDENT_1)).toBe(true);
    await request(app.getHttpServer())
      .get(`/api/v1/students/${STUDENT_1}/results`)
      .set('Cookie', adminCookie())
      .expect(200)
      .expect(({ body }) => expect(body.data).toHaveLength(1));
    await request(app.getHttpServer())
      .patch(`/api/v1/students/${STUDENT_1}/activate`)
      .set('Cookie', adminCookie())
      .expect(200)
      .expect(({ body }) => expect(body.data.isActive).toBe(true));
    expect(audits.map((audit) => audit.action)).toEqual(['STUDENT_DEACTIVATE', 'STUDENT_ACTIVATE']);
  });

  it('returns a safe profile to an admin or its owning student', async () => {
    for (const authCookie of [adminCookie(), studentCookie(STUDENT_1)]) {
      const response = await request(app.getHttpServer())
        .get(`/api/v1/students/${STUDENT_1}`)
        .set('Cookie', authCookie)
        .expect(200);
      expect(response.body.data).toMatchObject({ id: STUDENT_1, registrationNumber: 'STU001', pinConfigured: true });
      expect(JSON.stringify(response.body)).not.toContain('pinHash');
    }
  });

  it('enforces admin authorization and student ownership', async () => {
    await request(app.getHttpServer())
      .post('/api/v1/students')
      .set('Cookie', studentCookie(STUDENT_1))
      .send({ registrationNumber: 'STU100', firstName: 'New', lastName: 'Student', classLevel: 'SS1' })
      .expect(403);
    await request(app.getHttpServer()).get('/api/v1/students').set('Cookie', studentCookie(STUDENT_1)).expect(403);
    await request(app.getHttpServer())
      .get(`/api/v1/students/${STUDENT_2}`)
      .set('Cookie', studentCookie(STUDENT_1))
      .expect(403)
      .expect(({ body }) => expect(body.code).toBe('RESOURCE_OWNERSHIP_REQUIRED'));
    await request(app.getHttpServer())
      .get(`/api/v1/students/${STUDENT_2}/results`)
      .set('Cookie', studentCookie(STUDENT_1))
      .expect(403);
  });

  it('returns paginated safe result summaries without student information', async () => {
    const response = await request(app.getHttpServer())
      .get(`/api/v1/students/${STUDENT_1}/results?page=1&pageSize=10`)
      .set('Cookie', studentCookie(STUDENT_1))
      .expect(200);
    expect(response.headers).toMatchObject({ 'x-total-count': '1', 'x-total-pages': '1' });
    expect(response.body.data[0]).toMatchObject({
      percentage: 80,
      attempt: {
        examination: { code: 'JAMB', name: 'JAMB' },
        subject: { code: 'MATH', name: 'Mathematics' },
      },
    });
    expect(JSON.stringify(response.body)).not.toContain('registrationNumber');
    expect(JSON.stringify(response.body)).not.toContain('pinHash');
    expect(JSON.stringify(response.body)).not.toContain('studentId');
  });

  it('validates input and IDs and returns 404 for unknown valid IDs', async () => {
    await request(app.getHttpServer())
      .post('/api/v1/students')
      .set('Cookie', adminCookie())
      .send({ registrationNumber: 'bad number!', firstName: '', lastName: 'Student', classLevel: '' })
      .expect(400);
    await request(app.getHttpServer()).get('/api/v1/students/not-an-id').set('Cookie', adminCookie()).expect(400);
    await request(app.getHttpServer())
      .get(`/api/v1/students/${UNKNOWN_STUDENT}`)
      .set('Cookie', adminCookie())
      .expect(404);
  });

  it('does not expose a permanent-delete endpoint', async () => {
    await request(app.getHttpServer()).delete(`/api/v1/students/${STUDENT_1}`).set('Cookie', adminCookie()).expect(404);
    expect(students.some((student) => student.id === STUDENT_1)).toBe(true);
  });
});
