# ADR-033: Spoilers blur phrases on screen

Status: accepted (2026-12-11). Adds an inline syntax to the Markdown the app reads and writes
([ADR-002](ADR-002-markdown-source-of-truth.md)).

## Context

Notes hold things that should not be on screen while it is shared or streamed: tokens,
addresses, names. The owner asked for a tool, with a shortcut, that hides a phrase in place, and
that keeps hiding it the next time the note is open, on any device. The text editor refuses a note
with inline HTML, so a `<span>` could not carry it.

## Decision

1. **The file says what is hidden:** `||phrase||`, the spoiler syntax of Discord and others. It
   syncs and is in every copy of the file. It is not CommonMark or GFM: other Markdown apps show
   the pipes and the phrase as text.
2. **Read like GFM `~~`:** a `||` opens when followed by a non-space and closes when preceded by
   one (`a || b` is text); there is no spoiler in code. One reading in each parser:
   markdown-it (`domain/document/spoiler.ts`: the text editor, plain text, search), lezer
   (`editors/source-spoilers.ts`: the Markdown editor) and the reader's rehype step
   (`markdown/rehype-spoilers.ts`). The text editor writes a literal `||` that could open or
   close one as `\|\|`.
3. **Blurred wherever text is shown:** the text editor (a `spoiler` mark), the Markdown editor
   (the text between the pipes; the pipes stay in sight), the reader, and the list's excerpts
   and search snippets. Plain text for the index and excerpts marks a spoiler with two
   private-use characters (U+E000, U+E001) that the index splits words at and snippets turn
   into blurred parts; elsewhere (titles, word counts, the outline) plain text has the phrase
   and no marks.
4. **Shown only by a click or tap,** never by moving the caret in with the keyboard. In the
   editors it stays shown while the caret stays in it and the editor has the focus (a click
   elsewhere or another window blurs it again); in the reader and the list a second click
   blurs it again.
5. **Combines with the other marks.** The spoiler mark is outside `code`, so `||`token`||` is
   blurred inline code, and the caret button copies it without showing it.
6. **A tool and a shortcut:** the Blur tool in the text editor's toolbar toggles the mark;
   `Mod-Shift-H` toggles it there and wraps or unwraps the selection in `||` in the Markdown
   editor.

## Consequences

- Blurring is on screen only. The file, exports, sync and anyone with the file read the phrase.
- A note title, a heading in the sidebar's outline and the window title show the phrase.
- In the reader, an escaped `\|\|` still pairs up: rehype sees the text after escapes.
