export function normalizeRegistrationNumber(value: string) {
  return value.trim().replace(/\s+/g, '').toUpperCase();
}
