import { Module } from '@nestjs/common';
import { VideoPersistenceModule } from './video-persistence.module';
import { VideoUploadService } from './video-upload.service';
import { VideosController } from './videos.controller';

@Module({
  imports: [VideoPersistenceModule],
  controllers: [VideosController],
  providers: [VideoUploadService],
})
export class VideosModule {}
