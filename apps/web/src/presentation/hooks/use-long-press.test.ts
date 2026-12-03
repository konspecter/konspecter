import { fireEvent, renderHook } from "@testing-library/react";
import { LONG_PRESS_MS, useLongPress } from "./use-long-press";

function touch(type: string, target: Element, x = 50, y = 50, pointerType = "touch") {
  fireEvent(
    target,
    new PointerEvent(type, {
      bubbles: true,
      cancelable: true,
      pointerId: 1,
      pointerType,
      isPrimary: true,
      clientX: x,
      clientY: y,
    }),
  );
}

describe("useLongPress", () => {
  let area: HTMLDivElement;
  let row: HTMLAnchorElement;

  beforeEach(() => {
    vi.useFakeTimers();
    area = document.createElement("div");
    row = document.createElement("a");
    row.href = "#row";
    area.append(row);
    document.body.append(area);
  });

  afterEach(() => {
    vi.useRealTimers();
    document.body.replaceChildren();
  });

  function setUp(acts = true) {
    const onLongPress = vi.fn(() => acts);
    renderHook(() => {
      useLongPress(area, onLongPress);
    });
    return onLongPress;
  }

  it("reports a finger resting on the spot, and the lifting finger is no tap", () => {
    const onLongPress = setUp();
    const onClick = vi.fn();
    document.addEventListener("click", onClick);

    touch("pointerdown", row, 40, 60);
    vi.advanceTimersByTime(LONG_PRESS_MS);
    expect(onLongPress).toHaveBeenCalledWith(row, 40, 60);

    touch("pointerup", row, 40, 60);
    expect(fireEvent.click(row)).toBe(false);
    document.removeEventListener("click", onClick);
    expect(onClick).not.toHaveBeenCalled();
    // The next tap is a tap again.
    touch("pointerdown", row);
    touch("pointerup", row);
    expect(fireEvent.click(row)).toBe(true);
  });

  it("keeps the browser's own menu shut after the press", () => {
    setUp();
    const onMenu = vi.fn();
    document.addEventListener("contextmenu", onMenu);

    touch("pointerdown", row);
    vi.advanceTimersByTime(LONG_PRESS_MS);

    expect(fireEvent.contextMenu(row)).toBe(false);
    document.removeEventListener("contextmenu", onMenu);
    expect(onMenu).not.toHaveBeenCalled();
  });

  it("leaves the press to the browser's contextmenu when that comes first", () => {
    const onLongPress = setUp();
    const onMenu = vi.fn();
    document.addEventListener("contextmenu", onMenu);

    touch("pointerdown", row);
    vi.advanceTimersByTime(LONG_PRESS_MS / 2);
    fireEvent.contextMenu(row);
    vi.advanceTimersByTime(LONG_PRESS_MS);
    document.removeEventListener("contextmenu", onMenu);

    expect(onMenu).toHaveBeenCalledOnce();
    expect(onLongPress).not.toHaveBeenCalled();
    expect(fireEvent.click(row)).toBe(false);
  });

  it("ignores a short tap, a moving finger and the mouse", () => {
    const onLongPress = setUp();

    touch("pointerdown", row);
    vi.advanceTimersByTime(LONG_PRESS_MS / 2);
    touch("pointerup", row);
    vi.advanceTimersByTime(LONG_PRESS_MS);

    touch("pointerdown", row, 50, 50);
    touch("pointermove", row, 50, 80);
    vi.advanceTimersByTime(LONG_PRESS_MS);

    touch("pointerdown", row, 50, 50, "mouse");
    vi.advanceTimersByTime(LONG_PRESS_MS);

    expect(onLongPress).not.toHaveBeenCalled();
    expect(fireEvent.click(row)).toBe(true);
  });

  it("lets the tap through when the press was not acted on", () => {
    const onLongPress = setUp(false);

    touch("pointerdown", row);
    vi.advanceTimersByTime(LONG_PRESS_MS);

    expect(onLongPress).toHaveBeenCalledOnce();
    expect(fireEvent.click(row)).toBe(true);
  });
});
