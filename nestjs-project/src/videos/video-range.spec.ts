import { videoRange } from './video-range';

describe('videoRange', () => {
  it.each([
    ['bytes=0-9', 'bytes=0-9'],
    ['bytes=7-', 'bytes=7-19'],
    ['bytes=-4', 'bytes=16-19'],
    ['bytes=-99', 'bytes=0-19'],
    ['bytes=13-9999999999999999999999', 'bytes=13-19'],
    ['BYTES=0-1', 'bytes=0-1'],
    ['bytes=9-8', null],
    ['bytes=0-1,4-5', null],
    ['seconds=0-10', null],
    ['bytes=-', null],
  ])('normalizes or ignores %s', (header, expected) => {
    expect(videoRange(header, 20)).toBe(expected);
  });

  it.each(['bytes=20-', 'bytes=30-50', 'bytes=-0'])(
    'rejects %s as unsatisfiable',
    (header) => {
      expect(videoRange(header, 20)).toBe(false);
    },
  );
});
