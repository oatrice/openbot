export const SCROLL_NAVIGATION_FLAG_KEY = "openbot:chat-scroll-navigation";

export const NEAR_ENTER_PX = 80;

export const NEAR_EXIT_PX = 120;

export const NEW_MESSAGE_BADGE_CAP = 99;

/** The flag is on only for the exact value "on"; anything else, or any read failure, means off. */
export function readScrollNavigationFlag(storage?: Pick<Storage, "getItem"> | null): boolean {
  try {
    const source = storage ?? (typeof window === "undefined" ? undefined : window.localStorage);
    return source?.getItem(SCROLL_NAVIGATION_FLAG_KEY) === "on";
  } catch {
    return false;
  }
}

/** Enters the near-bottom zone at 80px and only leaves it above 120px. */
export function nextAtLatest(previous: boolean, remaining: number): boolean {
  return remaining <= (previous ? NEAR_EXIT_PX : NEAR_ENTER_PX);
}

/** Endpoints need scrollable content, never a section count. */
export function scrollEndpointsAvailable(flagEnabled: boolean, lastScroll: number): boolean {
  return flagEnabled && lastScroll > 0;
}

/**
 * While the flag is on, the rail badge replaces the floating button. Discontinuous
 * history keeps the button because it is the only load-latest path there.
 */
export function showsFloatingScrollButton(input: {
  flagEnabled: boolean;
  showScrollToLatest: boolean;
  discontinuous: boolean;
}): boolean {
  return input.flagEnabled ? input.discontinuous : input.showScrollToLatest || input.discontinuous;
}

/** Visible badge text; the accessible label keeps the full count. */
export function badgeCountLabel(count: number): string {
  if (count <= 0) return "";
  return count > NEW_MESSAGE_BADGE_CAP ? `${NEW_MESSAGE_BADGE_CAP}+` : String(count);
}
