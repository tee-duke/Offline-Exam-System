import { BadRequestException, ConflictException, Injectable, NotFoundException, Optional } from '@nestjs/common';
import { AttemptStatus, Prisma } from '@prisma/client';
import { AuditService } from '../../common/audit.service';
import { PrismaService } from '../../database/prisma.service';
import type { Principal } from '../auth/auth.types';
import {
  CatalogueListQueryDto,
  CreateExaminationDto,
  CreateMappingDto,
  CreateSubjectDto,
  CreateTopicDto,
  MappingAvailabilityQueryDto,
  UpdateExaminationDto,
  UpdateMappingDto,
  UpdateSubjectDto,
  UpdateTopicDto,
} from './catalogue.dto';
import {
  isSupportedExaminationCode,
  normalizeCatalogueCode,
  SUPPORTED_EXAMINATION_CODES,
} from './catalogue.utils';
import { QuestionSourceService } from '../question-providers/question-source.service';

const pagination = (query: CatalogueListQueryDto, total: number) => ({
  page: query.page,
  pageSize: query.pageSize,
  total,
  totalPages: Math.ceil(total / query.pageSize),
});

@Injectable()
export class CatalogueService {
  constructor(
    private readonly db: PrismaService,
    private readonly audit: AuditService,
    @Optional() private readonly questionSources?: QuestionSourceService,
  ) {}

  private async requireExamination(id: string, activeOnly = false) {
    const examination = await this.db.examination.findFirst({
      where: {
        id,
        ...(activeOnly
          ? { isActive: true, code: { in: [...SUPPORTED_EXAMINATION_CODES] } }
          : {}),
      },
    });
    if (!examination) {
      throw new NotFoundException({ message: 'Examination not found.', code: 'EXAMINATION_NOT_FOUND' });
    }
    return examination;
  }

  private async requireSubject(id: string, activeOnly = false) {
    const subject = await this.db.subject.findFirst({ where: { id, ...(activeOnly ? { isActive: true } : {}) } });
    if (!subject) throw new NotFoundException({ message: 'Subject not found.', code: 'SUBJECT_NOT_FOUND' });
    return subject;
  }

  private async requireTopic(id: string) {
    const topic = await this.db.topic.findUnique({ where: { id } });
    if (!topic) throw new NotFoundException({ message: 'Topic not found.', code: 'TOPIC_NOT_FOUND' });
    return topic;
  }

  private async ensureExaminationCode(code: string, excludingId?: string) {
    const match = await this.db.examination.findUnique({ where: { code }, select: { id: true } });
    if (match && match.id !== excludingId) {
      throw new ConflictException({ message: 'An examination with that code already exists.', code: 'EXAMINATION_CODE_EXISTS' });
    }
  }

  private async ensureSubjectCode(code: string, excludingId?: string) {
    const match = await this.db.subject.findUnique({ where: { code }, select: { id: true } });
    if (match && match.id !== excludingId) {
      throw new ConflictException({ message: 'A subject with that code already exists.', code: 'SUBJECT_CODE_EXISTS' });
    }
  }

  private requireSupportedExaminationCode(code: string) {
    if (!isSupportedExaminationCode(code)) {
      throw new BadRequestException({
        message: 'Only WAEC, NECO, and JAMB examinations are supported.',
        code: 'UNSUPPORTED_EXAMINATION',
      });
    }
  }

  async createExamination(dto: CreateExaminationDto, adminId: string) {
    const code = normalizeCatalogueCode(dto.code);
    this.requireSupportedExaminationCode(code);
    await this.ensureExaminationCode(code);
    const examination = await this.db.examination.create({ data: { ...dto, code, isActive: dto.isActive ?? true } });
    await this.audit.record(adminId, 'EXAMINATION_CREATE', 'Examination', examination.id);
    return examination;
  }

  async listExaminations(query: CatalogueListQueryDto, principal: Principal) {
    const search = query.search?.trim();
    const where: Prisma.ExaminationWhereInput = {
      ...(principal.role === 'STUDENT'
        ? { isActive: true, code: { in: [...SUPPORTED_EXAMINATION_CODES] } }
        : { isActive: query.isActive }),
      ...(search ? { OR: [{ code: { contains: normalizeCatalogueCode(search) } }, { name: { contains: search } }, { description: { contains: search } }] } : {}),
    };
    const [items, total] = await this.db.$transaction([
      this.db.examination.findMany({ where, orderBy: [{ [query.sortBy]: query.sortDirection }, { id: 'asc' }], skip: (query.page - 1) * query.pageSize, take: query.pageSize }),
      this.db.examination.count({ where }),
    ]);
    return { items, pagination: pagination(query, total) };
  }

  async getExamination(id: string, principal: Principal) {
    return this.requireExamination(id, principal.role === 'STUDENT');
  }

  async updateExamination(id: string, dto: UpdateExaminationDto, adminId: string) {
    await this.requireExamination(id);
    const code = dto.code ? normalizeCatalogueCode(dto.code) : undefined;
    if (code) {
      this.requireSupportedExaminationCode(code);
      await this.ensureExaminationCode(code, id);
    }
    const examination = await this.db.examination.update({ where: { id }, data: { ...dto, code } });
    await this.audit.record(adminId, 'EXAMINATION_UPDATE', 'Examination', id, { fields: Object.keys(dto) });
    return examination;
  }

  async setExaminationActive(id: string, isActive: boolean, adminId: string) {
    const existing = await this.requireExamination(id);
    if (isActive) this.requireSupportedExaminationCode(existing.code);
    if (!isActive) {
      const activeAttempt = await this.db.attempt.findFirst({ where: { examinationId: id, status: AttemptStatus.IN_PROGRESS }, select: { id: true } });
      if (activeAttempt) throw new ConflictException({ message: 'The examination has an in-progress attempt.', code: 'EXAMINATION_HAS_ACTIVE_ATTEMPTS' });
    }
    const examination = await this.db.examination.update({ where: { id }, data: { isActive } });
    await this.audit.record(adminId, isActive ? 'EXAMINATION_ACTIVATE' : 'EXAMINATION_DEACTIVATE', 'Examination', id);
    return examination;
  }

  async createSubject(dto: CreateSubjectDto, adminId: string) {
    const code = normalizeCatalogueCode(dto.code);
    await this.ensureSubjectCode(code);
    const subject = await this.db.subject.create({ data: { ...dto, code, isActive: dto.isActive ?? true } });
    await this.audit.record(adminId, 'SUBJECT_CREATE', 'Subject', subject.id);
    return subject;
  }

  async listSubjects(query: CatalogueListQueryDto, principal: Principal) {
    const search = query.search?.trim();
    const where: Prisma.SubjectWhereInput = {
      isActive: principal.role === 'STUDENT' ? true : query.isActive,
      ...(search ? { OR: [{ code: { contains: normalizeCatalogueCode(search) } }, { name: { contains: search } }, { description: { contains: search } }] } : {}),
    };
    const [items, total] = await this.db.$transaction([
      this.db.subject.findMany({ where, orderBy: [{ [query.sortBy]: query.sortDirection }, { id: 'asc' }], skip: (query.page - 1) * query.pageSize, take: query.pageSize }),
      this.db.subject.count({ where }),
    ]);
    return { items, pagination: pagination(query, total) };
  }

  async getSubject(id: string, principal: Principal) {
    return this.requireSubject(id, principal.role === 'STUDENT');
  }

  async updateSubject(id: string, dto: UpdateSubjectDto, adminId: string) {
    await this.requireSubject(id);
    const code = dto.code ? normalizeCatalogueCode(dto.code) : undefined;
    if (code) await this.ensureSubjectCode(code, id);
    const subject = await this.db.subject.update({ where: { id }, data: { ...dto, code } });
    await this.audit.record(adminId, 'SUBJECT_UPDATE', 'Subject', id, { fields: Object.keys(dto) });
    return subject;
  }

  async setSubjectActive(id: string, isActive: boolean, adminId: string) {
    await this.requireSubject(id);
    if (!isActive) {
      const activeAttempt = await this.db.attempt.findFirst({ where: { subjectId: id, status: AttemptStatus.IN_PROGRESS }, select: { id: true } });
      if (activeAttempt) throw new ConflictException({ message: 'The subject has an in-progress attempt.', code: 'SUBJECT_HAS_ACTIVE_ATTEMPTS' });
    }
    const subject = await this.db.subject.update({ where: { id }, data: { isActive } });
    await this.audit.record(adminId, isActive ? 'SUBJECT_ACTIVATE' : 'SUBJECT_DEACTIVATE', 'Subject', id);
    return subject;
  }

  async listMappings(examinationId: string, query: CatalogueListQueryDto, principal: Principal) {
    await this.requireExamination(examinationId, principal.role === 'STUDENT');
    const search = query.search?.trim();
    const where: Prisma.ExaminationSubjectWhereInput = {
      examinationId,
      isActive: principal.role === 'STUDENT' ? true : query.isActive,
      ...(principal.role === 'STUDENT' ? { subject: { isActive: true } } : {}),
      ...(search ? { subject: { ...(principal.role === 'STUDENT' ? { isActive: true } : {}), OR: [{ code: { contains: normalizeCatalogueCode(search) } }, { name: { contains: search } }] } } : {}),
    };
    const [items, total] = await this.db.$transaction([
      this.db.examinationSubject.findMany({ where, include: { subject: true }, orderBy: [{ subject: { name: query.sortDirection } }, { subjectId: 'asc' }], skip: (query.page - 1) * query.pageSize, take: query.pageSize }),
      this.db.examinationSubject.count({ where }),
    ]);
    return { items, pagination: pagination(query, total) };
  }

  async mappingAvailability(
    examinationId: string,
    subjectId: string,
    query: MappingAvailabilityQueryDto,
  ) {
    const examination = await this.db.examination.findUnique({
      where: { id: examinationId },
      select: { id: true, code: true, name: true, isActive: true },
    });
    if (!examination) {
      throw new NotFoundException({ message: 'Examination not found.', code: 'EXAMINATION_NOT_FOUND' });
    }
    if (!isSupportedExaminationCode(examination.code)) {
      throw new BadRequestException({
        message: 'Only WAEC, NECO, and JAMB examinations are supported.',
        code: 'UNSUPPORTED_EXAMINATION',
      });
    }
    if (!examination.isActive) {
      throw new BadRequestException({ message: 'Examination is inactive.', code: 'EXAMINATION_INACTIVE' });
    }

    const subject = await this.db.subject.findUnique({
      where: { id: subjectId },
      select: { id: true, code: true, name: true, isActive: true },
    });
    if (!subject) throw new NotFoundException({ message: 'Subject not found.', code: 'SUBJECT_NOT_FOUND' });
    if (!subject.isActive) {
      throw new BadRequestException({ message: 'Subject is inactive.', code: 'SUBJECT_INACTIVE' });
    }

    const mapping = await this.db.examinationSubject.findUnique({
      where: { examinationId_subjectId: { examinationId, subjectId } },
      select: {
        examinationId: true,
        subjectId: true,
        isActive: true,
        minimumQuestionCount: true,
        maximumQuestionCount: true,
        defaultQuestionCount: true,
        secondsPerQuestion: true,
        durationMinutes: true,
      },
    });
    if (!mapping || !mapping.isActive) {
      throw new BadRequestException({
        message: 'The examination-subject mapping is unavailable.',
        code: 'INVALID_SUBJECT_MAPPING',
      });
    }

    const availableQuestionCount = await this.db.question.count({
      where: { examinationId, subjectId, status: 'PUBLISHED' },
    });
    const source = this.questionSources?.capabilities(examination.code, subject.code) ?? {
      sourceMode: 'LOCAL_ONLY' as const,
      externalEnabled: false,
      externalSupported: false,
    };
    const externalSupported = source.externalEnabled && source.externalSupported;
    const onlineMayBeUsed = source.sourceMode !== 'LOCAL_ONLY' && externalSupported;
    const maximumQuestionCount = Math.min(mapping.maximumQuestionCount, 100);
    const maximumSelectable = onlineMayBeUsed
      ? maximumQuestionCount
      : Math.min(maximumQuestionCount, availableQuestionCount);
    const estimatedQuestionCount = query.questionCount ?? mapping.defaultQuestionCount;
    return {
      examination,
      subject,
      mapping,
      availableQuestionCount,
      localAvailable: availableQuestionCount,
      externalEnabled: source.externalEnabled,
      externalSupported,
      sourceMode: source.sourceMode,
      minimumQuestionCount: mapping.minimumQuestionCount,
      maximumQuestionCount,
      maximumSelectable,
      maximumSelectableQuestionCount: maximumSelectable,
      defaultQuestionCount: mapping.defaultQuestionCount,
      secondsPerQuestion: mapping.secondsPerQuestion,
      estimatedQuestionCount,
      estimatedDurationSeconds: estimatedQuestionCount * mapping.secondsPerQuestion,
    };
  }

  async createMapping(examinationId: string, dto: CreateMappingDto, adminId: string) {
    await Promise.all([this.requireExamination(examinationId), this.requireSubject(dto.subjectId)]);
    const existing = await this.db.examinationSubject.findUnique({ where: { examinationId_subjectId: { examinationId, subjectId: dto.subjectId } } });
    if (existing) throw new ConflictException({ message: 'That examination-subject mapping already exists.', code: 'EXAMINATION_SUBJECT_EXISTS' });
    const mapping = await this.db.examinationSubject.create({
      data: {
        examinationId,
        subjectId: dto.subjectId,
        defaultQuestionCount: dto.defaultQuestionCount,
        minimumQuestionCount: dto.minimumQuestionCount ?? 1,
        maximumQuestionCount: dto.maximumQuestionCount ?? 100,
        secondsPerQuestion: dto.secondsPerQuestion ?? 60,
        durationMinutes: dto.durationMinutes,
        isActive: dto.isActive ?? true,
      },
      include: { subject: true },
    });
    await this.audit.record(adminId, 'EXAMINATION_SUBJECT_CREATE', 'ExaminationSubject', `${examinationId}:${dto.subjectId}`);
    return mapping;
  }

  async updateMapping(examinationId: string, subjectId: string, dto: UpdateMappingDto, adminId: string) {
    const key = { examinationId_subjectId: { examinationId, subjectId } };
    const existing = await this.db.examinationSubject.findUnique({ where: key });
    if (!existing) throw new NotFoundException({ message: 'Examination-subject mapping not found.', code: 'EXAMINATION_SUBJECT_NOT_FOUND' });
    if (dto.isActive === false && existing.isActive) {
      const activeAttempt = await this.db.attempt.findFirst({
        where: { examinationId, subjectId, status: AttemptStatus.IN_PROGRESS },
        select: { id: true },
      });
      if (activeAttempt) {
        throw new ConflictException({
          message: 'The mapping is required by an in-progress attempt.',
          code: 'MAPPING_HAS_ACTIVE_ATTEMPTS',
        });
      }
    }
    const mapping = await this.db.examinationSubject.update({ where: key, data: dto, include: { subject: true } });
    await this.audit.record(adminId, 'EXAMINATION_SUBJECT_UPDATE', 'ExaminationSubject', `${examinationId}:${subjectId}`, { fields: Object.keys(dto) });
    return mapping;
  }

  async removeMapping(examinationId: string, subjectId: string, adminId: string) {
    const key = { examinationId_subjectId: { examinationId, subjectId } };
    const existing = await this.db.examinationSubject.findUnique({ where: key });
    if (!existing) throw new NotFoundException({ message: 'Examination-subject mapping not found.', code: 'EXAMINATION_SUBJECT_NOT_FOUND' });
    const activeAttempt = await this.db.attempt.findFirst({ where: { examinationId, subjectId, status: AttemptStatus.IN_PROGRESS }, select: { id: true } });
    if (activeAttempt) throw new ConflictException({ message: 'The mapping is required by an in-progress attempt.', code: 'MAPPING_HAS_ACTIVE_ATTEMPTS' });
    const historicalAttempt = await this.db.attempt.findFirst({ where: { examinationId, subjectId }, select: { id: true } });
    if (historicalAttempt) {
      const mapping = await this.db.examinationSubject.update({ where: key, data: { isActive: false }, include: { subject: true } });
      await this.audit.record(adminId, 'EXAMINATION_SUBJECT_DEACTIVATE', 'ExaminationSubject', `${examinationId}:${subjectId}`, { reason: 'HISTORICAL_DEPENDENCY' });
      return mapping;
    }
    const mapping = await this.db.examinationSubject.delete({ where: key });
    await this.audit.record(adminId, 'EXAMINATION_SUBJECT_DELETE', 'ExaminationSubject', `${examinationId}:${subjectId}`);
    return mapping;
  }

  async createTopic(subjectId: string, dto: CreateTopicDto, adminId: string) {
    await this.requireSubject(subjectId);
    const duplicate = await this.db.topic.findUnique({ where: { subjectId_name: { subjectId, name: dto.name } }, select: { id: true } });
    if (duplicate) throw new ConflictException({ message: 'That topic already exists for the subject.', code: 'TOPIC_NAME_EXISTS' });
    const topic = await this.db.topic.create({ data: { subjectId, ...dto, isActive: dto.isActive ?? true } });
    await this.audit.record(adminId, 'TOPIC_CREATE', 'Topic', topic.id, { subjectId });
    return topic;
  }

  async listTopics(subjectId: string, query: CatalogueListQueryDto, principal: Principal) {
    await this.requireSubject(subjectId, principal.role === 'STUDENT');
    const search = query.search?.trim();
    const where: Prisma.TopicWhereInput = {
      subjectId,
      isActive: principal.role === 'STUDENT' ? true : query.isActive,
      ...(search ? { OR: [{ name: { contains: search } }, { description: { contains: search } }] } : {}),
    };
    const [items, total] = await this.db.$transaction([
      this.db.topic.findMany({ where, orderBy: [{ name: query.sortDirection }, { id: 'asc' }], skip: (query.page - 1) * query.pageSize, take: query.pageSize }),
      this.db.topic.count({ where }),
    ]);
    return { items, pagination: pagination(query, total) };
  }

  async updateTopic(id: string, dto: UpdateTopicDto, adminId: string) {
    const existing = await this.requireTopic(id);
    if (dto.name && dto.name !== existing.name) {
      const duplicate = await this.db.topic.findUnique({ where: { subjectId_name: { subjectId: existing.subjectId, name: dto.name } }, select: { id: true } });
      if (duplicate) throw new ConflictException({ message: 'That topic already exists for the subject.', code: 'TOPIC_NAME_EXISTS' });
    }
    const topic = await this.db.topic.update({ where: { id }, data: dto });
    await this.audit.record(adminId, 'TOPIC_UPDATE', 'Topic', id, { fields: Object.keys(dto) });
    return topic;
  }

  async setTopicActive(id: string, isActive: boolean, adminId: string) {
    await this.requireTopic(id);
    const topic = await this.db.topic.update({ where: { id }, data: { isActive } });
    await this.audit.record(adminId, isActive ? 'TOPIC_ACTIVATE' : 'TOPIC_DEACTIVATE', 'Topic', id);
    return topic;
  }
}
