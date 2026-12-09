import { Injectable } from '@nestjs/common';
import type { Readable } from 'node:stream';
import { VideoStatus } from './entities/video.entity';
import { videoRange } from './video-range';
import { VideoStorage } from './video-storage.service';
import type { VideoDetailDto } from './videos.dto';
import {
  VideoNotFound,
  VideoRangeNotSatisfiable,
  VideoStorageUnavailable,
} from './videos.errors';
import { VideosRepository } from './videos.repository';

export interface VideoResponse {
  body: Readable;
  status: 200 | 206;
  headers: Record<string, string>;
}

@Injectable()
export class VideoMediaService {
  constructor(
    private readonly videos: VideosRepository,
    private readonly storage: VideoStorage,
  ) {}

  async status(id: string, userId: string): Promise<VideoDetailDto> {
    const video = await this.videos.findOwned(id, userId);
    if (!video) throw new VideoNotFound();
    const ready = video.status === VideoStatus.Ready;
    return {
      id: video.id,
      status: video.status,
      title: video.title,
      sizeBytes: video.sizeBytes,
      durationMs: video.durationMs,
      metadata: video.metadata,
      failureCode: video.failureCode,
      streamUrl: ready ? `/videos/${video.id}/stream` : null,
      thumbnailUrl: ready ? `/videos/${video.id}/thumbnail` : null,
      downloadUrl: ready ? `/videos/${video.id}/download` : null,
    };
  }

  async stream(
    id: string,
    requestRange: string | undefined,
    signal: AbortSignal,
  ): Promise<VideoResponse> {
    const video = await this.findReady(id);
    const range = videoRange(requestRange, video.sizeBytes);
    if (range === false) throw new VideoRangeNotSatisfiable(video.sizeBytes);

    const object = await this.storage.read(
      video.sourceKey,
      signal,
      range ?? undefined,
    );
    if (range && (!object.contentRange || object.contentLength == null)) {
      object.body.destroy();
      throw new VideoStorageUnavailable();
    }

    return {
      body: object.body,
      status: range ? 206 : 200,
      headers: {
        'Accept-Ranges': 'bytes',
        'Content-Type': video.contentType,
        'Content-Length': String(object.contentLength ?? video.sizeBytes),
        ...(range && object.contentRange
          ? { 'Content-Range': object.contentRange }
          : {}),
      },
    };
  }

  async thumbnail(id: string, signal: AbortSignal): Promise<VideoResponse> {
    const video = await this.findReady(id);
    if (!video.thumbnailKey) throw new VideoNotFound();
    const object = await this.storage.read(video.thumbnailKey, signal);
    return {
      body: object.body,
      status: 200,
      headers: { 'Content-Type': 'image/jpeg' },
    };
  }

  async download(id: string, signal: AbortSignal): Promise<VideoResponse> {
    const video = await this.findReady(id);
    const object = await this.storage.read(video.sourceKey, signal);
    const subtype = video.contentType.split('/')[1];
    const suffix = /^[a-z0-9]{1,12}$/.test(subtype) ? `.${subtype}` : '';
    return {
      body: object.body,
      status: 200,
      headers: {
        'Content-Type': video.contentType,
        'Content-Length': String(object.contentLength ?? video.sizeBytes),
        'Content-Disposition': `attachment; filename="video-${video.id}${suffix}"`,
      },
    };
  }

  private async findReady(id: string) {
    const video = await this.videos.findReady(id);
    if (!video) throw new VideoNotFound();
    return video;
  }
}
