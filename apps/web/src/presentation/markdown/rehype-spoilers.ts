import type { Element, ElementContent, Root, Text } from "hast";

/** Elements whose text never holds a spoiler: code. */
const SKIPPED = new Set(["code", "pre", "script", "style"]);

type Delimiter = { readonly child: number; readonly at: number };
type Piece = ElementContent | { readonly delimiter: Delimiter };

const isSpace = (char: string | undefined) => char === undefined || /\s/u.test(char);

/** The character beside a delimiter: in its text, else a sibling's (an element counts as text). */
function beside(
  children: readonly ElementContent[],
  child: number,
  at: number,
): string | undefined {
  const text = children[child] as Text;
  if (at >= 0 && at < text.value.length) return text.value[at];
  const sibling = children[at < 0 ? child - 1 : child + 1];
  if (!sibling) return undefined;
  if (sibling.type !== "text") return "x";
  return at < 0 ? sibling.value.at(-1) : sibling.value[0];
}

/**
 * The pairs of `||` among `children`'s text, as markdown-it reads them
 * (`domain/document/spoiler.ts`): one followed by a non-space opens, one
 * preceded by a non-space closes.
 */
function pairs(children: readonly ElementContent[]): Map<Delimiter, Delimiter> {
  const found = new Map<Delimiter, Delimiter>();
  let opener: Delimiter | null = null;
  children.forEach((node, child) => {
    if (node.type !== "text") return;
    for (const match of node.value.matchAll(/\|\|/g)) {
      const delimiter = { child, at: match.index };
      const before = beside(children, child, match.index - 1);
      const after = beside(children, child, match.index + 2);
      if (opener && !isSpace(before)) {
        found.set(opener, delimiter);
        opener = null;
      } else if (!isSpace(after)) {
        opener = delimiter;
      }
    }
  });
  return found;
}

function spoiler(children: ElementContent[]): Element {
  return { type: "element", tagName: "span", properties: { className: ["spoiler"] }, children };
}

function wrap(children: ElementContent[]): ElementContent[] {
  for (const child of children) {
    if (child.type === "element" && !SKIPPED.has(child.tagName)) {
      child.children = wrap(child.children);
    }
  }
  const paired = pairs(children);
  if (paired.size === 0) return children;
  const closers = new Set(paired.values());
  // The text split at the paired delimiters.
  const pieces: Piece[] = [];
  children.forEach((node, child) => {
    if (node.type !== "text") {
      pieces.push(node);
      return;
    }
    let last = 0;
    for (const delimiter of [...paired.keys(), ...closers]
      .filter((candidate) => candidate.child === child)
      .sort((a, b) => a.at - b.at)) {
      if (delimiter.at > last)
        pieces.push({ type: "text", value: node.value.slice(last, delimiter.at) });
      pieces.push({ delimiter });
      last = delimiter.at + 2;
    }
    if (last < node.value.length) pieces.push({ type: "text", value: node.value.slice(last) });
  });
  const result: ElementContent[] = [];
  let inside: ElementContent[] | null = null;
  for (const piece of pieces) {
    if ("delimiter" in piece) {
      if (inside) {
        result.push(spoiler(inside));
        inside = null;
      } else {
        inside = [];
      }
    } else {
      (inside ?? result).push(piece);
    }
  }
  return result;
}

/**
 * Rehype plugin that wraps spoilers (`||text||`, ADR-033) in
 * `<span class="spoiler">`, blurred until clicked (`MarkdownView`).
 */
export function rehypeSpoilers() {
  return (tree: Root) => {
    for (const child of tree.children) {
      if (child.type === "element" && !SKIPPED.has(child.tagName)) {
        child.children = wrap(child.children);
      }
    }
  };
}
