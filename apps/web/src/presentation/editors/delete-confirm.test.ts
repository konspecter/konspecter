import { EditorState } from "@codemirror/state";
import { EditorView as SourceView } from "@codemirror/view";
import { TextSelection } from "prosemirror-state";
import { EditorView as TextView } from "prosemirror-view";
import {
  asksBeforeDeleting,
  confirmDeleteWords,
  isDeletion,
  type AskDelete,
} from "./delete-confirm";
import { createSourceExtensions } from "./MarkdownSourceEditor";
import { createTextEditorState } from "./text-editor-setup";
import { textMarkdownParser } from "./text-schema";

const key = (key: string, init: KeyboardEventInit = {}) =>
  new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true, ...init });
const input = (inputType: string) =>
  new InputEvent("beforeinput", { inputType, bubbles: true, cancelable: true });

describe("the build's word count", () => {
  it("is 4 when unset, empty or not a whole number", () => {
    expect(confirmDeleteWords(undefined)).toBe(4);
    expect(confirmDeleteWords("")).toBe(4);
    expect(confirmDeleteWords("many")).toBe(4);
    expect(confirmDeleteWords("-1")).toBe(4);
    expect(confirmDeleteWords("2.5")).toBe(4);
  });

  it("is the build's whole number, 0 included", () => {
    expect(confirmDeleteWords(" 10 ")).toBe(10);
    expect(confirmDeleteWords("0")).toBe(0);
  });

  it("asks from that many words on, and never at 0", () => {
    expect(asksBeforeDeleting(3, 4)).toBe(false);
    expect(asksBeforeDeleting(4, 4)).toBe(true);
    expect(asksBeforeDeleting(100, 0)).toBe(false);
  });
});

describe("a deletion", () => {
  it("is Backspace or Delete with any modifier", () => {
    expect(isDeletion(key("Backspace"))).toBe(true);
    expect(isDeletion(key("Backspace", { altKey: true }))).toBe(true);
    expect(isDeletion(key("Delete", { ctrlKey: true }))).toBe(true);
    expect(isDeletion(key("a"))).toBe(false);
  });

  it("is not Shift+Delete outside macOS, which cuts", () => {
    expect(isDeletion(key("Delete", { shiftKey: true }), false)).toBe(false);
    expect(isDeletion(key("Delete", { shiftKey: true }), true)).toBe(true);
  });

  it("is a phone keyboard's or a menu's deletion, not a cut, a drag or a composition", () => {
    expect(isDeletion(input("deleteContentBackward"))).toBe(true);
    expect(isDeletion(input("deleteWordBackward"))).toBe(true);
    expect(isDeletion(input("deleteByCut"))).toBe(false);
    expect(isDeletion(input("deleteByDrag"))).toBe(false);
    expect(isDeletion(input("deleteCompositionText"))).toBe(false);
    expect(isDeletion(input("insertText"))).toBe(false);
  });
});

describe("deleting many words in the Text editor", () => {
  function textEditor(markdown: string, from: number, to: number) {
    const ask = vi.fn<AskDelete>();
    const view = new TextView(document.createElement("div"), {
      state: createTextEditorState(textMarkdownParser.parse(markdown), { askDelete: ask }),
    });
    view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, from, to)));
    const press = (event: Event) =>
      view.someProp("handleKeyDown", (handle) => handle(view, event as KeyboardEvent)) ?? false;
    return { view, ask, press };
  }

  it("asks first, and deletes only when it proceeds", () => {
    // "one two three four" selected, five left.
    const { view, ask, press } = textEditor("one two three four five", 1, 19);
    const event = key("Backspace");

    expect(press(event)).toBe(true);
    expect(event.defaultPrevented).toBe(true);
    expect(ask).toHaveBeenCalledWith(4, expect.any(Function));
    expect(view.state.doc.textContent).toBe("one two three four five");

    ask.mock.calls[0]?.[1](true);
    expect(view.state.doc.textContent).toBe(" five");
  });

  it("counts words across paragraphs", () => {
    const { ask, press } = textEditor("one two\n\nthree four", 1, 20);

    press(key("Delete"));
    expect(ask).toHaveBeenCalledWith(4, expect.any(Function));
  });

  it("deletes fewer words at once", () => {
    const { view, ask, press } = textEditor("one two three four", 1, 14);

    press(key("Backspace"));
    expect(ask).not.toHaveBeenCalled();
    expect(view.state.doc.textContent).toBe(" four");
  });

  it("asks for a phone keyboard's deletion too", () => {
    const { view, ask } = textEditor("one two three four", 1, 19);
    const event = input("deleteContentBackward");

    const handled = view.someProp("handleDOMEvents", (handlers) =>
      handlers.beforeinput?.(view, event),
    );
    expect(handled).toBe(true);
    expect(ask).toHaveBeenCalledWith(4, expect.any(Function));
  });
});

describe("deleting many words in the Markdown editor", () => {
  function sourceEditor(doc: string, from: number, to: number) {
    const ask = vi.fn<AskDelete>();
    const view = new SourceView({
      parent: document.body,
      state: EditorState.create({
        doc,
        selection: { anchor: from, head: to },
        extensions: createSourceExtensions(() => undefined, { askDelete: ask }),
      }),
    });
    return { view, ask };
  }

  it("asks first, and deletes only when it proceeds", () => {
    const { view, ask } = sourceEditor("# one two three four five", 2, 20);
    const event = key("Backspace");

    view.contentDOM.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(true);
    expect(ask).toHaveBeenCalledWith(4, expect.any(Function));
    expect(view.state.doc.toString()).toBe("# one two three four five");

    ask.mock.calls[0]?.[1](true);
    expect(view.state.doc.toString()).toBe("#  five");
    view.destroy();
  });

  it("deletes fewer words at once", () => {
    const { view, ask } = sourceEditor("one two three four", 0, 13);

    view.contentDOM.dispatchEvent(key("Backspace"));
    expect(ask).not.toHaveBeenCalled();
    expect(view.state.doc.toString()).toBe(" four");
    view.destroy();
  });
});
