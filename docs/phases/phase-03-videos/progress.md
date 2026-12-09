---
kind: phase
name: phase-03-videos
status: completed
---

# phase-03-videos — Progress

**Status:** completed
**SIs:** 6/6 completed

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

- **Status:** completed
- **Tests:** `npm test -- --runInBand` passou com 158 testes em 25 suítes. `npm run test:e2e -- --runInBand` passou com 58 testes em 4 suítes. `npx tsc --noEmit` e `npm run lint` saíram com código 0. A prova de 10 GB consta abaixo.
- **Observations:**
  - A revisão corrigiu a comparação de UUID em caixa alta, o tratamento de sessão multipart expirada, o cancelamento durante o desligamento do worker e o volume do PostgreSQL. O Compose foi reiniciado com o novo volume nomeado, preservando os registros existentes.
  - Os E2E confirmaram recuperação de objeto composto antes do commit, retorno 409 para sessão expirada, redespacho de evento sem job no Redis e transição para `error` após três tentativas.
  - Os erros preexistentes de lint foram corrigidos com tipos explícitos e ajustes de fixtures. Os cenários de teste e as regras do ESLint foram mantidos. A execução final das suítes ocorreu após a transferência de 10 GB, que compartilhava o disco do ambiente.
  - O Codex leu os dois MCPs na configuração efetiva do projeto. Foram obtidas referências via Context7 e executada uma consulta no PostgreSQL pelo MCP de desenvolvimento.


## Prova de 10 GB

Execução final em 2026-12-09 com `docker compose exec -T nestjs-api node scripts/verify-video-10gb.mjs`. A prova usa um MP4 H.264 de 1 segundo preenchido com um box `free`, com tamanho total de 10.000.000.000 bytes. O cliente autenticou via API e Mailpit, criou o rascunho e enviou 299 partes diretamente ao MinIO. O envio acima do limite recebeu HTTP 400.

| Item | Resultado |
|---|---|
| ID do vídeo | `895edec4-f144-4ad0-ace4-be4ae2fa59cf` |
| Bytes enviados / baixados | `10000000000` / `10000000000` |
| SHA-256 do original e do download | `8a45d9ebc97a32e2f8875bc1b8230a3455b83e3f2c06026d84ecb2a481fa7587` |
| Estado, duração e codec | `ready`, 1000 ms, `h264` |
| Thumbnail e streaming | `image/jpeg` com assinatura JPEG válida e intervalo reproduzido com HTTP 206 |
| Disponibilidade da API durante o envio | 102 respostas HTTP 200. Maior latência observada de 1934 ms. |
| Tempo até a confirmação / tempo total | 111.56 s / 255.85 s |

## Auditoria dos critérios de aceite

| Critério do enunciado | Veredito | Evidência |
|---|---|---|
| Decisões técnicas com opções, trade-offs e escolhas | Atendido | [TD-01 a TD-05 e resoluções](../../decisions/technical-decisions-phase-03-videos.md) |
| Contexto, validação, plano, progresso e referências | Atendido | [Contexto](context.md), [validação clean](validation.md), [plano](phase-03-videos.md), este progresso e [referências](library-refs.md) |
| SIs e especificações, mapa de dependências e entregáveis | Atendido | [Plano com seis SIs e cinco especificações técnicas](phase-03-videos.md) |
| Upload direto de até 10 GB, com rascunho | Atendido | Rascunho, 299 PUTs diretos e teste de limite na prova acima |
| Metadados, duração e thumbnail automáticos | Atendido | `ffprobe` reportou H.264 e 1.000 ms. FFmpeg gerou JPEG, conferido na prova e no E2E |
| URL única | Atendido | UUID como chave primária da migration e validação com IDs distintos no E2E |
| Streaming e download | Atendido | HTTP 206 com bytes corretos, 416 fora do intervalo, download autenticado com hash igual |
| Transições persistidas | Atendido | Rascunho e confirmação no E2E. O worker produziu `ready` para MP4, `error` para mídia inválida e `error` após esgotar retries |
| Storage, fila e worker via Compose | Atendido | [Compose](../../../nestjs-project/compose.yaml) com `storage`, `redis` e `video-worker`. Redis confirmou AOF e `noeviction` |
| Entidade e migration ligadas ao canal | Atendido | [Migration CreateVideos](../../../nestjs-project/src/database/migrations/1780000000000-CreateVideos.ts) e teste de FK, unicidade, rollback e reaplicação em PostgreSQL real |
| Testes unitários, integração e E2E | Atendido | 158 testes unitários e de integração e 58 E2E com serviços do Compose |
| Definition of Done completa | Atendido | Suítes do backend, `tsc --noEmit` e `npm run lint` com código 0 |
| Fork público e Git Flow | Atendido | Base da feature igual à `dev` em `8459b2f`. Pesquisa e validação antecedem os commits de implementação. A entrega segue pela `dev` do fork. |
| Instruções da ferramenta coerentes com a entrega | Atendido | [AGENTS.md](../../../AGENTS.md) e [instruções do backend](../../../nestjs-project/AGENTS.md) descrevem módulo, endpoints, storage, fila e worker |
| Fundação do Claude Code portada ao Codex | Atendido | [Skill do workflow](../../../.agents/skills/streamtube-phase-workflow/SKILL.md) e [configuração MCP](../../../.codex/config.toml) do projeto |

As condições de reprovação automática foram conferidas pelos mesmos registros. A ordem de commits comprova o workflow, a prova de carga comprova o upload direto, os testes usam infraestrutura real, e os checks técnicos e as instruções do Codex têm evidência reproduzível.
