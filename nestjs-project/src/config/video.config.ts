import { registerAs } from '@nestjs/config';

export default registerAs('video', () => ({
  storage: {
    endpoint: process.env.VIDEO_S3_ENDPOINT ?? 'http://storage:9000',
    publicEndpoint:
      process.env.VIDEO_S3_PUBLIC_ENDPOINT ?? 'http://localhost:9000',
    region: process.env.VIDEO_S3_REGION ?? 'us-east-1',
    bucket: process.env.VIDEO_S3_BUCKET ?? 'streamtube-videos',
    accessKeyId: process.env.VIDEO_S3_ACCESS_KEY ?? 'streamtube',
    secretAccessKey:
      process.env.VIDEO_S3_SECRET_KEY ?? 'streamtube-storage-dev',
  },
  redis: {
    host: process.env.VIDEO_REDIS_HOST ?? 'redis',
    port: Number(process.env.VIDEO_REDIS_PORT ?? 6379),
    prefix: process.env.VIDEO_QUEUE_PREFIX ?? 'streamtube',
  },
}));
