import { TextSelection } from "prosemirror-state";
import { EditorView } from "prosemirror-view";
import { spoilerAt } from "./spoiler-reveal";
import { createTextEditorState, toolbarActions, toolsInEffect } from "./text-editor-setup";
import { textDocToMarkdown } from "./text-markdown";
import { textMarkdownParser } from "./text-schema";

function editorWith(markdown: string) {
  const view = new EditorView(document.createElement("div"), {
    state: createTextEditorState(textMarkdownParser.parse(markdown)),
  });
  const click = (pos: number) =>
    view.someProp("handleClick", (handle) => handle(view, pos, new MouseEvent("click")));
  const caret = (pos: number) => {
    view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, pos)));
  };
  const revealed = () =>
    [...view.dom.querySelectorAll(".spoiler-revealed")].map((span) => span.textContent).join("");
  return { view, click, caret, revealed };
}

const blur = () => {
  const action = toolbarActions.find((candidate) => candidate.label === "tool.spoiler");
  if (!action) throw new Error("no blur tool");
  return action;
};

describe("spoilers in the text editor", () => {
  // "a secret b": the paragraph opens at 0, "a " is 1–3, "secret" 3–9.
  it("finds the whole spoiler around a position", () => {
    const doc = textMarkdownParser.parse("a ||sec**re**t|| b");
    expect(spoilerAt(doc, 5)).toEqual({ from: 3, to: 9 });
    expect(spoilerAt(doc, 1)).toBeNull();
  });

  it("blurs the selection with the Blur tool, and unblurs it", () => {
    const { view } = editorWith("a secret b");
    view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, 3, 9)));

    blur().command(view.state, view.dispatch);
    expect(textDocToMarkdown(view.state.doc)).toBe("a ||secret|| b");
    expect(view.dom.querySelector(".spoiler")).toHaveTextContent("secret");
    expect(toolsInEffect(view.state)).toEqual(["tool.spoiler"]);

    blur().command(view.state, view.dispatch);
    expect(textDocToMarkdown(view.state.doc)).toBe("a secret b");
  });

  it("has a shortcut", () => {
    expect(blur().shortcut).toBe("Mod-Shift-H");
  });

  it("shows a spoiler clicked until the caret leaves it", () => {
    const { click, caret, revealed } = editorWith("a ||secret|| b ||other||");
    expect(revealed()).toBe("");

    expect(click(5)).toBe(true);
    expect(revealed()).toBe("secret");
    caret(7);
    expect(revealed()).toBe("secret");

    caret(1);
    expect(revealed()).toBe("");
  });

  it("blurs a spoiler shown again when the editor loses the focus", () => {
    const { view, click, revealed } = editorWith("a ||secret|| b");
    click(5);
    expect(revealed()).toBe("secret");

    view.dom.dispatchEvent(new FocusEvent("blur"));
    expect(revealed()).toBe("");
    // The caret is still in it: only another click shows it.
    expect(view.state.selection.from).toBe(5);
  });

  it("does not show a spoiler the caret is moved into without a click", () => {
    const { caret, revealed } = editorWith("a ||secret|| b");
    caret(5);
    expect(revealed()).toBe("");
  });

  it("leaves a click outside spoilers to the editor", () => {
    const { click } = editorWith("a ||secret|| b");
    expect(click(1)).toBeFalsy();
  });

  it("keeps a spoiler shown while it is typed in", () => {
    const { view, click, revealed } = editorWith("a ||secret|| b");
    click(5);
    view.dispatch(view.state.tr.insertText("X"));
    expect(textDocToMarkdown(view.state.doc)).toBe("a ||seXcret|| b");
    expect(revealed()).toBe("seXcret");
  });
});
