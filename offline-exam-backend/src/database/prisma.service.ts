import { Injectable, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PrismaClient } from '@prisma/client';
import { access, mkdir } from 'fs/promises';
import { constants } from 'fs';
import { dirname } from 'path';
import { sqliteFilePath } from './sqlite-path';

@Injectable()
export class PrismaService extends PrismaClient implements OnModuleInit, OnModuleDestroy {
  constructor(private readonly config: ConfigService) {
    super({ log: config.get<string>('NODE_ENV') === 'development' ? ['warn', 'error'] : ['error'] });
  }

  async applySqlitePragmas() {
    await this.$queryRawUnsafe('PRAGMA foreign_keys = ON');
    await this.$queryRawUnsafe('PRAGMA journal_mode = WAL');
    await this.$queryRawUnsafe('PRAGMA busy_timeout = 5000');

    const foreignKeys = await this.$queryRawUnsafe<Array<{ foreign_keys: bigint }>>('PRAGMA foreign_keys');
    const journalMode = await this.$queryRawUnsafe<Array<{ journal_mode: string }>>('PRAGMA journal_mode');
    const busyTimeout = await this.$queryRawUnsafe<Array<{ timeout: bigint }>>('PRAGMA busy_timeout');
    if (Number(foreignKeys[0]?.foreign_keys) !== 1) throw new Error('SQLite foreign key enforcement could not be enabled');
    if (journalMode[0]?.journal_mode.toLowerCase() !== 'wal') throw new Error('SQLite WAL journal mode could not be enabled');
    if (Number(busyTimeout[0]?.timeout) !== 5000) throw new Error('SQLite busy timeout could not be configured');
  }

  async onModuleInit() {
    const directories = [
      'DATA_DIRECTORY',
      'IMPORT_DIRECTORY',
      'EXPORT_DIRECTORY',
      'BACKUP_DIRECTORY',
      'LOG_DIRECTORY',
    ].map((key) => this.config.getOrThrow<string>(key));
    directories.push(dirname(sqliteFilePath(this.config.getOrThrow<string>('DATABASE_URL'))));
    for (const directory of new Set(directories)) {
      await mkdir(directory, { recursive: true });
      await access(directory, constants.R_OK | constants.W_OK);
    }
    await this.$connect();
    await this.applySqlitePragmas();
  }

  async onModuleDestroy() {
    await this.$disconnect();
  }
}
