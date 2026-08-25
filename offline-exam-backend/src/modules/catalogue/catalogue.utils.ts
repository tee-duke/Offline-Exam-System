export const SUPPORTED_EXAMINATION_CODES = ['WAEC', 'NECO', 'JAMB'] as const;

export function isSupportedExaminationCode(value: string) {
  return SUPPORTED_EXAMINATION_CODES.includes(value as (typeof SUPPORTED_EXAMINATION_CODES)[number]);
}

export function normalizeCatalogueCode(value: string) {
  return value.trim().replace(/[\s-]+/g, '_').toUpperCase();
}

export function normalizeCatalogueText(value: string) {
  return value.trim().replace(/\s+/g, ' ');
}
