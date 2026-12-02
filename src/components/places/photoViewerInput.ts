// How far (in pixels) a finger or mouse must move sideways to count as a swipe.
export const SWIPE_DISTANCE = 50;

export type Step = "next" | "previous" | null;

// A mostly sideways drag: dragging left shows the next photo, right the previous.
export function swipeStep(dx: number, dy: number): Step {
  if (Math.abs(dx) < SWIPE_DISTANCE || Math.abs(dx) <= Math.abs(dy)) {
    return null;
  }
  return dx < 0 ? "next" : "previous";
}

// The keyboard's left and right arrow keys move between photos.
export function keyStep(key: string): Step {
  if (key === "ArrowRight") return "next";
  if (key === "ArrowLeft") return "previous";
  return null;
}

// The photo position after a step, staying within the first and last photo.
export function stepIndex(index: number, total: number, step: Step): number {
  if (step === "next") return Math.min(index + 1, total - 1);
  if (step === "previous") return Math.max(index - 1, 0);
  return index;
}
