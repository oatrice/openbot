# Context (#124)
- Backend snapshot already carries both fields: agent-tasks.ts snapshot() + #publicTask awaitedReplies; queue from taskWork.
- Strip point: team-protocol agent-tasks-v1 task codec (fields/sparseRecord rebuild).
- Encode gate points: agentTasksWireSnapshot (events + list) and agentTaskWire (start route).
- Compat gates: bun run test:team-legacy-clients (v1-v3, v7, v8, v9), protocol capability limits unchanged (no new capability).
