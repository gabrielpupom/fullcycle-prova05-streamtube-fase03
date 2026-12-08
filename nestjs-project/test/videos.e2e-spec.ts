import { randomUUID } from 'node:crypto';
import { request as httpRequest } from 'node:http';
import { request as httpsRequest } from 'node:https';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import type { App } from 'supertest/types';
import { DataSource } from 'typeorm';
import { AppModule } from '../src/app.module';
import { Channel } from '../src/channels/entities/channel.entity';
import { DomainExceptionFilter } from '../src/common/filters/domain-exception.filter';
import { ValidationExceptionFilter } from '../src/common/filters/validation-exception.filter';
import { User } from '../src/users/entities/user.entity';

describe('Video upload (e2e)', () => {
  let app: INestApplication<App>;
  let database: DataSource;
  let owner: string;
  let other: string;
  const userIds: string[] = [];
  const videoIds: string[] = [];
  const fixture = {
    title: 'Video fixture',
    contentType: 'video/mp4',
    sizeBytes: 3,
  };
  const auth = (token: string) => ({ Authorization: `Bearer ${token}` });

  beforeAll(async () => {
    const fixtureModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = fixtureModule.createNestApplication();
    app.useGlobalPipes(
      new ValidationPipe({
        whitelist: true,
        forbidNonWhitelisted: true,
        transform: true,
      }),
    );
    app.useGlobalFilters(
      new DomainExceptionFilter(),
      new ValidationExceptionFilter(),
    );
    await app.init();
    database = app.get(DataSource);
    const tokens: string[] = [];
    for (const name of ['owner', 'other']) {
      const id = randomUUID();
      const email = `${name}-${id}@example.test`;
      await database
        .getRepository(User)
        .insert({ id, email, password: 'unused', is_confirmed: true });
      userIds.push(id);
      await database
        .getRepository(Channel)
        .insert({ name, nickname: id, user_id: id });
      tokens.push(app.get(JwtService).sign({ sub: id, email }));
    }
    [owner, other] = tokens;
  });

  afterAll(async () => {
    try {
      if (videoIds.length)
        await database.query<unknown>(
          'DELETE FROM videos WHERE id = ANY($1::uuid[])',
          [videoIds],
        );
      if (userIds.length) {
        await database.query<unknown>(
          'DELETE FROM channels WHERE user_id = ANY($1::uuid[])',
          [userIds],
        );
        await database.query<unknown>(
          'DELETE FROM users WHERE id = ANY($1::uuid[])',
          [userIds],
        );
      }
    } finally {
      await app?.close();
    }
  });

  it('rejects anonymous and oversized requests and signs the 10 GB boundary', async () => {
    await request(app.getHttpServer())
      .post('/videos')
      .send(fixture)
      .expect(401);
    await request(app.getHttpServer())
      .post('/videos')
      .set(auth(owner))
      .send({ ...fixture, sizeBytes: 10_000_000_001 })
      .expect(400);
    const result = await request(app.getHttpServer())
      .post('/videos')
      .set(auth(owner))
      .send({ ...fixture, sizeBytes: 10_000_000_000 })
      .expect(201);
    const draft = result.body as {
      id: string;
      status: string;
      partCount: number;
    };
    videoIds.push(draft.id);
    expect(draft).toMatchObject({ status: 'draft', partCount: 299 });
  });

  it('creates a draft, enforces ownership, uploads directly and confirms the same video twice', async () => {
    const started = await request(app.getHttpServer())
      .post('/videos')
      .set(auth(owner))
      .send(fixture)
      .expect(201);
    const { id } = started.body as { id: string };
    videoIds.push(id);
    await request(app.getHttpServer())
      .post(`/videos/${id}/parts`)
      .set(auth(other))
      .send({ partNumber: 1 })
      .expect(404);
    await request(app.getHttpServer())
      .post(`/videos/${id}/parts`)
      .set(auth(owner))
      .send({ partNumber: 2 })
      .expect(422);
    const result = await request(app.getHttpServer())
      .post(`/videos/${id}/parts`)
      .set(auth(owner))
      .send({ partNumber: 1 })
      .expect(200);
    const { url, contentLength } = result.body as {
      url: string;
      contentLength: number;
    };
    expect(contentLength).toBe(3);
    const signed = new URL(url);
    const storage = new URL(
      process.env.VIDEO_S3_ENDPOINT ?? 'http://storage:9000',
    );
    const etag = await new Promise<string | undefined>((resolve, reject) => {
      const target = new URL(signed.pathname + signed.search, storage);
      const send = target.protocol === 'https:' ? httpsRequest : httpRequest;
      const upload = send(
        target,
        {
          method: 'PUT',
          headers: { host: signed.host, 'content-length': contentLength },
        },
        (response) => {
          response.resume();
          if (response.statusCode !== 200) {
            reject(new Error(`Signed upload returned ${response.statusCode}`));
            return;
          }
          resolve(response.headers.etag);
        },
      );
      upload.on('error', reject);
      upload.end('abc');
    });
    const finish = () =>
      request(app.getHttpServer())
        .post(`/videos/${id}/complete`)
        .set(auth(owner));
    await finish()
      .send({ parts: [{ partNumber: 1, etag: '"invalid"' }] })
      .expect(422);
    const first = await finish()
      .send({ parts: [{ partNumber: 1, etag }] })
      .expect(202);
    expect(first.body).toMatchObject({ id, status: 'processing' });
    await finish()
      .send({ parts: [{ partNumber: 1, etag }] })
      .expect(202);
    const entries = await database.query<{ count: string }[]>(
      'SELECT count(*) FROM video_outbox WHERE video_id = $1',
      [id],
    );
    expect(entries[0].count).toBe('1');
  });
});
