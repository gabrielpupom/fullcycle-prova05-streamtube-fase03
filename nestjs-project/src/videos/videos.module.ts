import { Module } from '@nestjs/common';
import { VideoPersistenceModule } from './video-persistence.module';
import { VideoMediaService } from './video-media.service';
import { VideoUploadService } from './video-upload.service';
import { VideosController } from './videos.controller';

@Module({
  imports: [VideoPersistenceModule],
  controllers: [VideosController],
  providers: [VideoUploadService, VideoMediaService],
})
export class VideosModule {}
