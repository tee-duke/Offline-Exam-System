import { BadRequestException, ConflictException, ForbiddenException, Injectable, PayloadTooLargeException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { AuditActorType, Difficulty, ImportStatus, Prisma, QuestionStatus } from '@prisma/client';
import { parse } from 'csv-parse/sync';
import { createHash, randomBytes } from 'crypto';
import { AuditService } from '../../common/audit.service';
import { PrismaService } from '../../database/prisma.service';
import { isSupportedExaminationCode, normalizeCatalogueCode } from '../catalogue/catalogue.utils';
import {
  normalizedComparison,
  normalizeOptions,
  normalizeQuestionText,
  questionShapeIssues,
} from '../questions/question.utils';
import { BackupService } from '../backups/backup.service';

export const QUESTION_IMPORT_COLUMNS = [
  'exam',
  'subject',
  'topic',
  'year',
  'paper',
  'difficulty',
  'question',
  'option_a',
  'option_b',
  'option_c',
  'option_d',
  'correct_option',
  'explanation',
  'source_type',
  'source_name',
  'source_reference',
  'status',
] as const;

const REQUIRED_QUESTION_IMPORT_COLUMNS = [
  'exam',
  'subject',
  'question',
  'option_a',
  'option_b',
  'correct_option',
] as const;

const MAX_IMPORT_ROWS = 5_000;
const SESSION_LIFETIME_MS = 15 * 60_000;
const CSV_MIME_TYPES = new Set(['text/csv', 'application/csv', 'application/vnd.ms-excel']);

export type UploadedCsv = { originalname: string; mimetype: string; size: number; buffer: Buffer };
type CsvRow = Record<(typeof QUESTION_IMPORT_COLUMNS)[number], string>;
type ImportIssue = { code: string; message: string };
export type NormalizedImportRow = {
  rowNumber: number;
  examinationId: string;
  examinationCode: string;
  subjectId: string;
  subjectCode: string;
  topicId?: string;
  topicName?: string;
  year?: number;
  paper?: string;
  difficulty: Difficulty;
  status: Exclude<QuestionStatus, 'ARCHIVED'>;
  questionText: string;
  explanation?: string;
  sourceType: string;
  sourceName?: string;
  sourceReference?: string;
  options: Array<{ label: string; optionText: string; position: number; isCorrect: boolean }>;
};

function issue(code: string, message: string): ImportIssue {
  return { code, message };
}

function normalizedField(value: unknown) {
  return normalizeQuestionText(String(value ?? ''));
}

function importError(message: string, code = 'IMPORT_VALIDATION_FAILED') {
  return new BadRequestException({ message, code });
}

@Injectable()
export class QuestionImportService {
  constructor(
    private readonly db: PrismaService,
    private readonly audit: AuditService,
    private readonly backups: BackupService,
    private readonly config: ConfigService,
  ) {}

  private hash(value: string) {
    return createHash('sha256').update(value).digest('hex');
  }

  private async expireSessions() {
    const now = new Date();
    await this.db.importSession.updateMany({
      where: { status: ImportStatus.PREVIEWED, expiresAt: { lte: now } },
      data: { status: ImportStatus.EXPIRED },
    });
    await this.db.importSession.deleteMany({
      where: { status: ImportStatus.EXPIRED, expiresAt: { lt: new Date(now.getTime() - 24 * 60 * 60_000) } },
    });
  }

  private decode(file: UploadedCsv) {
    const maxBytes = this.config.getOrThrow<number>('MAX_QUESTION_IMPORT_SIZE_MB') * 1024 * 1024;
    if (file.size > maxBytes || file.buffer.byteLength > maxBytes) {
      throw new PayloadTooLargeException({ message: 'Question import file exceeds the configured size limit.', code: 'IMPORT_FILE_TOO_LARGE' });
    }
    if (!file.originalname.toLocaleLowerCase('en-US').endsWith('.csv') || !CSV_MIME_TYPES.has(file.mimetype.toLocaleLowerCase('en-US'))) {
      throw importError('Only CSV files are accepted.', 'IMPORT_FILE_TYPE_INVALID');
    }
    try {
      const text = new TextDecoder('utf-8', { fatal: true }).decode(file.buffer);
      if (text.includes('\0')) throw new Error('null byte');
      return text;
    } catch {
      throw importError('The import must be a valid UTF-8 CSV file.', 'IMPORT_ENCODING_INVALID');
    }
  }

  private parseCsv(file: UploadedCsv) {
    const csv = this.decode(file);
    let records: string[][];
    try {
      records = parse(csv, {
        bom: true,
        skip_empty_lines: true,
        relax_column_count: false,
        max_record_size: 120_000,
      }) as string[][];
    } catch {
      throw importError('CSV could not be parsed. Check quoting and column counts.', 'IMPORT_CSV_INVALID');
    }
    if (!records.length) throw importError('CSV is empty.', 'IMPORT_CSV_EMPTY');
    const headers = records[0].map((value) => normalizedField(value).toLocaleLowerCase('en-US'));
    const missing = REQUIRED_QUESTION_IMPORT_COLUMNS.filter((column) => !headers.includes(column));
    const duplicateHeaders = headers.filter((header, index) => headers.indexOf(header) !== index);
    if (missing.length || duplicateHeaders.length) {
      throw importError(
        [missing.length ? `Missing columns: ${missing.join(', ')}.` : '', duplicateHeaders.length ? `Duplicate columns: ${[...new Set(duplicateHeaders)].join(', ')}.` : ''].filter(Boolean).join(' '),
        'IMPORT_COLUMNS_INVALID',
      );
    }
    if (records.length - 1 > MAX_IMPORT_ROWS) {
      throw importError(`CSV cannot contain more than ${MAX_IMPORT_ROWS} data rows.`, 'IMPORT_ROW_LIMIT_EXCEEDED');
    }
    const indexes = Object.fromEntries(QUESTION_IMPORT_COLUMNS.map((column) => [column, headers.indexOf(column)])) as Record<(typeof QUESTION_IMPORT_COLUMNS)[number], number>;
    const rows = records.slice(1).map((record) => Object.fromEntries(
      QUESTION_IMPORT_COLUMNS.map((column) => [column, indexes[column] === -1 ? '' : normalizedField(record[indexes[column]])]),
    ) as CsvRow);
    return { rows, extraHeaders: headers.filter((header) => !QUESTION_IMPORT_COLUMNS.includes(header as never)) };
  }

  async preview(file: UploadedCsv, adminId: string) {
    await this.expireSessions();
    const { rows, extraHeaders } = this.parseCsv(file);
    const [examinations, subjects, topics, mappings, existingQuestions] = await Promise.all([
      this.db.examination.findMany({ select: { id: true, code: true, name: true, isActive: true } }),
      this.db.subject.findMany({ select: { id: true, code: true, name: true, isActive: true } }),
      this.db.topic.findMany({ select: { id: true, subjectId: true, name: true, isActive: true } }),
      this.db.examinationSubject.findMany({ select: { examinationId: true, subjectId: true, isActive: true } }),
      this.db.question.findMany({ select: { examinationId: true, subjectId: true, questionText: true } }),
    ]);
    const mappingByKey = new Map(mappings.map((mapping) => [`${mapping.examinationId}|${mapping.subjectId}`, mapping]));
    const databaseKeys = new Set(existingQuestions.map((question) => `${question.examinationId}|${question.subjectId}|${normalizedComparison(question.questionText)}`));
    const uploadKeys = new Set<string>();
    const validRows: NormalizedImportRow[] = [];
    const invalidRows: Array<{ rowNumber: number; data: Partial<NormalizedImportRow>; errors: string[]; errorCodes: string[] }> = [];

    for (const [index, row] of rows.entries()) {
      const rowNumber = index + 2;
      const issues: ImportIssue[] = [];
      const examLookup = normalizeCatalogueCode(row.exam);
      const subjectLookup = normalizeCatalogueCode(row.subject);
      const examination = examinations.find((item) => normalizeCatalogueCode(item.code) === examLookup || normalizedComparison(item.name) === normalizedComparison(row.exam));
      const subject = subjects.find((item) => normalizeCatalogueCode(item.code) === subjectLookup || normalizedComparison(item.name) === normalizedComparison(row.subject));
      if (!examination) issues.push(issue('IMPORT_EXAM_NOT_FOUND', 'Unknown examination code or name.'));
      if (!subject) issues.push(issue('IMPORT_SUBJECT_NOT_FOUND', 'Unknown subject code or name.'));
      if (examination && !isSupportedExaminationCode(examination.code)) {
        issues.push(issue('IMPORT_EXAM_UNSUPPORTED', 'Only WAEC, NECO, and JAMB examinations are accepted.'));
      }
      if (examination && !examination.isActive) issues.push(issue('IMPORT_EXAM_INACTIVE', 'The examination is inactive.'));
      if (subject && !subject.isActive) issues.push(issue('IMPORT_SUBJECT_INACTIVE', 'The subject is inactive.'));
      if (examination && subject) {
        const mapping = mappingByKey.get(`${examination.id}|${subject.id}`);
        if (!mapping) {
          issues.push(issue('EXAMINATION_SUBJECT_MAPPING_NOT_FOUND', 'The examination-subject mapping does not exist.'));
        } else if (!mapping.isActive) {
          issues.push(issue('EXAMINATION_SUBJECT_MAPPING_INACTIVE', 'The examination-subject mapping is inactive.'));
        }
      }

      let topic: (typeof topics)[number] | undefined;
      if (row.topic && subject) {
        topic = topics.find((item) => item.subjectId === subject.id && normalizedComparison(item.name) === normalizedComparison(row.topic));
        if (!topic) issues.push(issue('TOPIC_NOT_FOUND', 'Topic was not found within the selected subject.'));
        else if (!topic.isActive) issues.push(issue('TOPIC_INACTIVE', 'Topic is inactive.'));
      }

      let year: number | undefined;
      if (row.year) {
        year = Number(row.year);
        if (!Number.isInteger(year) || year < 1900 || year > new Date().getFullYear() + 1) {
          issues.push(issue('QUESTION_YEAR_INVALID', 'Year must be an integer between 1900 and next year.'));
          year = undefined;
        }
      }
      const difficulty = (row.difficulty || Difficulty.MEDIUM).toLocaleUpperCase('en-US') as Difficulty;
      if (!Object.values(Difficulty).includes(difficulty)) issues.push(issue('QUESTION_DIFFICULTY_INVALID', 'Difficulty must be EASY, MEDIUM, or HARD.'));
      const status = (row.status || QuestionStatus.DRAFT).toLocaleUpperCase('en-US') as QuestionStatus;
      if (status !== QuestionStatus.DRAFT && status !== QuestionStatus.PUBLISHED) {
        issues.push(issue('QUESTION_STATUS_INVALID', 'Status must be DRAFT or PUBLISHED.'));
      }
      const sourceType = normalizeCatalogueCode(row.source_type || 'ORIGINAL');
      if (!/^[A-Z][A-Z0-9_]{0,49}$/.test(sourceType)) {
        issues.push(issue('QUESTION_SOURCE_TYPE_INVALID', 'Source type must contain letters, numbers, or underscores.'));
      }
      if (row.paper.length > 100) issues.push(issue('QUESTION_PAPER_INVALID', 'Paper cannot exceed 100 characters.'));
      if (row.source_name.length > 250) issues.push(issue('QUESTION_SOURCE_NAME_INVALID', 'Source name cannot exceed 250 characters.'));
      if (row.source_reference.length > 250) issues.push(issue('QUESTION_SOURCE_REFERENCE_INVALID', 'Source reference cannot exceed 250 characters.'));

      const optionEntries = ['A', 'B', 'C', 'D'].map((label) => ({ label, optionText: row[`option_${label.toLocaleLowerCase('en-US')}` as keyof CsvRow] })).filter((option) => option.optionText);
      const correctLabel = row.correct_option.toLocaleUpperCase('en-US');
      const options = normalizeOptions(optionEntries.map((option) => ({ optionText: option.optionText, isCorrect: option.label === correctLabel })));
      issues.push(...questionShapeIssues(row.question, options));
      if (!['A', 'B', 'C', 'D'].includes(correctLabel) || !optionEntries.some((option) => option.label === correctLabel)) {
        if (!issues.some((entry) => entry.code === 'QUESTION_CORRECT_OPTION_INVALID')) {
          issues.push(issue('QUESTION_CORRECT_OPTION_INVALID', 'Correct option must identify one populated option from A to D.'));
        }
      }

      const normalized: Partial<NormalizedImportRow> = {
        rowNumber,
        examinationId: examination?.id,
        examinationCode: examination?.code,
        subjectId: subject?.id,
        subjectCode: subject?.code,
        topicId: topic?.id,
        topicName: topic?.name,
        year,
        paper: row.paper || undefined,
        difficulty,
        status: status as Exclude<QuestionStatus, 'ARCHIVED'>,
        questionText: normalizeQuestionText(row.question),
        explanation: row.explanation || undefined,
        sourceType,
        sourceName: row.source_name || undefined,
        sourceReference: row.source_reference || undefined,
        options,
      };
      if (examination && subject && row.question) {
        const key = `${examination.id}|${subject.id}|${normalizedComparison(row.question)}`;
        if (uploadKeys.has(key)) issues.push(issue('QUESTION_DUPLICATE_IN_FILE', 'Duplicate question in this CSV.'));
        else uploadKeys.add(key);
        if (databaseKeys.has(key)) issues.push(issue('QUESTION_DUPLICATE', 'Question already exists for this examination and subject.'));
      }
      if (issues.length) {
        invalidRows.push({ rowNumber, data: normalized, errors: issues.map((entry) => entry.message), errorCodes: issues.map((entry) => entry.code) });
      } else {
        validRows.push(normalized as NormalizedImportRow);
      }
    }

    const token = randomBytes(32).toString('hex');
    const session = await this.db.importSession.create({
      data: {
        tokenHash: this.hash(token),
        adminId,
        payload: validRows as unknown as Prisma.InputJsonValue,
        validCount: validRows.length,
        invalidCount: invalidRows.length,
        expiresAt: new Date(Date.now() + SESSION_LIFETIME_MS),
      },
      select: { id: true, expiresAt: true },
    });
    await this.audit.record(adminId, 'QUESTION_IMPORT_PREVIEW', 'ImportSession', session.id, {
      validCount: validRows.length,
      invalidCount: invalidRows.length,
      filename: file.originalname.replace(/[^A-Za-z0-9._-]/g, '_').slice(0, 120),
    });
    return {
      sessionId: session.id,
      token,
      expiresAt: session.expiresAt,
      validCount: validRows.length,
      invalidCount: invalidRows.length,
      validRows,
      invalidRows,
      warnings: extraHeaders.length ? [`Ignored unrecognized columns: ${extraHeaders.join(', ')}.`] : [],
    };
  }

  private async revalidate(transaction: Prisma.TransactionClient, rows: NormalizedImportRow[]) {
    const seen = new Set<string>();
    const insertable: NormalizedImportRow[] = [];
    let skipped = 0;
    for (const row of rows) {
      const shapeIssue = questionShapeIssues(row.questionText, row.options)[0];
      if (shapeIssue) throw importError(`Stored row ${row.rowNumber}: ${shapeIssue.message}`, shapeIssue.code);
      if (row.year !== undefined && (!Number.isInteger(row.year) || row.year < 1900 || row.year > new Date().getFullYear() + 1)) {
        throw importError(`Stored row ${row.rowNumber} has an invalid year.`, 'QUESTION_YEAR_INVALID');
      }
      if (!Object.values(Difficulty).includes(row.difficulty)) throw importError(`Stored row ${row.rowNumber} has an invalid difficulty.`, 'QUESTION_DIFFICULTY_INVALID');
      if (![QuestionStatus.DRAFT, QuestionStatus.PUBLISHED].includes(row.status)) {
        throw importError(`Stored row ${row.rowNumber} has an invalid status.`, 'QUESTION_STATUS_INVALID');
      }
      if (!/^[A-Z][A-Z0-9_]{0,49}$/.test(row.sourceType)) {
        throw importError(`Stored row ${row.rowNumber} has an invalid source type.`, 'QUESTION_SOURCE_TYPE_INVALID');
      }
      const mapping = await transaction.examinationSubject.findUnique({
        where: { examinationId_subjectId: { examinationId: row.examinationId, subjectId: row.subjectId } },
        include: {
          examination: { select: { code: true, isActive: true } },
          subject: { select: { isActive: true } },
        },
      });
      if (!mapping) throw importError(`Stored row ${row.rowNumber}: examination-subject mapping no longer exists.`, 'EXAMINATION_SUBJECT_MAPPING_NOT_FOUND');
      if (!isSupportedExaminationCode(mapping.examination.code)) {
        throw importError(`Stored row ${row.rowNumber}: examination is unsupported.`, 'IMPORT_EXAM_UNSUPPORTED');
      }
      if (!mapping.examination.isActive || !mapping.subject.isActive || !mapping.isActive) {
        throw importError(`Stored row ${row.rowNumber}: examination-subject mapping is inactive.`, 'EXAMINATION_SUBJECT_MAPPING_INACTIVE');
      }
      if (row.topicId) {
        const topic = await transaction.topic.findUnique({ where: { id: row.topicId }, select: { subjectId: true, isActive: true } });
        if (!topic) throw importError(`Stored row ${row.rowNumber}: topic no longer exists.`, 'TOPIC_NOT_FOUND');
        if (topic.subjectId !== row.subjectId) throw importError(`Stored row ${row.rowNumber}: topic belongs to another subject.`, 'TOPIC_SUBJECT_MISMATCH');
        if (!topic.isActive) throw importError(`Stored row ${row.rowNumber}: topic is inactive.`, 'TOPIC_INACTIVE');
      }
      const key = `${row.examinationId}|${row.subjectId}|${normalizedComparison(row.questionText)}`;
      if (seen.has(key)) throw importError(`Stored row ${row.rowNumber} is duplicated in the session.`, 'QUESTION_DUPLICATE_IN_FILE');
      seen.add(key);
      const candidates = await transaction.question.findMany({ where: { examinationId: row.examinationId, subjectId: row.subjectId }, select: { questionText: true } });
      if (candidates.some((candidate) => normalizedComparison(candidate.questionText) === normalizedComparison(row.questionText))) skipped += 1;
      else insertable.push(row);
    }
    return { insertable, skipped };
  }

  async confirm(token: string, adminId: string) {
    await this.expireSessions();
    const tokenHash = this.hash(token);
    const existing = await this.db.importSession.findUnique({ where: { tokenHash } });
    if (!existing) throw importError('Import session was not found.', 'IMPORT_SESSION_INVALID');
    if (existing.adminId !== adminId) throw new ForbiddenException({ message: 'This import session belongs to another administrator.', code: 'IMPORT_SESSION_FORBIDDEN' });
    if (existing.status === ImportStatus.EXPIRED || existing.expiresAt <= new Date()) throw importError('Import session has expired.', 'IMPORT_SESSION_EXPIRED');
    if (existing.status !== ImportStatus.PREVIEWED) throw new ConflictException({ message: 'Import session has already been consumed.', code: 'IMPORT_SESSION_REPLAYED' });

    const backup = await this.backups.create('PRE_IMPORT', adminId);
    return this.db.$transaction(async (transaction) => {
      const claimed = await transaction.importSession.updateMany({
        where: { id: existing.id, adminId, status: ImportStatus.PREVIEWED, expiresAt: { gt: new Date() } },
        data: { status: ImportStatus.CONFIRMED, consumedAt: new Date() },
      });
      if (claimed.count !== 1) throw new ConflictException({ message: 'Import session has already been consumed.', code: 'IMPORT_SESSION_REPLAYED' });
      const rows = existing.payload as unknown as NormalizedImportRow[];
      const { insertable, skipped } = await this.revalidate(transaction, rows);
      for (const row of insertable) {
        await transaction.question.create({
          data: {
            examinationId: row.examinationId,
            subjectId: row.subjectId,
            topicId: row.topicId,
            year: row.year,
            paper: row.paper,
            difficulty: row.difficulty,
            questionText: normalizeQuestionText(row.questionText),
            explanation: row.explanation,
            source: row.sourceName,
            sourceType: row.sourceType,
            sourceName: row.sourceName,
            sourceReference: row.sourceReference,
            status: row.status,
            options: { create: normalizeOptions(row.options) },
          },
        });
      }
      await transaction.auditLog.create({
        data: this.audit.data(
          { type: AuditActorType.ADMIN, id: adminId },
          'QUESTION_IMPORT_CONFIRM',
          'ImportSession',
          existing.id,
          { inserted: insertable.length, skipped, failed: 0, backupId: backup.id },
        ),
      });
      return { inserted: insertable.length, skipped, failed: 0 };
    });
  }
}
