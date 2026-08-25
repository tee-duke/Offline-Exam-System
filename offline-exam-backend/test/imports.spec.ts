import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { Difficulty, ImportStatus } from '@prisma/client';
import type { NextFunction, Request, Response } from 'express';
import request from 'supertest';
import { ROLES_KEY } from '../src/common/decorators/roles.decorator';
import { QuestionImportController } from '../src/modules/imports/import.controller';
import { QuestionImportService, type UploadedCsv } from '../src/modules/imports/import.service';

const ADMIN_ID = 'admin-one';
const OTHER_ADMIN_ID = 'admin-two';
const EXAM_ID = 'exam-one';
const SUBJECT_ID = 'subject-one';
const TOPIC_ID = 'topic-one';
const HEADER = 'exam,subject,topic,year,difficulty,question,option_a,option_b,option_c,option_d,correct_option,explanation,source';

function csvFile(csv: string, overrides: Partial<UploadedCsv> = {}): UploadedCsv {
  const buffer = Buffer.from(csv, 'utf8');
  return { originalname: 'questions.csv', mimetype: 'text/csv', size: buffer.length, buffer, ...overrides };
}

function validCsv(question = 'What is two plus two?', changes: Partial<Record<string, string>> = {}) {
  const values: Record<string, string> = {
    exam: 'jamb', subject: 'Mathematics', topic: 'Algebra', year: '2025', difficulty: 'medium',
    question, option_a: 'Three', option_b: 'Four', option_c: 'Five', option_d: 'Six', correct_option: 'B',
    explanation: 'Add the values.', source: 'Teacher', ...changes,
  };
  return `${HEADER}\n${HEADER.split(',').map((key) => values[key]).join(',')}\n`;
}

function databaseMock() {
  const session: {
    id: string; tokenHash: string; adminId: string; status: ImportStatus; payload: unknown; validCount: number;
    invalidCount: number; expiresAt: Date; consumedAt: Date | null; createdAt: Date; updatedAt: Date;
  } = {
    id: 'session-one', tokenHash: 'hash', adminId: ADMIN_ID, status: ImportStatus.PREVIEWED,
    payload: [], validCount: 0, invalidCount: 0, expiresAt: new Date(Date.now() + 60_000), consumedAt: null,
    createdAt: new Date(), updatedAt: new Date(),
  };
  const transaction = {
    importSession: { updateMany: jest.fn(async () => ({ count: 1 })) },
    examinationSubject: { findUnique: jest.fn(async () => ({ examinationId: EXAM_ID, subjectId: SUBJECT_ID })) },
    topic: { findUnique: jest.fn(async () => ({ subjectId: SUBJECT_ID })) },
    question: {
      findMany: jest.fn(async () => [] as Array<{ questionText: string }>),
      create: jest.fn(async ({ data }) => ({ id: 'question-created', ...data })),
    },
    auditLog: { create: jest.fn(async ({ data }) => data) },
  };
  const db = {
    examination: { findMany: jest.fn(async () => [{ id: EXAM_ID, code: 'JAMB', name: 'Joint Admissions' }]) },
    subject: { findMany: jest.fn(async () => [{ id: SUBJECT_ID, code: 'MATH', name: 'Mathematics' }]) },
    topic: { findMany: jest.fn(async () => [{ id: TOPIC_ID, subjectId: SUBJECT_ID, name: 'Algebra' }]) },
    examinationSubject: { findMany: jest.fn(async () => [{ examinationId: EXAM_ID, subjectId: SUBJECT_ID }]) },
    question: { findMany: jest.fn(async () => [] as Array<Record<string, string>>), create: jest.fn() },
    importSession: {
      updateMany: jest.fn(async () => ({ count: 0 })),
      deleteMany: jest.fn(async () => ({ count: 0 })),
      create: jest.fn(async ({ data }) => ({ id: session.id, expiresAt: data.expiresAt })),
      findUnique: jest.fn(async () => session),
    },
    auditLog: { create: jest.fn(async ({ data }) => data) },
    $transaction: jest.fn(async (callback: (client: typeof transaction) => Promise<unknown>) => callback(transaction)),
  };
  return { db, transaction, session };
}

function setup(maxMb = 10) {
  const mocks = databaseMock();
  const backup = { create: jest.fn(async () => ({ id: 'backup-one' })) };
  const audit = {
    record: jest.fn(async () => ({ id: 'audit-one' })),
    data: jest.fn((actor, action, entityType, entityId, metadata) => ({
      adminId: actor.id,
      actorType: actor.type,
      actorId: actor.id,
      action,
      entityType,
      entityId,
      metadata,
    })),
  };
  const config = { getOrThrow: jest.fn(() => maxMb) };
  const service = new QuestionImportService(mocks.db as never, audit as never, backup as never, config as never);
  return { ...mocks, service, backup, audit };
}

describe('CSV question import', () => {
  it('downloads a UTF-8, formula-safe template with a meaningful filename and sample row', () => {
    const controller = new QuestionImportController({} as never);
    const response = { type: jest.fn().mockReturnThis(), attachment: jest.fn().mockReturnThis(), send: jest.fn() };
    controller.template(response as never);
    expect(response.attachment).toHaveBeenCalledWith('offline-exam-question-import-template.csv');
    const csv = response.send.mock.calls[0][0] as string;
    expect(csv.startsWith('\uFEFF')).toBe(true);
    expect(csv).toContain('"correct_option"');
    expect(csv).toContain('SAMPLE: Solve 2x + 4 = 10');
    expect(Reflect.getMetadata(ROLES_KEY, QuestionImportController)).toEqual(['ADMIN']);
  });

  it('accepts preview only as multipart file upload through the HTTP controller', async () => {
    const importMock = { preview: jest.fn(async () => ({ validCount: 1 })), confirm: jest.fn() };
    const module = await Test.createTestingModule({
      controllers: [QuestionImportController],
      providers: [{ provide: QuestionImportService, useValue: importMock }],
    }).compile();
    const app: INestApplication = module.createNestApplication();
    app.use((req: Request, _res: Response, next: NextFunction) => {
      (req as Request & { user: { sub: string; role: 'ADMIN' } }).user = { sub: ADMIN_ID, role: 'ADMIN' };
      next();
    });
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }));
    await app.init();
    try {
      await request(app.getHttpServer()).post('/questions/import/preview').send({ csv: validCsv() }).expect(400);
      await request(app.getHttpServer())
        .post('/questions/import/preview')
        .attach('file', Buffer.from(validCsv()), { filename: 'questions.csv', contentType: 'text/csv' })
        .expect(201)
        .expect({ validCount: 1 });
      expect(importMock.preview).toHaveBeenCalledWith(expect.objectContaining({ originalname: 'questions.csv', mimetype: 'text/csv', buffer: expect.any(Buffer) }), ADMIN_ID);
    } finally {
      await app.close();
    }
  });

  it('previews normalized valid rows, resolves names/codes, and inserts no questions', async () => {
    const { service, db, audit } = setup();
    const result = await service.preview(csvFile(validCsv(), { originalname: '../../questions.csv' }), ADMIN_ID);
    expect(result).toMatchObject({ validCount: 1, invalidCount: 0, token: expect.stringMatching(/^[a-f0-9]{64}$/) });
    expect(result.validRows[0]).toMatchObject({ examinationId: EXAM_ID, subjectId: SUBJECT_ID, topicId: TOPIC_ID, difficulty: Difficulty.MEDIUM });
    expect(result.validRows[0].options.map((option) => [option.label, option.position, option.isCorrect])).toEqual([
      ['A', 1, false], ['B', 2, true], ['C', 3, false], ['D', 4, false],
    ]);
    expect(db.question.create).not.toHaveBeenCalled();
    expect(db.importSession.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ adminId: ADMIN_ID, payload: expect.any(Array) }) }));
    expect(audit.record).toHaveBeenCalledWith(ADMIN_ID, 'QUESTION_IMPORT_PREVIEW', 'ImportSession', 'session-one', expect.not.objectContaining({ token: expect.anything() }));
    expect(audit.record).toHaveBeenCalledWith(
      ADMIN_ID,
      'QUESTION_IMPORT_PREVIEW',
      'ImportSession',
      'session-one',
      expect.objectContaining({ filename: '.._.._questions.csv' }),
    );
  });

  it('parses BOM, quoted commas, quoted line breaks, and UTF-8', async () => {
    const { service } = setup();
    const csv = `\uFEFF${HEADER}\r\nJAMB,MATH,Algebra,2025,EASY,"What is café,\nwritten correctly?",Cafe,Café,Tea,Cocoa,B,"A quoted, multiline\nexplanation",Teacher\r\n`;
    const result = await service.preview(csvFile(csv), ADMIN_ID);
    expect(result.validRows[0]).toMatchObject({ questionText: 'What is café, written correctly?', explanation: 'A quoted, multiline explanation' });
  });

  it('rejects missing headers, malformed CSV, non-CSV files, invalid UTF-8, and oversized files', async () => {
    const { service } = setup(1);
    await expect(service.preview(csvFile('exam,subject\nJAMB,MATH\n'), ADMIN_ID)).rejects.toMatchObject({ response: expect.objectContaining({ code: 'IMPORT_COLUMNS_INVALID' }) });
    await expect(service.preview(csvFile(`${HEADER}\n"unterminated`), ADMIN_ID)).rejects.toMatchObject({ response: expect.objectContaining({ code: 'IMPORT_CSV_INVALID' }) });
    await expect(service.preview(csvFile(validCsv(), { originalname: '../questions.pdf', mimetype: 'application/pdf' }), ADMIN_ID)).rejects.toMatchObject({ response: expect.objectContaining({ code: 'IMPORT_FILE_TYPE_INVALID' }) });
    await expect(service.preview(csvFile('', { buffer: Buffer.from([0xff]), size: 1 }), ADMIN_ID)).rejects.toMatchObject({ response: expect.objectContaining({ code: 'IMPORT_ENCODING_INVALID' }) });
    await expect(service.preview(csvFile('', { buffer: Buffer.alloc(1024 * 1024 + 1), size: 1024 * 1024 + 1 }), ADMIN_ID)).rejects.toMatchObject({ response: expect.objectContaining({ code: 'IMPORT_FILE_TOO_LARGE' }) });
  });

  it.each([
    ['unknown exam', { exam: 'NOPE' }, 'IMPORT_EXAM_NOT_FOUND'],
    ['unknown subject', { subject: 'NOPE' }, 'IMPORT_SUBJECT_NOT_FOUND'],
    ['unknown topic', { topic: 'NOPE' }, 'TOPIC_NOT_FOUND'],
    ['invalid year', { year: '1899' }, 'QUESTION_YEAR_INVALID'],
    ['invalid difficulty', { difficulty: 'IMPOSSIBLE' }, 'QUESTION_DIFFICULTY_INVALID'],
    ['too few options', { option_b: '', option_c: '', option_d: '', correct_option: 'A' }, 'QUESTION_OPTIONS_TOO_FEW'],
    ['duplicate options', { option_b: ' three ', correct_option: 'A' }, 'QUESTION_OPTION_DUPLICATE'],
    ['invalid correct option', { correct_option: 'Z' }, 'QUESTION_CORRECT_OPTION_INVALID'],
  ])('reports row-level validation for %s', async (_name, changes, code) => {
    const { service } = setup();
    const result = await service.preview(csvFile(validCsv('A sufficiently long question?', changes)), ADMIN_ID);
    expect(result).toMatchObject({ validCount: 0, invalidCount: 1 });
    expect(result.invalidRows[0].errorCodes).toContain(code);
    expect(result.invalidRows[0].rowNumber).toBe(2);
  });

  it('rejects a missing examination-subject mapping', async () => {
    const { service, db } = setup();
    db.examinationSubject.findMany.mockResolvedValue([]);
    const result = await service.preview(csvFile(validCsv()), ADMIN_ID);
    expect(result.invalidRows[0].errorCodes).toContain('EXAMINATION_SUBJECT_MAPPING_NOT_FOUND');
  });

  it('detects normalized duplicates inside the file and already in the database', async () => {
    const inside = setup();
    const row = validCsv().split('\n')[1];
    const insideResult = await inside.service.preview(csvFile(`${HEADER}\n${row}\n${row.replace('What is two plus two?', '  WHAT is two  plus two? ')}\n`), ADMIN_ID);
    expect(insideResult.invalidRows[0].errorCodes).toContain('QUESTION_DUPLICATE_IN_FILE');

    const database = setup();
    database.db.question.findMany.mockResolvedValue([{ examinationId: EXAM_ID, subjectId: SUBJECT_ID, questionText: ' WHAT is two  plus two? ' }]);
    const databaseResult = await database.service.preview(csvFile(validCsv()), ADMIN_ID);
    expect(databaseResult.invalidRows[0].errorCodes).toContain('QUESTION_DUPLICATE');
  });

  it('rejects expired sessions, wrong administrators, and replayed sessions', async () => {
    const expired = setup();
    expired.db.importSession.findUnique.mockResolvedValue({ ...expired.session, status: ImportStatus.EXPIRED, expiresAt: new Date(Date.now() - 1) });
    await expect(expired.service.confirm('a'.repeat(64), ADMIN_ID)).rejects.toMatchObject({ response: expect.objectContaining({ code: 'IMPORT_SESSION_EXPIRED' }) });

    const wrong = setup();
    await expect(wrong.service.confirm('a'.repeat(64), OTHER_ADMIN_ID)).rejects.toMatchObject({ response: expect.objectContaining({ code: 'IMPORT_SESSION_FORBIDDEN' }) });

    const replay = setup();
    replay.db.importSession.findUnique.mockResolvedValue({ ...replay.session, status: ImportStatus.CONFIRMED });
    await expect(replay.service.confirm('a'.repeat(64), ADMIN_ID)).rejects.toMatchObject({ response: expect.objectContaining({ code: 'IMPORT_SESSION_REPLAYED' }) });
    expect(replay.backup.create).not.toHaveBeenCalled();
  });

  it('confirms successfully with backup, transactional questions/options, atomic consumption, and audit metadata', async () => {
    const { service, db, session, transaction, backup } = setup();
    const preview = await service.preview(csvFile(validCsv()), ADMIN_ID);
    const stored = (db.importSession.create.mock.calls[0][0].data.payload as unknown[]);
    db.importSession.findUnique.mockResolvedValue({ ...session, tokenHash: 'ignored', payload: stored, validCount: 1 });
    const result = await service.confirm(preview.token, ADMIN_ID);
    expect(result).toEqual({ inserted: 1, skipped: 0, failed: 0 });
    expect(backup.create).toHaveBeenCalledWith('PRE_IMPORT', ADMIN_ID);
    expect(transaction.importSession.updateMany).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ status: ImportStatus.CONFIRMED, consumedAt: expect.any(Date) }) }));
    expect(transaction.question.create).toHaveBeenCalledWith({ data: expect.objectContaining({ status: 'PUBLISHED', options: { create: expect.any(Array) } }) });
    expect(transaction.auditLog.create).toHaveBeenCalledWith({ data: expect.objectContaining({ action: 'QUESTION_IMPORT_CONFIRM', metadata: { inserted: 1, skipped: 0, failed: 0, backupId: 'backup-one' } }) });
  });

  it('skips a stale database duplicate while retaining a successful one-time confirmation', async () => {
    const { service, db, session, transaction } = setup();
    const preview = await service.preview(csvFile(validCsv()), ADMIN_ID);
    db.importSession.findUnique.mockResolvedValue({ ...session, payload: db.importSession.create.mock.calls[0][0].data.payload });
    transaction.question.findMany.mockResolvedValue([{ questionText: 'WHAT is two plus two?' }]);
    await expect(service.confirm(preview.token, ADMIN_ID)).resolves.toEqual({ inserted: 0, skipped: 1, failed: 0 });
    expect(transaction.question.create).not.toHaveBeenCalled();
  });

  it('rolls back by rejecting the transaction and never writes confirmation audit after an insert failure', async () => {
    const { service, db, session, transaction } = setup();
    await service.preview(csvFile(validCsv()), ADMIN_ID);
    db.importSession.findUnique.mockResolvedValue({ ...session, payload: db.importSession.create.mock.calls[0][0].data.payload });
    transaction.question.create.mockRejectedValue(new Error('simulated insert failure'));
    await expect(service.confirm('b'.repeat(64), ADMIN_ID)).rejects.toThrow('simulated insert failure');
    expect(transaction.auditLog.create).not.toHaveBeenCalled();
  });
});
