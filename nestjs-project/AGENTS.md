# NestJS backend

Use the development commands, testing and environment conventions in `nestjs-project/CLAUDE.md`. Run npm, Node, TypeScript, migrations, and tests inside the `nestjs-api` Compose container. Use Compose service names for service-to-service connections, including `db` and `mailpit`.

When editing a backend file, read the matching rules in `.claude/rules/` by inspecting their path frontmatter. The NestJS, TypeORM, JWT, and TypeScript rules apply to this subproject. Use `.claude/skills/testing-guide-nestjs-project/SKILL.md` for test conventions. Name unit tests `*.spec.ts`, integration tests `*.integration-spec.ts`, and end-to-end tests `*.e2e-spec.ts`. Run suites that share a test database sequentially with `--runInBand`.

Read the nearest project guidance and the approved phase technical specifications before changing APIs, entities, jobs, or persistence.

## Video runtime

From `nestjs-project/`, copy `.env.example` to `.env` on the first run and start the stack with `docker compose up -d --build --wait`. Set `DB_PUBLISHED_PORT` in `.env` if port 5432 is occupied on the host. The Compose `backend-init` service installs locked dependencies and applies migrations before starting the API and worker. `storage-init` creates the private bucket idempotently. The API listens on port 3000. MinIO is published on host port 9000 by default, and Redis communicates over the Compose network.

Use `VIDEO_S3_ENDPOINT` for server-side storage operations and `VIDEO_S3_PUBLIC_ENDPOINT` for the host embedded in client PUT URLs. For a local browser, the default signing endpoint is `http://localhost:9000`. Re-sign a part after the 15-minute URL expires. S3 deployments should configure bucket CORS for the client origin, allow PUT and expose ETag, and configure expiration for incomplete multipart uploads. The local MinIO expires stale uploads after 24 hours.

### Upload and playback

1. Send `POST /videos` with a bearer token and `{title, contentType, sizeBytes}`. The response supplies `id`, `partSize` and `partCount`.
2. Request `POST /videos/:id/parts` with `{partNumber}` for each part, starting at 1. PUT the exact bytes directly to its `url` and retain the ETag. The maximum is 10,000,000,000 bytes. Parts use 32 MiB except the final part.
3. Send `POST /videos/:id/complete` with `{parts:[{partNumber,etag}]}`. Poll `GET /videos/:id` as the owner. The worker processes the original from the private bucket and creates a JPEG.
4. On `ready`, use `streamUrl` with an optional `Range: bytes=0-1048575`. The API serves `206 Partial Content` for a satisfiable range and `416` with the total size for an unsatisfiable range. `thumbnailUrl` is public. `downloadUrl` requires a valid JWT and returns the original as an attachment.

The video source lives at `videos/{id}/original` and its thumbnail at `videos/{id}/thumbnail.jpg`. `src/database/migrations/1780000000000-CreateVideos.ts` adds the channel-owned `videos` and the transactional `video_outbox`. `src/videos/worker/main.ts` is the standalone worker entry point. BullMQ job IDs equal video UUIDs, and `VIDEO_QUEUE_PREFIX` isolates the Redis namespace. Keep at least one maximum-size video of free temporary space per worker. The worker preserves the original container and codecs, so playback depends on client codec support.

### Running the Phase 03 checks

Use an isolated database for the full suites since Phase 02 test setup deletes fixture users and channels. The E2E worker must use that same test database and a distinct Redis prefix.

```bash
docker compose exec -T db createdb -U streamtube streamtube_phase03_check
docker compose exec -T -e DB_NAME=streamtube_phase03_check nestjs-api npm run migration:run
docker compose run -d --rm --no-deps --name streamtube-phase03-check-worker \
  -e DB_NAME=streamtube_phase03_check -e VIDEO_QUEUE_PREFIX=phase03-check video-worker
docker compose exec -T -e DB_NAME=streamtube_phase03_check nestjs-api npm test -- --runInBand
docker compose exec -T -e DB_NAME=streamtube_phase03_check nestjs-api npm run test:e2e -- --runInBand
docker compose exec -T nestjs-api npx tsc --noEmit
docker compose exec -T nestjs-api npm run lint
docker stop streamtube-phase03-check-worker
```

For the full-size proof, run `docker compose exec -T nestjs-api node scripts/verify-video-10gb.mjs` on a stable local stack. The script creates a test account through the API and Mailpit, uploads a padded playable MP4 directly to MinIO, verifies processing, extracts a byte range and checks SHA-256 of the full download. It writes 10 GB to local storage.
