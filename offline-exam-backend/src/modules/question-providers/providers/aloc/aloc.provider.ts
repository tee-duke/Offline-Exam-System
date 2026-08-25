import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { QuestionNormalizerService } from '../../question-normalizer.service';
import {
  ExternalProviderError,
  type ExternalQuestionProvider,
  type ExternalQuestionRequest,
} from '../../types/question-provider.types';
import type { NormalizedQuestion } from '../../types/normalized-question.types';
import { mapAlocQuestion } from './aloc.mapper';
import type { AlocQuestion, AlocResponse } from './aloc.types';

export const ALOC_EXAM_TYPES: Record<string, string> = {
  JAMB: 'jamb',
  WAEC: 'waec',
  NECO: 'neco',
};

export const ALOC_SUBJECTS: Record<string, string> = {
  MATH: 'mathematics',
  ENGLISH: 'english-language',
  USE_OF_ENGLISH: 'english-language',
  COMMERCE: 'commerce',
  FINANCIAL_ACCOUNTING: 'accounting',
  BIOLOGY: 'biology',
  PHYSICS: 'physics',
  CHEMISTRY: 'chemistry',
  LITERATURE_ENGLISH: 'literature-in-english',
  GOVERNMENT: 'government',
  CRS: 'christian-religious-studies',
  GEOGRAPHY: 'geography',
  ECONOMICS: 'economics',
  CIVIC_EDUCATION: 'civic-education',
};

const ALOC_SUPPORTED_SUBJECTS: Record<string, Set<string>> = {
  JAMB: new Set([
    'MATH',
    'USE_OF_ENGLISH',
    'COMMERCE',
    'FINANCIAL_ACCOUNTING',
    'BIOLOGY',
    'PHYSICS',
    'CHEMISTRY',
    'LITERATURE_ENGLISH',
    'GOVERNMENT',
    'CRS',
    'GEOGRAPHY',
    'ECONOMICS',
  ]),
  WAEC: new Set([
    'MATH',
    'COMMERCE',
    'FINANCIAL_ACCOUNTING',
    'LITERATURE_ENGLISH',
    'GOVERNMENT',
    'CRS',
    'GEOGRAPHY',
    'ECONOMICS',
    'CIVIC_EDUCATION',
  ]),
  NECO: new Set(['COMMERCE', 'GOVERNMENT', 'CIVIC_EDUCATION']),
};

@Injectable()
export class AlocProvider implements ExternalQuestionProvider, OnModuleInit {
  private readonly logger = new Logger(AlocProvider.name);

  constructor(
    private readonly config: ConfigService,
    private readonly normalizer: QuestionNormalizerService,
  ) {}

  onModuleInit() {
    if (this.config.getOrThrow<boolean>('ALOC_ENABLED') && !this.hasToken()) {
      this.logger.warn({
        provider: 'ALOC',
        fallbackReason: 'ALOC_ACCESS_TOKEN is not configured; external questions are disabled.',
      });
    }
  }

  private hasToken() {
    return Boolean(this.config.get<string>('ALOC_ACCESS_TOKEN')?.trim());
  }

  isEnabled() {
    return this.config.getOrThrow<boolean>('ALOC_ENABLED') &&
      this.config.getOrThrow<string>('EXTERNAL_QUESTION_PROVIDER') === 'ALOC' &&
      this.hasToken();
  }

  supports(examinationCode: string, subjectCode: string) {
    return Boolean(
      ALOC_EXAM_TYPES[examinationCode] &&
      ALOC_SUBJECTS[subjectCode] &&
      ALOC_SUPPORTED_SUBJECTS[examinationCode]?.has(subjectCode),
    );
  }

  private errorForStatus(status: number) {
    if (status === 429) {
      return new ExternalProviderError('ALOC quota was exceeded.', 'EXTERNAL_PROVIDER_QUOTA_EXCEEDED', status);
    }
    if ([400, 401, 403, 404].includes(status)) {
      return new ExternalProviderError('ALOC could not provide matching questions.', 'EXTERNAL_PROVIDER_UNAVAILABLE', status);
    }
    return new ExternalProviderError('ALOC request failed.', 'EXTERNAL_PROVIDER_UNAVAILABLE', status);
  }

  private async request(url: URL) {
    const response = await fetch(url, {
      headers: {
        Accept: 'application/json',
        'X-API-Key': this.config.getOrThrow<string>('ALOC_ACCESS_TOKEN'),
      },
      signal: AbortSignal.timeout(this.config.getOrThrow<number>('ALOC_TIMEOUT_MS')),
    });
    if (!response.ok) throw this.errorForStatus(response.status);
    try {
      const payload: unknown = await response.json();
      if (!payload || typeof payload !== 'object' || Array.isArray(payload)) throw new Error();
      return { payload, status: response.status };
    } catch (error) {
      if (error instanceof ExternalProviderError) throw error;
      throw new ExternalProviderError(
        'ALOC returned malformed JSON.',
        'EXTERNAL_PROVIDER_INVALID_RESPONSE',
        response.status,
      );
    }
  }

  private async fetchQuestionPage(subject: string, examType: string, cursor?: string) {
    const baseUrl = this.config.getOrThrow<string>('ALOC_BASE_URL');
    const url = new URL(`${baseUrl}/questions`);
    url.searchParams.set('subject', subject);
    url.searchParams.set('examType', examType);
    url.searchParams.set('limit', '50');
    if (cursor) url.searchParams.set('cursor', cursor);
    const response = await this.request(url);
    const payload = response.payload as AlocResponse;
    if (!Array.isArray(payload.data)) {
      throw new ExternalProviderError(
        'ALOC returned an invalid response.',
        'EXTERNAL_PROVIDER_INVALID_RESPONSE',
        response.status,
      );
    }
    const hasMore = payload.pagination?.hasMore === true;
    const nextCursor = typeof payload.pagination?.nextCursor === 'string'
      ? payload.pagination.nextCursor.trim()
      : undefined;
    if (hasMore && !nextCursor) {
      throw new ExternalProviderError(
        'ALOC returned invalid pagination.',
        'EXTERNAL_PROVIDER_INVALID_RESPONSE',
        response.status,
      );
    }
    return {
      questions: payload.data as AlocQuestion[],
      nextCursor,
      hasMore,
      status: response.status,
    };
  }

  async getQuestions(request: ExternalQuestionRequest): Promise<NormalizedQuestion[]> {
    if (!this.isEnabled()) {
      throw new ExternalProviderError('ALOC is disabled.', 'EXTERNAL_PROVIDER_DISABLED');
    }
    if (!this.supports(request.examinationCode, request.subjectCode)) {
      throw new ExternalProviderError(
        'ALOC does not support this examination and subject.',
        'EXTERNAL_PROVIDER_UNSUPPORTED_SUBJECT',
      );
    }
    const limit = Math.min(100, Math.max(1, request.limit));
    const subjectSlug = ALOC_SUBJECTS[request.subjectCode];
    const examType = ALOC_EXAM_TYPES[request.examinationCode];
    const retries = this.config.getOrThrow<number>('ALOC_MAX_RETRIES');
    let lastError: ExternalProviderError | undefined;

    for (let attempt = 0; attempt <= retries; attempt += 1) {
      const startedAt = Date.now();
      try {
        const examinationCode = request.examinationCode as 'WAEC' | 'NECO' | 'JAMB';
        const questions: NormalizedQuestion[] = [];
        const fingerprints = new Set<string>();
        let cursor: string | undefined;
        let pages = 0;
        let responseStatus = 200;
        do {
          const response = await this.fetchQuestionPage(subjectSlug, examType, cursor);
          responseStatus = response.status;
          pages += 1;
          for (const question of response.questions) {
            const normalized = mapAlocQuestion(
              question,
              examinationCode,
              request.subjectCode,
              examType,
              subjectSlug,
              this.normalizer,
            );
            if (!normalized || fingerprints.has(normalized.fingerprint)) continue;
            fingerprints.add(normalized.fingerprint);
            questions.push(normalized);
          }
          cursor = response.hasMore ? response.nextCursor : undefined;
        } while (cursor && questions.length < limit && pages < 5);
        this.logger.log({
          provider: 'ALOC',
          examination: request.examinationCode,
          subject: request.subjectCode,
          requestedCount: limit,
          acceptedCount: questions.length,
          pages,
          responseStatus,
          durationMs: Date.now() - startedAt,
        });
        return questions;
      } catch (error) {
        lastError = error instanceof ExternalProviderError
          ? error
          : new ExternalProviderError('ALOC is unreachable.', 'EXTERNAL_PROVIDER_UNAVAILABLE');
        this.logger.warn({
          provider: 'ALOC',
          examination: request.examinationCode,
          subject: request.subjectCode,
          requestedCount: limit,
          responseStatus: lastError.status,
          durationMs: Date.now() - startedAt,
          fallbackReason: lastError.code,
          attempt: attempt + 1,
        });
        if (lastError.status && lastError.status < 500) break;
      }
    }
    throw lastError ?? new ExternalProviderError('ALOC is unavailable.', 'EXTERNAL_PROVIDER_UNAVAILABLE');
  }
}
