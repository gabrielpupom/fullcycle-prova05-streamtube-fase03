import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Channel } from '../channels/entities/channel.entity';
import { Video } from './entities/video.entity';
import { VideoOutbox } from './entities/video-outbox.entity';
import { VideoStorage } from './video-storage.service';
import { VideoUploadService } from './video-upload.service';
import { VideosController } from './videos.controller';
import { VideosRepository } from './videos.repository';

@Module({
  imports: [TypeOrmModule.forFeature([Channel, Video, VideoOutbox])],
  controllers: [VideosController],
  providers: [VideoStorage, VideoUploadService, VideosRepository],
})
export class VideosModule {}
