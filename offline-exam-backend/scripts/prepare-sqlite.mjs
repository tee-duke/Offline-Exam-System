import { closeSync, mkdirSync, openSync } from 'node:fs';
import { dirname, isAbsolute, resolve } from 'node:path';

const databaseUrl = process.env.DATABASE_URL;

if (!databaseUrl) {
  throw new Error('DATABASE_URL is required');
}

if (!databaseUrl.startsWith('file:')) {
  throw new Error('DATABASE_URL must be a SQLite file: URL');
}

const rawPath = databaseUrl.slice('file:'.length).split('?')[0];
if (!rawPath || rawPath === ':memory:') process.exit(0);

const decodedPath = decodeURIComponent(rawPath);
const databasePath = isAbsolute(decodedPath)
  ? decodedPath
  : resolve(process.cwd(), 'prisma', decodedPath);

mkdirSync(dirname(databasePath), { recursive: true });
closeSync(openSync(databasePath, 'a', 0o600));
