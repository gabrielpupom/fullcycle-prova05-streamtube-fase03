import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { request as httpRequest } from 'node:http';
import { request as httpsRequest } from 'node:https';
import { setTimeout as sleep } from 'node:timers/promises';

const totalBytes = 10_000_000_000;
const api = process.env.VIDEO_PROOF_API_URL ?? 'http://nestjs-api:3000';
const mailpit = process.env.VIDEO_PROOF_MAILPIT_URL ?? 'http://mailpit:8025';
const internalStorage = process.env.VIDEO_S3_ENDPOINT ?? 'http://storage:9000';

async function json(url, options = {}, status = 200) {
  const response = await fetch(url, { ...options, signal: AbortSignal.timeout(30_000) });
  const data = await response.json();
  assert.equal(response.status, status, `${new URL(url).pathname}: ${JSON.stringify(data)}`);
  return data;
}

function post(path, body, status, token) {
  return json(new URL(path, api), {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify(body),
  }, status);
}

async function createAccount() {
  const email = `proof-${randomUUID()}@example.test`;
  const password = randomUUID();
  await post('/auth/register', { email, password }, 201);
  for (let attempt = 0; attempt < 30; attempt++) {
    const { messages } = await json(new URL('/api/v1/messages', mailpit));
    const mail = messages.find(({ To }) => To.some(({ Address }) => Address === email));
    if (mail) {
      const { HTML } = await json(new URL(`/api/v1/message/${mail.ID}`, mailpit));
      const confirmation = /[?&]token=([^"\s<&]+)/.exec(HTML)?.[1];
      assert(confirmation, 'Confirmation token is missing from the Mailpit message');
      const confirmed = await fetch(new URL(`/auth/confirm-email?token=${confirmation}`, api), { signal: AbortSignal.timeout(15_000) });
      assert.equal(confirmed.status, 204);
      const { access_token: token } = await post('/auth/login', { email, password }, 200);
      assert(typeof token === 'string' && token.length > 0);
      return token;
    }
    await sleep(500);
  }
  throw new Error('Confirmation message did not arrive');
}

function uploadPart(signedUrl, content) {
  const signed = new URL(signedUrl);
  const target = new URL(signed.pathname + signed.search, internalStorage);
  const send = target.protocol === 'https:' ? httpsRequest : httpRequest;
  return new Promise((resolve, reject) => {
    const upload = send(target, {
      method: 'PUT',
      headers: { host: signed.host, 'content-length': content.length },
      signal: AbortSignal.timeout(120_000),
    }, (response) => {
      response.resume();
      if (response.statusCode !== 200 || !response.headers.etag) {
        reject(new Error(`MinIO returned ${response.statusCode} for a signed PUT`));
        return;
      }
      resolve(response.headers.etag);
    });
    upload.on('error', reject);
    upload.end(content);
  });
}

const fixture = await readFile(new URL('../test/fixtures/video.mp4', import.meta.url));
const token = await createAccount();
const headers = { authorization: `Bearer ${token}` };
const input = { title: 'Phase 03 proof 10 GB', contentType: 'video/mp4', sizeBytes: totalBytes };
await post('/videos', { ...input, sizeBytes: totalBytes + 1 }, 400, token);
const started = Date.now();
const { id, status, partSize, partCount } = await post('/videos', input, 201, token);
assert.equal(status, 'draft');
assert.equal(partCount, Math.ceil(totalBytes / partSize));
console.log(JSON.stringify({ event: 'draft', id, totalBytes, partCount }));

// Append an ISO BMFF extended-size free box to the playable MP4 fixture.
const first = Buffer.alloc(partSize);
fixture.copy(first);
first.writeUInt32BE(1, fixture.length);
first.write('free', fixture.length + 4, 'ascii');
first.writeBigUInt64BE(BigInt(totalBytes - fixture.length), fixture.length + 8);
const padding = Buffer.alloc(partSize);
const partLength = (part) => Math.min(partSize, totalBytes - (part - 1) * partSize);
const content = (part) => (part === 1 ? first : padding).subarray(0, partLength(part));

let probes = 0;
let maxProbeMs = 0;
let uploading = true;
const responsiveness = (async () => {
  while (uploading) {
    const start = Date.now();
    const response = await fetch(new URL('/', api), { signal: AbortSignal.timeout(4000) });
    assert.equal(response.status, 200);
    await response.text();
    probes++;
    maxProbeMs = Math.max(maxProbeMs, Date.now() - start);
    await sleep(1000);
  }
})();

const parts = Array(partCount);
let next = 1;
let uploaded = 0;
let bytesUploaded = 0;
try {
  await Promise.race([
    Promise.all(Array.from({ length: 4 }, async () => {
      while (next <= partCount) {
        const partNumber = next++;
        const { url, contentLength } = await post(`/videos/${id}/parts`, { partNumber }, 200, token);
        assert.equal(contentLength, partLength(partNumber));
        const etag = await uploadPart(url, content(partNumber));
        parts[partNumber - 1] = { partNumber, etag };
        bytesUploaded += contentLength;
        uploaded++;
        if (uploaded % 50 === 0 || uploaded === partCount) {
          console.log(JSON.stringify({ event: 'upload-progress', uploaded, bytesUploaded }));
        }
      }
    })),
    responsiveness,
  ]);
} finally {
  uploading = false;
  await responsiveness;
}
assert.equal(bytesUploaded, totalBytes);
assert(probes > 0);
const confirmed = await post(`/videos/${id}/complete`, { parts }, 202, token);
assert.equal(confirmed.status, 'processing');
const finishedUpload = Date.now();
console.log(JSON.stringify({ event: 'processing', probes, maxProbeMs, uploadMs: finishedUpload - started }));

let ready;
for (let attempt = 0; attempt < 120; attempt++) {
  ready = await json(new URL(`/videos/${id}`, api), { headers });
  assert.notEqual(ready.status, 'error', ready.failureCode);
  if (ready.status === 'ready') break;
  await sleep(2000);
}
assert.equal(ready?.status, 'ready');
assert.equal(ready.durationMs, 1000);
assert.equal(ready.metadata.videoCodec, 'h264');
const thumbnail = await fetch(new URL(ready.thumbnailUrl, api));
assert.equal(thumbnail.status, 200);
assert.equal(thumbnail.headers.get('content-type'), 'image/jpeg');
assert.deepEqual(Buffer.from(await thumbnail.arrayBuffer()).subarray(0, 2), Buffer.from([0xff, 0xd8]));

const partial = await fetch(new URL(ready.streamUrl, api), { headers: { range: `bytes=0-${fixture.length - 1}` } });
assert.equal(partial.status, 206);
assert.equal(partial.headers.get('content-range'), `bytes 0-${fixture.length - 1}/${totalBytes}`);
assert.deepEqual(Buffer.from(await partial.arrayBuffer()), fixture);

const download = await fetch(new URL(ready.downloadUrl, api), { headers, signal: AbortSignal.timeout(300_000) });
assert.equal(download.status, 200);
assert.equal(Number(download.headers.get('content-length')), totalBytes);
assert.match(download.headers.get('content-disposition') ?? '', /^attachment;/);
const expected = createHash('sha256');
for (let part = 1; part <= partCount; part++) expected.update(content(part));
const downloaded = createHash('sha256');
let bytesDownloaded = 0;
for await (const chunk of download.body) {
  downloaded.update(chunk);
  bytesDownloaded += chunk.byteLength;
}
assert.equal(bytesDownloaded, totalBytes);
const sha256 = downloaded.digest('hex');
assert.equal(sha256, expected.digest('hex'));
console.log(JSON.stringify({
  event: 'verified',
  id, bytesUploaded, bytesDownloaded, sha256,
  status: ready.status, durationMs: ready.durationMs, codec: ready.metadata.videoCodec,
  thumbnailType: thumbnail.headers.get('content-type'), rangeStatus: partial.status,
  probes, maxProbeMs, elapsedMs: Date.now() - started,
}));
