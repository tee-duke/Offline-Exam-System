import { validateEnv } from '../src/config/env';

const valid = {
  DATABASE_URL: 'file:./test.db',
  JWT_SECRET: 'a-secure-test-secret-that-is-long-enough',
  DEFAULT_ADMIN_USERNAME: 'admin',
  DEFAULT_ADMIN_PASSWORD: 'StrongPassword1',
};

describe('environment validation', () => {
  it('applies safe backend defaults and derived directories', () => {
    expect(validateEnv(valid)).toMatchObject({
      NODE_ENV: 'development',
      HOST: '0.0.0.0',
      PORT: 5000,
      JWT_EXPIRES_IN: '8h',
      DATA_DIRECTORY: './data',
      IMPORT_DIRECTORY: './data/imports',
      MAX_QUESTION_IMPORT_SIZE_MB: 10,
      APP_VERSION: '1.0.0',
    });
  });

  it.each([
    [{ ...valid, PORT: '0' }, 'PORT must be an integer'],
    [{ ...valid, JWT_SECRET: 'short' }, 'JWT_SECRET must contain at least 32'],
    [{ ...valid, DATABASE_URL: 'postgres://localhost/exam' }, 'DATABASE_URL must be a SQLite'],
    [{ ...valid, CORS_ORIGINS: '*' }, 'must not contain a wildcard'],
    [{ ...valid, JWT_EXPIRES_IN: 'tomorrow' }, 'JWT_EXPIRES_IN must be a duration'],
    [{ ...valid, DEFAULT_ADMIN_PASSWORD: 'short' }, 'DEFAULT_ADMIN_PASSWORD must contain at least 12'],
  ])('fails fast for invalid configuration', (environment, message) => {
    expect(() => validateEnv(environment)).toThrow(message);
  });
});
