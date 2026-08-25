import 'reflect-metadata';
import { Logger, ValidationPipe } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { json, urlencoded } from 'express';
import type { NextFunction, Request, Response } from 'express';
import helmet from 'helmet';
import cookieParser from 'cookie-parser';
import { Logger as PinoLogger } from 'nestjs-pino';
import { AppModule } from './app.module';
import { ApiExceptionFilter, ResponseInterceptor } from './common/api';
import { runWithAuditCorrelation } from './common/audit-context';

export async function bootstrap() {
  const app = await NestFactory.create(AppModule, { bufferLogs: true });
  const config = app.get(ConfigService);
  app.useLogger(app.get(PinoLogger));

  const production = config.getOrThrow<string>('NODE_ENV') === 'production';
  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: {
          defaultSrc: ["'self'"],
          styleSrc: ["'self'", "'unsafe-inline'"],
          scriptSrc: ["'self'", "'unsafe-inline'"],
          imgSrc: ["'self'", 'data:'],
        },
      },
      crossOriginResourcePolicy: { policy: 'cross-origin' },
      hsts: production ? undefined : false,
    }),
  );
  app.use(json({ limit: '1mb' }));
  app.use(urlencoded({ extended: true, limit: '1mb' }));
  app.use(cookieParser());
  app.use((request: Request & { id?: string }, _response: Response, next: NextFunction) => {
    const supplied = request.id ?? (typeof request.headers['x-request-id'] === 'string' ? request.headers['x-request-id'] : undefined);
    runWithAuditCorrelation(supplied, next);
  });

  const configuredOrigins = new Set(
    config
      .getOrThrow<string>('CORS_ORIGINS')
      .split(',')
      .map((origin) => origin.trim()),
  );
  app.enableCors({
    credentials: true,
    methods: ['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization', 'X-Request-Id'],
    exposedHeaders: [
      'X-Request-Id',
      'Content-Disposition',
      'X-Page',
      'X-Page-Size',
      'X-Total-Count',
      'X-Total-Pages',
    ],
    origin: (origin, callback) => {
      const developmentLoopback =
        !production && !!origin && /^https?:\/\/(?:localhost|127\.0\.0\.1)(?::\d+)?$/.test(origin);
      callback(null, !origin || configuredOrigins.has(origin) || developmentLoopback);
    },
  });

  app.setGlobalPrefix('api/v1');
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
      transformOptions: { enableImplicitConversion: false },
    }),
  );
  app.useGlobalFilters(new ApiExceptionFilter());
  app.useGlobalInterceptors(new ResponseInterceptor());

  const document = SwaggerModule.createDocument(
    app,
    new DocumentBuilder()
      .setTitle('Offline Exam API')
      .setDescription('Local-LAN Offline Exam system API')
      .setVersion(config.getOrThrow<string>('APP_VERSION'))
      .addCookieAuth('access_token')
      .build(),
  );
  SwaggerModule.setup('api/docs', app, document);

  const host = config.getOrThrow<string>('HOST');
  const port = config.getOrThrow<number>('PORT');
  await app.listen(port, host);
  Logger.log({ event: 'application_started', host, port, apiPrefix: '/api/v1', swagger: '/api/docs' }, 'Bootstrap');
  return app;
}

if (require.main === module) {
  void bootstrap();
}
