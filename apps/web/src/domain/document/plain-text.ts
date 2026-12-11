import MarkdownIt from "markdown-it";
import type Token from "markdown-it/lib/token.mjs";
import { SPOILER_END, SPOILER_START, spoilers } from "./spoiler";

const tokenizer = new MarkdownIt({ html: true, linkify: true }).use(spoilers);

export type PlainTextOptions = {
  /**
   * Whether a spoiler's text is wrapped in `SPOILER_START` and `SPOILER_END`,
   * so it can be blurred where the text is shown; else it is plain text.
   */
  readonly spoilers?: boolean;
};

/**
 * The readable text of a Markdown body: prose, code and image descriptions,
 * without markup, URLs or HTML tags. Blocks are separated by newlines.
 */
export function plainText(body: string, options: PlainTextOptions = {}): string {
  const blocks: string[] = [];
  for (const token of tokenizer.parse(body, {})) {
    if (token.type === "inline") {
      blocks.push(inlineText(token.children ?? [], options));
    } else if (token.type === "fence" || token.type === "code_block") {
      blocks.push(token.content.trimEnd());
    }
  }
  return blocks.filter((block) => block.trim() !== "").join("\n");
}

/** One line of inline Markdown as readable text (`Using **maps**` → `Using maps`). */
export function inlinePlainText(markdown: string): string {
  return inlineText(tokenizer.parseInline(markdown, {})[0]?.children ?? []);
}

function inlineText(tokens: readonly Token[], options: PlainTextOptions = {}): string {
  return tokens
    .map((token) => {
      switch (token.type) {
        case "spoiler_open":
          return options.spoilers ? SPOILER_START : "";
        case "spoiler_close":
          return options.spoilers ? SPOILER_END : "";
        case "text":
        case "code_inline":
          return token.content;
        case "softbreak":
        case "hardbreak":
          return " ";
        case "image":
          return inlineText(token.children ?? [], options);
        default:
          return "";
      }
    })
    .join("");
}
