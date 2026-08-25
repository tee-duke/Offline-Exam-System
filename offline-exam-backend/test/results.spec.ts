import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { parse } from 'csv-parse/sync';
import { AttemptStatus } from '@prisma/client';
import { ROLES_KEY } from '../src/common/decorators/roles.decorator';
import { AttemptsService } from '../src/modules/attempts/attempt.service';
import { ResultController } from '../src/modules/results/result.controller';
import { ResultExportQueryDto, ResultListQueryDto } from '../src/modules/results/result.dto';
import { ResultService } from '../src/modules/results/result.service';

const STUDENT_ID = 'cstudent000000000000000001';
const OTHER_STUDENT_ID = 'cstudent000000000000000002';
const EXAM_ID = 'cexamination00000000000001';
const SUBJECT_ID = 'csubject00000000000000001';
const ATTEMPT_ID = 'cattempt000000000000000001';
const RESULT_ID = 'cresult0000000000000000001';

type Answer = {
  id: string;
  selectedOptionId: string;
  isCorrect: boolean | null;
  answeredAt: Date;
};

type SnapshotQuestion = {
  id: string;
  questionId: string;
  position: number;
  questionText: string;
  explanation: string;
  optionsSnapshot: Array<{
    id: string;
    label: string;
    optionText: string;
    isCorrect: boolean;
    position: number;
  }>;
  answer: Answer | null;
};

function snapshotQuestion(position: number, outcome: 'correct' | 'incorrect' | 'unanswered'): SnapshotQuestion {
  const correctId = `coption${position}00000000000000001`;
  const wrongId = `coption${position}00000000000000002`;
  return {
    id: `cattemptquestion0000000000${position}`,
    questionId: `cquestion000000000000000${position}`,
    position,
    questionText: `Historical question ${position}?`,
    explanation: `Historical explanation ${position}.`,
    optionsSnapshot: [
      { id: correctId, label: 'A', optionText: `Correct ${position}`, isCorrect: true, position: 1 },
      { id: wrongId, label: 'B', optionText: `Wrong ${position}`, isCorrect: false, position: 2 },
    ],
    answer: outcome === 'unanswered'
      ? null
      : {
          id: `canswer000000000000000000${position}`,
          selectedOptionId: outcome === 'correct' ? correctId : wrongId,
          isCorrect: null,
          answeredAt: new Date('2026-07-13T12:10:00.000Z'),
        },
  };
}

function gradingDatabase(outcomes: Array<'correct' | 'incorrect' | 'unanswered'>) {
  const state = {
    attempt: {
      id: ATTEMPT_ID,
      studentId: STUDENT_ID,
      examinationId: EXAM_ID,
      subjectId: SUBJECT_ID,
      status: AttemptStatus.IN_PROGRESS,
      totalQuestions: outcomes.length,
      startedAt: new Date('2026-07-13T12:00:00.000Z'),
      submittedAt: null as Date | null,
      durationSeconds: null as number | null,
      questions: outcomes.map((outcome, index) => snapshotQuestion(index + 1, outcome)),
    },
    result: null as Record<string, unknown> | null,
    resultCreates: 0,
    correctionsVisible: true,
    failResultCreate: false,
  };

  const safeResult = (attempt: typeof state.attempt, data: Record<string, number | string>) => ({
    id: RESULT_ID,
    attemptId: ATTEMPT_ID,
    ...data,
    createdAt: new Date('2026-07-13T12:30:00.000Z'),
    updatedAt: new Date('2026-07-13T12:30:00.000Z'),
    attempt: {
      id: ATTEMPT_ID,
      status: attempt.status,
      totalQuestions: attempt.totalQuestions,
      startedAt: attempt.startedAt,
      submittedAt: attempt.submittedAt,
      durationSeconds: attempt.durationSeconds,
      student: {
        id: STUDENT_ID,
        registrationNumber: 'STU001',
        firstName: 'Ada',
        lastName: 'Okafor',
        classLevel: 'SS2',
      },
      examination: { id: EXAM_ID, code: 'JAMB', name: 'JAMB' },
      subject: { id: SUBJECT_ID, code: 'MATH', name: 'Mathematics' },
    },
  });

  const topAttempt = {
    findUnique: jest.fn(async () => ({ ...state.attempt, result: state.result ? { id: RESULT_ID } : null })),
  };

  const database = {
    state,
    attempt: topAttempt,
    result: {
      findUnique: jest.fn(async () => state.result),
    },
    systemSetting: {
      findUnique: jest.fn(async () =>
        state.correctionsVisible ? { value: 'true' } : { value: 'false' },
      ),
    },
    $transaction: jest.fn(async (callback: (transaction: Record<string, unknown>) => Promise<unknown>) => {
      const draftAttempt = structuredClone(state.attempt);
      let draftResult = state.result ? structuredClone(state.result) : null;
      const transaction = {
        attempt: {
          findUnique: jest.fn(async () => ({
            ...draftAttempt,
            result: draftResult ? { id: RESULT_ID } : null,
          })),
          update: jest.fn(async ({ data }: { data: Partial<typeof draftAttempt> }) => {
            Object.assign(draftAttempt, data);
            return draftAttempt;
          }),
        },
        studentAnswer: {
          update: jest.fn(async ({ where, data }: { where: { id: string }; data: { isCorrect: boolean } }) => {
            const answer = draftAttempt.questions.map((question) => question.answer).find((item) => item?.id === where.id);
            if (!answer) throw new Error('Answer not found');
            answer.isCorrect = data.isCorrect;
            return answer;
          }),
        },
        result: {
          findUniqueOrThrow: jest.fn(async () => {
            if (!draftResult) throw new Error('Result not found');
            return draftResult;
          }),
          create: jest.fn(async ({ data }: { data: Record<string, number | string> }) => {
            state.resultCreates += 1;
            if (state.failResultCreate) throw new Error('Simulated result write failure');
            draftResult = safeResult(draftAttempt, data);
            return draftResult;
          }),
        },
      };
      try {
        const value = await callback(transaction);
        state.attempt = draftAttempt;
        state.result = draftResult;
        return value;
      } catch (error) {
        throw error;
      }
    }),
  };
  return database;
}

describe('grading and corrections', () => {
  const principal = { sub: STUDENT_ID, role: 'STUDENT' as const };

  it.each([
    [['correct', 'correct'] as const, { correctAnswers: 2, incorrectAnswers: 0, unansweredQuestions: 0, percentage: 100 }],
    [['incorrect', 'incorrect'] as const, { correctAnswers: 0, incorrectAnswers: 2, unansweredQuestions: 0, percentage: 0 }],
    [['correct', 'incorrect'] as const, { correctAnswers: 1, incorrectAnswers: 1, unansweredQuestions: 0, percentage: 50 }],
    [['correct', 'unanswered', 'incorrect'] as const, { correctAnswers: 1, incorrectAnswers: 1, unansweredQuestions: 1, percentage: 100 / 3 }],
  ])('grades snapshots server-side for outcomes %j', async (outcomes, expected) => {
    const db = gradingDatabase([...outcomes]);
    const service = new AttemptsService(db as never);
    const result = await service.submit(ATTEMPT_ID, principal);
    expect(result).toMatchObject({
      correctAnswers: expected.correctAnswers,
      incorrectAnswers: expected.incorrectAnswers,
      unansweredQuestions: expected.unansweredQuestions,
    });
    expect(result.percentage).toBeCloseTo(expected.percentage);
    expect(db.state.attempt.status).toBe(AttemptStatus.SUBMITTED);
    expect(db.state.resultCreates).toBe(1);
    expect(db.state.attempt.questions.filter((question) => question.answer).every(
      (question) => typeof question.answer?.isCorrect === 'boolean',
    )).toBe(true);
  });

  it('returns the same result for duplicate submission and network retry', async () => {
    const db = gradingDatabase(['correct', 'incorrect']);
    const service = new AttemptsService(db as never);
    const first = await service.submit(ATTEMPT_ID, principal);
    const retried = await service.submit(ATTEMPT_ID, principal);
    expect(retried).toEqual(first);
    expect(db.state.resultCreates).toBe(1);
  });

  it('requires attempt ownership for submission', async () => {
    const db = gradingDatabase(['correct']);
    const service = new AttemptsService(db as never);
    await expect(service.submit(ATTEMPT_ID, { sub: OTHER_STUDENT_ID, role: 'STUDENT' }))
      .rejects.toMatchObject({ response: expect.objectContaining({ code: 'FORBIDDEN' }) });
    expect(db.state.result).toBeNull();
  });

  it('rolls back correctness and attempt status when result creation fails', async () => {
    const db = gradingDatabase(['correct', 'incorrect']);
    db.state.failResultCreate = true;
    const service = new AttemptsService(db as never);
    await expect(service.submit(ATTEMPT_ID, principal)).rejects.toThrow('Simulated result write failure');
    expect(db.state.attempt.status).toBe(AttemptStatus.IN_PROGRESS);
    expect(db.state.attempt.questions.map((question) => question.answer?.isCorrect)).toEqual([null, null]);
    expect(db.state.result).toBeNull();
  });

  it('hides corrections before submission and when the setting is disabled', async () => {
    const db = gradingDatabase(['correct']);
    const service = new AttemptsService(db as never);
    await expect(service.corrections(ATTEMPT_ID, principal)).rejects.toMatchObject({
      response: expect.objectContaining({ code: 'CORRECTIONS_NOT_AVAILABLE' }),
    });
    await service.submit(ATTEMPT_ID, principal);
    db.state.correctionsVisible = false;
    await expect(service.corrections(ATTEMPT_ID, principal)).rejects.toMatchObject({
      response: expect.objectContaining({ code: 'CORRECTIONS_DISABLED' }),
    });
  });

  it('returns complete historical snapshot corrections after submission', async () => {
    const db = gradingDatabase(['incorrect', 'unanswered']);
    const service = new AttemptsService(db as never);
    await service.submit(ATTEMPT_ID, principal);
    const corrections = await service.corrections(ATTEMPT_ID, principal);
    expect(corrections[0]).toMatchObject({
      question: 'Historical question 1?',
      questionText: 'Historical question 1?',
      selectedAnswer: 'Wrong 1',
      correctAnswer: 'Correct 1',
      isCorrect: false,
      explanation: 'Historical explanation 1.',
      options: [
        expect.objectContaining({ label: 'A', optionText: 'Correct 1', isCorrect: true, position: 1 }),
        expect.objectContaining({ label: 'B', optionText: 'Wrong 1', isCorrect: false, position: 2 }),
      ],
    });
    expect(corrections[1]).toMatchObject({ selectedAnswer: null, isCorrect: false });
  });
});

function safeResult(studentId = STUDENT_ID) {
  return {
    id: RESULT_ID,
    attemptId: ATTEMPT_ID,
    correctAnswers: 8,
    incorrectAnswers: 2,
    unansweredQuestions: 0,
    score: 8,
    percentage: 80,
    createdAt: new Date('2026-07-13T12:30:00.000Z'),
    updatedAt: new Date('2026-07-13T12:30:00.000Z'),
    attempt: {
      id: ATTEMPT_ID,
      status: AttemptStatus.SUBMITTED,
      totalQuestions: 10,
      startedAt: new Date('2026-07-13T12:00:00.000Z'),
      submittedAt: new Date('2026-07-13T12:30:00.000Z'),
      durationSeconds: 1800,
      student: { id: studentId, registrationNumber: 'STU001', firstName: 'Ada', lastName: 'Okafor', classLevel: 'SS2' },
      examination: { id: EXAM_ID, code: 'JAMB', name: 'JAMB' },
      subject: { id: SUBJECT_ID, code: 'MATH', name: 'Mathematics' },
    },
  };
}

describe('result queries', () => {
  let rows: ReturnType<typeof safeResult>[];
  let db: {
    result: {
      findMany: jest.Mock;
      count: jest.Mock;
      findUnique: jest.Mock;
      aggregate: jest.Mock;
    };
    auditLog: { create: jest.Mock };
    $transaction: jest.Mock;
  };
  let service: ResultService;

  beforeEach(() => {
    rows = [safeResult()];
    db = {
      result: {
        findMany: jest.fn(async () => rows),
        count: jest.fn(async () => rows.length),
        findUnique: jest.fn(async ({ where }: { where: { id: string } }) =>
          rows.find((result) => result.id === where.id) ?? null,
        ),
        aggregate: jest.fn(async () => ({ _avg: { percentage: 80 } })),
      },
      auditLog: { create: jest.fn(async ({ data }) => data) },
      $transaction: jest.fn(async (operations: Array<Promise<unknown>>) => Promise.all(operations)),
    };
    service = new ResultService(
      db as never,
      { record: (...values: unknown[]) => db.auditLog.create({ data: values }) } as never,
    );
  });

  it('forces student ownership for list and detail queries', async () => {
    await service.list(new ResultListQueryDto(), { sub: STUDENT_ID, role: 'STUDENT' });
    expect(db.result.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: expect.objectContaining({ attempt: expect.objectContaining({ studentId: STUDENT_ID }) }) }),
    );
    await expect(service.get(RESULT_ID, { sub: OTHER_STUDENT_ID, role: 'STUDENT' }))
      .rejects.toMatchObject({ response: expect.objectContaining({ code: 'FORBIDDEN' }) });
    await expect(service.get(RESULT_ID, { sub: 'admin-1', role: 'ADMIN' })).resolves.toMatchObject({ id: RESULT_ID });
  });

  it('applies admin filters, validated dates, stable sorting, and pagination', async () => {
    const query = Object.assign(new ResultListQueryDto(), {
      page: 2,
      pageSize: 5,
      studentId: STUDENT_ID,
      examinationId: EXAM_ID,
      subjectId: SUBJECT_ID,
      from: '2026-07-01T00:00:00.000Z',
      to: '2026-07-31T23:59:59.999Z',
    });
    db.result.count.mockResolvedValue(6);
    const result = await service.list(query, { sub: 'admin-1', role: 'ADMIN' });
    expect(result.pagination).toEqual({ page: 2, pageSize: 5, total: 6, totalPages: 2 });
    expect(db.result.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: {
        attempt: { studentId: STUDENT_ID, examinationId: EXAM_ID, subjectId: SUBJECT_ID },
        createdAt: { gte: new Date(query.from), lte: new Date(query.to) },
      },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      skip: 5,
      take: 5,
    }));
  });

  it('rejects inverted date ranges and derives statistics from stored results', async () => {
    const invalid = Object.assign(new ResultListQueryDto(), {
      from: '2026-08-01T00:00:00.000Z',
      to: '2026-07-01T00:00:00.000Z',
    });
    await expect(service.list(invalid, { sub: 'admin-1', role: 'ADMIN' })).rejects.toMatchObject({
      response: expect.objectContaining({ code: 'DATE_RANGE_INVALID' }),
    });
    await expect(service.statistics()).resolves.toMatchObject({
      totalResults: 1,
      averagePercentage: 80,
      submittedToday: 1,
    });
  });

  it('serializes only safe profile and catalogue summaries', async () => {
    const result = await service.get(RESULT_ID, { sub: STUDENT_ID, role: 'STUDENT' });
    expect(result.attempt.student).toEqual({
      id: STUDENT_ID,
      registrationNumber: 'STU001',
      firstName: 'Ada',
      lastName: 'Okafor',
      classLevel: 'SS2',
    });
    expect(JSON.stringify(result)).not.toContain('pinHash');
    expect(JSON.stringify(result)).not.toContain('passwordHash');
  });

  it('exports no-filter results with the complete header, stable order, bounded query, and audit metadata', async () => {
    const csv = await service.export(new ResultExportQueryDto(), 'admin-1');
    expect(db.result.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { attempt: { studentId: undefined, examinationId: undefined, subjectId: undefined } },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: ResultService.EXPORT_LIMIT + 1,
    }));
    const records = parse(csv, { bom: true }) as string[][];
    expect(records[0]).toEqual([
      'Registration Number', 'Student Name', 'Class Level', 'Examination', 'Subject', 'Score',
      'Total Questions', 'Percentage', 'Correct', 'Incorrect', 'Unanswered', 'Started At', 'Submitted At',
    ]);
    expect(records[1]).toEqual([
      'STU001', 'Ada Okafor', 'SS2', 'JAMB', 'Mathematics', '8', '10', '80.00', '8', '2', '0',
      '2026-07-13T12:00:00.000Z', '2026-07-13T12:30:00.000Z',
    ]);
    expect(db.auditLog.create).toHaveBeenCalledWith({
      data: ['admin-1', 'RESULT_EXPORT', 'Result', undefined, { filters: {}, rowCount: 1, limit: 10_000 }],
    });
  });

  it.each([
    ['studentId', STUDENT_ID],
    ['examinationId', EXAM_ID],
    ['subjectId', SUBJECT_ID],
    ['from', '2026-07-01T00:00:00.000Z'],
    ['to', '2026-07-31T23:59:59.999Z'],
  ] as const)('applies the %s export filter through the shared result where builder', async (key, value) => {
    await service.export(Object.assign(new ResultExportQueryDto(), { [key]: value }), 'admin-1');
    const where = db.result.findMany.mock.calls.at(-1)?.[0].where;
    if (key === 'from') expect(where.createdAt.gte).toEqual(new Date(value));
    else if (key === 'to') expect(where.createdAt.lte).toEqual(new Date(value));
    else expect(where.attempt[key]).toBe(value);
  });

  it('applies combined filters identically to list and export and records only filters/count', async () => {
    const query = Object.assign(new ResultExportQueryDto(), {
      studentId: STUDENT_ID,
      examinationId: EXAM_ID,
      subjectId: SUBJECT_ID,
      from: '2026-07-01T00:00:00.000Z',
      to: '2026-07-31T23:59:59.999Z',
    });
    await service.export(query, 'admin-1');
    expect(db.result.findMany).toHaveBeenLastCalledWith(expect.objectContaining({
      where: {
        attempt: { studentId: STUDENT_ID, examinationId: EXAM_ID, subjectId: SUBJECT_ID },
        createdAt: { gte: new Date(query.from), lte: new Date(query.to) },
      },
    }));
    expect(db.auditLog.create.mock.calls.at(-1)?.[0].data[4]).toEqual({
      filters: {
        studentId: STUDENT_ID,
        examinationId: EXAM_ID,
        subjectId: SUBJECT_ID,
        from: query.from,
        to: query.to,
      },
      rowCount: 1,
      limit: 10_000,
    });
  });

  it('rejects malformed IDs/dates at DTO validation and inverted export date ranges in the service', async () => {
    const dto = plainToInstance(ResultExportQueryDto, { studentId: '../student', from: 'not-a-date' });
    const properties = (await validate(dto)).map((error) => error.property);
    expect(properties).toEqual(expect.arrayContaining(['studentId', 'from']));
    await expect(service.export(Object.assign(new ResultExportQueryDto(), {
      from: '2026-08-01T00:00:00.000Z',
      to: '2026-07-01T00:00:00.000Z',
    }), 'admin-1')).rejects.toMatchObject({ response: expect.objectContaining({ code: 'DATE_RANGE_INVALID' }) });
  });

  it('returns a header-only UTF-8 CSV and audits zero rows for empty results', async () => {
    rows = [];
    const csv = await service.export(new ResultExportQueryDto(), 'admin-1');
    expect(csv.startsWith('\uFEFF')).toBe(true);
    expect((parse(csv, { bom: true }) as string[][])).toHaveLength(1);
    expect(db.auditLog.create.mock.calls.at(-1)?.[0].data[4]).toMatchObject({ rowCount: 0 });
  });

  it('escapes commas, quotes, newlines, and every spreadsheet formula prefix', async () => {
    rows = [safeResult()];
    rows[0].attempt.student.registrationNumber = '=1+1';
    rows[0].attempt.student.firstName = '+SUM(A1:A2)';
    rows[0].attempt.student.lastName = '@user';
    rows[0].attempt.student.classLevel = '\tHIDDEN';
    rows[0].attempt.examination.name = 'WAEC, Senior';
    rows[0].attempt.subject.name = 'English "Language"\nStudies';
    const records = parse(await service.export(new ResultExportQueryDto(), 'admin-1'), { bom: true }) as string[][];
    expect(records[1].slice(0, 5)).toEqual([
      "'=1+1",
      "'+SUM(A1:A2) @user",
      "'\tHIDDEN",
      'WAEC, Senior',
      'English "Language"\nStudies',
    ]);
    expect((await import('../src/common/utils/csv')).csvEscape('\rDANGEROUS')).toBe('"\'\rDANGEROUS"');
  });

  it('rejects exports above the documented limit rather than silently truncating or auditing', async () => {
    rows = Array.from({ length: ResultService.EXPORT_LIMIT + 1 }, () => safeResult());
    await expect(service.export(new ResultExportQueryDto(), 'admin-1')).rejects.toMatchObject({
      response: expect.objectContaining({ code: 'RESULT_EXPORT_LIMIT_EXCEEDED' }),
    });
    expect(db.auditLog.create).not.toHaveBeenCalled();
  });

  it('marks export admin-only and sends UTF-8 CSV with a dated filename', async () => {
    expect(Reflect.getMetadata(ROLES_KEY, ResultController.prototype.export)).toEqual(['ADMIN']);
    const resultService = { export: jest.fn(async () => '\uFEFFcsv') };
    const controller = new ResultController(resultService as never);
    const response = {
      setHeader: jest.fn().mockReturnThis(),
      attachment: jest.fn().mockReturnThis(),
      send: jest.fn().mockReturnThis(),
    };
    await controller.export(new ResultExportQueryDto(), 'admin-1', response as never);
    expect(response.setHeader).toHaveBeenCalledWith('Content-Type', 'text/csv; charset=utf-8');
    expect(response.attachment).toHaveBeenCalledWith(expect.stringMatching(/^offline-exam-results-\d{4}-\d{2}-\d{2}\.csv$/));
    expect(response.send).toHaveBeenCalledWith('\uFEFFcsv');
  });
});
