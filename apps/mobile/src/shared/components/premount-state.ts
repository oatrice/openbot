export type PremountPhase = "closed" | "closed-premounted" | "opening" | "open" | "closing";

export interface PremountState<Actions> {
  state(): PremountPhase;
  premount(): void;
  show(): boolean;
  open(actions: Actions): void;
  close(): void;
  settled(): void;
  snapshot(): Actions | undefined;
}

export function createPremountState<Actions>(): PremountState<Actions> {
  let phase: PremountPhase = "closed";
  let frozen: Actions | undefined;
  return {
    state: () => phase,
    premount() {
      if (phase === "closed") phase = "closed-premounted";
    },
    show() {
      if (phase === "opening" || phase === "open") return false;
      phase = "opening";
      return true;
    },
    open(actions) {
      frozen = actions;
      phase = "open";
    },
    close() {
      if (phase !== "open" && phase !== "opening") return;
      frozen = undefined;
      phase = "closing";
    },
    settled() {
      if (phase === "closing") phase = "closed-premounted";
    },
    snapshot: () => frozen,
  };
}
