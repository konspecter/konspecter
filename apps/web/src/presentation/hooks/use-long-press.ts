import { useEffect, useLayoutEffect, useRef } from "react";

/** How long a finger rests on the spot before it is a long press, in milliseconds. */
export const LONG_PRESS_MS = 500;

/** How far the finger may drift while pressing, in pixels; further, it scrolls. */
const SLOP = 10;

/**
 * A long press with a finger or a pen inside the element: `onLongPress` gets
 * what was pressed and where, and returns whether it acted on it (opened a
 * menu). Then lifting the finger is no tap, and the browser's own long-press
 * menu stays shut. iOS fires no `contextmenu` for a long press, Android does;
 * either way the press is acted on once.
 */
export function useLongPress(
  element: HTMLElement | null,
  onLongPress: (target: Element, x: number, y: number) => boolean,
): void {
  const handler = useRef(onLongPress);
  useLayoutEffect(() => {
    handler.current = onLongPress;
  });

  useEffect(() => {
    if (!element) return;
    let timer: number | undefined;
    let press: { id: number; x: number; y: number } | null = null;
    // The press was acted on: what it still brings (a click, a menu) is not.
    let done = false;
    const cancel = () => {
      window.clearTimeout(timer);
      timer = undefined;
      press = null;
    };
    const down = (event: PointerEvent) => {
      cancel();
      done = false;
      if (event.pointerType === "mouse" || !event.isPrimary) return;
      const target = event.target;
      if (!(target instanceof Element)) return;
      const at = { id: event.pointerId, x: event.clientX, y: event.clientY };
      press = at;
      timer = window.setTimeout(() => {
        press = null;
        timer = undefined;
        done = handler.current(target, at.x, at.y);
      }, LONG_PRESS_MS);
    };
    const move = (event: PointerEvent) => {
      if (press?.id !== event.pointerId) return;
      if (Math.hypot(event.clientX - press.x, event.clientY - press.y) > SLOP) cancel();
    };
    const up = (event: PointerEvent) => {
      if (press?.id === event.pointerId) cancel();
    };
    const click = (event: MouseEvent) => {
      if (!done) return;
      done = false;
      event.preventDefault();
      event.stopPropagation();
    };
    const menu = (event: MouseEvent) => {
      if (done) {
        // Acted on already: neither the browser's menu nor a second one.
        event.preventDefault();
        event.stopPropagation();
      } else if (press !== null) {
        // The browser saw the long press first: its `contextmenu` is the press,
        // handled where the right click is, and the lifting finger is no tap.
        cancel();
        done = true;
      }
    };
    element.addEventListener("pointerdown", down);
    element.addEventListener("pointermove", move);
    element.addEventListener("pointerup", up);
    element.addEventListener("pointercancel", up);
    element.addEventListener("click", click, true);
    element.addEventListener("contextmenu", menu);
    return () => {
      cancel();
      element.removeEventListener("pointerdown", down);
      element.removeEventListener("pointermove", move);
      element.removeEventListener("pointerup", up);
      element.removeEventListener("pointercancel", up);
      element.removeEventListener("click", click, true);
      element.removeEventListener("contextmenu", menu);
    };
  }, [element]);
}
