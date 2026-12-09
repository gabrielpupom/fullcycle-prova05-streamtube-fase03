import { Injectable } from '@nestjs/common';
import { DataSource, EntityManager } from 'typeorm';
import { Channel } from '../channels/entities/channel.entity';
import { Video, VideoMetadata, VideoStatus } from './entities/video.entity';
import {
  VIDEO_UPLOADED_EVENT,
  VideoOutbox,
} from './entities/video-outbox.entity';

@Injectable()
export class VideosRepository {
  constructor(private readonly database: DataSource) {}

  findChannel(userId: string): Promise<Channel | null> {
    return this.database.getRepository(Channel).findOneBy({ user_id: userId });
  }

  create(
    data: Pick<
      Video,
      | 'id'
      | 'channelId'
      | 'title'
      | 'sourceKey'
      | 'contentType'
      | 'sizeBytes'
      | 'uploadId'
    >,
  ): Promise<Video> {
    return this.database.getRepository(Video).save(data);
  }

  findOwned(id: string, userId: string): Promise<Video | null> {
    return this.database
      .getRepository(Video)
      .findOneBy({ id, channel: { user_id: userId } });
  }

  withLockedVideo<T>(
    id: string,
    channelId: string,
    operation: (video: Video | null, manager: EntityManager) => Promise<T>,
  ): Promise<T> {
    return this.database.transaction(async (manager) => {
      const video = await manager.getRepository(Video).findOne({
        where: { id, channelId },
        lock: { mode: 'pessimistic_write' },
      });
      return operation(video, manager);
    });
  }

  async markUploaded(manager: EntityManager, video: Video): Promise<Video> {
    video.status = VideoStatus.Processing;
    await manager.save(Video, video);
    await manager.insert(VideoOutbox, {
      videoId: video.id,
      eventType: VIDEO_UPLOADED_EVENT,
    });
    return video;
  }

  findReady(id: string): Promise<Video | null> {
    return this.database
      .getRepository(Video)
      .findOneBy({ id, status: VideoStatus.Ready });
  }

  findProcessing(id: string): Promise<Video | null> {
    return this.database
      .getRepository(Video)
      .findOneBy({ id, status: VideoStatus.Processing });
  }

  processingEvents(): Promise<{ videoId: string; publishedAt: Date | null }[]> {
    return this.database.query(
      `SELECT o.video_id AS "videoId", o.published_at AS "publishedAt"
       FROM video_outbox o JOIN videos v ON v.id = o.video_id
       WHERE v.status = $1
       ORDER BY o.published_at NULLS FIRST, o.created_at, o.video_id
       LIMIT 100`,
      [VideoStatus.Processing],
    );
  }

  async markPublished(videoId: string): Promise<void> {
    await this.database.query<unknown>(
      'UPDATE video_outbox SET published_at = now() WHERE video_id = $1 AND published_at IS NULL',
      [videoId],
    );
  }

  async markReady(
    id: string,
    thumbnailKey: string,
    durationMs: number,
    metadata: VideoMetadata,
  ): Promise<void> {
    await this.database
      .getRepository(Video)
      .update(
        { id, status: VideoStatus.Processing },
        { status: VideoStatus.Ready, durationMs, metadata, thumbnailKey },
      );
  }

  async markFailed(
    id: string,
    failureCode: 'VIDEO_INVALID_MEDIA' | 'VIDEO_PROCESSING_FAILED',
  ): Promise<void> {
    await this.database
      .getRepository(Video)
      .update(
        { id, status: VideoStatus.Processing },
        { status: VideoStatus.Error, failureCode },
      );
  }
}
