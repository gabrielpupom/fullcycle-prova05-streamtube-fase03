import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import type { ConfigType } from '@nestjs/config';
import { TypeOrmModule } from '@nestjs/typeorm';
import { User } from '../../users/entities/user.entity';
import databaseConfig from '../../config/database.config';
import { envValidationSchema } from '../../config/env.validation';
import videoConfig from '../../config/video.config';
import { VideoPersistenceModule } from '../video-persistence.module';
import { VideoProcessingService } from './video-processing.service';
import { VideoQueue } from './video-queue.service';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      load: [databaseConfig, videoConfig],
      validationSchema: envValidationSchema,
    }),
    TypeOrmModule.forRootAsync({
      inject: [databaseConfig.KEY],
      useFactory: (database: ConfigType<typeof databaseConfig>) => ({
        type: 'postgres',
        host: database.host,
        port: database.port,
        username: database.username,
        password: database.password,
        database: database.name,
        autoLoadEntities: true,
        synchronize: false,
      }),
    }),
    TypeOrmModule.forFeature([User]),
    VideoPersistenceModule,
  ],
  providers: [VideoQueue, VideoProcessingService],
})
export class VideoWorkerModule {}
