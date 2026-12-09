import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { setTimeout as delay } from 'node:timers/promises';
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
import {
  VideoOutbox,
  VIDEO_UPLOADED_EVENT,
} from '../src/videos/entities/video-outbox.entity';
import { VideoStorage } from '../src/videos/video-storage.service';
import { Video, VideoStatus } from '../src/videos/entities/video.entity';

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

  async function putPart(url: string, contentLength: number, body: Buffer) {
    const signed = new URL(url);
    const storage = new URL(
      process.env.VIDEO_S3_ENDPOINT ?? 'http://storage:9000',
    );
    return await new Promise<string | undefined>((resolve, reject) => {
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
      upload.end(body);
    });
  }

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
    await app.listen(0, '127.0.0.1');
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
    const etag = await putPart(url, contentLength, Buffer.from('abc'));
    const finish = (videoId = id) =>
      request(app.getHttpServer())
        .post(`/videos/${videoId}/complete`)
        .set(auth(owner));
    await finish()
      .send({ parts: [{ partNumber: 1, etag: '"invalid"' }] })
      .expect(422);
    const first = await finish(id.toUpperCase())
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

  it('recovers when an object was composed before the database committed', async () => {
    const result = await request(app.getHttpServer())
      .post('/videos')
      .set(auth(owner))
      .send(fixture)
      .expect(201);
    const { id } = result.body as { id: string };
    videoIds.push(id);
    const signed = await request(app.getHttpServer())
      .post(`/videos/${id}/parts`)
      .set(auth(owner))
      .send({ partNumber: 1 })
      .expect(200);
    const { url, contentLength } = signed.body as {
      url: string;
      contentLength: number;
    };
    const etag = await putPart(url, contentLength, Buffer.from('abc'));
    const draft = await database.getRepository(Video).findOneByOrFail({ id });
    expect(draft.status).toBe(VideoStatus.Draft);
    if (!draft.uploadId || !etag) throw new Error('Missing multipart fixture');
    await app
      .get(VideoStorage)
      .compose(draft, draft.uploadId, [{ PartNumber: 1, ETag: etag }]);

    const recovered = await request(app.getHttpServer())
      .post(`/videos/${id}/complete`)
      .set(auth(owner))
      .send({ parts: [{ partNumber: 1, etag }] })
      .expect(202);
    expect(recovered.body).toMatchObject({ id, status: 'processing' });
    await expect(
      database.getRepository(VideoOutbox).countBy({ videoId: id }),
    ).resolves.toBe(1);
  });

  it('returns 409 when storage has expired the draft upload session', async () => {
    const result = await request(app.getHttpServer())
      .post('/videos')
      .set(auth(owner))
      .send(fixture)
      .expect(201);
    const { id } = result.body as { id: string };
    videoIds.push(id);
    const draft = await database.getRepository(Video).findOneByOrFail({ id });
    if (!draft.uploadId) throw new Error('Missing multipart fixture');
    await app.get(VideoStorage).abort(draft.sourceKey, draft.uploadId);
    await request(app.getHttpServer())
      .post(`/videos/${id}/parts`)
      .set(auth(owner))
      .send({ partNumber: 1 })
      .expect(409);
    await request(app.getHttpServer())
      .post(`/videos/${id}/complete`)
      .set(auth(owner))
      .send({ parts: [{ partNumber: 1, etag: 'test' }] })
      .expect(409);
  });

  it('redelivers a published event missing from Redis and reconciles exhausted retries', async () => {
    const channel = await database
      .getRepository(Channel)
      .findOneByOrFail({ user_id: userIds[0] });
    const id = randomUUID();
    videoIds.push(id);
    await database.transaction(async (manager) => {
      await manager.insert(Video, {
        ...fixture,
        id,
        channelId: channel.id,
        sourceKey: `videos/${id}/original`,
        status: VideoStatus.Processing,
      });
      await manager.insert(VideoOutbox, {
        videoId: id,
        eventType: VIDEO_UPLOADED_EVENT,
        publishedAt: new Date(),
      });
    });

    let state: Video | null = null;
    for (let attempt = 0; attempt < 100; attempt++) {
      state = await database.getRepository(Video).findOneBy({ id });
      if (state?.status === VideoStatus.Error) break;
      await delay(250);
    }
    expect(state).toMatchObject({
      status: VideoStatus.Error,
      failureCode: 'VIDEO_PROCESSING_FAILED',
    });
  }, 30_000);

  it('processes real video and invalid media with the Compose worker', async () => {
    const media = await readFile('test/fixtures/video.mp4');
    async function submit(body: Buffer): Promise<string> {
      const result = await request(app.getHttpServer())
        .post('/videos')
        .set(auth(owner))
        .send({ ...fixture, sizeBytes: body.length })
        .expect(201);
      const { id } = result.body as { id: string };
      videoIds.push(id);
      const signed = await request(app.getHttpServer())
        .post(`/videos/${id}/parts`)
        .set(auth(owner))
        .send({ partNumber: 1 })
        .expect(200);
      const { url, contentLength } = signed.body as {
        url: string;
        contentLength: number;
      };
      const etag = await putPart(url, contentLength, body);
      await request(app.getHttpServer())
        .post(`/videos/${id}/complete`)
        .set(auth(owner))
        .send({ parts: [{ partNumber: 1, etag }] })
        .expect(202);
      return id;
    }

    const readyId = await submit(media);
    const badId = await submit(Buffer.from('This is not a video.'));
    let ready: Video | null = null;
    let failed: Video | null = null;
    for (let attempt = 0; attempt < 80; attempt++) {
      ready = await database.getRepository(Video).findOneBy({ id: readyId });
      failed = await database.getRepository(Video).findOneBy({ id: badId });
      if (
        ready?.status === VideoStatus.Ready &&
        failed?.status === VideoStatus.Error
      )
        break;
      await delay(250);
    }
    expect(ready).toMatchObject({
      status: VideoStatus.Ready,
      durationMs: 1000,
      metadata: { videoCodec: 'h264', width: 64, height: 48 },
      thumbnailKey: `videos/${readyId}/thumbnail.jpg`,
    });
    expect(failed).toMatchObject({
      status: VideoStatus.Error,
      failureCode: 'VIDEO_INVALID_MEDIA',
    });

    const url = await app.getUrl();
    const base = `${url}/videos/${readyId}`;
    const status = await fetch(base, { headers: auth(owner) });
    expect(status.status).toBe(200);
    expect(await status.json()).toMatchObject({
      id: readyId,
      status: 'ready',
      streamUrl: `/videos/${readyId}/stream`,
      thumbnailUrl: `/videos/${readyId}/thumbnail`,
      downloadUrl: `/videos/${readyId}/download`,
    });
    expect((await fetch(base, { headers: auth(other) })).status).toBe(404);
    expect((await fetch(`${url}/videos/${badId}/stream`)).status).toBe(404);
    expect(readyId).not.toBe(badId);
    for (const [range, start, end] of [
      ['bytes=0-31', 0, 31],
      ['bytes=32-', 32, media.length - 1],
      ['bytes=-16', media.length - 16, media.length - 1],
    ] as const) {
      const response = await fetch(`${base}/stream`, { headers: { range } });
      expect(response.status).toBe(206);
      expect(response.headers.get('accept-ranges')).toBe('bytes');
      expect(response.headers.get('content-range')).toBe(
        `bytes ${start}-${end}/${media.length}`,
      );
      expect(Buffer.from(await response.arrayBuffer())).toEqual(
        media.subarray(start, end + 1),
      );
    }
    const invalidRange = await fetch(`${base}/stream`, {
      headers: { range: 'bytes=999999-' },
    });
    expect(invalidRange.status).toBe(416);
    expect(invalidRange.headers.get('content-range')).toBe(
      `bytes */${media.length}`,
    );
    const full = await fetch(`${base}/stream`, {
      headers: { range: 'bytes=0-1,8-9' },
    });
    expect(full.status).toBe(200);
    expect(Buffer.from(await full.arrayBuffer())).toEqual(media);

    const thumbnail = await fetch(`${base}/thumbnail`);
    expect(thumbnail.status).toBe(200);
    expect(thumbnail.headers.get('content-type')).toBe('image/jpeg');
    expect(Buffer.from(await thumbnail.arrayBuffer()).subarray(0, 2)).toEqual(
      Buffer.from([0xff, 0xd8]),
    );

    expect((await fetch(`${base}/download`)).status).toBe(401);
    const download = await fetch(`${base}/download`, { headers: auth(other) });
    expect(download.status).toBe(200);
    expect(download.headers.get('content-disposition')).toMatch(/^attachment;/);
    expect(Buffer.from(await download.arrayBuffer())).toEqual(media);
  }, 30_000);
});
