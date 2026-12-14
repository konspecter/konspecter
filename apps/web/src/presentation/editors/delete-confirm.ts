import { isMac } from "../app/shortcuts";

/**
 * Asks whether to delete a selection of `words` words, and gives the editor the
 * answer: it deletes the text if told to, and takes the focus back either way.
 */
export type AskDelete = (words: number, answer: (deleting: boolean) => void) => void;

/** How many words a selection holds when deleting it asks first, unless the build says. */
const DEFAULT_WORDS = 4;

/**
 * The words a selection holds before deleting it asks first, from the build's
 * `VITE_KONSPECTER_CONFIRM_DELETE_WORDS`: a whole number, 0 never asks. Unset,
 * empty or not a whole number, 4.
 */
export function confirmDeleteWords(value: string | undefined): number {
  const trimmed = value?.trim() ?? "";
  return /^\d+$/.test(trimmed) ? Number(trimmed) : DEFAULT_WORDS;
}

/** This build's: see `confirmDeleteWords`. */
export const CONFIRM_DELETE_WORDS = confirmDeleteWords(
  import.meta.env.VITE_KONSPECTER_CONFIRM_DELETE_WORDS,
);

/** Whether deleting a selection of `words` words asks first. */
export function asksBeforeDeleting(words: number, threshold = CONFIRM_DELETE_WORDS): boolean {
  return threshold > 0 && words >= threshold;
}

/**
 * Whether a key or an input deletes what is selected: Backspace or Delete with
 * any modifier, or a phone keyboard's or a menu's deletion (`beforeinput`). Not
 * cutting, which keeps the text on the clipboard (Shift+Delete outside macOS),
 * nor dragging it away or a composition (which cannot be cancelled).
 */
export function isDeletion(event: Event, mac = isMac()): boolean {
  if (event instanceof KeyboardEvent) {
    if (event.key === "Backspace") return true;
    return event.key === "Delete" && (mac || !event.shiftKey);
  }
  if (event instanceof InputEvent) {
    const type = event.inputType;
    return (
      type.startsWith("delete") &&
      type !== "deleteByCut" &&
      type !== "deleteByDrag" &&
      type !== "deleteCompositionText"
    );
  }
  return false;
}
