# Epic: UI easy wins (verify-by-eye batch)

Batch of small, owner-visible UI issues in `oatricedev/openbot`, chosen because each one can be
verified by looking at the screen instead of reading logs.

| Batch | Issues | Status | UI verification |
| --- | --- | --- | --- |
| A | #229 thread scroll endpoints not centered; #128 no About item with the running version | #229 done, #128 done | side thread: buttons centered; menu: About shows the Settings version |
| B | #202 sticky date survives on non-conversation tabs; #162 skill badge not clickable | #202 investigated (still real, needs active-view plumbing); #162 queued | switch tabs: no sticky date; click badge: skills modal opens on that skill |
| C | #96 reorder servers in the Server menu; #155 drag-reorder backup models | queued | drag a row, restart, order persists; up/down buttons still work |

## Non-goals
- The upstream sync / release work (#227), done-check CI (#234, #235) and the v0.88 regressions
  (#198, #190, #186, #183, #131, #130) are owned by other agents and are not touched here.
- No mobile-only work (#173) and no intermittent compositing bugs (#118, #120) in this batch.

## Why this shape
- Every item has a deterministic, visible acceptance check, so a reviewer can accept or reject it
  without trusting an agent's summary.
- The batch reuses existing plumbing (`reorder()` for #96/#155, the menu/tray for #128, the scoped
  thread class for #229) instead of adding new storage or state.
