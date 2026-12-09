import {
  BeforeApplicationShutdown,
  Inject,
  Injectable,
  Logger,
  OnApplicationBootstrap,
} from '@nestjs/common';
import type { ConfigType } from '@nestjs/config';
import { Job, Queue, UnrecoverableError, Worker } from 'bullmq';
import videoConfig from '../../config/video.config';
import { VIDEO_UPLOADED_EVENT } from '../entities/video-outbox.entity';
import { VideosRepository } from '../videos.repository';
import {
  InvalidMedia,
  VideoProcessingService,
} from './video-processing.service';

export const VIDEO_QUEUE = 'video-processing';

interface VideoJob {
  videoId: string;
}

@Injectable()
export class VideoQueue
  implements OnApplicationBootstrap, BeforeApplicationShutdown
{
  private readonly logger = new Logger(VideoQueue.name);
  private queue: Queue<VideoJob>;
  private worker: Worker<VideoJob>;
  private timer?: NodeJS.Timeout;
  private reconciliation?: Promise<void>;
  private readonly shutdown = new AbortController();

  constructor(
    @Inject(videoConfig.KEY)
    private readonly config: ConfigType<typeof videoConfig>,
    private readonly videos: VideosRepository,
    private readonly processing: VideoProcessingService,
  ) {}

  async onApplicationBootstrap(): Promise<void> {
    const { host, port, prefix } = this.config.redis;
    this.queue = new Queue<VideoJob>(VIDEO_QUEUE, {
      prefix,
      connection: {
        host,
        port,
        maxRetriesPerRequest: 1,
        enableOfflineQueue: false,
      },
      defaultJobOptions: {
        attempts: 3,
        backoff: { type: 'exponential', delay: 5000 },
        removeOnComplete: { age: 7 * 24 * 60 * 60 },
        removeOnFail: { age: 7 * 24 * 60 * 60 },
      },
    });
    this.worker = new Worker<VideoJob>(
      VIDEO_QUEUE,
      (job) => this.process(job),
      {
        prefix,
        connection: { host, port, maxRetriesPerRequest: null },
        concurrency: 1,
      },
    );

    const logError = (error: Error) => this.logger.error(error.message);
    this.queue.on('error', logError);
    this.worker.on('error', logError);
    await Promise.all([
      this.queue.waitUntilReady(),
      this.worker.waitUntilReady(),
    ]);
    this.schedule();
  }

  private async process(job: Job<VideoJob>): Promise<void> {
    if (job.name !== VIDEO_UPLOADED_EVENT || job.id !== job.data.videoId) {
      throw new UnrecoverableError('Unexpected video job');
    }
    try {
      await this.processing.process(job.data.videoId, this.shutdown.signal);
    } catch (error) {
      if (error instanceof InvalidMedia) {
        await this.videos.markFailed(job.data.videoId, 'VIDEO_INVALID_MEDIA');
        throw new UnrecoverableError(error.message);
      }
      throw error;
    }
  }

  private schedule(): void {
    this.timer = setTimeout(() => {
      this.reconciliation = this.reconcile()
        .catch((error: unknown) =>
          this.logger.error(
            error instanceof Error
              ? error.message
              : 'Video reconciliation failed',
          ),
        )
        .finally(() => {
          if (!this.shutdown.signal.aborted) this.schedule();
        });
    }, 1000);
  }

  private async reconcile(): Promise<void> {
    for (const {
      videoId,
      publishedAt,
    } of await this.videos.processingEvents()) {
      const job = await this.queue.getJob(videoId);
      if (!job)
        await this.queue.add(
          VIDEO_UPLOADED_EVENT,
          { videoId },
          { jobId: videoId },
        );
      if (!publishedAt) await this.videos.markPublished(videoId);
      if (job && (await job.getState()) === 'failed') {
        await this.videos.markFailed(videoId, 'VIDEO_PROCESSING_FAILED');
      }
    }
  }

  async beforeApplicationShutdown(): Promise<void> {
    this.shutdown.abort();
    clearTimeout(this.timer);
    await Promise.all([this.reconciliation, this.worker?.close()]);
    await this.queue?.close();
  }
}
