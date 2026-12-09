import { randomUUID } from 'node:crypto';
import { DataSource } from 'typeorm';
import { AppDataSource } from './data-source';

describe('Database migrations (integration)', () => {
  const database = `migration_${randomUUID().replaceAll('-', '')}`;
  let admin: DataSource;
  let dataSource: DataSource;
  let created = false;

  beforeAll(async () => {
    if (AppDataSource.options.type !== 'postgres')
      throw new Error('PostgreSQL is required');
    admin = new DataSource({
      ...AppDataSource.options,
      database: 'postgres',
      entities: [],
      migrations: [],
    });
    await admin.initialize();
    await admin.query(`CREATE DATABASE "${database}"`);
    created = true;
    dataSource = new DataSource({ ...AppDataSource.options, database });
    await dataSource.initialize();
  });

  afterAll(async () => {
    if (dataSource?.isInitialized) await dataSource.destroy();
    if (admin?.isInitialized) {
      try {
        if (created) await admin.query(`DROP DATABASE "${database}"`);
      } finally {
        await admin.destroy();
      }
    }
  });

  it('applies all migrations, enforces video ownership and reverses only the video schema', async () => {
    const migrations = await dataSource.runMigrations();
    expect(migrations.map(({ name }) => name)).toEqual([
      'CreateUsersAndChannels1775687773260',
      'CreateAuthTokens1777579850478',
      'CreateVideos1780000000000',
    ]);

    const videoId = randomUUID();
    const channelId = randomUUID();
    const userId = randomUUID();
    const createVideo = () =>
      dataSource.query<unknown>(
        `INSERT INTO videos (id, channel_id, title, source_key, content_type, size_bytes)
         VALUES ($1, $2, 'Fixture', 'fixture/original', 'video/mp4', 10000000000)`,
        [videoId, channelId],
      );
    await expect(createVideo()).rejects.toMatchObject({ code: '23503' });
    await dataSource.query<unknown>(
      'INSERT INTO users (id, email, password) VALUES ($1, $2, $3)',
      [userId, 'video-fixture@example.test', 'unused'],
    );
    await dataSource.query<unknown>(
      'INSERT INTO channels (id, user_id, name, nickname) VALUES ($1, $2, $3, $4)',
      [channelId, userId, 'Fixture', 'fixture'],
    );
    await createVideo();
    await expect(createVideo()).rejects.toMatchObject({ code: '23505' });
    const enqueue = () =>
      dataSource.query<unknown>(
        "INSERT INTO video_outbox (video_id, event_type) VALUES ($1, 'video.upload.completed.v1')",
        [videoId],
      );
    await enqueue();
    await expect(enqueue()).rejects.toMatchObject({ code: '23505' });

    await dataSource.undoLastMigration();
    const tables = await dataSource.query<{ table_name: string }[]>(
      `SELECT table_name FROM information_schema.tables
       WHERE table_schema = 'public'
       ORDER BY table_name`,
    );
    expect(tables.map(({ table_name }) => table_name)).toEqual([
      'channels',
      'migrations',
      'refresh_tokens',
      'users',
      'verification_tokens',
    ]);
    await expect(dataSource.runMigrations()).resolves.toHaveLength(1);
  });
});
