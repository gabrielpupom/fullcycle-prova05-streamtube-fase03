---
scope_type: phase
related_phases: [3]
status: decided
date: 2026-12-08
scope_description: "Backend de upload direto, processamento assíncrono, streaming e download de vídeos."
---

# Decisões técnicas — Fase 03 — Upload e Processamento de Vídeos

O escopo vem de [Fase 03 no plano do projeto](../project-plan.md#fase-03--upload-e-processamento-de-vídeos) e do enunciado da prova. A Fase 02 fornece autenticação JWT, canais e PostgreSQL. MinIO local e a API compatível com S3 já são definidos pela arquitetura. A Fase 04 define o gerenciamento e a publicação editorial.

## TD-01 — Fila de processamento

**Capability:** Serviço de processamento em segundo plano (filas)

**Opções**

- **BullMQ com Redis.** Fornece API Node.js de filas e workers, retry com backoff e identificação de jobs por ID. Requer Redis persistente e tratamento da fronteira entre PostgreSQL e a fila.
- **RabbitMQ.** Oferece confirmação de publicação, confirmação de consumo e roteamento AMQP. Os recursos de roteamento têm pouca aplicação em um pipeline de vídeo com um tipo de job. O desenho ainda teria de conectar a transação do PostgreSQL à publicação no broker.
- **pg-boss.** Usa o PostgreSQL existente e permite enfileiramento com a transação da aplicação. Adiciona carga de fila no banco relacional e acopla o ciclo operacional da fila ao banco do projeto.

**Recomendação e decisão:** BullMQ com Redis em serviço dedicado no Compose. Usar persistência AOF e política `noeviction`. A conclusão grava o estado do vídeo e uma entrada de outbox na mesma transação. Um despachante publica essa entrada com o UUID do vídeo como ID estável do job. A entrada é marcada após a publicação. O consumidor deve aceitar reentrega.

Fontes: [BullMQ em produção](https://docs.bullmq.io/guide/going-to-production), [IDs de jobs](https://docs.bullmq.io/guide/jobs/job-ids), [RabbitMQ Reliability Guide](https://www.rabbitmq.com/docs/reliability), [pg-boss](https://github.com/timgit/pg-boss). Context7: `/taskforcesh/bullmq`, `/timgit/pg-boss`.

## TD-02 — Upload multipart direto ao storage

**Capability:** Upload de vídeos com suporte a arquivos de até 10GB sem impacto na performance
**Capability:** Pré-cadastro automático do vídeo como rascunho ao iniciar o upload
**Capability:** Serviço de armazenamento de arquivos (vídeos e thumbnails)

**Opções**

- **Proxy de upload com stream na API.** Mantém o consumo de memória limitado, mas ocupa conexões e banda da API por toda a transferência.
- **PUT direto em uma requisição.** Simplifica o cliente, mas o limite do PUT simples do S3 é inferior a 10 GB e a interrupção exige repetir o envio.
- **Multipart com URLs pré-assinadas.** O cliente envia as partes diretamente ao S3/MinIO e repete partes isoladas. A API precisa gerenciar a sessão e conferir as partes antes de concluir.

**Recomendação e decisão:** multipart pré-assinado, com limite decimal de 10.000.000.000 bytes e tamanho de parte de 32 MiB, salvo a última. A API cria um rascunho para o canal autenticado, inicia a sessão multipart e assina cada parte solicitada pelo proprietário. A conclusão verifica tamanho e sequência das partes no storage antes de compor o objeto. O manifesto é vinculado aos ETags retornados pelo storage, e a API verifica o objeto final. Usar um bucket privado, chaves determinísticas por UUID e prefixos para originais e thumbnails. Preservar a URL interna por nome do serviço e assinar as URLs de cliente com o endpoint externo configurado.

Fontes: [Limites do multipart S3](https://docs.aws.amazon.com/AmazonS3/latest/userguide/qfacts.html), [Fluxo multipart S3](https://docs.aws.amazon.com/AmazonS3/latest/userguide/mpuoverview.html), [UploadPart](https://docs.aws.amazon.com/AmazonS3/latest/API/API_UploadPart.html). Context7: `/aws/aws-sdk-js-v3`.

## TD-03 — Processamento e thumbnail

**Capability:** Processamento automático do vídeo após upload (extração de duração e metadados)
**Capability:** Geração automática de thumbnail a partir de um frame do vídeo

**Opções**

- **FFmpeg no processo da API.** Simplifica a implantação, mas faz a API competir com o processamento por CPU, espaço e conexões.
- **Worker separado com URL pré-assinada como entrada.** Permite leitura seletiva para formatos com acesso aleatório pelo HTTP. Acrescenta dependência da validade da URL e permite que o processo execute com acesso à rede.
- **Worker separado com arquivo temporário local.** Impõe custo de E/S e disco proporcional ao arquivo. Permite seek previsível, limites explícitos, caminho local controlado e isolamento em relação à API.

**Recomendação e decisão:** worker separado, com concorrência inicial de um job por container. Copiar o objeto com stream e backpressure para arquivo temporário. Usar ffprobe para obter duração e metadados técnicos e FFmpeg para extrair uma imagem JPEG. Executar os binários com argumentos separados, protocolos de entrada limitados, tempo máximo e limpeza dos temporários. Preservar o original para reprodução e download. Transcodificação adaptativa fica fora do escopo descrito pelo plano do projeto.

Fontes: [ffprobe](https://ffmpeg.org/ffprobe.html), [FFmpeg](https://ffmpeg.org/ffmpeg.html), [protocolos FFmpeg](https://ffmpeg.org/ffmpeg-protocols.html). Context7: `/websites/ffmpeg_documentation`.

## TD-04 — Identidade da URL, streaming e download

**Capability:** URL única por vídeo, sem conflito com outros vídeos
**Capability:** Reprodução via streaming (sem necessidade de download completo)
**Capability:** Download do vídeo pelo usuário

**Opções**

- **Slug derivado do título e streaming HLS.** URLs legíveis e possibilidade de reprodução adaptativa. Exige estratégia de colisões e alteração de títulos, além de codificação, empacotamento e múltiplos objetos por vídeo.
- **URL estável por UUID e redirecionamento para link assinado.** Remove a API do caminho dos bytes. Transfere a negociação HTTP ao storage e expõe ao cliente uma URL temporária com acesso direto ao objeto.
- **URL estável por UUID e leitura parcial delegada ao storage.** A API controla autorização e contrato HTTP. A banda de saída da API aumenta, mas a resposta usa stream com backpressure e o storage fornece apenas o intervalo pedido.

**Recomendação e decisão:** rota estável identificada pelo UUID, com unicidade imposta pela chave primária. Para reprodução, repassar um intervalo de bytes ao storage e devolver `206`, devolvendo `416` para intervalo insatisfatível e `200` para leitura normal. A API entrega download do original como anexo. A visibilidade de vídeos prontos segue a arquitetura do projeto, que prevê reprodução anônima. Ações de envio, encerramento e estados privados são do proprietário. A publicação editorial permanece para a Fase 04.

Fontes: [S3 GetObject](https://docs.aws.amazon.com/AmazonS3/latest/API/API_GetObject.html), [RFC 9110 — Range Requests](https://www.rfc-editor.org/rfc/rfc9110.html#name-range-requests), [CLAUDE.md](../../CLAUDE.md).

## TD-05 — Estado e falhas do processamento

**Capability:** Pré-cadastro automático do vídeo como rascunho ao iniciar o upload
**Capability:** Processamento automático do vídeo após upload (extração de duração e metadados)

**Opções**

- **Derivar o estado da fila e dos objetos.** Evita colunas de estado, mas torna consultas dependentes de múltiplos serviços e da retenção dos jobs.
- **Persistir estado no vídeo e reconciliar efeitos externos.** Adiciona transições explícitas e lógica de recuperação. O PostgreSQL fornece um estado de domínio consultável mesmo durante indisponibilidade da fila.

**Recomendação e decisão:** persistir `draft → processing → ready | error`. Apenas um objeto concluído e validado pode entrar em `processing`. O worker grava thumbnail e metadados antes de confirmar `ready`. Falhas transitórias têm retry com backoff. Arquivo inválido ou falha terminal leva a `error` com código público estável. Conclusão repetida e reentrega devem ser seguras, incluindo interrupção após a composição do objeto no storage. Chaves estáveis e transições condicionais preservam o resultado já gravado.

Fontes: [BullMQ — retry de jobs](https://docs.bullmq.io/guide/retrying-failing-jobs), [BullMQ — jobs idempotentes](https://docs.bullmq.io/patterns/idempotent-jobs), [Fase 03 no plano](../project-plan.md#fase-03--upload-e-processamento-de-vídeos).

## Resoluções da validação

- **AMB-1 → TD-02 e TD-05.** Serializar a confirmação por vídeo com bloqueio transacional de linha e operações de storage com tempo limite. Se o objeto final existir com tamanho e identificação esperados, confirmar a mesma sessão sem repetir a composição. O ID de outbox é único por vídeo. A API pode tentar novamente após erro de rede ou falha de commit.
- **MD-1 → TD-01, TD-03 e TD-05.** Aplicar até três tentativas, com backoff exponencial a partir de cinco segundos. Ausência de faixa de vídeo, duração inválida ou mídia inválida é falha definitiva. O Redis mantém os jobs enquanto o processamento estiver pendente, permitindo recuperar o estado terminal de falha após reinício. O worker reconcilia jobs parados ou esgotados com o banco, atualizando somente linhas ainda em `processing`.
- **MD-2 → TD-04.** Reprodução e thumbnail de vídeo pronto são anônimos. Download requer conta autenticada e aceita qualquer vídeo pronto. A API suporta um intervalo fechado, aberto ou sufixo. Intervalo insatisfatível retorna `416` e `Content-Range: bytes */{size}`. O servidor pode ignorar um campo de Range malformado, unidade desconhecida ou solicitação de múltiplos intervalos e responder `200`, conforme RFC 9110.
- **DG-1 → TD-01, TD-02 e TD-03.** Fixar as versões em [library-refs.md](../phases/phase-03-videos/library-refs.md). A inicialização aguarda PostgreSQL, migrations, bucket privado e Redis. Testes de domínio usam banco separado dos testes que exercitam migrations. Testes de ponta a ponta usam a rede Compose e o mesmo worker real em um banco de teste migrado.
