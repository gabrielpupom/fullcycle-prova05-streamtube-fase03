import { DomainException } from '../common/exceptions/domain.exception';

export class VideoNotFound extends DomainException {
  constructor() {
    super('VIDEO_NOT_FOUND', 404, 'Video not found');
  }
}

export class VideoUploadState extends DomainException {
  constructor() {
    super('VIDEO_UPLOAD_STATE', 409, 'Video has no active upload session');
  }
}

export class VideoUploadMismatch extends DomainException {
  constructor() {
    super(
      'VIDEO_UPLOAD_MISMATCH',
      422,
      'Upload parts or size do not match the draft',
    );
  }
}

export class VideoStorageUnavailable extends DomainException {
  constructor() {
    super(
      'VIDEO_STORAGE_UNAVAILABLE',
      503,
      'Video storage is temporarily unavailable',
    );
  }
}
