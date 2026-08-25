import { AttemptStatus, QuestionStatus } from '@prisma/client';
import { ROLES_KEY } from '../src/common/decorators/roles.decorator';
import { AttemptsController } from '../src/modules/attempts/attempt.controller';
import { AttemptsService } from '../src/modules/attempts/attempt.service';
import { selectRandomUnique } from '../src/modules/attempts/question-selection';

const STUDENT_ID = 'cstudent000000000000000001';
const OTHER_STUDENT_ID = 'cstudent000000000000000002';
const EXAM_ID = 'cexamination00000000000001';
const SUBJECT_ID = 'csubject00000000000000001';
const ATTEMPT_ID = 'cattempt000000000000000001';
const QUESTION_1 = 'cquestion0000000000000001';
const QUESTION_2 = 'cquestion0000000000000002';
const OPTION_A = 'coption000000000000000001';

type SourceOption = {
  id: string;
  label: string;
  optionText: string;
  isCorrect: boolean;
  position: number;
};

type SourceQuestion = {
  id: string;
  questionText: string;
  explanation: string | null;
  status: QuestionStatus;
  options: SourceOption[];
};

type AnswerRecord = {
  id: string;
  attemptQuestionId: string;
  selectedOptionId: string;
  isCorrect: boolean | null;
  answeredAt: Date;
  updatedAt: Date;
};

type AttemptQuestionRecord = {
  id: string;
  attemptId: string;
  questionId: string;
  position: number;
  questionText: string;
  explanation: string | null;
  optionsSnapshot: SourceOption[];
  createdAt: Date;
  answer: AnswerRecord | null;
};

type AttemptRecord = {
  id: string;
  studentId: string;
  examinationId: string;
  subjectId: string;
  status: AttemptStatus;
  totalQuestions: number;
  startedAt: Date;
  submittedAt: Date | null;
  durationSeconds: number | null;
  createdAt: Date;
  updatedAt: Date;
  questions: AttemptQuestionRecord[];
};

function sourceQuestion(id: string, text: string): SourceQuestion {
  return {
    id,
    questionText: text,
    explanation: `Explanation for ${text}`,
    status: QuestionStatus.PUBLISHED,
    options: [
      { id: `${id.slice(0, -1)}a`, label: 'A', optionText: 'First', isCorrect: true, position: 1 },
      { id: `${id.slice(0, -1)}b`, label: 'B', optionText: 'Second', isCorrect: false, position: 2 },
    ],
  };
}

function databaseMock() {
  const state = {
    students: new Set([STUDENT_ID, OTHER_STUDENT_ID]),
    examinationActive: true,
    subjectActive: true,
    mappingActive: true,
    questions: [
      sourceQuestion(QUESTION_1, 'Question one?'),
      sourceQuestion(QUESTION_2, 'Question two?'),
      sourceQuestion('cquestion0000000000000003', 'Question three?'),
    ],
    attempts: [] as AttemptRecord[],
    answers: new Map<string, AnswerRecord>(),
  };

  const hydrated = (attempt: AttemptRecord | undefined) => {
    if (!attempt) return null;
    return {
      ...attempt,
      questions: [...attempt.questions]
        .sort((left, right) => left.position - right.position)
        .map((question) => ({ ...question, answer: state.answers.get(question.id) ?? null })),
    };
  };

  const matchesActive = (where: Record<string, unknown>) =>
    state.attempts.find(
      (attempt) =>
        attempt.studentId === where.studentId &&
        attempt.examinationId === where.examinationId &&
        attempt.subjectId === where.subjectId &&
        attempt.status === where.status,
    );

  const attemptApi = {
    findFirst: jest.fn(async ({ where }: { where: Record<string, unknown> }) => hydrated(matchesActive(where))),
    findUnique: jest.fn(async ({ where }: { where: { id: string } }) =>
      hydrated(state.attempts.find((attempt) => attempt.id === where.id)),
    ),
    create: jest.fn(
      async ({ data }: {
        data: {
          studentId: string;
          examinationId: string;
          subjectId: string;
          totalQuestions: number;
          questions: {
            create: Array<{
              questionId: string;
              position: number;
              questionText: string;
              explanation: string | null;
              optionsSnapshot: SourceOption[];
            }>;
          };
        };
      }) => {
        const now = new Date('2026-07-13T12:00:00.000Z');
        const attempt: AttemptRecord = {
          id: ATTEMPT_ID,
          studentId: data.studentId,
          examinationId: data.examinationId,
          subjectId: data.subjectId,
          status: AttemptStatus.IN_PROGRESS,
          totalQuestions: data.totalQuestions,
          startedAt: now,
          submittedAt: null,
          durationSeconds: null,
          createdAt: now,
          updatedAt: now,
          questions: data.questions.create.map((question, index) => ({
            id: `cattemptquestion00000000000${index + 1}`,
            attemptId: ATTEMPT_ID,
            ...question,
            createdAt: now,
            answer: null,
          })),
        };
        state.attempts.push(attempt);
        return hydrated(attempt)!;
      },
    ),
    update: jest.fn(),
  };

  const transaction = {
    attempt: attemptApi,
    examinationSubject: {
      findFirst: jest.fn(async () => (state.mappingActive ? { examinationId: EXAM_ID } : null)),
    },
    question: {
      findMany: jest.fn(async () => state.questions),
    },
    attemptQuestion: {
      findUnique: jest.fn(async ({ where }: { where: { attemptId_questionId: { attemptId: string; questionId: string } } }) => {
        const key = where.attemptId_questionId;
        const question = state.attempts
          .find((attempt) => attempt.id === key.attemptId)
          ?.questions.find((candidate) => candidate.questionId === key.questionId);
        return question ? { id: question.id, optionsSnapshot: question.optionsSnapshot } : null;
      }),
    },
    studentAnswer: {
      upsert: jest.fn(async ({ where, create, update }: {
        where: { attemptQuestionId: string };
        create: { attemptQuestionId: string; selectedOptionId: string; answeredAt: Date };
        update: { selectedOptionId: string; answeredAt: Date; isCorrect: null };
      }) => {
        const existing = state.answers.get(where.attemptQuestionId);
        const record: AnswerRecord = existing
          ? { ...existing, ...update, updatedAt: update.answeredAt }
          : {
              id: 'canswer0000000000000000001',
              ...create,
              isCorrect: null,
              updatedAt: create.answeredAt,
            };
        state.answers.set(where.attemptQuestionId, record);
        return { selectedOptionId: record.selectedOptionId, answeredAt: record.answeredAt };
      }),
      update: jest.fn(),
    },
    result: { create: jest.fn() },
  };

  return {
    state,
    transaction,
    student: {
      findFirst: jest.fn(async ({ where }: { where: { id: string; isActive: boolean } }) =>
        where.isActive && state.students.has(where.id) ? { id: where.id } : null,
      ),
    },
    examination: {
      findFirst: jest.fn(async () => (state.examinationActive ? { id: EXAM_ID } : null)),
    },
    subject: {
      findFirst: jest.fn(async () => (state.subjectActive ? { id: SUBJECT_ID } : null)),
    },
    examinationSubject: {
      findFirst: jest.fn(async () => (state.mappingActive ? { examinationId: EXAM_ID } : null)),
    },
    question: {
      findMany: jest.fn(async () => state.questions),
    },
    attempt: attemptApi,
    $transaction: jest.fn(async (callback: (client: typeof transaction) => Promise<unknown>) => callback(transaction)),
  };
}

describe('quiz attempt lifecycle', () => {
  let db: ReturnType<typeof databaseMock>;
  let service: AttemptsService;

  beforeEach(() => {
    db = databaseMock();
    service = new AttemptsService(db as never);
  });

  it('selects random questions without duplicate IDs', () => {
    const selected = selectRandomUnique(
      [{ id: 'one' }, { id: 'two' }, { id: 'one' }, { id: 'three' }],
      3,
      () => 0,
    );
    expect(selected).toHaveLength(3);
    expect(new Set(selected.map((question) => question.id)).size).toBe(3);
  });

  it('creates transactionally from authenticated identity with stable snapshots and safe serialization', async () => {
    const result = await service.create(STUDENT_ID, {
      examinationId: EXAM_ID,
      subjectId: SUBJECT_ID,
      questionCount: 2,
    });
    expect(db.$transaction).toHaveBeenCalledWith(
      expect.any(Function),
      { maxWait: 5_000, timeout: 10_000 },
    );
    expect(db.transaction.attempt.create).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ studentId: STUDENT_ID, totalQuestions: 2 }) }),
    );
    const createdQuestions = db.state.attempts[0].questions;
    expect(createdQuestions.map((question) => question.position)).toEqual([1, 2]);
    expect(new Set(createdQuestions.map((question) => question.questionId)).size).toBe(2);
    expect(createdQuestions[0].optionsSnapshot[0]).toEqual(
      expect.objectContaining({ id: expect.any(String), label: 'A', optionText: 'First', isCorrect: true, position: 1 }),
    );
    expect(JSON.stringify(result)).not.toContain('isCorrect');
    expect(JSON.stringify(result)).not.toContain('optionsSnapshot');
    expect(JSON.stringify(result)).not.toContain('explanation');
    expect(result.questions.map((question) => question.position)).toEqual([1, 2]);
  });

  it('returns the existing same-subject active attempt for duplicate creation retries', async () => {
    const first = await service.create(STUDENT_ID, { examinationId: EXAM_ID, subjectId: SUBJECT_ID, questionCount: 2 });
    const second = await service.create(STUDENT_ID, { examinationId: EXAM_ID, subjectId: SUBJECT_ID, questionCount: 2 });
    expect(second.id).toBe(first.id);
    expect(db.state.attempts).toHaveLength(1);
    expect(db.transaction.attempt.create).toHaveBeenCalledTimes(1);
  });

  it('rejects inactive students, invalid catalogue records, and inactive mappings', async () => {
    db.state.students.delete(STUDENT_ID);
    await expect(service.create(STUDENT_ID, { examinationId: EXAM_ID, subjectId: SUBJECT_ID, questionCount: 1 }))
      .rejects.toMatchObject({ response: expect.objectContaining({ code: 'FORBIDDEN' }) });

    db.state.students.add(STUDENT_ID);
    db.state.examinationActive = false;
    await expect(service.create(STUDENT_ID, { examinationId: EXAM_ID, subjectId: SUBJECT_ID, questionCount: 1 }))
      .rejects.toMatchObject({ response: expect.objectContaining({ code: 'EXAMINATION_NOT_FOUND' }) });

    db.state.examinationActive = true;
    db.state.subjectActive = false;
    await expect(service.create(STUDENT_ID, { examinationId: EXAM_ID, subjectId: SUBJECT_ID, questionCount: 1 }))
      .rejects.toMatchObject({ response: expect.objectContaining({ code: 'SUBJECT_NOT_FOUND' }) });

    db.state.subjectActive = true;
    db.state.mappingActive = false;
    await expect(service.create(STUDENT_ID, { examinationId: EXAM_ID, subjectId: SUBJECT_ID, questionCount: 1 }))
      .rejects.toMatchObject({ response: expect.objectContaining({ code: 'EXAMINATION_SUBJECT_NOT_AVAILABLE' }) });
  });

  it('returns INSUFFICIENT_QUESTIONS when the complete published pool is too small', async () => {
    db.state.questions = [sourceQuestion(QUESTION_1, 'Only question?')];
    await expect(
      service.create(STUDENT_ID, { examinationId: EXAM_ID, subjectId: SUBJECT_ID, questionCount: 2 }),
    ).rejects.toMatchObject({ response: expect.objectContaining({ code: 'INSUFFICIENT_QUESTIONS' }) });
  });

  it('retrieves an owned attempt in stable order and restores saved option IDs', async () => {
    await service.create(STUDENT_ID, { examinationId: EXAM_ID, subjectId: SUBJECT_ID, questionCount: 2 });
    const assigned = db.state.attempts[0].questions[0];
    await service.save(ATTEMPT_ID, assigned.questionId, assigned.optionsSnapshot[1].id, {
      sub: STUDENT_ID,
      role: 'STUDENT',
    });
    db.state.attempts[0].questions.reverse();
    const recovered = await service.get(ATTEMPT_ID, { sub: STUDENT_ID, role: 'STUDENT' });
    expect(recovered.questions.map((question) => question.position)).toEqual([1, 2]);
    expect(recovered.questions.find((question) => question.questionId === assigned.questionId)?.answer)
      .toMatchObject({ selectedOptionId: assigned.optionsSnapshot[1].id, answeredAt: expect.any(Date) });
    expect(JSON.stringify(recovered)).not.toContain('isCorrect');
  });

  it('returns stable not-found and ownership errors', async () => {
    await expect(service.get(ATTEMPT_ID, { sub: STUDENT_ID, role: 'STUDENT' })).rejects.toMatchObject({
      response: expect.objectContaining({ code: 'ATTEMPT_NOT_FOUND' }),
    });
    await expect(
      service.save(ATTEMPT_ID, QUESTION_1, OPTION_A, { sub: STUDENT_ID, role: 'STUDENT' }),
    ).rejects.toMatchObject({ response: expect.objectContaining({ code: 'ATTEMPT_NOT_FOUND' }) });
    await service.create(STUDENT_ID, { examinationId: EXAM_ID, subjectId: SUBJECT_ID, questionCount: 1 });
    await expect(service.get(ATTEMPT_ID, { sub: OTHER_STUDENT_ID, role: 'STUDENT' })).rejects.toMatchObject({
      response: expect.objectContaining({ code: 'FORBIDDEN' }),
    });
    const assigned = db.state.attempts[0].questions[0];
    await expect(
      service.save(ATTEMPT_ID, assigned.questionId, assigned.optionsSnapshot[0].id, {
        sub: OTHER_STUDENT_ID,
        role: 'STUDENT',
      }),
    ).rejects.toMatchObject({ response: expect.objectContaining({ code: 'FORBIDDEN' }) });
  });

  it('upserts, changes, and safely retries one answer per attempt question', async () => {
    await service.create(STUDENT_ID, { examinationId: EXAM_ID, subjectId: SUBJECT_ID, questionCount: 1 });
    const assigned = db.state.attempts[0].questions[0];
    const principal = { sub: STUDENT_ID, role: 'STUDENT' as const };
    const first = await service.save(ATTEMPT_ID, assigned.questionId, assigned.optionsSnapshot[0].id, principal);
    const changed = await service.save(ATTEMPT_ID, assigned.questionId, assigned.optionsSnapshot[1].id, principal);
    const retried = await service.save(ATTEMPT_ID, assigned.questionId, assigned.optionsSnapshot[1].id, principal);
    expect(first.answeredAt).toBeInstanceOf(Date);
    expect(changed.selectedOptionId).toBe(assigned.optionsSnapshot[1].id);
    expect(retried.selectedOptionId).toBe(assigned.optionsSnapshot[1].id);
    expect(db.state.answers.size).toBe(1);
    expect(db.transaction.studentAnswer.upsert).toHaveBeenCalledTimes(3);
  });

  it('rejects invalid questions, invalid options, and mutations after submission', async () => {
    await service.create(STUDENT_ID, { examinationId: EXAM_ID, subjectId: SUBJECT_ID, questionCount: 1 });
    const assigned = db.state.attempts[0].questions[0];
    const principal = { sub: STUDENT_ID, role: 'STUDENT' as const };
    await expect(service.save(ATTEMPT_ID, 'cquestion0000000000000099', assigned.optionsSnapshot[0].id, principal))
      .rejects.toMatchObject({ response: expect.objectContaining({ code: 'QUESTION_NOT_IN_ATTEMPT' }) });
    await expect(service.save(ATTEMPT_ID, assigned.questionId, OPTION_A, principal))
      .rejects.toMatchObject({ response: expect.objectContaining({ code: 'OPTION_NOT_IN_QUESTION' }) });
    db.state.attempts[0].status = AttemptStatus.SUBMITTED;
    await expect(service.save(ATTEMPT_ID, assigned.questionId, assigned.optionsSnapshot[0].id, principal))
      .rejects.toMatchObject({ response: expect.objectContaining({ code: 'ATTEMPT_NOT_IN_PROGRESS' }) });
    const submitted = await service.get(ATTEMPT_ID, principal);
    expect(submitted.status).toBe(AttemptStatus.SUBMITTED);
    expect(JSON.stringify(submitted)).not.toContain('isCorrect');
    expect(JSON.stringify(submitted)).not.toContain('explanation');
  });

  it('handles concurrent answer saves without creating duplicate rows', async () => {
    await service.create(STUDENT_ID, { examinationId: EXAM_ID, subjectId: SUBJECT_ID, questionCount: 1 });
    const assigned = db.state.attempts[0].questions[0];
    const principal = { sub: STUDENT_ID, role: 'STUDENT' as const };
    const results = await Promise.all([
      service.save(ATTEMPT_ID, assigned.questionId, assigned.optionsSnapshot[0].id, principal),
      service.save(ATTEMPT_ID, assigned.questionId, assigned.optionsSnapshot[1].id, principal),
      service.save(ATTEMPT_ID, assigned.questionId, assigned.optionsSnapshot[1].id, principal),
    ]);
    expect(results).toHaveLength(3);
    expect(db.state.answers.size).toBe(1);
    expect([...db.state.answers.values()][0].attemptQuestionId).toBe(assigned.id);
  });

  it('requires the student role on creation, retrieval, and answer saving endpoints', () => {
    for (const method of [
      AttemptsController.prototype.create,
      AttemptsController.prototype.get,
      AttemptsController.prototype.save,
    ]) {
      expect(Reflect.getMetadata(ROLES_KEY, method)).toEqual(['STUDENT']);
    }
  });
});
