import {
  Column,
  CreateDateColumn,
  Entity,
  JoinColumn,
  OneToOne,
  PrimaryColumn,
} from 'typeorm';
import { Video } from './video.entity';

export const VIDEO_UPLOADED_EVENT = 'video.upload.completed.v1';

@Entity('video_outbox')
export class VideoOutbox {
  @PrimaryColumn({ name: 'video_id', type: 'uuid' })
  videoId: string;

  @OneToOne(() => Video, { nullable: false, onDelete: 'CASCADE' })
  @JoinColumn({
    name: 'video_id',
    foreignKeyConstraintName: 'FK_video_outbox_video',
  })
  video: Video;

  @Column({ name: 'event_type', type: 'varchar', length: 64 })
  eventType: typeof VIDEO_UPLOADED_EVENT;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;

  @Column({ name: 'published_at', type: 'timestamptz', nullable: true })
  publishedAt: Date | null;
}
