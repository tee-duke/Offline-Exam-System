import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { randomInt } from 'crypto';
import { AlocProvider } from './providers/aloc/aloc.provider';
import type {
  QuestionSourceMode,
} from './types/question-provider.types';
import type { NormalizedQuestion } from './types/normalized-question.types';

type SelectionRequest = {
  examinationCode: 'WAEC' | 'NECO' | 'JAMB';
  subjectCode: string;
  questionCount: number;
};

export type QuestionSelection = {
  questions: NormalizedQuestion[];
  sourceMode: QuestionSourceMode;
  localAvailable: number;
  externalEnabled: boolean;
  externalSupported: boolean;
  externalAttempted: boolean;
  externalFailureCode?: string;
};

function shuffle<T>(values: T[]) {
  const shuffled = [...values];
  for (let index = shuffled.length - 1; index > 0; index -= 1) {
    const swapIndex = randomInt(index + 1);
    [shuffled[index], shuffled[swapIndex]] = [shuffled[swapIndex], shuffled[index]];
  }
  return shuffled;
}

function unique(values: NormalizedQuestion[], excluded = new Set<string>()) {
  const result: NormalizedQuestion[] = [];
  const fingerprints = new Set(excluded);
  for (const question of values) {
    if (fingerprints.has(question.fingerprint)) continue;
    fingerprints.add(question.fingerprint);
    result.push(question);
  }
  return result;
}

@Injectable()
export class QuestionSourceService {
  constructor(
    private readonly config: ConfigService,
    private readonly provider: AlocProvider,
  ) {}

  capabilities(examinationCode: string, subjectCode: string) {
    const sourceMode = this.config.getOrThrow<QuestionSourceMode>('QUESTION_SOURCE_MODE');
    return {
      sourceMode,
      externalEnabled: this.provider.isEnabled(),
      externalSupported: this.provider.supports(examinationCode, subjectCode),
      hybridLocalPercentage: this.config.getOrThrow<number>('HYBRID_LOCAL_PERCENTAGE'),
    };
  }

  private async external(
    request: SelectionRequest,
    target: number,
    excluded: Set<string>,
  ) {
    let failureCode: string | undefined;
    try {
      const batch = await this.provider.getQuestions({
        examinationCode: request.examinationCode,
        subjectCode: request.subjectCode,
        limit: target,
      });
      const questions = shuffle(unique(batch, excluded)).slice(0, target);
      return { questions, attempted: true, failureCode };
    } catch (error) {
      failureCode = error && typeof error === 'object' && 'code' in error
        ? String(error.code)
        : 'EXTERNAL_PROVIDER_UNAVAILABLE';
      return { questions: [], attempted: true, failureCode };
    }
  }

  async select(
    request: SelectionRequest,
    localCandidates: NormalizedQuestion[],
    localAvailable: number,
  ): Promise<QuestionSelection> {
    const capabilities = this.capabilities(request.examinationCode, request.subjectCode);
    const local = shuffle(unique(localCandidates));
    const canUseExternal =
      capabilities.sourceMode !== 'LOCAL_ONLY' &&
      capabilities.externalEnabled &&
      capabilities.externalSupported;
    let selectedLocal: NormalizedQuestion[] = [];
    let externalTarget = 0;

    if (capabilities.sourceMode === 'ONLINE_FIRST' && canUseExternal) {
      externalTarget = request.questionCount;
    } else if (capabilities.sourceMode === 'HYBRID' && canUseExternal) {
      const requestedLocal = Math.round(
        request.questionCount * capabilities.hybridLocalPercentage / 100,
      );
      selectedLocal = local.slice(0, requestedLocal);
      externalTarget = request.questionCount - selectedLocal.length;
    } else {
      selectedLocal = local.slice(0, request.questionCount);
      if (canUseExternal) externalTarget = request.questionCount - selectedLocal.length;
    }

    const excluded = new Set(selectedLocal.map((question) => question.fingerprint));
    const externalResult = externalTarget > 0
      ? await this.external(request, externalTarget, excluded)
      : { questions: [], attempted: false, failureCode: undefined };
    let combined = unique([...selectedLocal, ...externalResult.questions]);
    if (combined.length < request.questionCount) {
      const used = new Set(combined.map((question) => question.fingerprint));
      combined = unique([
        ...combined,
        ...local.filter((question) => !used.has(question.fingerprint)),
      ]).slice(0, request.questionCount);
    }
    if (
      combined.length < request.questionCount &&
      canUseExternal &&
      externalTarget === 0
    ) {
      const replacement = await this.external(
        request,
        request.questionCount - combined.length,
        new Set(combined.map((question) => question.fingerprint)),
      );
      combined = unique([...combined, ...replacement.questions]).slice(0, request.questionCount);
      externalResult.attempted ||= replacement.attempted;
      externalResult.failureCode ??= replacement.failureCode;
    }

    return {
      questions: shuffle(combined).slice(0, request.questionCount),
      sourceMode: capabilities.sourceMode,
      localAvailable,
      externalEnabled: capabilities.externalEnabled,
      externalSupported: capabilities.externalSupported,
      externalAttempted: externalResult.attempted,
      externalFailureCode: externalResult.failureCode,
    };
  }
}
