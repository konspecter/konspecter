import { EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { createSourceExtensions } from "./MarkdownSourceEditor";

/**
 * Pastes `pasted` in the source editor over the selection between the two
 * `|` in `text` (one `|`: the caret); the text after it, the caret at `|`.
 */
function paste(text: string, pasted: string): string {
  const anchor = text.indexOf("|");
  const head = text.indexOf("|", anchor + 1);
  const doc = text.replaceAll("|", "");
  const view = new EditorView({
    state: EditorState.create({
      doc,
      selection: { anchor, head: head < 0 ? anchor : head - 1 },
      extensions: createSourceExtensions(() => {}),
    }),
  });
  // jsdom has no ClipboardEvent: a paste event with the clipboard's text.
  const event = new Event("paste", { bubbles: true, cancelable: true });
  Object.defineProperty(event, "clipboardData", {
    value: { getData: (type: string) => (type === "text/plain" ? pasted : "") },
  });
  view.contentDOM.dispatchEvent(event);
  const result = view.state.doc.toString();
  const caret = view.state.selection.main.head;
  view.destroy();
  return `${result.slice(0, caret)}|${result.slice(caret)}`;
}

// CodeMirror's Markdown support does it (`pasteURLAsLink`); the text editor does it too.
describe("pasting a web address over a selection in the source editor", () => {
  it("links the selection to the address", () => {
    expect(paste("Read |the docs| now", "https://example.com/a")).toBe(
      "Read [the docs|](https://example.com/a) now",
    );
  });

  it("links a selection past the part of a long note parsed so far", () => {
    const long = "A paragraph of text.\n\n".repeat(400);
    expect(paste(`${long}Read |the docs| now`, "https://example.com/a")).toBe(
      `${long}Read [the docs|](https://example.com/a) now`,
    );
  });

  it.each([
    ["no selection", "Read |now", "https://example.com", "Read https://example.com|now"],
    ["text that is not an address", "|Docs|", "example docs", "example docs|"],
    ["inline code", "`|code|`", "https://example.com", "`https://example.com|`"],
  ])("pastes as usual over %s", (_, text, pasted, expected) => {
    expect(paste(text, pasted)).toBe(expected);
  });
});
