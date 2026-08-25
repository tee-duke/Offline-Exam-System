import { isAbsolute, resolve } from 'path';

export function sqliteFilePath(databaseUrl: string) {
  const raw = decodeURIComponent(databaseUrl.replace(/^file:/, '').split('?')[0]);
  if (!raw) throw new Error('DATABASE_URL must identify a SQLite database file');
  // Prisma resolves relative SQLite URLs from the directory containing schema.prisma.
  return isAbsolute(raw) ? raw : resolve(process.cwd(), 'prisma', raw);
}
