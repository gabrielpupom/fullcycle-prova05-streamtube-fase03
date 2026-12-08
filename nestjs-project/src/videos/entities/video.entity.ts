import {
  Check,
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryColumn,
  UpdateDateColumn,
} from 'typeorm';
import { Channel } from '../../channels/entities/channel.entity';

export enum VideoStatus {
  Draft = 'draft',
  Processing = 'processing',
  Ready = 'ready',
  Error = 'error',
}

export interface VideoMetadata {
  container: string;
  videoCodec: string;
  width: number;
  height: number;
  audioCodec: string | null;
}

export const MAX_VIDEO_SIZE = 10_000_000_000;

@Entity('videos')
@Index('IDX_videos_channel_id', ['channelId'])
@Check('CHK_videos_size_bytes', '"size_bytes" BETWEEN 1 AND 10000000000')
export class Video {
  @PrimaryColumn({ type: 'uuid' })
  id: string;

  @Column({ name: 'channel_id', type: 'uuid' })
  channelId: string;

  @ManyToOne(() => Channel, { nullable: false })
  @JoinColumn({
    name: 'channel_id',
    foreignKeyConstraintName: 'FK_videos_channel',
  })
  channel: Channel;

  @Column({ length: 150 })
  title: string;

  @Column({
    type: 'enum',
    enum: VideoStatus,
    enumName: 'video_status',
    default: VideoStatus.Draft,
  })
  status: VideoStatus;

  @Column({ name: 'source_key', type: 'text', unique: true })
  sourceKey: string;

  @Column({ name: 'thumbnail_key', type: 'text', unique: true, nullable: true })
  thumbnailKey: string | null;

  @Column({ name: 'content_type', length: 127 })
  contentType: string;

  @Column({
    name: 'size_bytes',
    type: 'bigint',
    transformer: {
      to: (value: number) => value,
      from: (value: string) => Number(value),
    },
  })
  sizeBytes: number;

  @Column({ name: 'upload_id', type: 'text', nullable: true })
  uploadId: string | null;

  @Column({ name: 'duration_ms', type: 'integer', nullable: true })
  durationMs: number | null;

  @Column({ type: 'jsonb', nullable: true })
  metadata: VideoMetadata | null;

  @Column({ name: 'failure_code', type: 'varchar', length: 64, nullable: true })
  failureCode: string | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt: Date;
}
