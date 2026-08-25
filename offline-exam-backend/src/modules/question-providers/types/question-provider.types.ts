import type { NormalizedQuestion } from './normalized-question.types';

export const QUESTION_SOURCE_MODES = [
  'LOCAL_ONLY',
  'LOCAL_FIRST',
  'ONLINE_FIRST',
  'HYBRID',
] as const;

export type QuestionSourceMode = (typeof QUESTION_SOURCE_MODES)[number];

export type ExternalQuestionRequest = {
  examinationCode: string;
  subjectCode: string;
  limit: number;
};

export interface ExternalQuestionProvider {
  getQuestions(request: ExternalQuestionRequest): Promise<NormalizedQuestion[]>;
  supports(examinationCode: string, subjectCode: string): boolean;
}

export class ExternalProviderError extends Error {
  constructor(
    message: string,
    readonly code:
      | 'EXTERNAL_PROVIDER_DISABLED'
      | 'EXTERNAL_PROVIDER_UNAVAILABLE'
      | 'EXTERNAL_PROVIDER_UNSUPPORTED_SUBJECT'
      | 'EXTERNAL_PROVIDER_INVALID_RESPONSE'
      | 'EXTERNAL_PROVIDER_QUOTA_EXCEEDED',
    readonly status?: number,
  ) {
    super(message);
    this.name = 'ExternalProviderError';
  }
}
