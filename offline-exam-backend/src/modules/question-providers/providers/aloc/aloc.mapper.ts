import { QuestionNormalizerService } from '../../question-normalizer.service';
import type { NormalizedQuestion } from '../../types/normalized-question.types';
import type { AlocQuestion } from './aloc.types';

function text(value: unknown) {
  return typeof value === 'string'
    ? value.normalize('NFKC').trim().replace(/\s+/g, ' ')
    : '';
}

export function mapAlocQuestion(
  value: AlocQuestion,
  examinationCode: 'WAEC' | 'NECO' | 'JAMB',
  subjectCode: string,
  expectedExamType: string,
  expectedSubject: string,
  normalizer: QuestionNormalizerService,
): NormalizedQuestion | null {
  const sourceQuestionId = text(value.id);
  const questionText = text(value.text);
  const answer = text(value.correctAnswer).toUpperCase();
  if (
    !sourceQuestionId ||
    text(value.examType).toLocaleLowerCase('en-US') !== expectedExamType ||
    text(value.subject).toLocaleLowerCase('en-US') !== expectedSubject ||
    text(value.imageUrl)
  ) {
    return null;
  }
  if (!value.options || typeof value.options !== 'object' || Array.isArray(value.options)) return null;
  const options = Object.entries(value.options as Record<string, unknown>)
    .map(([label, optionText]) => ({ label: label.trim().toUpperCase(), text: text(optionText) }))
    .filter((option) => /^[A-E]$/.test(option.label) && option.text)
    .sort((left, right) => left.label.localeCompare(right.label));
  const uniqueOptions = new Set(options.map((option) => option.text.toLocaleLowerCase('en-US')));
  if (
    !questionText ||
    options.length < 2 ||
    uniqueOptions.size !== options.length ||
    !options.some((option) => option.label === answer)
  ) {
    return null;
  }
  const year = typeof value.year === 'number' && Number.isInteger(value.year)
    ? value.year
    : undefined;
  return normalizer.external({
    source: 'ALOC',
    sourceQuestionId,
    examinationCode,
    subjectCode,
    year,
    section: text(value.section) || undefined,
    questionText,
    options,
    correctOption: answer,
  });
}
