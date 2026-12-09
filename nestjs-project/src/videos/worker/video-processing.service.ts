import { execFile } from 'node:child_process';
import { createWriteStream } from 'node:fs';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pipeline } from 'node:stream/promises';
import { promisify } from 'node:util';
import { Injectable } from '@nestjs/common';
import type { VideoMetadata } from '../entities/video.entity';
import { VideoStorage } from '../video-storage.service';
import { VideosRepository } from '../videos.repository';

const run = promisify(execFile);
const INPUT_FORMATS = 'mov,matroska,webm,avi,mpeg,mpegts,ogg,flv,asf';
const INPUT_OPTIONS = [
  '-protocol_whitelist',
  'file',
  '-format_whitelist',
  INPUT_FORMATS,
];
const INVALID_MEDIA = 'VIDEO_INVALID_MEDIA';

export class InvalidMedia extends Error {
  constructor() {
    super(INVALID_MEDIA);
  }
}

interface ProbeStream {
  codec_type?: string;
  codec_name?: string;
  width?: number;
  height?: number;
  disposition?: { attached_pic?: number };
}

interface ProbeOutput {
  format?: { duration?: string; format_name?: string };
  streams?: ProbeStream[];
}

@Injectable()
export class VideoProcessingService {
  constructor(
    private readonly videos: VideosRepository,
    private readonly storage: VideoStorage,
  ) {}

  async process(id: string, shutdown: AbortSignal): Promise<void> {
    const video = await this.videos.findProcessing(id);
    if (!video) return;

    shutdown.throwIfAborted();
    const dir = await mkdtemp(join(tmpdir(), 'streamtube-video-'));
    try {
      const original = join(dir, 'original');
      const thumbnail = join(dir, 'thumbnail.jpg');
      const signal = AbortSignal.any([
        shutdown,
        AbortSignal.timeout(60 * 60 * 1000),
      ]);
      const { body } = await this.storage.read(video.sourceKey, signal);
      await pipeline(body, createWriteStream(original, { flags: 'wx' }), {
        signal,
      });

      const { durationMs, metadata } = await this.inspect(original, shutdown);
      await this.command('ffmpeg', shutdown, [
        '-nostdin',
        '-v',
        'error',
        '-threads',
        '2',
        ...INPUT_OPTIONS,
        '-i',
        original,
        '-map',
        '0:V:0',
        '-frames:v',
        '1',
        '-filter_threads',
        '1',
        '-vf',
        'scale=320:-2:force_original_aspect_ratio=decrease',
        '-threads',
        '1',
        '-f',
        'image2',
        '-update',
        '1',
        thumbnail,
      ]);
      const jpeg = await readFile(thumbnail).catch((error: unknown) => {
        if (
          error instanceof Error &&
          'code' in error &&
          error.code === 'ENOENT'
        ) {
          throw new InvalidMedia();
        }
        throw error;
      });
      if (jpeg[0] !== 0xff || jpeg[1] !== 0xd8) throw new InvalidMedia();

      const thumbnailKey = `videos/${id}/thumbnail.jpg`;
      await this.storage.saveThumbnail(thumbnailKey, jpeg);
      await this.videos.markReady(id, thumbnailKey, durationMs, metadata);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  }

  private async inspect(
    original: string,
    signal: AbortSignal,
  ): Promise<{ durationMs: number; metadata: VideoMetadata }> {
    const stdout = await this.command('ffprobe', signal, [
      '-v',
      'error',
      ...INPUT_OPTIONS,
      '-show_entries',
      'format=duration,format_name:stream=codec_type,codec_name,width,height:stream_disposition=attached_pic',
      '-of',
      'json',
      '-i',
      original,
    ]);
    const { format, streams } = JSON.parse(stdout) as ProbeOutput;
    const video = streams?.find(
      (stream) =>
        stream.codec_type === 'video' && stream.disposition?.attached_pic !== 1,
    );
    const audio = streams?.find((stream) => stream.codec_type === 'audio');
    const durationMs = Math.round(Number(format?.duration) * 1000);
    if (
      !format?.format_name ||
      !video?.codec_name ||
      !video.width ||
      !video.height ||
      !Number.isInteger(durationMs) ||
      durationMs < 1 ||
      durationMs > 2_147_483_647
    )
      throw new InvalidMedia();

    return {
      durationMs,
      metadata: {
        container: format.format_name,
        videoCodec: video.codec_name,
        width: video.width,
        height: video.height,
        audioCodec: audio?.codec_name ?? null,
      },
    };
  }

  private async command(
    program: 'ffprobe' | 'ffmpeg',
    signal: AbortSignal,
    args: string[],
  ): Promise<string> {
    try {
      const { stdout } = await run(program, args, {
        signal,
        encoding: 'utf8',
        timeout: 120_000,
        killSignal: 'SIGKILL',
        maxBuffer: 512 * 1024,
      });
      return stdout;
    } catch (error) {
      if (
        error instanceof Error &&
        'code' in error &&
        typeof error.code === 'number'
      ) {
        throw new InvalidMedia();
      }
      throw error;
    }
  }
}
