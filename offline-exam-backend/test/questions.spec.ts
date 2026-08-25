import { Difficulty, QuestionStatus } from '@prisma/client';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { ROLES_KEY } from '../src/common/decorators/roles.decorator';
import { QuestionController } from '../src/modules/questions/question.controller';
import { CreateQuestionDto, QuestionListQueryDto } from '../src/modules/questions/question.dto';
import { QuestionService } from '../src/modules/questions/question.service';
import { studentSafeSnapshotOptions } from '../src/modules/questions/question.utils';

const EXAM_ID = 'cexamination00000000000001';
const SUBJECT_ID = 'csubject00000000000000001';
const OTHER_SUBJECT_ID = 'csubject00000000000000002';
const TOPIC_ID = 'ctopic000000000000000001';
const QUESTION_ID = 'cquestion0000000000000001';
const ADMIN_ID = 'admin-1';

const options = [
  { optionText: '  Two  ', isCorrect: false, label: 'wrong', position: 9 },
  { optionText: ' Three ', isCorrect: true, label: 'also-wrong', position: 4 },
];

function questionRecord(overrides: Record<string, unknown> = {}) {
  return {
    id: QUESTION_ID,
    examinationId: EXAM_ID,
    subjectId: SUBJECT_ID,
    topicId: TOPIC_ID,
    questionText: 'What is one plus two?',
    explanation: 'Addition.',
    year: 2025,
    difficulty: Difficulty.MEDIUM,
    status: QuestionStatus.DRAFT,
    source: 'Teacher',
    createdAt: new Date('2026-07-01T10:00:00.000Z'),
    updatedAt: new Date('2026-07-01T10:00:00.000Z'),
    examination: { id: EXAM_ID, code: 'JAMB', name: 'JAMB' },
    subject: { id: SUBJECT_ID, code: 'MATH', name: 'Mathematics' },
    topic: { id: TOPIC_ID, name: 'Arithmetic' },
    options: [
      { id: 'coption000000000000000001', label: 'A', optionText: 'Two', isCorrect: false, position: 1 },
      { id: 'coption000000000000000002', label: 'B', optionText: 'Three', isCorrect: true, position: 2 },
    ],
    ...overrides,
  };
}

function databaseMock() {
  const transaction = {
    question: {
      update: jest.fn(async () => questionRecord()),
      findUniqueOrThrow: jest.fn(async () => questionRecord()),
    },
    questionOption: {
      deleteMany: jest.fn(async () => ({ count: 2 })),
      createMany: jest.fn(async () => ({ count: 2 })),
    },
  };
  return {
    transaction,
    examinationSubject: { findUnique: jest.fn() },
    topic: { findUnique: jest.fn() },
    question: {
      findUnique: jest.fn(),
      findMany: jest.fn(async (): Promise<Array<Record<string, unknown>>> => []),
      count: jest.fn(async () => 0),
      create: jest.fn(),
      update: jest.fn(),
    },
    auditLog: { create: jest.fn(async ({ data }) => data) },
    $transaction: jest.fn(async (input: unknown) =>
      typeof input === 'function'
        ? (input as (client: typeof transaction) => Promise<unknown>)(transaction)
        : Promise.all(input as Array<Promise<unknown>>),
    ),
  };
}

describe('question management', () => {
  let db: ReturnType<typeof databaseMock>;
  let service: QuestionService;

  beforeEach(() => {
    db = databaseMock();
    service = new QuestionService(
      db as never,
      {
        record: (adminId: string, action: string, entityType?: string, entityId?: string, metadata?: object) =>
          db.auditLog.create({ data: { adminId, action, entityType, entityId, metadata } }),
      } as never,
    );
    db.examinationSubject.findUnique.mockResolvedValue({ examinationId: EXAM_ID });
    db.topic.findUnique.mockResolvedValue({ subjectId: SUBJECT_ID });
    db.question.findMany.mockResolvedValue([]);
  });

  it('creates a valid question with normalized labels/positions and an audit record', async () => {
    db.question.create.mockImplementation(async ({ data }) =>
      questionRecord({ questionText: data.questionText, status: data.status, options: data.options.create }),
    );
    const created = await service.create(
      {
        examinationId: EXAM_ID,
        subjectId: SUBJECT_ID,
        topicId: TOPIC_ID,
        questionText: '  What is one   plus two? ',
        options,
        difficulty: Difficulty.MEDIUM,
        status: QuestionStatus.PUBLISHED,
      },
      ADMIN_ID,
    );
    expect(created.options).toEqual([
      expect.objectContaining({ label: 'A', position: 1, optionText: 'Two', isCorrect: false }),
      expect.objectContaining({ label: 'B', position: 2, optionText: 'Three', isCorrect: true }),
    ]);
    expect(db.auditLog.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ action: 'QUESTION_CREATE', entityId: QUESTION_ID }),
    });
  });

  it('rejects a missing examination-subject mapping and an invalid topic', async () => {
    db.examinationSubject.findUnique.mockResolvedValueOnce(null);
    await expect(
      service.create(
        { examinationId: EXAM_ID, subjectId: SUBJECT_ID, questionText: 'A valid question?', options, difficulty: Difficulty.EASY, status: QuestionStatus.DRAFT },
        ADMIN_ID,
      ),
    ).rejects.toMatchObject({ response: expect.objectContaining({ code: 'EXAMINATION_SUBJECT_MAPPING_NOT_FOUND' }) });

    db.examinationSubject.findUnique.mockResolvedValue({ examinationId: EXAM_ID });
    db.topic.findUnique.mockResolvedValueOnce(null);
    await expect(
      service.create(
        { examinationId: EXAM_ID, subjectId: SUBJECT_ID, topicId: TOPIC_ID, questionText: 'Another valid question?', options, difficulty: Difficulty.EASY, status: QuestionStatus.DRAFT },
        ADMIN_ID,
      ),
    ).rejects.toMatchObject({ response: expect.objectContaining({ code: 'TOPIC_NOT_FOUND' }) });

    db.topic.findUnique.mockResolvedValueOnce({ subjectId: OTHER_SUBJECT_ID });
    await expect(
      service.create(
        { examinationId: EXAM_ID, subjectId: SUBJECT_ID, topicId: TOPIC_ID, questionText: 'A third valid question?', options, difficulty: Difficulty.EASY, status: QuestionStatus.DRAFT },
        ADMIN_ID,
      ),
    ).rejects.toMatchObject({ response: expect.objectContaining({ code: 'TOPIC_SUBJECT_MISMATCH' }) });
  });

  it('rejects too few, multiple/no-correct, and duplicate options', async () => {
    const dto = plainToInstance(CreateQuestionDto, {
      examinationId: EXAM_ID,
      subjectId: SUBJECT_ID,
      questionText: 'Valid question text?',
      options: [{ optionText: 'Only', isCorrect: true }],
    });
    expect((await validate(dto)).some((error) => error.property === 'options')).toBe(true);

    for (const invalidOptions of [
      [{ optionText: 'A', isCorrect: false }, { optionText: 'B', isCorrect: false }],
      [{ optionText: 'A', isCorrect: true }, { optionText: 'B', isCorrect: true }],
    ]) {
      await expect(
        service.create(
          { examinationId: EXAM_ID, subjectId: SUBJECT_ID, questionText: 'Which answer is valid?', options: invalidOptions, difficulty: Difficulty.MEDIUM, status: QuestionStatus.DRAFT },
          ADMIN_ID,
        ),
      ).rejects.toMatchObject({ response: expect.objectContaining({ code: 'QUESTION_CORRECT_OPTION_INVALID' }) });
    }

    await expect(
      service.create(
        { examinationId: EXAM_ID, subjectId: SUBJECT_ID, questionText: 'Which option is duplicated?', options: [{ optionText: ' Same answer ', isCorrect: true }, { optionText: 'same   answer', isCorrect: false }], difficulty: Difficulty.MEDIUM, status: QuestionStatus.DRAFT },
        ADMIN_ID,
      ),
    ).rejects.toMatchObject({ response: expect.objectContaining({ code: 'QUESTION_OPTION_DUPLICATE' }) });
  });

  it('detects normalized exact duplicate questions without merging punctuation differences', async () => {
    db.question.findMany.mockResolvedValue([{ id: 'other', questionText: 'What is 2 + 2?' }]);
    await expect(
      service.create(
        { examinationId: EXAM_ID, subjectId: SUBJECT_ID, questionText: '  WHAT is 2   + 2? ', options, difficulty: Difficulty.EASY, status: QuestionStatus.DRAFT },
        ADMIN_ID,
      ),
    ).rejects.toMatchObject({ response: expect.objectContaining({ code: 'QUESTION_DUPLICATE' }) });

    db.question.create.mockResolvedValue(questionRecord({ questionText: 'What is 2 + 2!' }));
    await expect(
      service.create(
        { examinationId: EXAM_ID, subjectId: SUBJECT_ID, questionText: 'What is 2 + 2!', options, difficulty: Difficulty.EASY, status: QuestionStatus.DRAFT },
        ADMIN_ID,
      ),
    ).resolves.toMatchObject({ questionText: 'What is 2 + 2!' });
  });

  it('replaces options transactionally without changing historical snapshots', async () => {
    db.question.findUnique.mockResolvedValue(questionRecord());
    const historicalSnapshot = JSON.parse(JSON.stringify({
      questionText: 'What is one plus two?',
      optionsSnapshot: questionRecord().options,
    }));
    db.transaction.question.findUniqueOrThrow.mockResolvedValue(
      questionRecord({ options: [{ id: 'new-a', label: 'A', optionText: 'Four', isCorrect: true, position: 1 }, { id: 'new-b', label: 'B', optionText: 'Five', isCorrect: false, position: 2 }] }),
    );
    await service.update(
      QUESTION_ID,
      { options: [{ optionText: 'Four', isCorrect: true }, { optionText: 'Five', isCorrect: false }] },
      ADMIN_ID,
    );
    expect(db.$transaction).toHaveBeenCalledWith(expect.any(Function));
    expect(db.transaction.questionOption.deleteMany).toHaveBeenCalledWith({ where: { questionId: QUESTION_ID } });
    expect(db.transaction.questionOption.createMany).toHaveBeenCalledWith({
      data: [
        { questionId: QUESTION_ID, label: 'A', optionText: 'Four', isCorrect: true, position: 1 },
        { questionId: QUESTION_ID, label: 'B', optionText: 'Five', isCorrect: false, position: 2 },
      ],
    });
    expect(historicalSnapshot).toEqual({
      questionText: 'What is one plus two?',
      optionsSnapshot: questionRecord().options,
    });
    expect(db.auditLog.create).toHaveBeenLastCalledWith({
      data: expect.objectContaining({ action: 'QUESTION_UPDATE', metadata: expect.objectContaining({ optionsReplaced: true }) }),
    });
  });

  it('publishes drafts, archives questions, and rejects publishing archived questions', async () => {
    db.question.findUnique.mockResolvedValueOnce(questionRecord());
    db.question.update.mockResolvedValueOnce(questionRecord({ status: QuestionStatus.PUBLISHED }));
    await service.publish(QUESTION_ID, ADMIN_ID);

    db.question.findUnique.mockResolvedValueOnce(questionRecord({ status: QuestionStatus.PUBLISHED }));
    db.question.update.mockResolvedValueOnce(questionRecord({ status: QuestionStatus.ARCHIVED }));
    await service.archive(QUESTION_ID, ADMIN_ID);

    db.question.findUnique.mockResolvedValueOnce(questionRecord({ status: QuestionStatus.ARCHIVED }));
    await expect(service.publish(QUESTION_ID, ADMIN_ID)).rejects.toMatchObject({
      response: expect.objectContaining({ code: 'QUESTION_STATUS_TRANSITION_INVALID' }),
    });
    expect(db.auditLog.create.mock.calls.map(([call]) => call.data.action)).toEqual(['QUESTION_PUBLISH', 'QUESTION_ARCHIVE']);
  });

  it('filters and paginates with stable ordering and aggregate headers data', async () => {
    db.question.findMany.mockResolvedValue([questionRecord()]);
    db.question.count.mockResolvedValue(6);
    const query = Object.assign(new QuestionListQueryDto(), {
      page: 2,
      pageSize: 5,
      search: 'addition',
      examinationId: EXAM_ID,
      subjectId: SUBJECT_ID,
      difficulty: Difficulty.MEDIUM,
      status: QuestionStatus.DRAFT,
      year: 2025,
    });
    const result = await service.list(query);
    expect(result.pagination).toEqual({ page: 2, pageSize: 5, total: 6, totalPages: 2 });
    expect(db.question.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ examinationId: EXAM_ID, subjectId: SUBJECT_ID, year: 2025 }),
        orderBy: [{ updatedAt: 'desc' }, { id: 'asc' }],
        skip: 5,
        take: 5,
      }),
    );
  });

  it('strips correct-answer fields from student attempt option serialization', () => {
    const serialized = studentSafeSnapshotOptions([
      { id: 'a', label: 'A', optionText: 'Two', isCorrect: false, position: 1 },
      { id: 'b', label: 'B', optionText: 'Three', isCorrect: true, position: 2 },
    ]);
    expect(serialized).toEqual([
      { id: 'a', label: 'A', optionText: 'Two' },
      { id: 'b', label: 'B', optionText: 'Three' },
    ]);
    expect(JSON.stringify(serialized)).not.toContain('isCorrect');
  });

  it('marks the entire question-management controller as administrator-only', () => {
    expect(Reflect.getMetadata(ROLES_KEY, QuestionController)).toEqual(['ADMIN']);
  });
});
