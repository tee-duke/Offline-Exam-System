import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { Difficulty, Prisma, QuestionStatus } from '@prisma/client';
import { AuditService } from '../../common/audit.service';
import { PrismaService } from '../../database/prisma.service';
import { CreateQuestionDto, QuestionListQueryDto, UpdateQuestionDto } from './question.dto';
import { normalizedComparison, normalizeOptions, normalizeQuestionText, questionShapeIssues } from './question.utils';

const QUESTION_INCLUDE = {
  options: { orderBy: { position: 'asc' as const } },
  examination: { select: { id: true, code: true, name: true } },
  subject: { select: { id: true, code: true, name: true } },
  topic: { select: { id: true, name: true } },
} satisfies Prisma.QuestionInclude;

type NormalizedOption = ReturnType<typeof normalizeOptions>[number];

@Injectable()
export class QuestionService {
  constructor(
    private readonly db: PrismaService,
    private readonly audit: AuditService,
  ) {}

  private async requireQuestion(id: string) {
    const question = await this.db.question.findUnique({ where: { id }, include: QUESTION_INCLUDE });
    if (!question) throw new NotFoundException({ message: 'Question not found.', code: 'QUESTION_NOT_FOUND' });
    return question;
  }

  private validateOptions(options: NormalizedOption[]) {
    const issue = questionShapeIssues('valid placeholder', options)[0];
    if (!issue) return;
    if (issue.code === 'QUESTION_OPTION_DUPLICATE') {
      throw new ConflictException({
        message: issue.message,
        code: issue.code,
      });
    }
    throw new BadRequestException({ message: issue.message, code: issue.code });
  }

  private async validateCatalogue(examinationId: string, subjectId: string, topicId?: string | null) {
    const mapping = await this.db.examinationSubject.findUnique({
      where: { examinationId_subjectId: { examinationId, subjectId } },
      select: { examinationId: true },
    });
    if (!mapping) {
      throw new BadRequestException({
        message: 'The examination-subject mapping does not exist.',
        code: 'EXAMINATION_SUBJECT_MAPPING_NOT_FOUND',
      });
    }
    if (topicId) {
      const topic = await this.db.topic.findUnique({ where: { id: topicId }, select: { subjectId: true } });
      if (!topic) throw new BadRequestException({ message: 'Topic not found.', code: 'TOPIC_NOT_FOUND' });
      if (topic.subjectId !== subjectId) {
        throw new BadRequestException({
          message: 'The topic does not belong to the selected subject.',
          code: 'TOPIC_SUBJECT_MISMATCH',
        });
      }
    }
  }

  private async ensureNotDuplicate(examinationId: string, subjectId: string, questionText: string, excludingId?: string) {
    const candidates = await this.db.question.findMany({
      where: { examinationId, subjectId, ...(excludingId ? { id: { not: excludingId } } : {}) },
      select: { id: true, questionText: true },
    });
    const comparison = normalizedComparison(questionText);
    if (candidates.some((candidate) => normalizedComparison(candidate.questionText) === comparison)) {
      throw new ConflictException({
        message: 'An exact duplicate question already exists for this examination and subject.',
        code: 'QUESTION_DUPLICATE',
      });
    }
  }

  async create(dto: CreateQuestionDto, adminId: string) {
    const questionText = normalizeQuestionText(dto.questionText);
    const options = normalizeOptions(dto.options);
    this.validateOptions(options);
    await this.validateCatalogue(dto.examinationId, dto.subjectId, dto.topicId);
    await this.ensureNotDuplicate(dto.examinationId, dto.subjectId, questionText);

    const question = await this.db.question.create({
      data: {
        examinationId: dto.examinationId,
        subjectId: dto.subjectId,
        topicId: dto.topicId,
        questionText,
        explanation: dto.explanation,
        year: dto.year,
        difficulty: dto.difficulty ?? Difficulty.MEDIUM,
        status: dto.status ?? QuestionStatus.DRAFT,
        source: dto.source,
        options: { create: options },
      },
      include: QUESTION_INCLUDE,
    });
    await this.audit.record(adminId, 'QUESTION_CREATE', 'Question', question.id, {
      status: question.status,
      optionCount: options.length,
    });
    return question;
  }

  async list(query: QuestionListQueryDto) {
    const search = query.search?.trim();
    const where: Prisma.QuestionWhereInput = {
      examinationId: query.examinationId,
      subjectId: query.subjectId,
      topicId: query.topicId,
      difficulty: query.difficulty,
      status: query.status,
      year: query.year,
      ...(search
        ? {
            OR: [
              { questionText: { contains: search } },
              { explanation: { contains: search } },
              { source: { contains: search } },
            ],
          }
        : {}),
    };
    const [items, total] = await this.db.$transaction([
      this.db.question.findMany({
        where,
        include: QUESTION_INCLUDE,
        orderBy: [{ [query.sortBy]: query.sortDirection }, { id: 'asc' }],
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
      }),
      this.db.question.count({ where }),
    ]);
    return {
      items,
      pagination: {
        page: query.page,
        pageSize: query.pageSize,
        total,
        totalPages: Math.ceil(total / query.pageSize),
      },
    };
  }

  get(id: string) {
    return this.requireQuestion(id);
  }

  async update(id: string, dto: UpdateQuestionDto, adminId: string) {
    const existing = await this.requireQuestion(id);
    const examinationId = dto.examinationId ?? existing.examinationId;
    const subjectId = dto.subjectId ?? existing.subjectId;
    const topicId = dto.topicId !== undefined ? dto.topicId : existing.topicId;
    const questionText = dto.questionText ? normalizeQuestionText(dto.questionText) : existing.questionText;
    const options = dto.options ? normalizeOptions(dto.options) : existing.options.map((option) => ({
      label: option.label,
      optionText: option.optionText,
      isCorrect: option.isCorrect,
      position: option.position,
    }));

    this.validateOptions(options);
    await this.validateCatalogue(examinationId, subjectId, topicId);
    await this.ensureNotDuplicate(examinationId, subjectId, questionText, id);

    const replacementOptions = dto.options;
    const fields: Prisma.QuestionUpdateInput = {};
    if (dto.explanation !== undefined) fields.explanation = dto.explanation;
    if (dto.year !== undefined) fields.year = dto.year;
    if (dto.difficulty !== undefined) fields.difficulty = dto.difficulty;
    if (dto.source !== undefined) fields.source = dto.source;
    const data: Prisma.QuestionUpdateInput = {
      ...fields,
      questionText,
      examination: { connect: { id: examinationId } },
      subject: { connect: { id: subjectId } },
      topic: topicId ? { connect: { id: topicId } } : { disconnect: true },
    };

    const question = replacementOptions
      ? await this.db.$transaction(async (transaction) => {
          await transaction.question.update({ where: { id }, data });
          await transaction.questionOption.deleteMany({ where: { questionId: id } });
          await transaction.questionOption.createMany({
            data: options.map((option) => ({ questionId: id, ...option })),
          });
          return transaction.question.findUniqueOrThrow({ where: { id }, include: QUESTION_INCLUDE });
        })
      : await this.db.question.update({ where: { id }, data, include: QUESTION_INCLUDE });

    await this.audit.record(adminId, 'QUESTION_UPDATE', 'Question', id, {
      fields: Object.keys(dto),
      optionsReplaced: Boolean(replacementOptions),
    });
    return question;
  }

  async publish(id: string, adminId: string) {
    const existing = await this.requireQuestion(id);
    if (existing.status === QuestionStatus.ARCHIVED) {
      throw new ConflictException({
        message: 'An archived question cannot be published directly.',
        code: 'QUESTION_STATUS_TRANSITION_INVALID',
      });
    }
    const options = existing.options.map((option) => ({
      label: option.label,
      optionText: option.optionText,
      isCorrect: option.isCorrect,
      position: option.position,
    }));
    this.validateOptions(options);
    await this.validateCatalogue(existing.examinationId, existing.subjectId, existing.topicId);
    if (existing.status === QuestionStatus.PUBLISHED) return existing;
    const question = await this.db.question.update({
      where: { id },
      data: { status: QuestionStatus.PUBLISHED },
      include: QUESTION_INCLUDE,
    });
    await this.audit.record(adminId, 'QUESTION_PUBLISH', 'Question', id);
    return question;
  }

  async archive(id: string, adminId: string) {
    const existing = await this.requireQuestion(id);
    if (existing.status === QuestionStatus.ARCHIVED) return existing;
    const question = await this.db.question.update({
      where: { id },
      data: { status: QuestionStatus.ARCHIVED },
      include: QUESTION_INCLUDE,
    });
    await this.audit.record(adminId, 'QUESTION_ARCHIVE', 'Question', id);
    return question;
  }
}
