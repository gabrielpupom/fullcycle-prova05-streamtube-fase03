import { envValidationSchema } from './env.validation';

const requiredEnv = {
  DB_USERNAME: 'user',
  DB_PASSWORD: 'password',
  DB_NAME: 'streamtube',
  JWT_SECRET: 'access-secret',
  JWT_REFRESH_SECRET: 'refresh-secret',
};

describe('Video infrastructure configuration', () => {
  it('rejects an invalid S3 endpoint and Redis port', () => {
    const { error } = envValidationSchema.validate(
      {
        ...requiredEnv,
        VIDEO_S3_ENDPOINT: 'not a URL',
        VIDEO_REDIS_PORT: '65536',
      },
      { abortEarly: false },
    );

    expect(error?.details.map(({ type }) => type)).toEqual(
      expect.arrayContaining(['string.uriCustomScheme', 'number.port']),
    );
  });

  it('provides Compose defaults for internal connections', () => {
    const result = envValidationSchema.validate(requiredEnv);

    expect(result.error).toBeUndefined();
    expect(result.value).toMatchObject({
      VIDEO_S3_ENDPOINT: 'http://storage:9000',
      VIDEO_REDIS_HOST: 'redis',
      VIDEO_REDIS_PORT: 6379,
      VIDEO_S3_BUCKET: 'streamtube-videos',
    });
  });
});
