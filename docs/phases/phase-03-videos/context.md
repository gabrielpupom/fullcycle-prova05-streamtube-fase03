---
kind: phase
name: phase-03-videos
sources_mtime:
  docs/project-plan.md: "2026-12-08T16:14:48-03:00"
  docs/decisions/technical-decisions-phase-03-videos.md: "2026-12-08T16:25:44-03:00"
  docs/phases/phase-02-auth/phase-02-auth.md: "2026-12-08T16:14:53-03:00"
---

# phase-03-videos — Context

## Scope

**Phase name:** Fase 03 — Upload e Processamento de Vídeos

**Deliverables:** upload de até 10 GB funcional, processamento automático do vídeo, streaming e URLs únicas. O enunciado também exige download, infraestrutura no Compose, migration, testes e artefatos rastreáveis do workflow.

**Affected subprojects:** `nestjs-project/`, incluindo API, worker e Compose.

**Out of scope:** interface em `next-frontend/` e gestão ou publicação editorial da Fase 04.

**Sequencing notes:** Fases 01 e 02 fornecem NestJS, PostgreSQL, migrations, guard JWT global, filtro de domínio, configuração validada e canal criado no cadastro.

## Decisions Index

| Ref | Scope | Topic | Status | Decision |
|---|---|---|---|---|
| TD-01 | Backend e infraestrutura | Fila | Decided | BullMQ, Redis persistente, outbox PostgreSQL |
| TD-02 | API e MinIO | Envio | Decided | Multipart direto com URLs temporárias, rascunho e verificação |
| TD-03 | Worker | Processamento | Decided | Arquivo temporário, ffprobe, FFmpeg, original preservado |
| TD-04 | API e MinIO | Consumo | Decided | UUID, intervalos HTTP, download do original |
| TD-05 | API e worker | Estado | Decided | draft, processing, ready, error e reentrega segura |

_Source files:_

- `docs/decisions/technical-decisions-phase-03-videos.md`

## Capability Coverage

| Capability | Covered by |
|---|---|
| Serviço de armazenamento de arquivos (vídeos e thumbnails) | TD-02, TD-03 |
| Serviço de processamento em segundo plano (filas) | TD-01 |
| Upload de vídeos com suporte a arquivos de até 10GB sem impacto na performance | TD-02 |
| Pré-cadastro automático do vídeo como rascunho ao iniciar o upload | TD-02, TD-05 |
| Processamento automático do vídeo após upload (extração de duração e metadados) | TD-01, TD-03, TD-05 |
| Geração automática de thumbnail a partir de um frame do vídeo | TD-03 |
| URL única por vídeo, sem conflito com outros vídeos | TD-04 |
| Reprodução via streaming (sem necessidade de download completo) | TD-04 |
| Download do vídeo pelo usuário | TD-04 |

## Decisions Detail

- **TD-01:** Redis como serviço dedicado. O mesmo commit que muda o vídeo para `processing` registra a mensagem de outbox. Publicação com ID estável e consumo idempotente.
- **TD-02:** Bucket privado compatível com S3 e chaves determinísticas. Envio direto de partes de 32 MiB, limite de 10.000.000.000 bytes e verificação no storage. O canal vem da conta autenticada. A URL assinada usa o endpoint que o cliente alcança.
- **TD-03:** Worker separado realiza cópia em disco com backpressure, obtém duração e metadados por ffprobe e grava thumbnail JPEG gerado por FFmpeg. Concorrência inicial de um job.
- **TD-04:** UUID estável, leitura parcial no storage e download como anexo. Vídeo pronto pode ser reproduzido anonimamente. Operações de upload e consulta de estados privados pertencem ao dono.
- **TD-05:** Estado persistido com transições condicionais e retry de falhas transitórias. Reenvio de confirmação e reentrega preservam o resultado em caso de interrupção.

## Dependency Map Inputs

- `Channel.user_id` é único e serve para localizar o canal do dono a partir do `sub` do JWT.
- O Compose original tem `nestjs-api`, `db` e `mailpit`. Serviços adicionados dependem da rede interna, do bucket inicializado e das migrations.
- A entrega deve reutilizar o guard global, `@Public()`, o filtro de domínio e os padrões de configuração e repositório.
- A automação de testes de upload precisa alcançar o endpoint externo que aparece nas assinaturas. Os testes de integração e E2E devem exercitar PostgreSQL, Redis, MinIO e worker reais.
- A Definition of Done exige as suítes relevantes e completas, TypeScript e lint, com o critério do limite de upload verificado separadamente.

## Validation Resolutions

| Finding | Resolution |
|---|---|
| AMB-1 | Confirmar por ID único com bloqueio de linha, reconhecimento de objeto composto e outbox transacional única. |
| MD-1 | Até três tentativas com backoff. Mídia inválida encerra o job e o worker reconcilia falhas terminais após reinício. |
| MD-2 | Download para usuário autenticado. Streaming público para vídeo pronto. Um intervalo válido, com `416` e tamanho para intervalo insatisfatível. |
| DG-1 | Bibliotecas fixadas em `library-refs.md`, dependências de inicialização explícitas e bancos de teste isolados. |
