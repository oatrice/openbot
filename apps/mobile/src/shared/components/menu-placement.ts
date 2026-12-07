export interface MenuRoomInputs {
  windowHeight: number;
  safeAreaTop: number;
  safeAreaBottom: number;
  anchorY: number;
  anchorHeight: number;
}

export interface MenuRoom {
  placement: "top" | "bottom";
  maxHeight: number;
}

const MARGIN = 12;

export function menuRoom(inputs: MenuRoomInputs): MenuRoom {
  const above = inputs.anchorY - inputs.safeAreaTop - MARGIN;
  const below = inputs.windowHeight - inputs.anchorY - inputs.anchorHeight - inputs.safeAreaBottom - MARGIN;
  const placement = above > below ? "top" : "bottom";
  const usable = inputs.windowHeight - inputs.safeAreaTop - inputs.safeAreaBottom;
  return { placement, maxHeight: Math.max(0, Math.min(usable, placement === "top" ? above : below)) };
}

function sameInputs(left: MenuRoomInputs, right: MenuRoomInputs): boolean {
  return (
    left.windowHeight === right.windowHeight &&
    left.safeAreaTop === right.safeAreaTop &&
    left.safeAreaBottom === right.safeAreaBottom &&
    left.anchorY === right.anchorY &&
    left.anchorHeight === right.anchorHeight
  );
}

export interface PlacementStore {
  measure(inputs: MenuRoomInputs): MenuRoom;
  resolve(inputs: MenuRoomInputs): MenuRoom;
  invalidate(reason: string): void;
  invalidationReason(): string | null;
}

export function createPlacementStore(): PlacementStore {
  let measured: { inputs: MenuRoomInputs; room: MenuRoom } | null = null;
  let reason: string | null = null;
  return {
    measure(inputs) {
      const room = menuRoom(inputs);
      measured = { inputs: { ...inputs }, room };
      reason = null;
      return room;
    },
    resolve(inputs) {
      if (measured && !sameInputs(measured.inputs, inputs)) {
        measured = { inputs: { ...inputs }, room: menuRoom(inputs) };
        reason = "inputs-changed";
        return measured.room;
      }
      return measured?.room ?? menuRoom(inputs);
    },
    invalidate(nextReason) {
      measured = null;
      reason = nextReason;
    },
    invalidationReason() {
      return reason;
    },
  };
}
