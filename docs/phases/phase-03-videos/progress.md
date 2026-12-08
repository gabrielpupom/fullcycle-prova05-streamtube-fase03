---
kind: phase
name: phase-03-videos
status: in_progress
---

# phase-03-videos — Progress

**Status:** in_progress
**SIs:** 5/6 completed

## Fase 02 — Linha de base

- A branch `feature/phase-03-videos` saiu da `dev` do fork no commit `8459b2f`. A `dev` foi atualizada por fast-forward para a versão da Fase 02 do projeto original.
- PostgreSQL 17, Mailpit e o container da API subiram no Compose. A porta do banco ficou somente na rede interna nesta máquina porque outro projeto ocupa a porta 5432 no host.
- As duas migrations originais foram aplicadas. O teste original de migrations falhou quando executado sobre o banco já migrado porque as tabelas são removidas e o enum `verification_tokens_type_enum` permanece. A execução de referência usou um banco de integração vazio e um banco E2E migrado separado.
- `npm test -- --runInBand`: 23 suítes e 144 testes passaram.
- `npm run test:e2e -- --runInBand`: 3 suítes e 52 testes passaram.
- `npx tsc --noEmit`: exit 0.
- `npm run lint`: exit 1, com 150 erros e 40 avisos em 11 arquivos da Fase 02. A correção e a nova verificação integram o SI-03.6.

## Fase 03 — Etapas

### SI-03.1 — Infraestrutura e configuração de storage e fila

- **Status:** completed
- **Tests:** 6/6 testes de configuração passaram. `npx tsc --noEmit` e ESLint nos arquivos TypeScript alterados retornaram 0. Compose saudável, Redis respondeu PONG e MinIO aceitou PutObject/GetObject autenticados e negou leitura anônima. UploadPart assinado aceitou a parte do tamanho esperado, rejeitou comprimento incorreto e ListParts confirmou tamanho e ETag. A imagem do worker executou FFmpeg e ffprobe 5.1.9, gerou um MP4 e mediu duração de 1 segundo.
- **Observations:**
  - O container executável do worker entra no SI-03.4. O SI-03.1 entrega sua imagem base.
  - O schema da base de desenvolvimento foi recriado em um banco novo e as duas migrations originais reaplicadas. O banco usado na primeira execução foi preservado como `streamtube_baseline_snapshot`.

### SI-03.2 — Entidades, migration e propriedade por canal

- **Status:** completed
- **Tests:** 6 suítes e 26 testes passaram em PostgreSQL. A suíte iniciou com a migration de vídeo ausente e, após a implementação, validou o FK, a unicidade, a reversão e a reaplicação. TypeScript exit 0. Migration aplicada no banco de desenvolvimento.
- **Observations:** A suíte de migrations cria e remove um banco novo por execução. O banco do aplicativo e o das demais suítes ficam preservados.

### SI-03.3 — API de rascunho, assinatura de partes e conclusão

- **Status:** completed
- **Tests:** 2 E2E passaram com PostgreSQL e MinIO reais. Cobertura de JWT, dono, limite nominal, upload direto, manifesto incorreto, confirmação repetida e um único evento. TypeScript e ESLint da etapa retornaram 0.
- **Observations:** O teste de envio roteia a conexão até o storage interno preservando o cabeçalho Host da URL assinada.

### SI-03.4 — Despacho, worker, thumbnail e falhas

- **Status:** completed
- **Tests:** 3 E2E passaram com PostgreSQL, MinIO, Redis e o worker real do Compose. Um MP4 H.264 de 1 segundo chegou a ready com metadados e JPEG. Um arquivo inválido chegou a error com VIDEO_INVALID_MEDIA. TypeScript e ESLint da etapa retornaram 0.
- **Observations:** A assinatura de partes tem limite de 600 requisições por minuto para permitir 299 partes dentro da mesma janela sem remover a limitação. O namespace da fila pode separar o worker de testes.

### SI-03.5 — Status, streaming, thumbnail e download

- **Status:** completed
- **Tests:** 13 testes unitários de Range e 3 E2E passaram. Cobertura de 200, 206 nos três formatos aceitos, 416 com o tamanho, status privado, JPEG, acesso público e download autenticado com bytes iguais. TypeScript e ESLint da etapa retornaram 0.

### SI-03.6 — Verificação integral e documentação

- **Status:** pending
- **Tests:** —
