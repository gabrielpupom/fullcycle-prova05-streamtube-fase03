---
kind: phase
name: phase-03-videos
test_specs_aware: true
sources_mtime:
  docs/phases/phase-03-videos/context.md: "2026-12-08T16:25:44-03:00"
  docs/phases/phase-03-videos/validation.md: "2026-12-08T16:25:44-03:00"
  docs/phases/phase-03-videos/library-refs.md: "2026-12-08T16:21:54-03:00"
  docs/decisions/technical-decisions-phase-03-videos.md: "2026-12-08T16:25:44-03:00"
  docs/project-plan.md: "2026-12-08T16:14:48-03:00"
---

# Phase 03 — Upload e Processamento de Vídeos

## Objective

Permitir que o dono de um canal cadastre um vídeo ao iniciar o envio direto de até 10 GB. Após a confirmação, processar em segundo plano, extrair metadados e thumbnail e disponibilizar reprodução e download do original em rotas estáveis.

**Sources:** [context.md](context.md), [validation.md](validation.md), [library-refs.md](library-refs.md) e [decisões](../../decisions/technical-decisions-phase-03-videos.md).

## Step Implementations

### SI-03.1 — Infraestrutura e configuração de storage e fila

**Technical actions:** Fixar SDK S3, presigner e BullMQ em `nestjs-project/package.json`. Adicionar MinIO e Redis persistentes no Compose, bucket privado inicializado de forma idempotente e imagens preparadas para worker com FFmpeg e ffprobe. Separar endpoint interno S3 usado por API/worker e endpoint de assinatura usado pelo cliente. Adicionar namespace de configuração Joi, corrigir a sintaxe herdada de `MAIL_FROM` no exemplo e oferecer configuração de porta do banco para convivência com outras stacks.

**Tests:** Configuração rejeita valores inválidos. Verificar saúde do Compose, comando Redis real, bucket e operação real de objeto e confirmar os binários do worker via Compose.

**Acceptance criteria:** Dependências fixadas e serviços prontos com volume persistente. Comunicação entre containers por nome do serviço. Ref. TD-01 a TD-03.

### SI-03.2 — Entidades, migration e propriedade por canal

**Technical actions:** Adicionar entidades `Video` e `VideoOutbox` em `src/videos/entities/`, repositório em `src/videos/` e migration `CreateVideos` em `src/database/migrations/`. Mapear canal via `Channel.user_id`. Preservar enum e tabelas existentes. Garantir que fixtures de migration usem banco de teste isolado, apliquem e revertam a migration e consigam rodar com a base já migrada.

**Tests:** Migration contra PostgreSQL real, vínculo por canal, integridade do UUID e unicidade do evento. Rodar suites de migration e canal.

**Acceptance criteria:** Entidade e constraints correspondem ao Data Model. Reversão permite manter a Fase 02 funcional. Ref. TD-01, TD-04 e TD-05.

### SI-03.3 — API de rascunho, assinatura de partes e conclusão

**Technical actions:** Criar `videos.module.ts`, `videos.controller.ts`, DTOs e serviço de upload em `src/videos/`. Implementar adaptador S3 para sessão, assinatura, manifesto e reconhecimento de objeto final. Validar tamanho e propriedade. Fechar em transação com mensagem de outbox e permitir repetição da confirmação. Registrar contratos no OpenAPI.

**Tests:** Limites, tamanho de parte calculado, dono e não dono, manifesto divergente, repetição e recuperação de composição concluída. E2E envia partes diretamente ao MinIO.

**Acceptance criteria:** API persiste rascunho e recebe dados de controle da transferência. O objeto chega ao storage sem transitar no corpo de uma requisição da API. Ref. TD-02 e TD-05.

### SI-03.4 — Despacho, worker, thumbnail e falhas

**Technical actions:** Implementar produtor e consumidor BullMQ, despachante do outbox, bootstrap separado em `src/videos/worker/` e serviço `video-worker` no Compose. Aguardar DB, migration, Redis e bucket. Copiar arquivo ao temporário, extrair metadados e thumbnail, persistir ambos antes de marcar `ready`. Aplicar retry, reconciliar falhas terminais e encerrar subprocessos e conexões ao parar o worker.

**Tests:** Processamento de MP4 pequeno usando infraestrutura real, arquivo inválido, atualização de estados, redespacho e recuperação de falha terminal. Validar JPEG e metadados retornados.

**Acceptance criteria:** Confirmação aciona worker automaticamente e resulta em `ready` ou `error` persistido. API responde durante processamento. Ref. TD-01, TD-03 e TD-05.

### SI-03.5 — Status, streaming, thumbnail e download

**Technical actions:** Acrescentar consulta privada, rotas de mídia para vídeos prontos e serviço de leitura. Mapear respostas de intervalo, `Content-Type`, comprimento, disposição e cancelamento de stream. Verificar que o original recebido e o original baixado são iguais.

**Tests:** Intervalos aberto, fechado, sufixo e insatisfatível. Streaming anônimo, download com JWT, thumbnail, mídia em processamento e dois IDs sem colisão. Comparar bytes no E2E.

**Acceptance criteria:** ID estável, HTTP `206` com os bytes pedidos, thumbnail em JPEG e download disponível. Ref. TD-04.

### SI-03.6 — Verificação integral e documentação

**Technical actions:** Documentar módulo, contratos, serviços, comandos e fluxo de teste em `AGENTS.md` raiz e backend. Executar teste real com 10.000.000.000 bytes, validar limite excedido e disponibilidade da API durante upload. Registrar versões realmente instaladas, resultados por SI, Definition of Done e evidência para cada critério de aceite.

**Tests:** Suítes unitária, integração e E2E, TypeScript, lint, migrations e smoke test do Compose. Usar bancos isolados para as suítes que alteram schema e os E2E que exigem schema migrado.

**Acceptance criteria:** Comandos com exit code 0, evidência para a lista oficial e integração da feature em `dev`. Ref. enunciado e Definition of Done do projeto.

## Technical Specifications

### Data Model

| Table | Columns and constraints |
|---|---|
| `videos` | `id uuid PK` e identificador público, `channel_id uuid FK → channels.id` indexado, `title varchar(150)`, `status` enum com default `draft`, `source_key` único, `thumbnail_key` opcional e único, `content_type varchar(127)`, `size_bytes bigint` de 1 a 10.000.000.000, `upload_id` opcional, `duration_ms integer` opcional, `metadata jsonb` opcional, `failure_code` opcional, `created_at` e `updated_at`. |
| `video_outbox` | `video_id uuid PK, FK → videos.id`, `event_type`, `created_at`, `published_at` opcional. Um evento de processamento por vídeo. |

- Original em `videos/{id}/original` e thumbnail em `videos/{id}/thumbnail.jpg`, no mesmo bucket privado.
- Metadados de saída incluem container, codec de vídeo, largura, altura e codec de áudio quando presente. Status e colunas de saída são atualizados juntos.
- `size_bytes` é valor inteiro exato e exposto em JSON como número. O limite cabe no intervalo seguro do JavaScript.
- Sessão multipart usa partes de 33.554.432 bytes e até 299 partes, com tamanho exato da última. Content-Length assinado e tamanhos confirmados pelo storage. Limpar sessões antigas por política de expiração do bucket onde suportada.

### API Contracts

As operações de controle usam JSON e UUID. Respostas seguem convenções existentes, incluindo os filtros de erro da Fase 02.

| Method and path | Request | Success |
|---|---|---|
| `POST /videos` | JWT, `{title, contentType, sizeBytes}` | `201 {id,status,partSize,partCount}`, status `draft` |
| `POST /videos/:id/parts` | JWT, `{partNumber}` | `200 {url,contentLength,expiresIn}`, link PUT válido por 900 s |
| `POST /videos/:id/complete` | JWT, `{parts:[{partNumber,etag}]}` | `202 {id,status}`, retorna o estado persistido em repetição |
| `GET /videos/:id` | JWT | `200 {id,title,status,sizeBytes,durationMs,metadata,failureCode,streamUrl,thumbnailUrl,downloadUrl}`, URLs disponíveis em `ready` |
| `GET /videos/:id/stream` | `Range` opcional | `200` ou `206` com stream e `Accept-Ranges: bytes`. `206` contém `Content-Range` e `Content-Length`. |
| `GET /videos/:id/thumbnail` | UUID | `200 image/jpeg` |
| `GET /videos/:id/download` | JWT | `200` com stream do original, `Content-Length` e `Content-Disposition: attachment`. |

- Cliente realiza PUT de cada parte conforme o tamanho calculado e lê o ETag. CORS do storage precisa permitir PUT e expor ETag em consumo por navegador.
- Propagar cancelamento do cliente ao stream de leitura. Em caso de erro depois dos cabeçalhos, encerrar a resposta.
- O status inicial é `draft`. Aceitar somente vídeo com faixa decodificável e duração válida. A reprodução usa o codec original suportado pelo cliente.

### Authorization Matrix

| Operation | Anonymous | Authenticated other channel | Owner |
|---|---|---|---|
| Create draft | 401 | Creates on own channel | Creates on own channel |
| Sign part, confirm, view private status | 401 | 404 | Allowed |
| Stream and thumbnail while ready | Allowed | Allowed | Allowed |
| Download while ready | 401 | Allowed | Allowed |
| Read bytes before ready | 404 for public routes, 401 for download | 404 | 404 |

### Error Catalog

| HTTP or status | Application value | Condition |
|---|---|---|
| 400 | `VALIDATION_ERROR` | Invalid DTO, UUID or declared size |
| 401 | Existing JWT guard | Authentication required or invalid token |
| 404 | `VIDEO_NOT_FOUND` | Video absent, access outside ownership, or media unavailable |
| 409 | `VIDEO_UPLOAD_STATE` | Wrong upload state or no active multipart session |
| 422 | `VIDEO_UPLOAD_MISMATCH` | Missing part, invalid manifest, ETag or size mismatch |
| 416 | `VIDEO_RANGE_NOT_SATISFIABLE` | Valid single range outside the object, with `Content-Range: bytes */size` |
| 503 | `VIDEO_STORAGE_UNAVAILABLE` | Temporary storage response failure |
| error | `VIDEO_INVALID_MEDIA`, `VIDEO_PROCESSING_FAILED` | Permanent or exhausted worker failure saved on the video |

### Events/Messages

| Event | Producer and consumer | Data | Semantics |
|---|---|---|---|
| `video.upload.completed.v1` | Upload service writes outbox. Dispatcher sends to queue `video-processing`. Worker handles. | `{videoId: UUID}` | ID equals video UUID. Confirmed processing state and outbox commit together. Publication retries if Redis is unavailable. Job delivery is at least once. |

The processor reads the source key from PostgreSQL and ignores terminal videos. It has three attempts with exponential backoff from five seconds. Invalid media is terminal. The reconciler reads terminal job failures even after a process restart and updates only videos in `processing`.

## Dependency Map

```text
SI-03.1 (storage, Redis and settings)
  │
  ▼
SI-03.2 (database and ownership)
  │
  ▼
SI-03.3 (upload control and outbox)
  │
  ▼
SI-03.4 (dispatch and worker)
  │
  ▼
SI-03.5 (streaming, thumbnail and download)
  │
  ▼
SI-03.6 (audit, docs and integration)
```

## Deliverables

| Capability from project plan | Evidence planned |
|---|---|
| Object storage | SI-03.1 services and SI-03.3 storage integration |
| Background processing | SI-03.4 Redis, worker and processing test |
| Upload to 10 GB without occupying API | SI-03.3 direct parts and SI-03.6 full-size test |
| Automatic draft | SI-03.3 HTTP and database assertions |
| Automatic duration and metadata | SI-03.4 worker verification |
| Thumbnail from frame | SI-03.4 worker, SI-03.5 JPEG response |
| Unique URL | SI-03.2 database key, SI-03.5 two-video verification |
| Streaming | SI-03.5 HTTP byte ranges |
| Download | SI-03.5 byte and authentication checks |
| Workflow and Definition of Done | Decisions, context, validation, refs, progress and SI-03.6 evidence |
