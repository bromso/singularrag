# For agents working in this repository

The truth about singularrag's architecture, data model, interfaces, procedures and decisions is the knowledge bundle under `knowledge/`; start at `knowledge/index.md` and read the Decisions before changing what they constrain. When you change code under a `stable` concept's `resource` or `sources`, `bun knowledge/lint.ts` names the concept and fails until it is re-verified (a human adds a `verified` entry dated on or after the change) or set to `status: draft`. Dated specs and plans under `docs/` are history, not instructions.
