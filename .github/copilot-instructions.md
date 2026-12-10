# Copilot instructions

Follow the repository-wide [AGENTS.md](../AGENTS.md). Read README.md, docs/PRD.md and docs/TODO.md and docs/AI-HANDOFF.md before modifying the architecture. Preserve the existing React API/SSE contract, keep the legacy stack separate, and never claim unrun tests passed. Laravel owns public API and sessions/tasks; Rust owns document retrieval; Go owns model orchestration. Do not introduce Python app services or expose the unauthenticated local MVP. No destructive Docker operations, secrets, or new GitHub Actions without explicit user direction.
