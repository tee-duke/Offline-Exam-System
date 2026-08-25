import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { JwtModule } from '@nestjs/jwt';
import { ServeStaticModule } from '@nestjs/serve-static';
import { LoggerModule } from 'nestjs-pino';
import { randomUUID } from 'crypto';
import type { IncomingMessage, ServerResponse } from 'http';
import { join } from 'path';
import { PrismaService } from './database/prisma.service';
import { validateEnv } from './config/env';
import { AuthController, AuthGuard, AuthService, LoginLimiter } from './modules/auth/auth';
import { AttemptsController, AttemptsService } from './modules/attempts/attempts';
import { ExaminationController, SubjectController, TopicController } from './modules/catalogue/catalogue.controller';
import { CatalogueService } from './modules/catalogue/catalogue.service';
import { SystemController } from './modules/system/system';
import { BackupController } from './modules/backups/backup.controller';
import { BackupService } from './modules/backups/backup.service';
import { ImportsController, ImportsService } from './modules/imports/imports';
import { AuditService } from './common/audit.service';
import { MaintenanceGuard, MaintenanceService } from './common/maintenance';
import { AdminGuard } from './common/guards/admin.guard';
import { StudentGuard } from './common/guards/student.guard';
import { RolesGuard } from './common/guards/roles.guard';
import { PasswordChangeRequiredGuard } from './common/guards/password-change-required.guard';
import { StudentOwnershipGuard } from './common/guards/student-ownership.guard';
import { StudentController } from './modules/students/student.controller';
import { StudentService } from './modules/students/student.service';
import { QuestionController } from './modules/questions/question.controller';
import { QuestionService } from './modules/questions/question.service';
import { ResultController } from './modules/results/result.controller';
import { ResultService } from './modules/results/result.service';
import { SettingsService } from './modules/system/settings.service';
import { QuestionProvidersModule } from './modules/question-providers/question-providers.module';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true, cache: true, validate: validateEnv }),
    QuestionProvidersModule,
    LoggerModule.forRoot({
      pinoHttp: {
        level: process.env.NODE_ENV === 'production' ? 'info' : 'debug',
        genReqId: (request: IncomingMessage, response: ServerResponse) => {
          const supplied = request.headers['x-request-id'];
          const requestId =
            typeof supplied === 'string' && /^[A-Za-z0-9._-]{1,128}$/.test(supplied) ? supplied : randomUUID();
          response.setHeader('X-Request-Id', requestId);
          return requestId;
        },
        redact: {
          paths: [
            'req.headers.authorization',
            'req.headers.cookie',
            'res.headers.set-cookie',
            '*.password',
            '*.currentPassword',
            '*.newPassword',
            '*.pin',
            '*.token',
            '*.JWT_SECRET',
            '*.DEFAULT_ADMIN_PASSWORD',
          ],
          censor: '[REDACTED]',
        },
        serializers: {
          req: (request) => ({ id: request.id, method: request.method, url: request.url, remoteAddress: request.remoteAddress }),
          res: (response) => ({ statusCode: response.statusCode }),
        },
      },
    }),
    JwtModule.registerAsync({
      global: true,
      inject: [ConfigService],
      useFactory: (config: ConfigService) => ({
        secret: config.getOrThrow<string>('JWT_SECRET'),
        signOptions: { expiresIn: config.getOrThrow<string>('JWT_EXPIRES_IN') },
      }),
    }),
    ServeStaticModule.forRoot({ rootPath: join(process.cwd(), 'public'), exclude: ['/api/(.*)'] }),
  ],
  controllers: [
    AuthController,
    AttemptsController,
    StudentController,
    ExaminationController,
    SubjectController,
    TopicController,
    QuestionController,
    ImportsController,
    ResultController,
    BackupController,
    SystemController,
  ],
  providers: [
    PrismaService,
    AuditService,
    MaintenanceService,
    MaintenanceGuard,
    { provide: APP_GUARD, useExisting: MaintenanceGuard },
    AuthGuard,
    { provide: APP_GUARD, useExisting: AuthGuard },
    PasswordChangeRequiredGuard,
    { provide: APP_GUARD, useExisting: PasswordChangeRequiredGuard },
    RolesGuard,
    { provide: APP_GUARD, useExisting: RolesGuard },
    AdminGuard,
    StudentGuard,
    StudentOwnershipGuard,
    StudentService,
    BackupService,
    ImportsService,
    AuthService,
    LoginLimiter,
    AttemptsService,
    CatalogueService,
    QuestionService,
    ResultService,
    SettingsService,
  ],
})
export class AppModule {}
