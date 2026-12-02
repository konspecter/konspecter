import { MOVE_SLIDE_MS, slideMove, slideShifts, startMove } from "./move-slide";

/** An element seen `top` pixels down the window, then wherever `place` puts it. */
function at(top: number): { element: HTMLElement; place: (top: number) => void } {
  const element = document.createElement("div");
  let now = top;
  vi.spyOn(element, "getBoundingClientRect").mockImplementation(() => new DOMRect(0, now, 0, 20));
  return {
    element,
    place: (top) => {
      now = top;
    },
  };
}

/** Every slide started: the element it moves and where from. */
function stubAnimate() {
  const slides: { element: HTMLElement; from: unknown; cancel: () => void }[] = [];
  const animate = vi.fn(function (this: HTMLElement, frames: Keyframe[]) {
    const cancel = vi.fn();
    slides.push({ element: this, from: frames[0]?.translate, cancel });
    return { cancel } as unknown as Animation;
  });
  HTMLElement.prototype.animate = animate;
  return { slides, animate };
}

describe("sliding moved rows", () => {
  afterEach(() => {
    // jsdom has no animations of its own.
    delete (HTMLElement.prototype as Partial<HTMLElement>).animate;
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("counts the rows' shifts inside the editor's own", () => {
    expect(
      slideShifts({ frame: 0, moved: 120, passed: 100 }, { frame: -20, moved: 120, passed: 120 }),
    ).toEqual({ frame: 20, moved: -20, passed: -40 });
    expect(
      slideShifts({ frame: 0, moved: null, passed: 5 }, { frame: 0, moved: 3, passed: null }),
    ).toEqual({ frame: 0, moved: null, passed: null });
  });

  it("slides the moved rows, the row they pass and the editor from where they were", () => {
    const { slides, animate } = stubAnimate();
    const frame = at(0);
    const moved = at(120);
    const passed = at(100);
    const caret = document.createElement("div");
    const rows = { moved: [moved.element], passed: passed.element };
    const before = startMove(frame.element, rows);
    // The line went up, and the page scrolled down to keep it in the middle.
    frame.place(20);
    moved.place(120);
    passed.place(140);
    slideMove(frame.element, before, rows, [caret]);
    expect(slides.map(({ element, from }) => [element, from])).toEqual([
      [frame.element, "0 -20px"],
      [moved.element, "0 20px"],
      [caret, "0 20px"],
      [passed.element, "0 -20px"],
    ]);
    expect(animate).toHaveBeenCalledWith(
      [{ translate: "0 -20px" }, { translate: "0 0" }],
      expect.objectContaining({ duration: MOVE_SLIDE_MS }),
    );
  });

  it("stops the last slide before the next move", () => {
    const { slides } = stubAnimate();
    const frame = at(0);
    const row = at(0);
    const rows = { moved: [row.element], passed: null };
    const before = startMove(frame.element, rows);
    row.place(20);
    slideMove(frame.element, before, rows);
    expect(slides).toHaveLength(1);
    startMove(frame.element, rows);
    expect(slides[0]?.cancel).toHaveBeenCalled();
  });

  it("leaves what did not move, and everything when motion is reduced", () => {
    const { animate } = stubAnimate();
    const frame = at(0);
    const row = at(40);
    const rows = { moved: [row.element], passed: null };
    slideMove(frame.element, startMove(frame.element, rows), rows);
    expect(animate).not.toHaveBeenCalled();

    vi.stubGlobal("matchMedia", () => ({ matches: true }));
    const before = startMove(frame.element, rows);
    row.place(60);
    slideMove(frame.element, before, rows);
    expect(before).toBeNull();
    expect(animate).not.toHaveBeenCalled();
  });
});
