### Added

- Block side effects on a `[TEST]` or `[EXP]` turn: a check can still read and run shell in its
  workspace, but it can no longer write a shared table, create or change a routine or agent, send
  a message, write the Vault, pay, or submit a browser form. Each refusal names the tool and points
  to the sandbox agent, and every refusal is logged for the weekly audit.
