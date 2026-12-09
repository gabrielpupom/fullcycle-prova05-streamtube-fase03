---
kind: phase
name: phase-03-videos
---

# phase-03-videos — Library References

Consultas via Context7 MCP realizadas em 2026-12-08. As versões npm foram confirmadas no registry a partir do container do backend. As consultas de implementação devem seguir as versões fixadas abaixo.

| Decision | Dependency | Version | Context7 ID | APIs and references |
|---|---|---|---|---|
| TD-01 | `bullmq` | `5.81.5` | `/taskforcesh/bullmq` | `Queue.add`, ID de job, `Worker`, retry, jobs stalled e `UnrecoverableError`. [Fonte da versão](https://github.com/taskforcesh/bullmq/tree/v5.81.5) |
| TD-02, TD-04 | `@aws-sdk/client-s3` | `3.1186.0` | `/aws/aws-sdk-js-v3` | Comandos `CreateMultipartUpload`, `UploadPart`, `ListParts`, `CompleteMultipartUpload`, `AbortMultipartUpload`, `HeadObject`, `GetObject`, `PutObject`. [Fonte da versão](https://github.com/aws/aws-sdk-js-v3/tree/v3.1186.0/clients/client-s3) |
| TD-02 | `@aws-sdk/s3-request-presigner` | `3.1186.0` | `/aws/aws-sdk-js-v3` | `getSignedUrl`, endpoint e cabeçalhos assinados. [Fonte da versão](https://github.com/aws/aws-sdk-js-v3/tree/v3.1186.0/packages/s3-request-presigner) |
| TD-03 | `ffmpeg` e `ffprobe` | Série `5.1` do Debian Bookworm, pacote `7:5.1.9-0+deb12u1` consultado | `/websites/ffmpeg_documentation` | JSON do ffprobe, seleção de faixa de vídeo, extração de frame e limitação de protocolos. [Pacote Debian](https://packages.debian.org/bookworm/ffmpeg) |
| TD-02 | MinIO Community | `RELEASE.2025-10-15T17-29-55Z` | Compatibilidade confirmada com as operações S3 consultadas acima | Imagem local `ghcr.io/coollabsio/minio` com manifesto acessível. [Release MinIO](https://github.com/minio/minio/releases/tag/RELEASE.2025-10-15T17-29-55Z) · [Distribuição da imagem](https://github.com/coollabsio/minio/pkgs/container/minio) |
| TD-01 | Redis | Série `7.4` | `/taskforcesh/bullmq` | Persistência AOF e política de memória. [Recomendações do BullMQ](https://docs.bullmq.io/guide/going-to-production) |
