import { BadRequestException, ForbiddenException, Injectable, NotFoundException, Optional } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { AuditService } from '../../common/audit.service';
import { csvEscape } from '../../common/utils/csv';
import { PrismaService } from '../../database/prisma.service';
import type { Principal } from '../auth/auth.types';
import { AttemptsService } from '../attempts/attempt.service';
import { ResultExportQueryDto, ResultListQueryDto } from './result.dto';
import { RESULT_SELECT } from './result.select';

@Injectable()
export class ResultService {
  static readonly EXPORT_LIMIT = 10_000;
  constructor(
    private readonly db: PrismaService,
    private readonly audit: AuditService,
    @Optional() private readonly attempts?: AttemptsService,
  ) {}

  private bounds(query: Pick<ResultListQueryDto, 'from' | 'to'>) {
    const from = query.from ? new Date(query.from) : undefined;
    const to = query.to ? new Date(query.to) : undefined;
    if (from && to && from > to) {
      throw new BadRequestException({
        message: 'The from date must not be later than the to date.',
        code: 'DATE_RANGE_INVALID',
      });
    }
    return { from, to };
  }

  private where(
    query: Pick<ResultListQueryDto, 'studentId' | 'examinationId' | 'subjectId' | 'from' | 'to'>,
    principal: Principal,
  ): Prisma.ResultWhereInput {
    const { from, to } = this.bounds(query);
    return {
      attempt: {
        studentId: principal.role === 'STUDENT' ? principal.sub : query.studentId,
        examinationId: query.examinationId,
        subjectId: query.subjectId,
      },
      ...(from || to ? { createdAt: { gte: from, lte: to } } : {}),
    };
  }

  async list(query: ResultListQueryDto, principal: Principal) {
    await this.attempts?.finalizeExpiredForResults(principal, {
      examinationId: query.examinationId,
      subjectId: query.subjectId,
    });
    const where = this.where(query, principal);
    const [items, total] = await this.db.$transaction([
      this.db.result.findMany({
        where,
        select: RESULT_SELECT,
        orderBy: [{ [query.sortBy]: query.sortDirection }, { id: 'desc' }],
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
      }),
      this.db.result.count({ where }),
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

  async get(id: string, principal: Principal) {
    const result = await this.db.result.findUnique({ where: { id }, select: RESULT_SELECT });
    if (!result) throw new NotFoundException({ message: 'Result not found.', code: 'RESULT_NOT_FOUND' });
    if (principal.role === 'STUDENT' && result.attempt.student.id !== principal.sub) {
      throw new ForbiddenException({ message: 'You do not own this result.', code: 'FORBIDDEN' });
    }
    return result;
  }

  async statistics() {
    const startOfToday = new Date();
    startOfToday.setHours(0, 0, 0, 0);
    const [totalResults, average, submittedToday] = await this.db.$transaction([
      this.db.result.count(),
      this.db.result.aggregate({ _avg: { percentage: true } }),
      this.db.result.count({ where: { createdAt: { gte: startOfToday } } }),
    ]);
    return {
      totalResults,
      averagePercentage: average._avg.percentage ?? 0,
      submittedToday,
    };
  }

  async export(query: ResultExportQueryDto, adminId: string) {
    const where = this.where(query, { sub: adminId, role: 'ADMIN' });
    const rows = await this.db.result.findMany({
      where,
      select: RESULT_SELECT,
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: ResultService.EXPORT_LIMIT + 1,
    });
    if (rows.length > ResultService.EXPORT_LIMIT) {
      throw new BadRequestException({
        message: `The export exceeds ${ResultService.EXPORT_LIMIT.toLocaleString('en-US')} rows. Narrow the filters and try again.`,
        code: 'RESULT_EXPORT_LIMIT_EXCEEDED',
      });
    }
    const headers = [
      'Registration Number',
      'Student Name',
      'Class Level',
      'Examination',
      'Subject',
      'Score',
      'Total Questions',
      'Percentage',
      'Correct',
      'Incorrect',
      'Unanswered',
      'Started At',
      'Submitted At',
    ];
    const csv = [
      headers.map(csvEscape).join(','),
      ...rows.map((result) =>
        [
          result.attempt.student.registrationNumber,
          `${result.attempt.student.firstName} ${result.attempt.student.lastName}`,
          result.attempt.student.classLevel,
          result.attempt.examination.name,
          result.attempt.subject.name,
          result.score,
          result.attempt.totalQuestions,
          result.percentage.toFixed(2),
          result.correctAnswers,
          result.incorrectAnswers,
          result.unansweredQuestions,
          result.attempt.startedAt.toISOString(),
          result.attempt.submittedAt?.toISOString() ?? '',
        ].map(csvEscape).join(','),
      ),
    ].join('\r\n');
    const filters = {
      ...(query.studentId ? { studentId: query.studentId } : {}),
      ...(query.examinationId ? { examinationId: query.examinationId } : {}),
      ...(query.subjectId ? { subjectId: query.subjectId } : {}),
      ...(query.from ? { from: query.from } : {}),
      ...(query.to ? { to: query.to } : {}),
    };
    await this.audit.record(adminId, 'RESULT_EXPORT', 'Result', undefined, {
      filters,
      rowCount: rows.length,
      limit: ResultService.EXPORT_LIMIT,
    });
    return `\uFEFF${csv}\r\n`;
  }
}
