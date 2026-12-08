import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Channel } from '../channels/entities/channel.entity';
import { Video } from './entities/video.entity';
import { VideoOutbox } from './entities/video-outbox.entity';
import { VideoStorage } from './video-storage.service';
import { VideosRepository } from './videos.repository';

@Module({
  imports: [TypeOrmModule.forFeature([Channel, Video, VideoOutbox])],
  providers: [VideoStorage, VideosRepository],
  exports: [VideoStorage, VideosRepository],
})
export class VideoPersistenceModule {}
