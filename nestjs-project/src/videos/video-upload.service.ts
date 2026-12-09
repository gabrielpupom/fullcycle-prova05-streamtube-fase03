import { randomUUID } from 'node:crypto';
import { Injectable, Logger } from '@nestjs/common';
import type { Part } from '@aws-sdk/client-s3';
import { Video, VideoStatus } from './entities/video.entity';
import { VideoStorage } from './video-storage.service';
import { VIDEO_PART_SIZE, VIDEO_PART_TTL_SECONDS } from './videos.dto';
import type {
  CompleteVideoDto,
  CompletedVideoPartDto,
  CreateVideoDto,
  DraftVideoDto,
  SignedVideoPartDto,
  VideoStateDto,
} from './videos.dto';
import {
  VideoNotFound,
  VideoUploadMismatch,
  VideoUploadState,
} from './videos.errors';
import { VideosRepository } from './videos.repository';

@Injectable()
export class VideoUploadService {
  private readonly logger = new Logger(VideoUploadService.name);

  constructor(
    private readonly videos: VideosRepository,
    private readonly storage: VideoStorage,
  ) {}

  async start(userId: string, input: CreateVideoDto): Promise<DraftVideoDto> {
    const channel = await this.videos.findChannel(userId);
    if (!channel) throw new VideoNotFound();

    const id = randomUUID();
    const sourceKey = `videos/${id}/original`;
    const uploadId = await this.storage.start(sourceKey, id, input.contentType);
    try {
      await this.videos.create({
        ...input,
        title: input.title.trim(),
        id,
        channelId: channel.id,
        sourceKey,
        uploadId,
      });
    } catch (error) {
      await this.storage.abort(sourceKey, uploadId).catch(() => {
        this.logger.warn(`Could not abort unregistered upload ${id}`);
      });
      throw error;
    }

    return {
      id,
      status: VideoStatus.Draft,
      partSize: VIDEO_PART_SIZE,
      partCount: this.partCount(input.sizeBytes),
    };
  }

  async sign(
    userId: string,
    id: string,
    partNumber: number,
  ): Promise<SignedVideoPartDto> {
    const video = await this.videos.findOwned(id, userId);
    if (!video) throw new VideoNotFound();
    if (video.status !== VideoStatus.Draft || !video.uploadId)
      throw new VideoUploadState();
    if (partNumber > this.partCount(video.sizeBytes))
      throw new VideoUploadMismatch();

    await this.storage.checkUpload(video.sourceKey, video.uploadId);
    const contentLength = this.partLength(video.sizeBytes, partNumber);
    const url = await this.storage.signPart(
      video.sourceKey,
      video.uploadId,
      partNumber,
      contentLength,
    );
    return { url, contentLength, expiresIn: VIDEO_PART_TTL_SECONDS };
  }

  async complete(
    userId: string,
    id: string,
    input: CompleteVideoDto,
  ): Promise<VideoStateDto> {
    const channel = await this.videos.findChannel(userId);
    if (!channel) throw new VideoNotFound();

    return this.videos.withLockedVideo(
      id,
      channel.id,
      async (video, manager) => {
        if (!video) throw new VideoNotFound();
        if (video.status !== VideoStatus.Draft)
          return { id: video.id, status: video.status };
        if (!video.uploadId) throw new VideoUploadState();

        const existing = await this.storage.getFinalObject(video.sourceKey);
        if (!existing) {
          const manifest = await this.storage.listParts(
            video.sourceKey,
            video.uploadId,
          );
          const parts = this.matchParts(
            video,
            input.parts,
            manifest.parts,
            manifest.truncated,
          );
          await this.storage.compose(video, video.uploadId, parts);
        }

        const final =
          existing ?? (await this.storage.getFinalObject(video.sourceKey));
        if (
          final?.ContentLength !== video.sizeBytes ||
          final.Metadata?.['video-id'] !== video.id
        ) {
          throw new VideoUploadMismatch();
        }

        await this.videos.markUploaded(manager, video);
        return { id: video.id, status: video.status };
      },
    );
  }

  private matchParts(
    video: Video,
    submitted: CompletedVideoPartDto[],
    actual: Part[],
    truncated: boolean,
  ) {
    const expected = this.partCount(video.sizeBytes);
    if (
      truncated ||
      submitted.length !== expected ||
      actual.length !== expected
    )
      throw new VideoUploadMismatch();

    const reported = new Map(
      submitted.map(({ partNumber, etag }) => [
        partNumber,
        etag.replaceAll('"', ''),
      ]),
    );
    return actual.map((part, index) => {
      const number = index + 1;
      if (
        part.PartNumber !== number ||
        part.Size !== this.partLength(video.sizeBytes, number) ||
        !part.ETag ||
        reported.get(number) !== part.ETag.replaceAll('"', '')
      )
        throw new VideoUploadMismatch();
      return { PartNumber: number, ETag: part.ETag };
    });
  }

  private partCount(bytes: number): number {
    return Math.ceil(bytes / VIDEO_PART_SIZE);
  }

  private partLength(bytes: number, partNumber: number): number {
    return Math.min(
      VIDEO_PART_SIZE,
      bytes - (partNumber - 1) * VIDEO_PART_SIZE,
    );
  }
}
