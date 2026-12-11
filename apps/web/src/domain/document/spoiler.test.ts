import MarkdownIt from "markdown-it";
import { spoilers } from "./spoiler";

const md = new MarkdownIt("commonmark").use(spoilers);
const html = (markdown: string) => md.renderInline(markdown);

describe("spoilers", () => {
  it.each([
    ["a ||secret|| b", "a <span>secret</span> b"],
    ["a||b||c", "a<span>b</span>c"],
    ["||`token`||", "<span><code>token</code></span>"],
    ["||**bold**||", "<span><strong>bold</strong></span>"],
    ["**||bold||**", "<strong><span>bold</span></strong>"],
  ])("blur %j", (markdown, rendered) => {
    expect(html(markdown)).toBe(rendered);
  });

  it.each([
    ["spaced pipes", "a || b || c"],
    ["in code", "`||x||`"],
    ["escaped", "\\||x||"],
    ["unclosed", "||x"],
    ["empty", "||||"],
  ])("leave %s as text", (_, markdown) => {
    expect(html(markdown)).not.toContain("<span>");
  });
});
