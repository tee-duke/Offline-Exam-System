import { Injectable } from '@nestjs/common';
import { createHash } from 'crypto';
import type {
  LocalQuestionCandidate,
  NormalizedQuestion,
} from './types/normalized-question.types';

function normalizedFingerprintText(value: string) {
  return value
    .normalize('NFKC')
    .trim()
    .replace(/\s+/g, ' ')
    .replace(/\s+([,.;:!?])/g, '$1')
    .toLocaleLowerCase('en-US');
}

export function questionFingerprint(input: {
  examinationCode: string;
  subjectCode: string;
  questionText: string;
  options: Array<{ text: string }>;
}) {
  const value = [
    input.examinationCode,
    input.subjectCode,
    input.questionText,
    ...input.options.map((option) => option.text),
  ]
    .map(normalizedFingerprintText)
    .join('\u001f');
  return createHash('sha256').update(value).digest('hex');
}

@Injectable()
export class QuestionNormalizerService {
  local(
    question: LocalQuestionCandidate,
    examinationCode: 'WAEC' | 'NECO' | 'JAMB',
    subjectCode: string,
  ): NormalizedQuestion | null {
    const questionText = question.questionText.normalize('NFKC').trim().replace(/\s+/g, ' ');
    const orderedOptions = [...question.options]
      .sort((left, right) => left.position - right.position)
      .map((option) => ({
        sourceOptionId: option.id,
        label: option.label.trim().toUpperCase(),
        text: option.optionText.normalize('NFKC').trim().replace(/\s+/g, ' '),
        isCorrect: option.isCorrect,
      }))
      .filter((option) => option.text);
    const correct = orderedOptions.filter((option) => option.isCorrect);
    if (!questionText || orderedOptions.length < 2 || correct.length !== 1) return null;
    if (!orderedOptions.some((option) => option.label === correct[0].label)) return null;
    const options = orderedOptions.map((option) => ({
      sourceOptionId: option.sourceOptionId,
      label: option.label,
      text: option.text,
    }));
    return {
      source: 'LOCAL',
      sourceQuestionId: question.id,
      localQuestionId: question.id,
      examinationCode,
      subjectCode,
      year: question.year ?? undefined,
      questionText,
      options,
      correctOption: correct[0].label,
      explanation: question.explanation?.trim() || undefined,
      fingerprint: questionFingerprint({ examinationCode, subjectCode, questionText, options }),
    };
  }

  external(input: Omit<NormalizedQuestion, 'fingerprint'>): NormalizedQuestion {
    return {
      ...input,
      fingerprint: questionFingerprint(input),
    };
  }
}
