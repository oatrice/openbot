### Fixed

- The ops gateway now gives each command a unique id, so two commands of the same action in the
  same millisecond no longer collide.
- A rate-limited restart no longer uses up its approval id, and the approval id is bound to the
  actor, reason and ref that requested it.
- A failed service restart on the VM is reported as an error instead of a success status.
- Every line of restart output keeps its correlation id.
- The audit log line now includes the service name.
