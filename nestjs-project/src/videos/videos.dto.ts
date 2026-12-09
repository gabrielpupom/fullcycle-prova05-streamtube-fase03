import { ApiProperty } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsInt,
  IsString,
  IsUUID,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';
import { MAX_VIDEO_SIZE, VideoStatus } from './entities/video.entity';

export const VIDEO_PART_SIZE = 32 * 1024 * 1024;
export const MAX_VIDEO_PARTS = Math.ceil(MAX_VIDEO_SIZE / VIDEO_PART_SIZE);
export const VIDEO_PART_TTL_SECONDS = 900;

export class CreateVideoDto {
  @ApiProperty({ maxLength: 150 })
  @IsString()
  @MaxLength(150)
  @Matches(/\S/)
  title: string;

  @ApiProperty({ example: 'video/mp4', maxLength: 127 })
  @IsString()
  @MaxLength(127)
  @Matches(/^video\/[a-z0-9][a-z0-9!#$&^_.+-]*$/)
  contentType: string;

  @ApiProperty({ minimum: 1, maximum: MAX_VIDEO_SIZE })
  @IsInt()
  @Min(1)
  @Max(MAX_VIDEO_SIZE)
  sizeBytes: number;
}

export class VideoPartDto {
  @ApiProperty({ minimum: 1, maximum: MAX_VIDEO_PARTS })
  @IsInt()
  @Min(1)
  @Max(MAX_VIDEO_PARTS)
  partNumber: number;
}

export class CompletedVideoPartDto extends VideoPartDto {
  @ApiProperty({ example: '"e2fc714c4727ee9395f324cd2e7f331f"' })
  @IsString()
  @Matches(/^(?:"[a-zA-Z0-9+=/_-]{1,128}"|[a-zA-Z0-9+=/_-]{1,128})$/)
  etag: string;
}

export class CompleteVideoDto {
  @ApiProperty({ type: [CompletedVideoPartDto] })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(MAX_VIDEO_PARTS)
  @ValidateNested({ each: true })
  @Type(() => CompletedVideoPartDto)
  parts: CompletedVideoPartDto[];
}

export class VideoIdParam {
  @ApiProperty({ type: String, format: 'uuid' })
  @IsUUID('4')
  id: string;
}

export class VideoStateDto {
  @ApiProperty({ format: 'uuid' })
  id: string;

  @ApiProperty({ enum: VideoStatus })
  status: VideoStatus;
}

export class DraftVideoDto extends VideoStateDto {
  @ApiProperty()
  partSize: number;

  @ApiProperty()
  partCount: number;
}

export class SignedVideoPartDto {
  @ApiProperty()
  url: string;

  @ApiProperty()
  contentLength: number;

  @ApiProperty()
  expiresIn: number;
}

export class VideoMetadataDto {
  @ApiProperty()
  container: string;

  @ApiProperty()
  videoCodec: string;

  @ApiProperty()
  width: number;

  @ApiProperty()
  height: number;

  @ApiProperty({ type: String, nullable: true })
  audioCodec: string | null;
}

export class VideoDetailDto extends VideoStateDto {
  @ApiProperty()
  title: string;

  @ApiProperty()
  sizeBytes: number;

  @ApiProperty({ type: Number, nullable: true })
  durationMs: number | null;

  @ApiProperty({ type: VideoMetadataDto, nullable: true })
  metadata: VideoMetadataDto | null;

  @ApiProperty({ type: String, nullable: true })
  failureCode: string | null;

  @ApiProperty({ type: String, nullable: true })
  streamUrl: string | null;

  @ApiProperty({ type: String, nullable: true })
  thumbnailUrl: string | null;

  @ApiProperty({ type: String, nullable: true })
  downloadUrl: string | null;
}
