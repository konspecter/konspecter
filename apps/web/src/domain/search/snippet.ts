import { SPOILER_END, SPOILER_START } from "../document/spoiler";

export type SnippetPart = {
  readonly text: string;
  readonly match: boolean;
  /** Text of a spoiler (ADR-033), shown blurred. */
  readonly hidden?: true;
};

type Span = { readonly from: number; readonly to: number };

/**
 * `text` without its spoiler marks (`plainText` with `spoilers`), and where
 * the spoilers are in what is left. One cut off before its end runs to the end.
 */
function withoutSpoilers(text: string): { plain: string; hidden: Span[] } {
  let plain = "";
  const hidden: Span[] = [];
  let from: number | null = null;
  for (const char of text) {
    if (char === SPOILER_START) {
      from ??= plain.length;
    } else if (char === SPOILER_END) {
      if (from !== null && plain.length > from) hidden.push({ from, to: plain.length });
      from = null;
    } else {
      plain += char;
    }
  }
  if (from !== null && plain.length > from) hidden.push({ from, to: plain.length });
  return { plain, hidden };
}

/** `parts` of the text from `offset`, split where spoilers start and end, theirs `hidden`. */
function hide(
  parts: readonly SnippetPart[],
  hidden: readonly Span[],
  offset: number,
): SnippetPart[] {
  if (hidden.length === 0) return [...parts];
  const result: SnippetPart[] = [];
  let at = offset;
  for (const part of parts) {
    const end = at + part.text.length;
    let cut = at;
    for (const span of hidden) {
      const from = Math.max(span.from, at);
      const to = Math.min(span.to, end);
      if (from >= to) continue;
      if (from > cut) result.push({ ...part, text: part.text.slice(cut - at, from - at) });
      result.push({ ...part, text: part.text.slice(from - at, to - at), hidden: true });
      cut = to;
    }
    if (cut < end) result.push({ ...part, text: part.text.slice(cut - at) });
    at = end;
  }
  return result;
}

/** All of `text` (an excerpt with spoiler marks), its spoilers `hidden`. */
export function excerptParts(text: string): SnippetPart[] {
  const { plain, hidden } = withoutSpoilers(text);
  return hide([{ text: plain, match: false }], hidden, 0).filter((part) => part.text !== "");
}

/**
 * A short excerpt of `text` around the first match of any of `terms`
 * (case-insensitive, matched as word prefixes), split into matching and
 * non-matching parts so the UI can highlight without building HTML, and
 * spoilers (marked as `plainText` marks them) into parts of their own.
 */
export function snippet(text: string, terms: readonly string[], maxLength = 180): SnippetPart[] {
  const { plain: flat, hidden } = withoutSpoilers(text.replace(/\s+/g, " ").trim());
  const pattern = termPattern(terms);
  const first = pattern ? flat.search(pattern) : -1;

  let start = 0;
  if (first > maxLength / 3) {
    // Start at a word boundary a little before the first match.
    const from = first - Math.floor(maxLength / 3);
    const space = flat.indexOf(" ", from);
    start = space === -1 || space >= first ? from : space + 1;
  }
  let end = Math.min(flat.length, start + maxLength);
  if (end < flat.length) {
    const space = flat.lastIndexOf(" ", end);
    if (space > start) end = space;
  }

  const excerpt = flat.slice(start, end);
  const parts = hide(
    pattern ? split(excerpt, pattern) : [{ text: excerpt, match: false }],
    hidden,
    start,
  );
  if (start > 0) parts.unshift({ text: "…", match: false });
  if (end < flat.length) parts.push({ text: "…", match: false });
  return parts.filter((part) => part.text !== "");
}

/**
 * The whole of `text`, split into matching and non-matching parts with the
 * same rule as `snippet` (for titles, which are shown in full).
 */
export function highlight(text: string, terms: readonly string[]): SnippetPart[] {
  const pattern = termPattern(terms);
  const parts = pattern ? split(text, pattern) : [{ text, match: false }];
  return parts.filter((part) => part.text !== "");
}

function termPattern(terms: readonly string[]): RegExp | null {
  const escaped = [...new Set(terms.map((term) => term.trim().toLowerCase()))]
    .filter((term) => term !== "")
    .sort((a, b) => b.length - a.length)
    .map((term) => term.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  return escaped.length === 0
    ? null
    : new RegExp(`(?<![\\p{L}\\p{N}])(?:${escaped.join("|")})[\\p{L}\\p{N}_]*`, "giu");
}

function split(text: string, pattern: RegExp): SnippetPart[] {
  const parts: SnippetPart[] = [];
  let last = 0;
  for (const match of text.matchAll(pattern)) {
    parts.push({ text: text.slice(last, match.index), match: false });
    parts.push({ text: match[0], match: true });
    last = match.index + match[0].length;
  }
  parts.push({ text: text.slice(last), match: false });
  return parts;
}
