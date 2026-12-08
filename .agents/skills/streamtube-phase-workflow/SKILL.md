---
name: streamtube-phase-workflow
description: Run the StreamTube research, phase-planning, implementation, and acceptance workflow in Codex.
---

Follow the existing stage instructions and templates from the repository root.

| Stage | Instructions | Output |
|---|---|---|
| Research | `.claude/skills/research/SKILL.md` | `docs/decisions/technical-decisions-{slug}.md` |
| Context | `.claude/skills/plan-context/SKILL.md` | `context.md` |
| Validate | `.claude/skills/plan-validate/SKILL.md` | `validation.md` |
| Resolve | `.claude/skills/plan-resolve/SKILL.md` | Resolved gaps and `library-refs.md` |
| Build | `.claude/skills/plan-build/SKILL.md` | Phase plan and initial `progress.md` |
| Test specs, if applicable | `.claude/skills/plan-test-specs/SKILL.md` | Subproject test specs |
| Implement | `.claude/skills/implement/SKILL.md` | Code, tests, and updated `progress.md` |

Open `.claude/skills/plan-pipeline/SKILL.md` for shared conventions. Run stages in order and repeat validation after resolving gaps. Build the plan when validation is clean. Use the Phase 02 folder as the artifact format reference and the assignment's required paths for Phase 03.

When a stage calls a Claude-only reading agent, open its role under `.claude/agents/` and perform the same read-only extraction in the same stage. Preserve the sources, identifiers, and expected output for phases, decisions, correlations, inventories, and plans. Replace Claude-only file tools with Codex tools and use the project MCP servers for library and schema checks.

During implementation, record each SI and its test results. Review each acceptance criterion and automatic failure condition against repository evidence before closing the phase.
