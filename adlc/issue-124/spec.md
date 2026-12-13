# Spec (#124)
- Wire task codec gains OPTIONAL `awaitedReplies` + `queue` (additive).
- Encode (`agentTaskWire`) includes each field only when the client negotiated `agent-thread-requests-v1` / `agent-thread-queue-v1`.
- Missing fields decode as undefined (older senders); older readers drop them (frozen decoders rebuild from declared keys only).
- No local IPC/desktop push change; no required field; no semantic change to released protocols.
