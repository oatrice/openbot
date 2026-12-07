import type { PremountPhase } from "./premount-state";

/**
 * The rows the open menu renders. While the menu is open the snapshot taken at open wins, so a
 * refetch or a read-state change cannot rewrite the rows under the user's finger. Every other phase
 * renders the live list.
 */
export function visibleActions<Actions>(phase: PremountPhase, snapshot: Actions | undefined, live: Actions): Actions {
  return phase === "open" && snapshot !== undefined ? snapshot : live;
}
