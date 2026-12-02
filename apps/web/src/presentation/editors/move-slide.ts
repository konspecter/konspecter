/**
 * The slide of rows moved with ⌥↑/⌥↓, in both editors: rather than jump, the
 * moved rows, the row they pass and the editor itself (as the page scrolls to
 * keep the caret's line in the middle) glide from where they were on screen to
 * where the move put them. Measured before the move and after it, then played
 * back from the old place to the new one ("FLIP"); a move made while the last
 * one still slides starts from where the rows are seen at that moment.
 */

/** The rows of a move: those moved, the first of them first, and the row they pass. */
export type MoveRows = {
  readonly moved: readonly HTMLElement[];
  readonly passed: HTMLElement | null;
};

/** Where the editor and a move's rows were on screen: their tops, in window coordinates. */
export type MoveTops = {
  readonly frame: number;
  readonly moved: number | null;
  readonly passed: number | null;
};

/** How long a slide takes, in milliseconds: quick, so that held keys keep up. */
export const MOVE_SLIDE_MS = 120;

const EASING = "cubic-bezier(0.2, 0, 0, 1)";

const slides = new WeakMap<HTMLElement, Animation[]>();

function canSlide(frame: HTMLElement): boolean {
  return (
    typeof frame.animate === "function" &&
    !(
      typeof window.matchMedia === "function" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches
    )
  );
}

function tops(frame: HTMLElement, rows: MoveRows): MoveTops {
  const first = rows.moved[0];
  return {
    frame: frame.getBoundingClientRect().top,
    moved: first ? first.getBoundingClientRect().top : null,
    passed: rows.passed ? rows.passed.getBoundingClientRect().top : null,
  };
}

/**
 * How far each part has to start from its new place to be seen where it was:
 * the editor by its own change, and the rows inside it by theirs less the
 * editor's, which they move with. Null where a part is not known on both sides.
 */
export function slideShifts(
  before: MoveTops,
  after: MoveTops,
): { frame: number; moved: number | null; passed: number | null } {
  const frame = before.frame - after.frame;
  const shift = (old: number | null, now: number | null) =>
    old === null || now === null ? null : old - now - frame;
  return {
    frame,
    moved: shift(before.moved, after.moved),
    passed: shift(before.passed, after.passed),
  };
}

/**
 * Before a move: where its rows are seen now (mid-slide, too), and the last
 * slide stopped, so that the move and the measuring after it see the rows
 * where they really are.
 */
export function startMove(frame: HTMLElement, rows: MoveRows): MoveTops | null {
  if (!canSlide(frame)) return null;
  const before = tops(frame, rows);
  for (const animation of slides.get(frame) ?? []) animation.cancel();
  slides.delete(frame);
  return before;
}

/**
 * After a move (and the scroll that centres it): slides the editor and the
 * rows from where they were (`before`) to where they are now. `carried` go
 * with the moved rows (the Markdown editor's drawn caret and selection).
 */
export function slideMove(
  frame: HTMLElement,
  before: MoveTops | null,
  rows: MoveRows,
  carried: readonly HTMLElement[] = [],
): void {
  if (!before) return;
  const shifts = slideShifts(before, tops(frame, rows));
  const animations: Animation[] = [];
  const slide = (elements: readonly HTMLElement[], shift: number | null) => {
    if (shift === null || Math.abs(shift) < 0.5) return;
    for (const element of elements) {
      animations.push(
        element.animate([{ translate: `0 ${String(shift)}px` }, { translate: "0 0" }], {
          duration: MOVE_SLIDE_MS,
          easing: EASING,
        }),
      );
    }
  };
  slide([frame], shifts.frame);
  slide([...rows.moved, ...carried], shifts.moved);
  slide(rows.passed ? [rows.passed] : [], shifts.passed);
  if (animations.length > 0) slides.set(frame, animations);
}
