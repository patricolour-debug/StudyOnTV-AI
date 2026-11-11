import { Controller, Get } from '@nestjs/common';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AppModule } from '../src/app.module.js';
import { configureApp } from '../src/app.setup.js';

/**
 * Test-only controller. It exists solely to verify that the application
 * boots and that `configureApp` applies the `/api/v1` global prefix; no
 * business endpoint is exposed by this project yet.
 */
@Controller('__probe__')
class ProbeController {
  @Get()
  ping(): { status: string } {
    return { status: 'ok' };
  }
}

describe('Application bootstrap (e2e)', () => {
  let app: INestApplication<App>;

  beforeAll(async () => {
    const moduleFixture = await Test.createTestingModule({
      imports: [AppModule],
      controllers: [ProbeController],
    }).compile();

    app = moduleFixture.createNestApplication();
    configureApp(app);
    await app.init();
  });

  afterAll(async () => {
    await app.close();
  });

  it('instantiates the NestJS application', () => {
    expect(app).toBeDefined();
  });

  it('serves routes under the /api/v1 prefix', async () => {
    await request(app.getHttpServer())
      .get('/api/v1/__probe__')
      .expect(200)
      .expect({ status: 'ok' });
  });

  it('does not serve routes outside the prefix', async () => {
    await request(app.getHttpServer()).get('/__probe__').expect(404);
  });
});
