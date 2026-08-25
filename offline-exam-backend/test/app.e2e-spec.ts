import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import cookieParser from 'cookie-parser';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { ApiExceptionFilter, ResponseInterceptor } from '../src/common/api';

describe('application integration (e2e)', () => {
  let app: INestApplication;

  beforeAll(async () => {
    const module = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = module.createNestApplication();
    app.use(cookieParser());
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
    await app.init();
  });

  afterAll(async () => app.close());

  it('boots the complete module graph and serves health through the global prefix', async () => {
    const response = await request(app.getHttpServer()).get('/api/v1/system/health').expect(200);
    expect(response.body).toMatchObject({
      success: true,
      data: { status: 'ok', database: 'ok' },
    });
    expect(response.body.requestId).toEqual(expect.any(String));
  });

  it('does not expose API controllers without the global prefix', async () => {
    await request(app.getHttpServer()).get('/system/health').expect(404);
  });

  it('returns the stable unauthenticated error envelope for a protected route', async () => {
    const response = await request(app.getHttpServer()).get('/api/v1/students').expect(401);
    expect(response.body).toMatchObject({
      success: false,
      code: 'AUTHENTICATION_REQUIRED',
      requestId: expect.any(String),
    });
  });
});
