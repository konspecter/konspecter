import { ensureSyntaxTree } from "@codemirror/language";
import { EditorSelection, EditorState } from "@codemirror/state";
import { EditorView, runScopeHandlers } from "@codemirror/view";
import { createSourceExtensions } from "./MarkdownSourceEditor";

const views: EditorView[] = [];

function sourceWith(doc: string, selection = EditorSelection.cursor(0)) {
  const view = new EditorView({
    state: EditorState.create({ doc, selection, extensions: createSourceExtensions(() => {}) }),
    parent: document.body,
  });
  views.push(view);
  ensureSyntaxTree(view.state, doc.length, 5000);
  // Decorations follow the finished tree.
  view.dispatch({});
  const blurred = () => [...view.dom.querySelectorAll(".spoiler")].map((span) => span.textContent);
  return { view, blurred };
}

afterEach(() => {
  // A view left alive keeps its parser's timer, which can fire after the test environment is gone.
  for (const view of views.splice(0)) view.destroy();
  document.body.replaceChildren();
});

describe("spoilers in the Markdown editor", () => {
  it("blurs a spoiler's text and leaves its pipes", () => {
    const { blurred } = sourceWith("a ||secret|| b ||`token`|| c || d");
    expect(blurred()).toEqual(["secret", "`token`"]);
  });

  it("shows a spoiler clicked until the caret leaves it", () => {
    const { view, blurred } = sourceWith("a ||secret|| b");
    vi.spyOn(view, "posAtCoords").mockReturnValue(5);
    view.dispatch({ selection: { anchor: 5 } });
    view.contentDOM.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    expect(blurred()).toEqual([]);
    view.dispatch({ selection: { anchor: 7 } });
    expect(blurred()).toEqual([]);

    view.dispatch({ selection: { anchor: 0 } });
    expect(blurred()).toEqual(["secret"]);
  });

  it("blurs a spoiler shown again when the editor loses the focus", async () => {
    const { view, blurred } = sourceWith("a ||secret|| b");
    view.focus();
    vi.spyOn(view, "posAtCoords").mockReturnValue(5);
    view.dispatch({ selection: { anchor: 5 } });
    view.contentDOM.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    expect(blurred()).toEqual([]);

    view.contentDOM.blur();
    await vi.waitFor(() => {
      expect(blurred()).toEqual(["secret"]);
    });
  });

  it("does not show a spoiler the caret is moved into without a click", () => {
    const { view, blurred } = sourceWith("a ||secret|| b");
    view.dispatch({ selection: { anchor: 5 } });
    expect(blurred()).toEqual(["secret"]);
  });

  it.each([
    ["wraps the selection", "a secret b", [2, 8], "a ||secret|| b"],
    ["unwraps a selection inside the pipes", "a ||secret|| b", [4, 10], "a secret b"],
    ["unwraps a selection with the pipes", "a ||secret|| b", [2, 12], "a secret b"],
  ])("Mod-Shift-H %s", (_, doc, [from = 0, to = 0], changed) => {
    const { view } = sourceWith(doc, EditorSelection.range(from, to));
    runScopeHandlers(
      view,
      new KeyboardEvent("keydown", { key: "H", keyCode: 72, shiftKey: true, ctrlKey: true }),
      "editor",
    );
    expect(view.state.doc.toString()).toBe(changed);
  });
});
