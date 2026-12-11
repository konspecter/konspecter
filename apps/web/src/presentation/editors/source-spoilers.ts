import { syntaxTree } from "@codemirror/language";
import {
  EditorSelection,
  StateEffect,
  StateField,
  type EditorState,
  type Range,
  type StateCommand,
} from "@codemirror/state";
import {
  Decoration,
  EditorView,
  ViewPlugin,
  type DecorationSet,
  type ViewUpdate,
} from "@codemirror/view";
import { tags } from "@lezer/highlight";
import type { MarkdownConfig } from "@lezer/markdown";

const PIPE = 124;
const SpoilerDelimiter = { resolve: "Spoiler", mark: "SpoilerMark" };
/** ASCII and Unicode punctuation, as `@lezer/markdown` reads flanking. */
const PUNCTUATION = /[!-/:-@[-`{-~\p{P}]/u;

/**
 * Spoilers (`||text||`, ADR-033) in the Markdown editor's grammar: delimited
 * like GFM strikethrough, as markdown-it reads them (`domain/document/spoiler.ts`).
 */
export const spoilerSyntax: MarkdownConfig = {
  defineNodes: [{ name: "Spoiler" }, { name: "SpoilerMark", style: tags.processingInstruction }],
  parseInline: [
    {
      name: "Spoiler",
      parse(cx, next, pos) {
        if (next !== PIPE || cx.char(pos + 1) !== PIPE) return -1;
        const before = cx.slice(pos - 1, pos);
        const after = cx.slice(pos + 2, pos + 3);
        const spaceBefore = /\s|^$/.test(before);
        const spaceAfter = /\s|^$/.test(after);
        const punctuationBefore = PUNCTUATION.test(before);
        const punctuationAfter = PUNCTUATION.test(after);
        return cx.addDelimiter(
          SpoilerDelimiter,
          pos,
          pos + 2,
          !spaceAfter && (!punctuationAfter || spaceBefore || punctuationBefore),
          !spaceBefore && (!punctuationBefore || spaceAfter || punctuationAfter),
        );
      },
      after: "Emphasis",
    },
  ],
};

type Extent = { readonly from: number; readonly to: number };

/** Shows a spoiler; null blurs it again. */
const reveal = StateEffect.define<Extent | null>();

/** The spoiler shown after a click: until the selection leaves it or the editor loses the focus. */
const revealed = StateField.define<Extent | null>({
  create: () => null,
  update(value, tr) {
    let shown = value && {
      from: tr.changes.mapPos(value.from, 1),
      to: tr.changes.mapPos(value.to, -1),
    };
    for (const effect of tr.effects) if (effect.is(reveal)) shown = effect.value;
    if (!shown) return null;
    const { main } = tr.state.selection;
    return main.from >= shown.from && main.to <= shown.to ? shown : null;
  },
});

/** The spoiler at `pos`, from its opening `||` to its closing one; null outside one. */
function spoilerAt(state: EditorState, pos: number): Extent | null {
  for (let node = syntaxTree(state).resolveInner(pos, 0); node.parent; node = node.parent) {
    if (node.name === "Spoiler") return { from: node.from, to: node.to };
  }
  return null;
}

const blurred = Decoration.mark({ class: "spoiler" });

function decorations(view: EditorView): DecorationSet {
  const ranges: Range<Decoration>[] = [];
  const shown = view.state.field(revealed);
  const tree = syntaxTree(view.state);
  for (const { from, to } of view.visibleRanges) {
    tree.iterate({
      from,
      to,
      enter(node) {
        if (node.name !== "Spoiler") return undefined;
        // The text between the pipes; the pipes stay, to show a phrase is there.
        const start = node.from + 2;
        const end = node.to - 2;
        if (end > start && shown?.from !== node.from) ranges.push(blurred.range(start, end));
        return false;
      },
    });
  }
  return Decoration.set(ranges, true);
}

const spoilerDecorations = ViewPlugin.fromClass(
  class {
    decorations: DecorationSet;
    constructor(view: EditorView) {
      this.decorations = decorations(view);
    }
    update(update: ViewUpdate) {
      if (
        update.docChanged ||
        update.viewportChanged ||
        update.startState.field(revealed) !== update.state.field(revealed) ||
        syntaxTree(update.startState) !== syntaxTree(update.state)
      ) {
        this.decorations = decorations(update.view);
      }
    }
  },
  { decorations: (plugin) => plugin.decorations },
);

/**
 * Spoilers blurred in the Markdown editor, their pipes left in sight. A click
 * or tap on one shows it while the caret stays in it and the editor has the
 * focus; moving the caret in with the keyboard shows nothing.
 */
export function sourceSpoilers() {
  return [
    revealed,
    spoilerDecorations,
    EditorView.focusChangeEffect.of((_state, focusing) => (focusing ? null : reveal.of(null))),
    EditorView.domEventHandlers({
      // After the editor has put the caret where the click (or tap) was.
      click(event, view) {
        const pos = view.posAtCoords({ x: event.clientX, y: event.clientY });
        const spoiler = pos === null ? null : spoilerAt(view.state, pos);
        if (spoiler) view.dispatch({ effects: reveal.of(spoiler) });
        return false;
      },
    }),
  ];
}

const MARKUP = "||";

/**
 * The Blur tool's shortcut in the Markdown editor: each selection wrapped in
 * `||`, or unwrapped where it already is (the pipes just outside or inside
 * it). An empty selection gets the pipes around the caret.
 */
export const toggleSpoiler: StateCommand = ({ state, dispatch }) => {
  const changes = state.changeByRange((range) => {
    const { from, to } = range;
    const around =
      state.sliceDoc(from - 2, from) === MARKUP && state.sliceDoc(to, to + 2) === MARKUP;
    const inside =
      to - from >= 4 &&
      state.sliceDoc(from, from + 2) === MARKUP &&
      state.sliceDoc(to - 2, to) === MARKUP;
    if (around) {
      return {
        changes: [
          { from: from - 2, to: from },
          { from: to, to: to + 2 },
        ],
        range: EditorSelection.range(from - 2, to - 2),
      };
    }
    if (inside) {
      return {
        changes: [
          { from, to: from + 2 },
          { from: to - 2, to },
        ],
        range: EditorSelection.range(from, to - 4),
      };
    }
    return {
      changes: [
        { from, insert: MARKUP },
        { from: to, insert: MARKUP },
      ],
      range: EditorSelection.range(from + 2, to + 2),
    };
  });
  dispatch(state.update(changes, { scrollIntoView: true, userEvent: "input" }));
  return true;
};
