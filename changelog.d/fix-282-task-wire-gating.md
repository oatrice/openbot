### Fixed

- Send the awaited replies and queue of a task only to clients with the matching Team API
  capabilities. Before, clients without them got fields their wire codec does not know.
