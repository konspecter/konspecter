import type MarkdownIt from "markdown-it";
import type StateInline from "markdown-it/lib/rules_inline/state_inline.mjs";

/**
 * Spoilers: `||hidden phrase||`, text blurred on screen until it is clicked
 * (ADR-033). Delimited like GFM strikethrough (`~~`): a `||` opens when
 * followed by a non-space and closes when preceded by one, so `a || b` stays
 * text, and nothing inside code is one.
 */
export const SPOILER_MARKUP = "||";

const PIPE = 0x7c;

/**
 * markdown-it's text rule, also stopping at `|` so the spoiler rule sees it
 * (adapted from markdown-it, MIT). Without it `word||x||` would be one text token.
 */
function text(state: StateInline, silent: boolean): boolean {
  let pos = state.pos;
  while (pos < state.posMax && !isTerminator(state.src.charCodeAt(pos))) pos++;
  if (pos === state.pos) return false;
  if (!silent) state.pending += state.src.slice(state.pos, pos);
  state.pos = pos;
  return true;
}

function isTerminator(ch: number): boolean {
  switch (ch) {
    case 0x0a: // \n
    case 0x21: // !
    case 0x23: // #
    case 0x24: // $
    case 0x25: // %
    case 0x26: // &
    case 0x2a: // *
    case 0x2b: // +
    case 0x2d: // -
    case 0x3a: // :
    case 0x3c: // <
    case 0x3d: // =
    case 0x3e: // >
    case 0x40: // @
    case 0x5b: // [
    case 0x5c: // \
    case 0x5d: // ]
    case 0x5e: // ^
    case 0x5f: // _
    case 0x60: // `
    case 0x7b: // {
    case PIPE:
    case 0x7d: // }
    case 0x7e: // ~
      return true;
    default:
      return false;
  }
}

/** Each `||` becomes a text token and a delimiter, paired later by `balance_pairs`. */
function tokenize(state: StateInline, silent: boolean): boolean {
  if (silent || state.src.charCodeAt(state.pos) !== PIPE) return false;
  const scanned = state.scanDelims(state.pos, true);
  let length = scanned.length;
  if (length < 2) return false;
  if (length % 2 === 1) {
    state.push("text", "", 0).content = "|";
    length--;
  }
  for (let i = 0; i < length; i += 2) {
    state.push("text", "", 0).content = SPOILER_MARKUP;
    state.delimiters.push({
      marker: PIPE,
      length: 0, // no "rule of 3", as for strikethrough
      token: state.tokens.length - 1,
      end: -1,
      open: scanned.can_open,
      close: scanned.can_close,
    });
  }
  state.pos += scanned.length;
  return true;
}

function pairUp(state: StateInline, delimiters: StateInline["delimiters"]): void {
  for (const start of delimiters) {
    if (start.marker !== PIPE || start.end === -1) continue;
    const end = delimiters[start.end];
    const open = state.tokens[start.token];
    const close = end && state.tokens[end.token];
    if (!open || !close) continue;
    Object.assign(open, { type: "spoiler_open", tag: "span", nesting: 1, markup: "||" });
    open.content = "";
    Object.assign(close, { type: "spoiler_close", tag: "span", nesting: -1, markup: "||" });
    close.content = "";
  }
}

function postProcess(state: StateInline): boolean {
  pairUp(state, state.delimiters);
  for (const meta of state.tokens_meta) {
    if (meta?.delimiters) pairUp(state, meta.delimiters);
  }
  return false;
}

/** Teaches a markdown-it instance spoilers: `spoiler_open` and `spoiler_close` tokens. */
export function spoilers(md: MarkdownIt): void {
  md.inline.ruler.at("text", text);
  md.inline.ruler.before("emphasis", "spoiler", tokenize);
  md.inline.ruler2.before("emphasis", "spoiler", postProcess);
}

/** Where a spoiler starts and ends in plain text (`plainText` with `spoilers`): private-use marks. */
export const SPOILER_START = "";
export const SPOILER_END = "";
