import request from 'supertest';
import type { Response as SupertestResponse } from 'supertest';
import type { App } from 'supertest/types.js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ProbeController } from './support/probe.controller.js';
import { createTestApp, type TestAppContext } from './support/test-app.js';

interface ErrorBody {
  code: number;
  message: string;
  details?: { field: string; message: string }[];
  request_id: string;
}

interface SuccessBody {
  code: number;
  message: string;
  data: Record<string, unknown>;
  request_id: string;
}

const validBody = {
  name: 'Alice',
  age: '12',
  role: 'student',
  tags: ['math'],
  profile: { nickname: 'Al' },
};

describe('Global request validation (e2e)', () => {
  let ctx: TestAppContext;

  beforeAll(async () => {
    ctx = await createTestApp([ProbeController]);
  });

  afterAll(async () => {
    await ctx.app.close();
  });

  const post = (body: unknown): request.Test =>
    request(ctx.app.getHttpServer() as App)
      .post('/api/v1/__probe__/validate')
      .send(body as object);

  function expectFieldError(response: SupertestResponse, field: string): void {
    expect(response.status).toBe(400);
    const body = response.body as ErrorBody;
    expect(body.code).toBe(40000);
    expect(body.message).toBe('请求参数错误');
    expect(typeof body.request_id).toBe('string');
    expect(Array.isArray(body.details)).toBe(true);
    expect(body.details?.some((issue) => issue.field === field)).toBe(true);
    expect(response.headers['x-request-id']).toBe(body.request_id);
  }

  it('accepts a valid DTO and transforms explicitly typed fields', async () => {
    const response = await post(validBody).expect(200);
    const body = response.body as SuccessBody;

    expect(body.code).toBe(0);
    expect(body.data['name']).toBe('Alice');
    expect(body.data['age']).toBe(12);
    expect(body.data['role']).toBe('student');
    expect(body.data['profile']).toEqual({ nickname: 'Al' });
  });

  it('rejects a missing required field', async () => {
    const withoutName = { ...validBody } as Record<string, unknown>;
    delete withoutName['name'];
    const response = await post(withoutName);
    expectFieldError(response, 'name');
  });

  it('rejects a wrong field type', async () => {
    const response = await post({ ...validBody, age: 'not-a-number' });
    expectFieldError(response, 'age');
  });

  it('rejects a string that is too short', async () => {
    const response = await post({ ...validBody, name: 'A' });
    expectFieldError(response, 'name');
  });

  it('rejects a number outside the allowed range', async () => {
    const response = await post({ ...validBody, age: 99 });
    expectFieldError(response, 'age');
  });

  it('rejects an invalid enum value', async () => {
    const response = await post({ ...validBody, role: 'teacher' });
    expectFieldError(response, 'role');
  });

  it('rejects an array longer than allowed', async () => {
    const response = await post({
      ...validBody,
      tags: ['a', 'b', 'c', 'd'],
    });
    expectFieldError(response, 'tags');
  });

  it('rejects an invalid array element', async () => {
    const response = await post({ ...validBody, tags: ['math', 42] });
    expectFieldError(response, 'tags');
    const body = response.body as ErrorBody;
    expect(
      body.details?.some((issue) => /each value/.test(issue.message)),
    ).toBe(true);
  });

  it('rejects invalid nested object fields', async () => {
    const response = await post({
      ...validBody,
      profile: { nickname: 'A' },
    });
    expectFieldError(response, 'profile.nickname');
  });

  it('rejects undeclared fields', async () => {
    const response = await post({ ...validBody, admin: true });
    expectFieldError(response, 'admin');
    const body = response.body as ErrorBody;
    expect(
      body.details?.some((issue) => /should not exist/.test(issue.message)),
    ).toBe(true);
  });
});
