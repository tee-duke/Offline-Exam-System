const NODE_ENV_VALUES = ['development', 'test', 'production'] as const;
const QUESTION_SOURCE_MODES = ['LOCAL_ONLY', 'LOCAL_FIRST', 'ONLINE_FIRST', 'HYBRID'] as const;
type DirectoryKey =
  | 'DATA_DIRECTORY'
  | 'IMPORT_DIRECTORY'
  | 'EXPORT_DIRECTORY'
  | 'BACKUP_DIRECTORY'
  | 'LOG_DIRECTORY';

type Environment = Record<string, unknown>;

function stringValue(env: Environment, key: string, fallback?: string): string {
  const value = env[key] ?? fallback;
  if (typeof value !== 'string' || value.trim() === '') {
    throw new Error(`${key} must be a non-empty string`);
  }
  if (value.includes('\0')) throw new Error(`${key} contains an invalid null character`);
  return value.trim();
}

function integerValue(env: Environment, key: string, fallback: number, min: number, max: number): number {
  const raw = env[key] ?? fallback;
  const value = typeof raw === 'number' ? raw : Number(raw);
  if (!Number.isInteger(value) || value < min || value > max) {
    throw new Error(`${key} must be an integer between ${min} and ${max}`);
  }
  return value;
}

function clampedIntegerValue(env: Environment, key: string, fallback: number, min: number, max: number): number {
  const raw = env[key] ?? fallback;
  const value = typeof raw === 'number' ? raw : Number(raw);
  if (!Number.isInteger(value)) throw new Error(`${key} must be an integer`);
  return Math.min(max, Math.max(min, value));
}

function optionalStringValue(env: Environment, key: string): string {
  const value = env[key];
  if (value === undefined || value === null) return '';
  if (typeof value !== 'string' || value.includes('\0')) {
    throw new Error(`${key} must be a valid string`);
  }
  return value.trim();
}

function booleanValue(env: Environment, key: string, fallback: boolean): boolean {
  const raw = env[key] ?? String(fallback);
  if (raw === true || raw === 'true') return true;
  if (raw === false || raw === 'false') return false;
  throw new Error(`${key} must be true or false`);
}

export function validateEnv(env: Environment) {
  const nodeEnv = stringValue(env, 'NODE_ENV', 'development');
  if (!NODE_ENV_VALUES.includes(nodeEnv as (typeof NODE_ENV_VALUES)[number])) {
    throw new Error(`NODE_ENV must be one of: ${NODE_ENV_VALUES.join(', ')}`);
  }

  const host = stringValue(env, 'HOST', '0.0.0.0');
  if (!/^(?:[a-zA-Z0-9.-]+|\[[a-fA-F0-9:]+\]|[a-fA-F0-9:]+)$/.test(host)) {
    throw new Error('HOST must be a valid hostname or IP address');
  }

  const databaseUrl = stringValue(env, 'DATABASE_URL');
  if (!databaseUrl.startsWith('file:')) throw new Error('DATABASE_URL must be a SQLite file: URL');

  const jwtSecret = stringValue(env, 'JWT_SECRET');
  if (jwtSecret.length < 32) throw new Error('JWT_SECRET must contain at least 32 characters');
  const jwtExpiresIn = stringValue(env, 'JWT_EXPIRES_IN', '8h');
  if (!/^\d+(?:ms|s|m|h|d|w)$/.test(jwtExpiresIn)) {
    throw new Error('JWT_EXPIRES_IN must be a duration such as 30m, 8h, or 7d');
  }

  const adminPassword = stringValue(env, 'DEFAULT_ADMIN_PASSWORD');
  if (adminPassword.length < 12) throw new Error('DEFAULT_ADMIN_PASSWORD must contain at least 12 characters');

  const dataDirectory = stringValue(env, 'DATA_DIRECTORY', './data');
  const directories: Record<DirectoryKey, string> = {
    DATA_DIRECTORY: dataDirectory,
    IMPORT_DIRECTORY: stringValue(env, 'IMPORT_DIRECTORY', `${dataDirectory}/imports`),
    EXPORT_DIRECTORY: stringValue(env, 'EXPORT_DIRECTORY', `${dataDirectory}/exports`),
    BACKUP_DIRECTORY: stringValue(env, 'BACKUP_DIRECTORY', `${dataDirectory}/backups`),
    LOG_DIRECTORY: stringValue(env, 'LOG_DIRECTORY', `${dataDirectory}/logs`),
  };

  const corsOrigins = stringValue(env, 'CORS_ORIGINS', 'http://localhost:5173')
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean);
  if (corsOrigins.includes('*')) throw new Error('CORS_ORIGINS must not contain a wildcard');
  for (const origin of corsOrigins) {
    try {
      const parsed = new URL(origin);
      if (!['http:', 'https:'].includes(parsed.protocol) || parsed.origin !== origin) throw new Error();
    } catch {
      throw new Error(`CORS_ORIGINS contains an invalid origin: ${origin}`);
    }
  }

  const appVersion = stringValue(env, 'APP_VERSION', '1.0.0');
  if (!/^\d+\.\d+\.\d+(?:[-+][0-9A-Za-z.-]+)?$/.test(appVersion)) {
    throw new Error('APP_VERSION must be a semantic version such as 1.0.0');
  }

  const alocBaseUrl = stringValue(env, 'ALOC_BASE_URL', 'https://dev.aloc.com.ng/api/v1').replace(/\/+$/, '');
  try {
    const parsed = new URL(alocBaseUrl);
    if (!['http:', 'https:'].includes(parsed.protocol)) throw new Error();
  } catch {
    throw new Error('ALOC_BASE_URL must be a valid HTTP or HTTPS URL');
  }
  const externalQuestionProvider = stringValue(env, 'EXTERNAL_QUESTION_PROVIDER', 'ALOC').toUpperCase();
  if (externalQuestionProvider !== 'ALOC') throw new Error('EXTERNAL_QUESTION_PROVIDER must be ALOC');
  const questionSourceMode = stringValue(env, 'QUESTION_SOURCE_MODE', 'HYBRID').toUpperCase();
  if (!QUESTION_SOURCE_MODES.includes(questionSourceMode as (typeof QUESTION_SOURCE_MODES)[number])) {
    throw new Error('INVALID_QUESTION_SOURCE_MODE');
  }

  return {
    ...env,
    NODE_ENV: nodeEnv,
    HOST: host,
    PORT: integerValue(env, 'PORT', 5000, 1, 65535),
    DATABASE_URL: databaseUrl,
    JWT_SECRET: jwtSecret,
    JWT_EXPIRES_IN: jwtExpiresIn,
    DEFAULT_ADMIN_USERNAME: stringValue(env, 'DEFAULT_ADMIN_USERNAME'),
    DEFAULT_ADMIN_PASSWORD: adminPassword,
    ...directories,
    MAX_QUESTION_IMPORT_SIZE_MB: integerValue(env, 'MAX_QUESTION_IMPORT_SIZE_MB', 10, 1, 1024),
    APP_VERSION: appVersion,
    CORS_ORIGINS: corsOrigins.join(','),
    COOKIE_SECURE: booleanValue(env, 'COOKIE_SECURE', false),
    ALOC_ENABLED: booleanValue(env, 'ALOC_ENABLED', false),
    ALOC_BASE_URL: alocBaseUrl,
    ALOC_ACCESS_TOKEN: optionalStringValue(env, 'ALOC_ACCESS_TOKEN'),
    ALOC_TIMEOUT_MS: clampedIntegerValue(env, 'ALOC_TIMEOUT_MS', 8_000, 500, 30_000),
    ALOC_MAX_RETRIES: integerValue(env, 'ALOC_MAX_RETRIES', 1, 0, 1),
    EXTERNAL_QUESTION_PROVIDER: externalQuestionProvider,
    QUESTION_SOURCE_MODE: questionSourceMode,
    HYBRID_LOCAL_PERCENTAGE: clampedIntegerValue(env, 'HYBRID_LOCAL_PERCENTAGE', 60, 0, 100),
  };
}
