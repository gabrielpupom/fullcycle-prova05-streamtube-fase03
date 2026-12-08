# StreamTube

Continue the existing StreamTube monorepo. `nestjs-project/` contains the NestJS 11 API with authentication, users, and channels. `next-frontend/` contains the Next.js frontend from Phases 01 and 02. See `docs/project-plan.md` for phase scope and `docs/diagrams/software-arch.mermaid` for the target architecture.

## Project conventions

- Follow the working principles, test policy, and Git conventions in `CLAUDE.md`. The architecture diagram describes the target system.
- Use the backend instructions in `nestjs-project/AGENTS.md` for API, database, worker, and infrastructure work.
- Use a `feature/*` branch from `dev` and integrate through `dev`. Use short commits and keep feature work off `main`.

## Phase workflow on Codex

Use the repository skill at `.agents/skills/streamtube-phase-workflow/SKILL.md`. It maps the original research, planning, and implementation stages and their read-only assistants to a manual Codex workflow. Reuse the original rules, stage instructions, and templates under `.claude/`.

Use the project MCP configuration at `.codex/config.toml` in a trusted Codex workspace. Consult Context7 for version-specific library documentation before implementing and record the reference in the phase artifacts. The Postgres MCP uses the Compose network. The backend container must be running when it starts.

## Verification

Run the relevant unit, integration, and end-to-end tests for each step. Before closing a phase, run the full backend suites, `npx tsc --noEmit`, and `npm run lint` in the Compose container. Record evidence against each acceptance criterion.
