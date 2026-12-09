import { Readable } from 'node:stream';
import {
  Inject,
  Injectable,
  Logger,
  OnApplicationShutdown,
} from '@nestjs/common';
import type { ConfigType } from '@nestjs/config';
import {
  AbortMultipartUploadCommand,
  CompleteMultipartUploadCommand,
  CreateMultipartUploadCommand,
  HeadObjectCommand,
  GetObjectCommand,
  PutObjectCommand,
  ListPartsCommand,
  S3Client,
  S3ServiceException,
  UploadPartCommand,
} from '@aws-sdk/client-s3';
import type { CompletedPart } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import videoConfig from '../config/video.config';
import type { Video } from './entities/video.entity';
import { VIDEO_PART_TTL_SECONDS } from './videos.dto';
import {
  VideoStorageUnavailable,
  VideoUploadMismatch,
  VideoUploadState,
} from './videos.errors';

type StorageConfig = ConfigType<typeof videoConfig>['storage'];

@Injectable()
export class VideoStorage implements OnApplicationShutdown {
  private readonly logger = new Logger(VideoStorage.name);
  private readonly internal: S3Client;
  private readonly signing: S3Client;

  constructor(
    @Inject(videoConfig.KEY)
    private readonly config: ConfigType<typeof videoConfig>,
  ) {
    const { storage } = config;
    this.internal = this.client(storage, storage.endpoint);
    this.signing = this.client(storage, storage.publicEndpoint);
  }

  private client(storage: StorageConfig, endpoint: string): S3Client {
    return new S3Client({
      endpoint,
      region: storage.region,
      forcePathStyle: true,
      requestChecksumCalculation: 'WHEN_REQUIRED',
      maxAttempts: 2,
      credentials: {
        accessKeyId: storage.accessKeyId,
        secretAccessKey: storage.secretAccessKey,
      },
    });
  }

  private key(Key: string) {
    return { Bucket: this.config.storage.bucket, Key };
  }

  private options() {
    return { abortSignal: AbortSignal.timeout(10_000) };
  }

  private async request<T>(operation: () => Promise<T>): Promise<T> {
    try {
      return await operation();
    } catch (error) {
      if (error instanceof S3ServiceException) {
        if (error.name === 'NoSuchUpload') throw new VideoUploadState();
        if (
          ['InvalidPart', 'InvalidPartOrder', 'EntityTooSmall'].includes(
            error.name,
          )
        )
          throw new VideoUploadMismatch();
      }
      this.logger.warn(error instanceof Error ? error.name : 'Storage error');
      throw new VideoStorageUnavailable();
    }
  }

  async start(
    sourceKey: string,
    videoId: string,
    contentType: string,
  ): Promise<string> {
    const { UploadId } = await this.request(() =>
      this.internal.send(
        new CreateMultipartUploadCommand({
          ...this.key(sourceKey),
          ContentType: contentType,
          Metadata: { 'video-id': videoId },
        }),
        this.options(),
      ),
    );
    if (!UploadId) throw new VideoStorageUnavailable();
    return UploadId;
  }

  async abort(sourceKey: string, uploadId: string): Promise<void> {
    await this.request(() =>
      this.internal.send(
        new AbortMultipartUploadCommand({
          ...this.key(sourceKey),
          UploadId: uploadId,
        }),
        this.options(),
      ),
    );
  }

  async checkUpload(sourceKey: string, uploadId: string): Promise<void> {
    await this.request(() =>
      this.internal.send(
        new ListPartsCommand({
          ...this.key(sourceKey),
          UploadId: uploadId,
          MaxParts: 1,
        }),
        this.options(),
      ),
    );
  }

  signPart(
    sourceKey: string,
    uploadId: string,
    partNumber: number,
    contentLength: number,
  ): Promise<string> {
    return this.request(() =>
      getSignedUrl(
        this.signing,
        new UploadPartCommand({
          ...this.key(sourceKey),
          UploadId: uploadId,
          PartNumber: partNumber,
          ContentLength: contentLength,
        }),
        {
          expiresIn: VIDEO_PART_TTL_SECONDS,
          signableHeaders: new Set(['content-length']),
        },
      ),
    );
  }

  async getFinalObject(sourceKey: string) {
    return this.request(async () => {
      try {
        return await this.internal.send(
          new HeadObjectCommand(this.key(sourceKey)),
          this.options(),
        );
      } catch (error) {
        if (
          error instanceof S3ServiceException &&
          error.$metadata.httpStatusCode === 404
        )
          return null;
        throw error;
      }
    });
  }

  async listParts(sourceKey: string, uploadId: string) {
    const response = await this.request(() =>
      this.internal.send(
        new ListPartsCommand({ ...this.key(sourceKey), UploadId: uploadId }),
        this.options(),
      ),
    );
    return {
      parts: response.Parts ?? [],
      truncated: response.IsTruncated ?? false,
    };
  }

  async compose(
    video: Video,
    uploadId: string,
    parts: CompletedPart[],
  ): Promise<void> {
    await this.request(() =>
      this.internal.send(
        new CompleteMultipartUploadCommand({
          ...this.key(video.sourceKey),
          UploadId: uploadId,
          MultipartUpload: { Parts: parts },
        }),
        this.options(),
      ),
    );
  }

  async read(key: string, signal: AbortSignal, range?: string) {
    const result = await this.request(() =>
      this.internal.send(
        new GetObjectCommand({ ...this.key(key), Range: range }),
        { abortSignal: signal },
      ),
    );
    if (!(result.Body instanceof Readable)) throw new VideoStorageUnavailable();
    return {
      body: result.Body,
      contentLength: result.ContentLength,
      contentRange: result.ContentRange,
    };
  }

  async saveThumbnail(key: string, body: Buffer): Promise<void> {
    await this.request(() =>
      this.internal.send(
        new PutObjectCommand({
          ...this.key(key),
          Body: body,
          ContentType: 'image/jpeg',
        }),
        this.options(),
      ),
    );
  }

  onApplicationShutdown(): void {
    this.internal.destroy();
    this.signing.destroy();
  }
}
