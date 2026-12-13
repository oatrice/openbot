### Fixed

- Show the waiting-for-reply block on remote and web clients as soon as a task is delegated, while the sender turn still runs. Before, the task wire format dropped the reply data, so the block waited for the turn to end.
