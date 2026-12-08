import { Body, Controller, HttpCode, Param, Post } from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOperation,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import type { JwtPayload } from '../auth/auth.types';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { VideoUploadService } from './video-upload.service';
import {
  CompleteVideoDto,
  CreateVideoDto,
  DraftVideoDto,
  SignedVideoPartDto,
  VideoIdParam,
  VideoPartDto,
  VideoStateDto,
} from './videos.dto';

@ApiTags('videos')
@Controller('videos')
export class VideosController {
  constructor(private readonly upload: VideoUploadService) {}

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
}
