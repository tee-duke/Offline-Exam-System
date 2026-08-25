import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException, Optional } from '@nestjs/common';
import { AttemptStatus, Prisma, QuestionStatus } from '@prisma/client';
import { randomBytes } from 'crypto';
import { PrismaService } from '../../database/prisma.service';
import type { Principal } from '../auth/auth.types';
import { studentSafeSnapshotOptions } from '../questions/question.utils';
import { CreateAttemptDto } from './attempt.dto';
import { RESULT_SELECT } from '../results/result.select';
import { DEFAULT_SETTINGS, SettingsService } from '../system/settings.service';
import { isSupportedExaminationCode } from '../catalogue/catalogue.utils';
import { QuestionNormalizerService } from '../question-providers/question-normalizer.service';
import { QuestionSourceService } from '../question-providers/question-source.service';

type SnapshotOption = {
  id: string;
  label: string;
  optionText: string;
  isCorrect: boolean;
  position: number;
};

const ATTEMPT_INCLUDE = {
  examination: { select: { id: true, code: true, name: true } },
  subject: { select: { id: true, code: true, name: true } },
  result: {
    select: {
      id: true,
      correctAnswers: true,
      incorrectAnswers: true,
      unansweredQuestions: true,
      score: true,
      percentage: true,
      createdAt: true,
    },
  },
  questions: {
    orderBy: { position: 'asc' as const },
    include: { answer: true },
  },
} satisfies Prisma.AttemptInclude;

type AttemptWithQuestions = Prisma.AttemptGetPayload<{ include: typeof ATTEMPT_INCLUDE }>;
type FinalizationAttempt = Prisma.AttemptGetPayload<{
  include: {
    questions: { include: { answer: true } };
    result: { select: { id: true } };
  };
}>;

@Injectable()
export class AttemptsService {
  constructor(
    private readonly db: PrismaService,
    @Optional() private readonly settings?: SettingsService,
    @Optional() private readonly normalizer?: QuestionNormalizerService,
    @Optional() private readonly questionSources?: QuestionSourceService,
  ) {}

  private notFound(): never {
    throw new NotFoundException({ message: 'Attempt not found.', code: 'ATTEMPT_NOT_FOUND' });
  }

  private assertOwner(studentId: string, principal: Principal) {
    if (studentId !== principal.sub) {
      throw new ForbiddenException({ message: 'You do not own this attempt.', code: 'FORBIDDEN' });
    }
  }

  private safe(attempt: AttemptWithQuestions, availableQuestionCount?: number, serverTime = new Date()) {
    const configuredDurationSeconds = attempt.expiresAt
      ? Math.max(0, Math.floor((attempt.expiresAt.getTime() - attempt.startedAt.getTime()) / 1_000))
      : attempt.durationSeconds;
    return {
      id: attempt.id,
      attemptId: attempt.id,
      examinationId: attempt.examinationId,
      subjectId: attempt.subjectId,
      examination: attempt.examination,
      subject: attempt.subject,
      status: attempt.status,
      totalQuestions: attempt.totalQuestions,
      questionCount: attempt.totalQuestions,
      startedAt: attempt.startedAt,
      expiresAt: attempt.expiresAt,
      submittedAt: attempt.submittedAt,
      durationSeconds: configuredDurationSeconds,
      serverTime,
      result: attempt.result,
      ...(availableQuestionCount === undefined ? {} : { availableQuestionCount }),
      questions: attempt.questions.map((question) => ({
        id: question.id,
        questionId: question.id,
        position: question.position,
        section: question.section,
        questionText: question.questionText,
        options: studentSafeSnapshotOptions(question.optionsSnapshot),
        answer: question.answer
          ? {
              selectedOptionId: question.answer.selectedOptionId,
              answeredAt: question.answer.answeredAt,
            }
          : null,
      })),
    };
  }

  private expired(attempt: { expiresAt: Date | null }, now: Date) {
    return attempt.expiresAt !== null && now.getTime() >= attempt.expiresAt.getTime();
  }

  private async finalizationAttempt(transaction: Prisma.TransactionClient, id: string) {
    return transaction.attempt.findUnique({
      where: { id },
      include: {
        questions: { orderBy: { position: 'asc' }, include: { answer: true } },
        result: { select: { id: true } },
      },
    });
  }

  private async finalizeInTransaction(
    transaction: Prisma.TransactionClient,
    attempt: FinalizationAttempt,
    now: Date,
    requestedStatus: typeof AttemptStatus.SUBMITTED | typeof AttemptStatus.AUTO_SUBMITTED,
  ) {
    if (attempt.result) {
      return transaction.result.findUniqueOrThrow({ where: { attemptId: attempt.id }, select: RESULT_SELECT });
    }
    if (attempt.status !== AttemptStatus.IN_PROGRESS) {
      throw new ConflictException({
        message: 'Attempt is no longer in progress.',
        code: 'ATTEMPT_NOT_IN_PROGRESS',
      });
    }

    const status = this.expired(attempt, now) ? AttemptStatus.AUTO_SUBMITTED : requestedStatus;
    const claimed = await transaction.attempt.updateMany({
      where: {
        id: attempt.id,
        status: AttemptStatus.IN_PROGRESS,
        ...(status === AttemptStatus.AUTO_SUBMITTED
          ? { expiresAt: { lte: now } }
          : { OR: [{ expiresAt: null }, { expiresAt: { gt: now } }] }),
      },
      data: { status, submittedAt: now },
    });
    if (claimed.count === 0) {
      const existing = await transaction.result.findUnique({ where: { attemptId: attempt.id }, select: RESULT_SELECT });
      if (existing) return existing;
      throw new ConflictException({
        message: 'Attempt finalization is already in progress.',
        code: 'ATTEMPT_FINALIZATION_CONFLICT',
      });
    }
    if (attempt.totalQuestions < 1 || attempt.questions.length !== attempt.totalQuestions) {
      throw new ConflictException({
        message: 'The attempt snapshot is incomplete.',
        code: 'ATTEMPT_SNAPSHOT_INVALID',
      });
    }

    let correctAnswers = 0;
    let answeredQuestions = 0;
    for (const question of attempt.questions) {
      const options = question.optionsSnapshot as unknown as SnapshotOption[];
      if (!Array.isArray(options) || options.filter((option) => option.isCorrect).length !== 1) {
        throw new ConflictException({
          message: 'The attempt snapshot is invalid.',
          code: 'ATTEMPT_SNAPSHOT_INVALID',
        });
      }
      if (!question.answer) continue;
      answeredQuestions += 1;
      const isCorrect = options.some(
        (option) => option.id === question.answer!.selectedOptionId && option.isCorrect,
      );
      if (isCorrect) correctAnswers += 1;
      await transaction.studentAnswer.update({
        where: { id: question.answer.id },
        data: { isCorrect },
      });
    }

    const unansweredQuestions = attempt.totalQuestions - answeredQuestions;
    const incorrectAnswers = answeredQuestions - correctAnswers;
    return transaction.result.create({
      data: {
        attemptId: attempt.id,
        correctAnswers,
        incorrectAnswers,
        unansweredQuestions,
        score: correctAnswers,
        percentage: (correctAnswers / attempt.totalQuestions) * 100,
      },
      select: RESULT_SELECT,
    });
  }

  private async finalizeById(
    transaction: Prisma.TransactionClient,
    id: string,
    now: Date,
    requestedStatus: typeof AttemptStatus.SUBMITTED | typeof AttemptStatus.AUTO_SUBMITTED,
    principal?: Principal,
  ) {
    const attempt = await this.finalizationAttempt(transaction, id);
    if (!attempt) return this.notFound();
    if (principal) this.assertOwner(attempt.studentId, principal);
    return this.finalizeInTransaction(transaction, attempt, now, requestedStatus);
  }

  async create(studentId: string, dto: CreateAttemptDto) {
    const questionCount = dto.questionCount;
    if (!Number.isInteger(questionCount) || questionCount < 1 || questionCount > 100) {
      throw new BadRequestException({
        message: 'Question count must be an integer between 1 and 100.',
        code: 'INVALID_QUESTION_COUNT',
      });
    }

    const prepared = await this.db.$transaction(async (transaction) => {
      const student = await transaction.student.findUnique({
        where: { id: studentId },
        select: { id: true, isActive: true },
      });
      if (!student?.isActive) {
        throw new ForbiddenException({ message: 'Student account is inactive.', code: 'ACCOUNT_INACTIVE' });
      }

      const examination = await transaction.examination.findUnique({
        where: { id: dto.examinationId },
        select: { id: true, code: true, name: true, isActive: true },
      });
      if (!examination) {
        throw new BadRequestException({ message: 'Examination was not found.', code: 'EXAMINATION_NOT_FOUND' });
      }
      if (!isSupportedExaminationCode(examination.code)) {
        throw new BadRequestException({
          message: 'Only WAEC, NECO, and JAMB examinations are supported.',
          code: 'UNSUPPORTED_EXAMINATION',
        });
      }
      const examinationCode = examination.code as 'WAEC' | 'NECO' | 'JAMB';
      if (!examination.isActive) {
        throw new BadRequestException({ message: 'Examination is inactive.', code: 'EXAMINATION_INACTIVE' });
      }

      const subject = await transaction.subject.findUnique({
        where: { id: dto.subjectId },
        select: { id: true, code: true, name: true, isActive: true },
      });
      if (!subject) {
        throw new BadRequestException({ message: 'Subject was not found.', code: 'SUBJECT_NOT_FOUND' });
      }
      if (!subject.isActive) {
        throw new BadRequestException({ message: 'Subject is inactive.', code: 'SUBJECT_INACTIVE' });
      }

      const activeMapping = await transaction.examinationSubject.findUnique({
        where: {
          examinationId_subjectId: {
            examinationId: dto.examinationId,
            subjectId: dto.subjectId,
          },
        },
        select: {
          isActive: true,
          minimumQuestionCount: true,
          maximumQuestionCount: true,
          secondsPerQuestion: true,
        },
      });
      if (!activeMapping?.isActive) {
        throw new BadRequestException({
          message: 'The examination-subject mapping is unavailable.',
          code: 'INVALID_SUBJECT_MAPPING',
        });
      }
      const maximumQuestionCount = Math.min(activeMapping.maximumQuestionCount, 100);
      if (
        questionCount < activeMapping.minimumQuestionCount ||
        questionCount > maximumQuestionCount
      ) {
        throw new BadRequestException({
          message: `Question count must be between ${activeMapping.minimumQuestionCount} and ${maximumQuestionCount}.`,
          code: 'INVALID_QUESTION_COUNT',
        });
      }

      const concurrentlyCreated = await transaction.attempt.findFirst({
        where: {
          studentId,
          examinationId: dto.examinationId,
          subjectId: dto.subjectId,
          status: AttemptStatus.IN_PROGRESS,
        },
        select: { id: true },
      });
      if (concurrentlyCreated) {
        throw new ConflictException({
          message: 'An active attempt already exists for this examination and subject.',
          code: 'ACTIVE_ATTEMPT_EXISTS',
          errors: { attemptId: concurrentlyCreated.id },
        });
      }

      const availableQuestionCount = await transaction.question.count({
        where: { examinationId: dto.examinationId, subjectId: dto.subjectId, status: 'PUBLISHED' },
      });
      const candidateLimit = Math.min(availableQuestionCount, Math.max(100, questionCount * 3));
      const selectedIds = await transaction.$queryRaw<Array<{ id: string }>>(Prisma.sql`
        SELECT "id"
        FROM "Question"
        WHERE "examinationId" = ${dto.examinationId}
          AND "subjectId" = ${dto.subjectId}
          AND "status" = ${QuestionStatus.PUBLISHED}
        ORDER BY RANDOM()
        LIMIT ${candidateLimit}
      `);
      const selectedQuestions = await transaction.question.findMany({
        where: { id: { in: selectedIds.map(({ id }) => id) } },
        select: {
          id: true,
          questionText: true,
          explanation: true,
          year: true,
          options: {
            orderBy: { position: 'asc' },
            select: { id: true, label: true, optionText: true, isCorrect: true, position: true },
          },
        },
      });
      const questionById = new Map(selectedQuestions.map((question) => [question.id, question]));
      const localCandidates = selectedIds
        .map(({ id }) => questionById.get(id))
        .filter((question) => question !== undefined)
        .flatMap((question) => {
          const normalized = (this.normalizer ?? new QuestionNormalizerService()).local(
            question,
            examinationCode,
            subject.code,
          );
          return normalized ? [normalized] : [];
        });
      return { examination, subject, activeMapping, availableQuestionCount, localCandidates };
    }, { maxWait: 5_000, timeout: 10_000 });

    const selection = this.questionSources
      ? await this.questionSources.select(
      {
        examinationCode: prepared.examination.code as 'WAEC' | 'NECO' | 'JAMB',
        subjectCode: prepared.subject.code,
        questionCount,
      },
      prepared.localCandidates,
      prepared.availableQuestionCount,
      )
      : {
          questions: prepared.localCandidates.slice(0, questionCount),
          sourceMode: 'LOCAL_ONLY' as const,
          localAvailable: prepared.availableQuestionCount,
          externalEnabled: false,
          externalSupported: false,
          externalAttempted: false,
        };
    if (selection.questions.length !== questionCount) {
      throw new BadRequestException({
        message: 'The requested number of unique questions is not currently available.',
        code: 'INSUFFICIENT_QUESTIONS',
        errors: {
          localAvailable: selection.localAvailable,
          externalEnabled: selection.externalEnabled,
          externalSupported: selection.externalEnabled && selection.externalSupported,
          sourceMode: selection.sourceMode,
          availableQuestionCount: selection.questions.length,
        },
      });
    }

    const created = await this.db.$transaction(async (transaction) => {
      const [student, examination, subject, activeMapping, conflictingAttempt] = await Promise.all([
        transaction.student.findUnique({ where: { id: studentId }, select: { isActive: true } }),
        transaction.examination.findUnique({ where: { id: dto.examinationId }, select: { isActive: true } }),
        transaction.subject.findUnique({ where: { id: dto.subjectId }, select: { isActive: true } }),
        transaction.examinationSubject.findUnique({
          where: { examinationId_subjectId: { examinationId: dto.examinationId, subjectId: dto.subjectId } },
          select: { isActive: true, minimumQuestionCount: true, maximumQuestionCount: true, secondsPerQuestion: true },
        }),
        transaction.attempt.findFirst({
          where: {
            studentId,
            examinationId: dto.examinationId,
            subjectId: dto.subjectId,
            status: AttemptStatus.IN_PROGRESS,
          },
          select: { id: true },
        }),
      ]);
      if (!student?.isActive) {
        throw new ForbiddenException({ message: 'Student account is inactive.', code: 'ACCOUNT_INACTIVE' });
      }
      if (!examination?.isActive) {
        throw new BadRequestException({ message: 'Examination is inactive.', code: 'EXAMINATION_INACTIVE' });
      }
      if (!subject?.isActive) {
        throw new BadRequestException({ message: 'Subject is inactive.', code: 'SUBJECT_INACTIVE' });
      }
      if (!activeMapping?.isActive) {
        throw new BadRequestException({
          message: 'The examination-subject mapping is unavailable.',
          code: 'INVALID_SUBJECT_MAPPING',
        });
      }
      const maximumQuestionCount = Math.min(activeMapping.maximumQuestionCount, 100);
      if (questionCount < activeMapping.minimumQuestionCount || questionCount > maximumQuestionCount) {
        throw new BadRequestException({
          message: `Question count must be between ${activeMapping.minimumQuestionCount} and ${maximumQuestionCount}.`,
          code: 'INVALID_QUESTION_COUNT',
        });
      }
      if (conflictingAttempt) {
        throw new ConflictException({
          message: 'An active attempt already exists for this examination and subject.',
          code: 'ACTIVE_ATTEMPT_EXISTS',
          errors: { attemptId: conflictingAttempt.id },
        });
      }
      const startedAt = new Date();
      const durationSeconds = questionCount * activeMapping.secondsPerQuestion;
      const attempt = await transaction.attempt.create({
        data: {
          studentId,
          examinationId: dto.examinationId,
          subjectId: dto.subjectId,
          totalQuestions: questionCount,
          durationSeconds,
          startedAt,
          expiresAt: new Date(startedAt.getTime() + durationSeconds * 1_000),
          questions: {
            create: selection.questions.map((question, index) => ({
              questionId: question.localQuestionId,
              source: question.source,
              externalSourceId: question.source === 'ALOC' ? question.sourceQuestionId : null,
              fingerprint: question.fingerprint,
              examinationCode: question.examinationCode,
              subjectCode: question.subjectCode,
              year: question.year,
              section: question.section,
              position: index + 1,
              questionText: question.questionText,
              explanation: question.explanation ?? null,
              optionsSnapshot: question.options.map((option, optionIndex) => ({
                id: option.sourceOptionId ?? `c${randomBytes(12).toString('hex')}`,
                label: option.label,
                optionText: option.text,
                isCorrect: option.label === question.correctOption,
                position: optionIndex + 1,
              })),
            })),
          },
        },
        include: ATTEMPT_INCLUDE,
      });
      return attempt;
    }, { maxWait: 5_000, timeout: 10_000 });
    return this.safe(created, selection.localAvailable);
  }

  async get(id: string, principal: Principal) {
    const recovered = await this.db.$transaction(async (transaction) => {
      let attempt = await transaction.attempt.findUnique({ where: { id }, include: ATTEMPT_INCLUDE });
      if (!attempt) return this.notFound();
      this.assertOwner(attempt.studentId, principal);
      const checkedAt = new Date();
      if (attempt.status === AttemptStatus.IN_PROGRESS && this.expired(attempt, checkedAt)) {
        await this.finalizeById(transaction, id, checkedAt, AttemptStatus.AUTO_SUBMITTED, principal);
        attempt = await transaction.attempt.findUniqueOrThrow({ where: { id }, include: ATTEMPT_INCLUDE });
      }
      return { attempt, serverTime: new Date() };
    }, { maxWait: 5_000, timeout: 10_000 });
    return this.safe(recovered.attempt, undefined, recovered.serverTime);
  }

  async save(attemptId: string, questionId: string, optionId: string, principal: Principal) {
    const outcome = await this.db.$transaction(async (transaction) => {
      const attempt = await transaction.attempt.findUnique({
        where: { id: attemptId },
        select: { id: true, studentId: true, status: true, expiresAt: true },
      });
      if (!attempt) return this.notFound();
      this.assertOwner(attempt.studentId, principal);
      const checkedAt = new Date();
      if (attempt.status === AttemptStatus.AUTO_SUBMITTED) {
        const result = await transaction.result.findUnique({ where: { attemptId }, select: RESULT_SELECT });
        return { kind: 'expired' as const, result };
      }
      if (attempt.status !== AttemptStatus.IN_PROGRESS) {
        throw new ConflictException({
          message: 'Attempt is no longer in progress.',
          code: 'ATTEMPT_NOT_IN_PROGRESS',
        });
      }
      if (this.expired(attempt, checkedAt)) {
        const result = await this.finalizeById(
          transaction,
          attemptId,
          checkedAt,
          AttemptStatus.AUTO_SUBMITTED,
          principal,
        );
        return { kind: 'expired' as const, result };
      }

      const writable = await transaction.attempt.updateMany({
        where: {
          id: attemptId,
          status: AttemptStatus.IN_PROGRESS,
          OR: [{ expiresAt: null }, { expiresAt: { gt: checkedAt } }],
        },
        data: { updatedAt: checkedAt },
      });
      if (writable.count === 0) {
        const latest = await transaction.attempt.findUnique({
          where: { id: attemptId },
          select: { status: true, expiresAt: true },
        });
        if (latest?.status === AttemptStatus.IN_PROGRESS && this.expired(latest, checkedAt)) {
          const result = await this.finalizeById(
            transaction,
            attemptId,
            checkedAt,
            AttemptStatus.AUTO_SUBMITTED,
            principal,
          );
          return { kind: 'expired' as const, result };
        }
        if (latest?.status === AttemptStatus.AUTO_SUBMITTED) {
          const result = await transaction.result.findUnique({ where: { attemptId }, select: RESULT_SELECT });
          return { kind: 'expired' as const, result };
        }
        throw new ConflictException({
          message: 'Attempt is no longer in progress.',
          code: 'ATTEMPT_NOT_IN_PROGRESS',
        });
      }

      const assignedQuestion = await transaction.attemptQuestion.findFirst({
        where: { id: questionId, attemptId },
        select: { id: true, optionsSnapshot: true },
      });
      if (!assignedQuestion) {
        throw new BadRequestException({
          message: 'Question is not assigned to this attempt.',
          code: 'QUESTION_NOT_IN_ATTEMPT',
        });
      }
      const options = assignedQuestion.optionsSnapshot as unknown as SnapshotOption[];
      if (!Array.isArray(options) || !options.some((option) => option.id === optionId)) {
        throw new BadRequestException({
          message: 'Option is not part of the assigned question.',
          code: 'OPTION_NOT_IN_QUESTION',
        });
      }

      const answeredAt = checkedAt;
      const answer = await transaction.studentAnswer.upsert({
        where: { attemptQuestionId: assignedQuestion.id },
        create: {
          attemptQuestionId: assignedQuestion.id,
          selectedOptionId: optionId,
          answeredAt,
        },
        update: { selectedOptionId: optionId, answeredAt, isCorrect: null },
        select: { selectedOptionId: true, answeredAt: true },
      });
      return { kind: 'saved' as const, answer };
    }, { maxWait: 5_000, timeout: 10_000 });
    if (outcome.kind === 'expired') {
      throw new ConflictException({
        message: 'The attempt has expired and was automatically submitted.',
        code: 'ATTEMPT_EXPIRED',
        errors: {
          status: AttemptStatus.AUTO_SUBMITTED,
          resultId: outcome.result?.id ?? null,
          resultPath: outcome.result ? `/api/v1/results/${outcome.result.id}` : '/api/v1/results',
        },
      });
    }
    return outcome.answer;
  }

  async submit(id: string, principal: Principal) {
    try {
      return await this.db.$transaction(
        (transaction) => this.finalizeById(transaction, id, new Date(), AttemptStatus.SUBMITTED, principal),
        { maxWait: 5_000, timeout: 10_000 },
      );
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        const existing = await this.db.result.findUnique({ where: { attemptId: id }, select: RESULT_SELECT });
        if (existing) {
          this.assertOwner(existing.attempt.student.id, principal);
          return existing;
        }
      }
      throw error;
    }
  }

  async finalizeExpiredForResults(
    principal: Principal,
    filters: { examinationId?: string; subjectId?: string } = {},
  ) {
    const now = new Date();
    const expiredAttempts = await this.db.attempt.findMany({
      where: {
        status: AttemptStatus.IN_PROGRESS,
        expiresAt: { lte: now },
        studentId: principal.role === 'STUDENT' ? principal.sub : undefined,
        examinationId: filters.examinationId,
        subjectId: filters.subjectId,
      },
      select: { id: true },
    });
    for (const { id } of expiredAttempts) {
      try {
        await this.db.$transaction(
          (transaction) => this.finalizeById(transaction, id, now, AttemptStatus.AUTO_SUBMITTED),
          { maxWait: 5_000, timeout: 10_000 },
        );
      } catch (error) {
        if (!(error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002')) throw error;
      }
    }
  }

  async corrections(id: string, principal: Principal) {
    const attempt = await this.db.attempt.findUnique({
      where: { id },
      include: { questions: { orderBy: { position: 'asc' }, include: { answer: true } } },
    });
    if (!attempt) return this.notFound();
    this.assertOwner(attempt.studentId, principal);
    if (attempt.status !== AttemptStatus.SUBMITTED && attempt.status !== AttemptStatus.AUTO_SUBMITTED) {
      throw new ForbiddenException({
        message: 'Corrections are unavailable before submission.',
        code: 'CORRECTIONS_NOT_AVAILABLE',
      });
    }
    let correctionsVisible: boolean;
    if (this.settings) correctionsVisible = await this.settings.getValue('showCorrectionsAfterSubmission');
    else {
      const visibility = await this.db.systemSetting.findUnique({
        where: { key: 'showCorrectionsAfterSubmission' },
        select: { value: true },
      });
      correctionsVisible = visibility ? visibility.value === 'true' : DEFAULT_SETTINGS.showCorrectionsAfterSubmission;
    }
    if (!correctionsVisible) {
      throw new ForbiddenException({
        message: 'Corrections are disabled by the administrator.',
        code: 'CORRECTIONS_DISABLED',
      });
    }
    return attempt.questions.map((question) => {
      const options = [...(question.optionsSnapshot as unknown as SnapshotOption[])].sort(
        (left, right) => left.position - right.position,
      );
      const selected = options.find((option) => option.id === question.answer?.selectedOptionId);
      const correct = options.find((option) => option.isCorrect);
      return {
        question: question.questionText,
        questionText: question.questionText,
        options,
        selectedOptionId: question.answer?.selectedOptionId ?? null,
        selectedAnswer: selected?.optionText ?? null,
        correctOptionId: correct?.id ?? null,
        correctAnswer: correct?.optionText ?? null,
        isCorrect: Boolean(selected && correct && selected.id === correct.id),
        explanation: question.explanation,
      };
    });
  }
}
