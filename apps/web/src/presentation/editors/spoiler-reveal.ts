import { Plugin, PluginKey, TextSelection, type EditorState } from "prosemirror-state";
import { Decoration, DecorationSet } from "prosemirror-view";
import type { Node } from "prosemirror-model";
import { textSchema } from "./text-schema";

type Extent = { readonly from: number; readonly to: number };

const key = new PluginKey<Extent | null>("spoilerReveal");

/** The whole spoiler holding `pos` (in it or at its edge), or null outside one. */
export function spoilerAt(doc: Node, pos: number): Extent | null {
  const $pos = doc.resolve(pos);
  const { parent } = $pos;
  if (!parent.inlineContent) return null;
  const start = $pos.start();
  // The spoiler's runs of text, as offsets in the block.
  let from = -1;
  let to = -1;
  let found: Extent | null = null;
  parent.forEach((child, offset) => {
    if (found) return;
    const hidden = textSchema.marks.spoiler.isInSet(child.marks) !== undefined;
    if (hidden) {
      if (from === -1) from = offset;
      to = offset + child.nodeSize;
    }
    const ends = !hidden || offset + child.nodeSize === parent.content.size;
    if (ends && from !== -1) {
      if (pos >= start + from && pos <= start + to) found = { from: start + from, to: start + to };
      from = -1;
    }
  });
  return found;
}

function revealed(state: EditorState): Extent | null {
  return key.getState(state) ?? null;
}

/**
 * Spoilers are blurred (`app.css`) until one is clicked or tapped: then it
 * shows while the caret stays in it, and is blurred again once it leaves or
 * the editor loses the focus (a click elsewhere on the page, another window).
 * Moving the caret in with the keyboard reveals nothing, so a phrase is never
 * shown on screen by accident (ADR-033).
 */
export const spoilerReveal = new Plugin<Extent | null>({
  key,
  state: {
    init: () => null,
    apply(tr, value, _old, state) {
      // An extent shows that spoiler; null blurs it again.
      const meta = tr.getMeta(key) as Extent | null | undefined;
      let shown = meta === undefined ? value : meta;
      if (shown && meta === undefined && tr.docChanged) {
        shown = spoilerAt(state.doc, tr.mapping.map(shown.from, 1));
      }
      if (!shown) return null;
      const { from, to } = state.selection;
      return from >= shown.from && to <= shown.to ? shown : null;
    },
  },
  props: {
    decorations(state) {
      const shown = revealed(state);
      return shown
        ? DecorationSet.create(state.doc, [
            Decoration.inline(shown.from, shown.to, { class: "spoiler-revealed" }),
          ])
        : null;
    },
    handleDOMEvents: {
      blur(view) {
        if (revealed(view.state)) view.dispatch(view.state.tr.setMeta(key, null));
        return false;
      },
    },
    handleClick(view, pos) {
      const extent = spoilerAt(view.state.doc, pos);
      const $pos = view.state.doc.resolve(pos);
      // Only a click on its text: not one just before or after it.
      const inside =
        extent !== null &&
        (textSchema.marks.spoiler.isInSet($pos.marks()) !== undefined ||
          (pos > extent.from && pos < extent.to));
      if (!extent || !inside) return false;
      view.dispatch(
        view.state.tr.setSelection(TextSelection.create(view.state.doc, pos)).setMeta(key, extent),
      );
      return true;
    },
  },
});
