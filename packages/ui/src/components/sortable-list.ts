import { createSignal, onCleanup } from "solid-js";

export interface SortableListOptions {
  /** Element that holds the sortable rows. */
  container: () => HTMLElement | undefined;
  /** Selector for a row; defaults to `[data-sortable-index]`. */
  rowSelector?: string;
  /** Runs when a drag starts, before the first move. */
  onStart?: () => void;
  /** Runs for every step, with the row's current and next index. */
  onMove: (from: number, to: number) => void;
  /** Runs when the drag ends; `moved` is false when the row stayed in place. */
  onEnd?: (moved: boolean) => void;
  /** Runs when the drag is cancelled with Escape, pointercancel or blur. */
  onCancel?: () => void;
}

export interface SortableListHandle {
  onPointerDown: (event: PointerEvent) => void;
}

export interface SortableList {
  /** Index of the row being dragged, or null. */
  dragging: () => number | null;
  /** Props for a drag handle at the given row index. */
  handle: (index: () => number) => SortableListHandle;
}

/**
 * Pointer-based row sorting for mouse and touch.
 *
 * Rows are found in the container by `data-sortable-index`, so a caller can
 * reorder its preview while dragging and the next measurement uses the
 * rendered order. Escape, pointercancel and window blur cancel the drag.
 */
export function createSortableList(options: SortableListOptions): SortableList {
  const [dragging, setDragging] = createSignal<number | null>(null);
  let release: (() => void) | undefined;

  // Drop the window listeners if the component unmounts in the middle of a drag.
  onCleanup(() => release?.());

  function rows(): HTMLElement[] {
    const container = options.container();
    if (!container) return [];
    return Array.from(container.querySelectorAll<HTMLElement>(options.rowSelector ?? "[data-sortable-index]"));
  }

  function nearest(clientY: number): number {
    let closest = 0;
    let closestDistance = Number.POSITIVE_INFINITY;
    rows().forEach((row, index) => {
      const bounds = row.getBoundingClientRect();
      const distance = Math.abs(clientY - (bounds.top + bounds.height / 2));
      if (distance < closestDistance) {
        closest = index;
        closestDistance = distance;
      }
    });
    return closest;
  }

  function start(index: number, event: PointerEvent): void {
    if ((event.button ?? 0) !== 0 || event.isPrimary === false) return;
    const handle = event.currentTarget;
    if (!(handle instanceof HTMLElement)) return;
    event.preventDefault();
    event.stopPropagation();
    handle.setPointerCapture?.(event.pointerId);

    const pointerId = event.pointerId;
    let current = index;
    let moved = false;
    let finished = false;
    setDragging(current);
    options.onStart?.();

    const move = (moveEvent: PointerEvent) => {
      if (moveEvent.pointerId !== pointerId) return;
      const next = nearest(moveEvent.clientY);
      if (next === current) return;
      options.onMove(current, next);
      current = next;
      moved = true;
      setDragging(current);
    };
    const cleanup = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", end);
      window.removeEventListener("pointercancel", cancel);
      window.removeEventListener("blur", cancel);
      window.removeEventListener("keydown", key);
      if (handle.hasPointerCapture?.(pointerId)) handle.releasePointerCapture(pointerId);
      release = undefined;
    };
    const end = (endEvent?: PointerEvent) => {
      if (finished || (endEvent && endEvent.pointerId !== pointerId)) return;
      finished = true;
      cleanup();
      setDragging(null);
      options.onEnd?.(moved);
    };
    const cancel = () => {
      if (finished) return;
      finished = true;
      cleanup();
      setDragging(null);
      options.onCancel?.();
    };
    const key = (keyEvent: KeyboardEvent) => {
      if (keyEvent.key !== "Escape") return;
      keyEvent.preventDefault();
      cancel();
    };

    release?.();
    release = cancel;
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", end);
    window.addEventListener("pointercancel", cancel);
    window.addEventListener("blur", cancel);
    window.addEventListener("keydown", key);
  }

  return {
    dragging,
    handle: (index) => ({ onPointerDown: (event) => start(index(), event) }),
  };
}
