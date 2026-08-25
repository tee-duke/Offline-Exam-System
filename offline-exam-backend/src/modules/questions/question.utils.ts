export function normalizeQuestionText(value: string) {
  return value.normalize('NFKC').trim().replace(/\s+/g, ' ');
}

export function normalizedComparison(value: string) {
  return normalizeQuestionText(value).toLocaleLowerCase('en-US');
}

export function normalizeOptions(
  options: Array<{ optionText: string; isCorrect: boolean }>,
) {
  return options.map((option, index) => ({
    label: String.fromCharCode(65 + index),
    optionText: normalizeQuestionText(option.optionText),
    isCorrect: option.isCorrect,
    position: index + 1,
  }));
}

export type NormalizedQuestionOption = ReturnType<typeof normalizeOptions>[number];

export type QuestionShapeIssue = { code: string; message: string };

/** Shared by manual question creation and CSV import. */
export function questionShapeIssues(questionText: string, options: NormalizedQuestionOption[]): QuestionShapeIssue[] {
  const issues: QuestionShapeIssue[] = [];
  if (normalizeQuestionText(questionText).length < 5) {
    issues.push({ code: 'QUESTION_TEXT_INVALID', message: 'Question text must contain at least 5 characters.' });
  }
  if (options.length < 2) {
    issues.push({ code: 'QUESTION_OPTIONS_TOO_FEW', message: 'At least two options are required.' });
  }
  if (options.some((option) => !option.optionText)) {
    issues.push({ code: 'QUESTION_OPTION_EMPTY', message: 'Question options cannot be empty.' });
  }
  if (options.filter((option) => option.isCorrect).length !== 1) {
    issues.push({ code: 'QUESTION_CORRECT_OPTION_INVALID', message: 'Exactly one option must be marked correct.' });
  }
  const comparison = options.map((option) => normalizedComparison(option.optionText));
  if (new Set(comparison).size !== comparison.length) {
    issues.push({ code: 'QUESTION_OPTION_DUPLICATE', message: 'Option text must be unique within a question.' });
  }
  return issues;
}

export function studentSafeSnapshotOptions(value: unknown) {
  if (!Array.isArray(value)) return [];
  return value.flatMap((option) => {
    if (!option || typeof option !== 'object') return [];
    const candidate = option as Record<string, unknown>;
    if (
      typeof candidate.id !== 'string' ||
      typeof candidate.label !== 'string' ||
      typeof candidate.optionText !== 'string'
    ) {
      return [];
    }
    return [{ id: candidate.id, label: candidate.label, optionText: candidate.optionText }];
  });
}
