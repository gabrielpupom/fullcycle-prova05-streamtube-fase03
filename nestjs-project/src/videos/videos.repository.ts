import { Injectable } from '@nestjs/common';
import { DataSource, EntityManager } from 'typeorm';
import { Channel } from '../channels/entities/channel.entity';
import { Video, VideoStatus } from './entities/video.entity';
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
}
