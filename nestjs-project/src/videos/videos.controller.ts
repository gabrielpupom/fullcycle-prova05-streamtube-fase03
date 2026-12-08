import { pipeline } from 'node:stream/promises';
import type { Response } from 'express';
import {
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  Param,
  Post,
  Res,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOperation,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import type { JwtPayload } from '../auth/auth.types';
import { Public } from '../auth/decorators/public.decorator';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { VideoMediaService } from './video-media.service';
import type { VideoResponse } from './video-media.service';
import { VideoRangeNotSatisfiable } from './videos.errors';
import { VideoUploadService } from './video-upload.service';
import {
  CompleteVideoDto,
  CreateVideoDto,
  DraftVideoDto,
  SignedVideoPartDto,
  VideoDetailDto,
  VideoIdParam,
  VideoPartDto,
  VideoStateDto,
} from './videos.dto';

const binary = { schema: { type: 'string', format: 'binary' } };

@ApiTags('videos')
@Controller('videos')
export class VideosController {
  constructor(
    private readonly upload: VideoUploadService,
    private readonly media: VideoMediaService,
  ) {}

  @Post()
  @ApiBearerAuth('access-token')
  @ApiOperation({ summary: 'Create a draft and start a multipart upload' })
  @ApiResponse({ status: 201, type: DraftVideoDto })
  create(@CurrentUser() user: JwtPayload, @Body() input: CreateVideoDto) {
    return this.upload.start(user.sub, input);
  }

  @Post(':id/parts')
  @Throttle({ default: { limit: 600, ttl: 60_000 } })
  @HttpCode(200)
  @ApiBearerAuth('access-token')
  @ApiOperation({ summary: 'Sign a part for direct upload to object storage' })
  @ApiResponse({ status: 200, type: SignedVideoPartDto })
  sign(
    @CurrentUser() user: JwtPayload,
    @Param() { id }: VideoIdParam,
    @Body() input: VideoPartDto,
  ) {
    return this.upload.sign(user.sub, id, input.partNumber);
  }

  @Post(':id/complete')
  @HttpCode(202)
  @ApiBearerAuth('access-token')
  @ApiOperation({
    summary: 'Confirm the multipart upload and enqueue processing',
  })
  @ApiResponse({ status: 202, type: VideoStateDto })
  complete(
    @CurrentUser() user: JwtPayload,
    @Param() { id }: VideoIdParam,
    @Body() input: CompleteVideoDto,
  ) {
    return this.upload.complete(user.sub, id, input);
  }

  @Get(':id')
  @Throttle({ default: { limit: 120, ttl: 60_000 } })
  @ApiBearerAuth('access-token')
  @ApiOperation({ summary: 'Get the activity and metadata of a video you own' })
  @ApiResponse({ status: 200, type: VideoDetailDto })
  status(@CurrentUser() user: JwtPayload, @Param() { id }: VideoIdParam) {
    return this.media.status(id, user.sub);
  }

  @Get(':id/stream')
  @Public()
  @Throttle({ default: { limit: 600, ttl: 60_000 } })
  @ApiOperation({ summary: 'Stream a ready video with optional byte ranges' })
  @ApiResponse({ status: 200, content: { 'application/octet-stream': binary } })
  @ApiResponse({ status: 206, content: { 'application/octet-stream': binary } })
  @ApiResponse({ status: 416, description: 'Range is outside the video' })
  stream(
    @Param() { id }: VideoIdParam,
    @Headers('range') range: string | undefined,
    @Res() response: Response,
  ) {
    return this.send(response, (signal) =>
      this.media.stream(id, range, signal),
    );
  }

  @Get(':id/thumbnail')
  @Public()
  @Throttle({ default: { limit: 120, ttl: 60_000 } })
  @ApiOperation({ summary: 'Get the JPEG thumbnail for a ready video' })
  @ApiResponse({ status: 200, content: { 'image/jpeg': binary } })
  thumbnail(@Param() { id }: VideoIdParam, @Res() response: Response) {
    return this.send(response, (signal) => this.media.thumbnail(id, signal));
  }

  @Get(':id/download')
  @ApiBearerAuth('access-token')
  @ApiOperation({ summary: 'Download the original of a ready video' })
  @ApiResponse({ status: 200, content: { 'application/octet-stream': binary } })
  download(@Param() { id }: VideoIdParam, @Res() response: Response) {
    return this.send(response, (signal) => this.media.download(id, signal));
  }

  private async send(
    response: Response,
    open: (signal: AbortSignal) => Promise<VideoResponse>,
  ): Promise<void> {
    const controller = new AbortController();
    const abort = () => controller.abort();
    response.once('close', abort);
    try {
      const { status, headers, body } = await open(controller.signal);
      response
        .status(status)
        .set(headers)
        .set('X-Content-Type-Options', 'nosniff');
      await pipeline(body, response, { signal: controller.signal });
    } catch (error) {
      if (response.destroyed) return;
      if (error instanceof VideoRangeNotSatisfiable) {
        response
          .set('Accept-Ranges', 'bytes')
          .set('Content-Range', `bytes */${error.size}`);
      }
      throw error;
    } finally {
      response.off('close', abort);
    }
  }
}
