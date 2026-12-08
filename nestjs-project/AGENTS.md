# NestJS backend

Use the development commands, testing and environment conventions in `nestjs-project/CLAUDE.md`. Run npm, Node, TypeScript, migrations, and tests inside the `nestjs-api` Compose container. Use Compose service names for service-to-service connections, including `db` and `mailpit`.

When editing a backend file, read the matching rules in `.claude/rules/` by inspecting their path frontmatter. The NestJS, TypeORM, JWT, and TypeScript rules apply to this subproject. Use `.claude/skills/testing-guide-nestjs-project/SKILL.md` for test conventions. Name unit tests `*.spec.ts`, integration tests `*.integration-spec.ts`, and end-to-end tests `*.e2e-spec.ts`. Run suites that share a test database sequentially with `--runInBand`.

Read the nearest project guidance and the approved phase technical specifications before changing APIs, entities, jobs, or persistence.
