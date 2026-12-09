import type { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateVideos1780000000000 implements MigrationInterface {
  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TYPE "video_status" AS ENUM ('draft', 'processing', 'ready', 'error')`,
    );
    await queryRunner.query(`
      CREATE TABLE "videos" (
        "id" uuid PRIMARY KEY,
        "channel_id" uuid NOT NULL,
        "title" varchar(150) NOT NULL,
        "status" "video_status" NOT NULL DEFAULT 'draft',
        "source_key" text NOT NULL UNIQUE,
        "thumbnail_key" text UNIQUE,
        "content_type" varchar(127) NOT NULL,
        "size_bytes" bigint NOT NULL,
        "upload_id" text,
        "duration_ms" integer,
        "metadata" jsonb,
        "failure_code" varchar(64),
        "created_at" timestamptz NOT NULL DEFAULT now(),
        "updated_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "FK_videos_channel" FOREIGN KEY ("channel_id") REFERENCES "channels" ("id"),
        CONSTRAINT "CHK_videos_size_bytes" CHECK ("size_bytes" BETWEEN 1 AND 10000000000)
      )
    `);
    await queryRunner.query(
      `CREATE INDEX "IDX_videos_channel_id" ON "videos" ("channel_id")`,
    );
    await queryRunner.query(`
      CREATE TABLE "video_outbox" (
        "video_id" uuid PRIMARY KEY,
        "event_type" varchar(64) NOT NULL,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        "published_at" timestamptz,
        CONSTRAINT "FK_video_outbox_video" FOREIGN KEY ("video_id")
          REFERENCES "videos" ("id") ON DELETE CASCADE
      )
    `);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('DROP TABLE "video_outbox"');
    await queryRunner.query('DROP TABLE "videos"');
    await queryRunner.query('DROP TYPE "video_status"');
  }
}
