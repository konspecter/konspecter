import {
  defaultKeymap,
  history,
  historyKeymap,
  indentWithTab,
  moveLineDown,
  moveLineUp,
  redo,
  redoDepth,
  undo,
  undoDepth,
} from "@codemirror/commands";
import { markdown, markdownLanguage } from "@codemirror/lang-markdown";
import { yamlFrontmatter } from "@codemirror/lang-yaml";
import { forceParsing, HighlightStyle, syntaxHighlighting } from "@codemirror/language";
import {
  gotoLine,
  highlightSelectionMatches,
  selectNextOccurrence,
  selectSelectionMatches,
} from "@codemirror/search";
import {
  Annotation,
  EditorSelection,
  EditorState,
  Prec,
  StateEffect,
  StateField,
  Transaction,
  type Text,
} from "@codemirror/state";
import {
  Decoration,
  EditorView,
  drawSelection,
  keymap,
  placeholder,
  type Command,
  type DecorationSet,
} from "@codemirror/view";
import { tags } from "@lezer/highlight";
import { memo, useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { codeHighlighter, codeLanguages } from "./code-highlight";
import { textChanges } from "./diff";
import { continueWrappedItem } from "./source-lists";
import { sourceEditorMarks, tagAtCaret } from "./source-marks";
import { sourceSpoilers, spoilerSyntax, toggleSpoiler } from "./source-spoilers";
import { deleteWordBackward } from "./source-words";
import { HistoryButtons } from "./HistoryButtons";
import { InIsland } from "../components/island-slot";
import { asksBeforeDeleting, isDeletion, type AskDelete } from "./delete-confirm";
import { CaretTagSuggestions } from "../components/TagSuggestions";
import { useDeleteConfirm } from "../hooks/use-delete-confirm";
import { useTagCompletion, type TagTyping } from "../hooks/use-tag-completion";
import { t } from "../i18n/i18n";
import { TITLE_MAX_LENGTH } from "./text-editor-setup";
import { parseDocument } from "../../domain/document/document";
import { countWords } from "../../domain/document/stats";
import { documentHeadings } from "../../domain/document/outline";
import { withSavedDates, type Note } from "../../domain/note/note";
import { findMatches, type Match } from "../../domain/search/find";
import { NO_FIND, type NoteFind } from "../components/note-find";
import { headingTop, type HeadingTarget } from "../components/note-heading";
import { slideMove, startMove, type MoveRows } from "./move-slide";
import { centreInView, coveredBelow, visibleArea, type Place } from "./place";

type MarkdownSourceEditorProps = {
  /** Read once, when the editor mounts. */
  initialValue: string;
  onChange: (value: string) => void;
  /** Where the caret goes when the editor opens (clamped to the text). */
  initialSelection?: Caret | null;
  /** The caret moved, or the editor gained or lost the focus. */
  onSelectionChange?: (caret: Caret) => void;
  autoFocus?: boolean;
  /** A new note: a short first line becomes the title when Enter ends it. */
  titleFromFirstLine?: boolean;
  /** The stored version: the dates each save writes are shown in the text at once. */
  saved?: Note | null;
  /**
   * A version from elsewhere to show instead, in place: the caret and the
   * scroll position stay, and it is not reported as an edit (a new object
   * each time).
   */
  replacement?: { readonly markdown: string } | null;
  /** What to find in the text (see `NoteEditor`). */
  find?: NoteFind;
  onFindCount?: (count: number) => void;
  /** A heading to scroll to (see `NoteEditor`). */
  heading?: HeadingTarget | null;
  /** Where the reader was when the editor closes (switching modes). */
  onLeave?: (place: Place) => void;
  /**
   * Asked once the editor has opened: where to put the caret, and which text
   * to bring back to its height in the window (switching modes). Instead of
   * `initialSelection`.
   */
  arrival?: () => Place | null;
};

/** A caret in characters of the text, and whether the editor has the focus. */
export type Caret = { readonly anchor: number; readonly head: number; readonly focused: boolean };

/** Marks a change that shows a version from elsewhere: not an edit of this editor. */
const fromElsewhere = Annotation.define<boolean>();

/**
 * Makes `view`'s text `next` with the smallest changes: only the lines that
 * differ, narrowed to their characters. The caret, the scroll position and the
 * rest of the text stay where they are; not undoable.
 */
function replaceInPlace(view: EditorView, next: string, elsewhere = false): void {
  view.dispatch({
    changes: textChanges(view.state.doc.toString(), next),
    annotations: [Transaction.addToHistory.of(false), fromElsewhere.of(elsewhere)],
  });
}

// Colours come from the same tokens as the reader's code highlighting. The
// Markdown itself: marks muted, headings strong, links in the accent colour,
// code in the code colours. Fenced code and the frontmatter have their
// language's tokens, classed by the highlighter the text editor uses too.
const highlightStyle = HighlightStyle.define([
  { tag: tags.heading, fontWeight: "700", color: "var(--color-fg)" },
  { tag: tags.heading1, fontSize: "1.2em" },
  { tag: tags.heading2, fontSize: "1.1em" },
  { tag: tags.strong, fontWeight: "700" },
  { tag: tags.emphasis, fontStyle: "italic" },
  { tag: tags.strikethrough, textDecoration: "line-through" },
  { tag: tags.link, color: "var(--color-accent)" },
  { tag: tags.url, color: "var(--color-accent)", opacity: "0.8" },
  { tag: [tags.processingInstruction, tags.contentSeparator], color: "var(--color-muted)" },
  { tag: [tags.labelName, tags.list], color: "var(--code-number)" },
  { tag: tags.monospace, color: "var(--code-string)" },
  { tag: tags.quote, color: "var(--color-muted)", fontStyle: "italic" },
]);

/** A search in the text (the top bar's, see `NoteFind`): its matches and the selected one. */
type SourceFind = {
  readonly query: string;
  readonly selected: number;
  readonly matches: readonly Match[];
  readonly decorations: DecorationSet;
};

const askFind = StateEffect.define<{ query: string; selected: number }>();
const matchMark = Decoration.mark({ class: "find-match" });
const currentMark = Decoration.mark({ class: "find-match find-current" });

/** Marks the matches of a search; the text is searched again as it changes. */
const findField = StateField.define<SourceFind>({
  create: () => ({ query: "", selected: 0, matches: [], decorations: Decoration.none }),
  update(previous, transaction) {
    let { query, selected } = previous;
    for (const effect of transaction.effects) {
      if (effect.is(askFind)) ({ query, selected } = effect.value);
    }
    if (query === "" && previous.query === "") return previous;
    const same = query === previous.query && !transaction.docChanged;
    if (same && selected === previous.selected) return previous;
    const matches = same ? previous.matches : findMatches(transaction.newDoc.toString(), query);
    const current = Math.min(selected, matches.length - 1);
    const decorations = Decoration.set(
      matches.map(({ from, to }, index) =>
        (index === current ? currentMark : matchMark).range(from, to),
      ),
    );
    return { query, selected, matches, decorations };
  },
  provide: (field) => EditorView.decorations.from(field, (value) => value.decorations),
});

/**
 * In a new note, Enter at the end of the first line makes it the title
 * (`# line`) if it is short and not already Markdown syntax. Only while the
 * note is that one line, so it happens once.
 */
export const firstLineTitle: Command = (view) => {
  const { state } = view;
  const { doc, selection } = state;
  const line = doc.toString();
  const text = line.trim();
  if (
    doc.lines !== 1 ||
    !selection.main.empty ||
    selection.main.head !== doc.length ||
    text === "" ||
    text.length >= TITLE_MAX_LENGTH ||
    /^(?:#|---|>|[-*+]\s|\d+[.)]\s|```)/.test(text)
  ) {
    return false;
  }
  const insert = `# ${text}\n`;
  view.dispatch({
    changes: { from: 0, to: doc.length, insert },
    selection: { anchor: insert.length },
    scrollIntoView: true,
    userEvent: "input",
  });
  return true;
};

/** The `.cm-line` element of the line starting at `pos`; null when it is not drawn. */
function lineElement(view: EditorView, pos: number): HTMLElement | null {
  if (pos < view.viewport.from || pos > view.viewport.to) return null;
  const { node } = view.domAtPos(pos);
  const element = node instanceof HTMLElement ? node : node.parentElement;
  return element?.closest<HTMLElement>(".cm-line") ?? null;
}

/** The main selection's lines, as CodeMirror moves them, and the line next to them on `side`. */
function selectedLines(view: EditorView, side: -1 | 1): MoveRows & { first: number; last: number } {
  const { doc, selection } = view.state;
  const { from, to, empty } = selection.main;
  const first = doc.lineAt(from).number;
  let last = doc.lineAt(to).number;
  // A selection ending at a line's start leaves that line out.
  if (!empty && last > first && to === doc.line(last).from) last -= 1;
  const moved: HTMLElement[] = [];
  for (let number = first; number <= last; number++) {
    const element = lineElement(view, doc.line(number).from);
    // The lines slide together, measured by the first: without it, none does.
    if (!element) {
      moved.length = 0;
      break;
    }
    moved.push(element);
  }
  const next = side < 0 ? first - 1 : last + 1;
  const passed = next >= 1 && next <= doc.lines ? lineElement(view, doc.line(next).from) : null;
  return { moved, passed, first, last };
}

/**
 * `command` (⌥↑/⌥↓ moving lines), then the caret's line in the middle of the
 * screen, the lines sliding to their new places (`move-slide.ts`).
 */
function moving(command: Command, direction: -1 | 1): Command {
  return (view) => {
    const lines = selectedLines(view, direction);
    // At the first or the last line nothing moves: a slide under way plays on.
    if (direction < 0 ? lines.first === 1 : lines.last === view.state.doc.lines) {
      return command(view);
    }
    const before = startMove(view.dom, lines);
    if (!command(view)) return false;
    const caret = view.coordsAtPos(view.state.selection.main.head);
    if (caret) centreInView(caret);
    if (!before) return true;
    // Once CodeMirror has measured the moved lines and drawn the caret on them,
    // and has scrolled the caret into view: all of it reads where things are
    // on screen, so none of it may see them mid-slide. A microtask runs as its
    // measuring ends, before the frame is painted.
    view.requestMeasure({
      read: () => null,
      write: () => {
        queueMicrotask(() => {
          if (!view.dom.isConnected) return;
          const layers = [...view.scrollDOM.querySelectorAll<HTMLElement>(":scope > .cm-layer")];
          slideMove(view.dom, before, selectedLines(view, direction < 0 ? 1 : -1), layers);
        });
      },
    });
    return true;
  };
}

/**
 * Backspace or Delete over a selection of many words (`asksBeforeDeleting`,
 * counted over every range) asks first, so a selection made without noticing
 * is not lost: the text is deleted only when `ask` answers yes. Ahead of every
 * key of the editor's own.
 */
export function confirmingDeletes(ask: AskDelete) {
  const guard = (event: Event, view: EditorView): boolean => {
    const { state } = view;
    if (state.readOnly || !isDeletion(event)) return false;
    const words = state.selection.ranges.reduce(
      (sum, range) => sum + countWords(state.sliceDoc(range.from, range.to)),
      0,
    );
    if (!asksBeforeDeleting(words)) return false;
    event.preventDefault();
    ask(words, (deleting) => {
      if (deleting) {
        view.dispatch(view.state.replaceSelection(""), {
          userEvent: "delete.selection",
          scrollIntoView: true,
        });
      }
      view.focus();
    });
    return true;
  };
  return Prec.highest(EditorView.domEventHandlers({ keydown: guard, beforeinput: guard }));
}

export function createSourceExtensions(
  onChange: (value: string) => void,
  {
    titleFromFirstLine = false,
    onSelectionChange,
    onFindCount,
    onTagTyping,
    onKey,
    askDelete,
  }: {
    titleFromFirstLine?: boolean;
    onSelectionChange?: (caret: Caret) => void;
    onFindCount?: (count: number) => void;
    /** The tag being typed at the caret, after each change; null when none is. */
    onTagTyping?: (typing: TagTyping | null) => void;
    /** A key, before the editor's own handling; true when it was taken. */
    onKey?: (event: KeyboardEvent) => boolean;
    /** Asked before a selection of many words is deleted (see `confirmingDeletes`). */
    askDelete?: AskDelete;
  } = {},
) {
  return [
    Prec.highest(EditorView.domEventHandlers({ keydown: (event) => onKey?.(event) ?? false })),
    ...(askDelete ? [confirmingDeletes(askDelete)] : []),
    ...(titleFromFirstLine ? [Prec.high(keymap.of([{ key: "Enter", run: firstLineTitle }]))] : []),
    // Ahead of the Markdown keymap's Enter, which continues lists only from an item's first line.
    Prec.high(keymap.of([{ key: "Enter", run: continueWrappedItem }])),
    // Ahead of CodeMirror's paste of an address over a selection (`pasteURLAsLink`), which
    // reads the syntax tree: a note is parsed in the background, and only its start at once.
    Prec.high(
      EditorView.domEventHandlers({
        paste: (_event, view) => {
          forceParsing(view, view.state.selection.main.to, Infinity);
          return false;
        },
      }),
    ),
    history(),
    drawSelection(),
    highlightSelectionMatches(),
    // Searching is the top bar's (Mod+F); CodeMirror keeps its selection commands.
    keymap.of([
      { key: "Alt-ArrowUp", run: moving(moveLineUp, -1) },
      { key: "Alt-ArrowDown", run: moving(moveLineDown, 1) },
      // Ahead of CodeMirror's group deletion: a word goes as it does in the Text editor.
      { key: "Mod-Backspace", mac: "Alt-Backspace", run: deleteWordBackward, preventDefault: true },
      ...defaultKeymap,
      ...historyKeymap,
      { key: "Mod-d", run: selectNextOccurrence, preventDefault: true },
      { key: "Mod-Shift-l", run: selectSelectionMatches },
      { key: "Mod-Alt-g", run: gotoLine },
      { key: "Mod-Shift-h", run: toggleSpoiler, preventDefault: true },
      indentWithTab,
    ]),
    findField,
    // The caret is scrolled into view above the island (small screens).
    EditorView.scrollMargins.of(() => ({ bottom: coveredBelow() })),
    // Markdown with GFM, fenced code highlighted in its own language (grammars
    // load on demand), and a YAML frontmatter block.
    yamlFrontmatter({
      content: markdown({
        base: markdownLanguage,
        codeLanguages: [...codeLanguages],
        extensions: [spoilerSyntax],
      }),
    }),
    syntaxHighlighting(highlightStyle),
    syntaxHighlighting(codeHighlighter),
    EditorView.lineWrapping,
    placeholder(t("editor.sourcePlaceholder")),
    sourceEditorMarks(),
    sourceSpoilers(),
    EditorView.contentAttributes.of({
      "aria-label": t("editor.source"),
      spellcheck: "true",
      autocorrect: "off",
      autocapitalize: "off",
    }),
    EditorView.updateListener.of((update) => {
      if (update.selectionSet || update.focusChanged || update.docChanged) {
        const { anchor, head } = update.state.selection.main;
        onSelectionChange?.({ anchor, head, focused: update.view.hasFocus });
      }
      if (update.docChanged || update.selectionSet || update.focusChanged) {
        // Only typed text offers tags: not a caret moved, a paste or a tag just taken.
        const typed =
          update.view.hasFocus &&
          update.transactions.some(
            (transaction) =>
              transaction.isUserEvent("input.type") || transaction.isUserEvent("delete"),
          );
        onTagTyping?.(typed ? tagAtCaret(update.state) : null);
      }
      const found = update.state.field(findField);
      if (found !== update.startState.field(findField)) onFindCount?.(found.matches.length);
      if (!update.docChanged) return;
      if (update.transactions.some((transaction) => transaction.annotation(fromElsewhere))) return;
      onChange(update.state.doc.toString());
    }),
  ];
}

/**
 * Where the reader is: the selection, and the caret's line if it can be seen,
 * else the line in the middle of what can be seen of the text.
 */
function placeOf(view: EditorView): Place {
  const { anchor, head } = view.state.selection.main;
  const area = visibleArea();
  const caret = view.coordsAtPos(head);
  if (caret && caret.top >= area.top && caret.bottom <= area.bottom) {
    return { anchor, head, shown: { at: head, top: caret.top } };
  }
  const text = view.contentDOM.getBoundingClientRect();
  const top = Math.min(Math.max((area.top + area.bottom) / 2, text.top), text.bottom);
  if (top < area.top || top > area.bottom) return { anchor, head, shown: null };
  const at = view.posAtCoords({ x: text.left + text.width / 2, y: top }, false);
  return { anchor, head, shown: { at, top: view.coordsAtPos(at)?.top ?? top } };
}

/**
 * Where the body's heading number `index` (`Heading.index`) starts in the
 * document: its line, under the frontmatter. Null when there is no such
 * heading, or the frontmatter cannot be read.
 */
function headingPosition(doc: Text, index: number): number | null {
  const text = doc.toString();
  let body: string;
  try {
    ({ body } = parseDocument(text));
  } catch {
    return null;
  }
  const heading = documentHeadings(body)[index];
  if (!heading) return null;
  const first = doc.lineAt(text.length - body.length).number;
  return doc.line(Math.min(first + heading.line, doc.lines)).from;
}

/** CodeMirror 6 editing the whole document as Markdown source. Only tags are offered as they are typed. */
export const MarkdownSourceEditor = memo(function MarkdownSourceEditor({
  initialValue,
  onChange,
  autoFocus = false,
  titleFromFirstLine = false,
  saved = null,
  replacement = null,
  initialSelection = null,
  onSelectionChange,
  find = NO_FIND,
  onFindCount,
  heading = null,
  onLeave,
  arrival,
}: MarkdownSourceEditorProps) {
  const viewRef = useRef<EditorView | null>(null);
  const mountRef = useRef<HTMLDivElement>(null);
  const onChangeRef = useRef(onChange);
  const onSelectionRef = useRef(onSelectionChange);
  const onFindCountRef = useRef(onFindCount);
  const onLeaveRef = useRef(onLeave);
  const arrivalRef = useRef(arrival);
  const initialValueRef = useRef(initialValue);
  const initialSelectionRef = useRef(initialSelection);
  const autoFocusRef = useRef(autoFocus || initialSelection?.focused === true);
  const titleFromFirstLineRef = useRef(titleFromFirstLine);
  const [tagTyping, setTagTyping] = useState<TagTyping | null>(null);
  const { ask: askDelete, dialog: deleteDialog } = useDeleteConfirm();
  const [canUndo, setCanUndo] = useState(false);
  const [canRedo, setCanRedo] = useState(false);
  // The keys of the tag suggestions, before the editor's own.
  const tagKeys = useRef<(event: KeyboardEvent) => boolean>(() => false);

  useEffect(() => {
    onChangeRef.current = onChange;
    onSelectionRef.current = onSelectionChange;
    onFindCountRef.current = onFindCount;
    onLeaveRef.current = onLeave;
  }, [onChange, onSelectionChange, onFindCount, onLeave]);

  useEffect(() => {
    const parent = mountRef.current;
    if (!parent) return;
    const doc = initialValueRef.current;
    const arrive = arrivalRef.current;
    const caret = arrive ? null : initialSelectionRef.current;
    const at = (position: number) => Math.min(position, doc.length);
    const view = new EditorView({
      parent,
      state: EditorState.create({
        doc,
        ...(caret ? { selection: EditorSelection.single(at(caret.anchor), at(caret.head)) } : {}),
        extensions: [
          createSourceExtensions(
            (value) => {
              onChangeRef.current(value);
            },
            {
              titleFromFirstLine: titleFromFirstLineRef.current,
              onSelectionChange: (next) => onSelectionRef.current?.(next),
              onFindCount: (count) => onFindCountRef.current?.(count),
              onTagTyping: setTagTyping,
              onKey: (event) => tagKeys.current(event),
              askDelete,
            },
          ),
          // What the island's Undo and Redo can do (small screens).
          EditorView.updateListener.of((update) => {
            setCanUndo(undoDepth(update.state) > 0);
            setCanRedo(redoDepth(update.state) > 0);
          }),
        ],
      }),
    });
    viewRef.current = view;
    const place = arrive?.() ?? null;
    if (place)
      view.dispatch({ selection: EditorSelection.single(at(place.anchor), at(place.head)) });
    if (autoFocusRef.current) view.focus();
    // CodeMirror scrolls once it has measured the lines: the held text's line
    // goes back to its height in the window.
    if (place?.shown) {
      const { at: shown, top } = place.shown;
      view.dispatch({
        effects: EditorView.scrollIntoView(at(shown), { y: "start", yMargin: top }),
      });
    }
    return () => {
      view.destroy();
      viewRef.current = null;
    };
  }, [askDelete]);

  // While the text is still laid out: the effect above ends after it is gone.
  useLayoutEffect(
    () => () => {
      const view = viewRef.current;
      if (view) onLeaveRef.current?.(placeOf(view));
    },
    [],
  );

  // A version from elsewhere first: the stored version that comes with it
  // then has the same dates, so the effect below changes nothing.
  useEffect(() => {
    const view = viewRef.current;
    if (view && replacement) replaceInPlace(view, replacement.markdown, true);
  }, [replacement]);

  // The search marks its matches; asked anew, it scrolls to the selected one
  // (not when the editor opens with a search under way). CodeMirror draws
  // only the lines in view, so it does the scrolling itself.
  const revealed = useRef<number | null>(null);
  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    view.dispatch({ effects: askFind.of({ query: find.query, selected: find.selected }) });
    const { matches, selected } = view.state.field(findField);
    const current = matches[Math.min(selected, matches.length - 1)];
    if (current && revealed.current !== null && revealed.current !== find.reveal) {
      view.dispatch({ effects: EditorView.scrollIntoView(current.from, { y: "center" }) });
    }
    revealed.current = find.reveal;
  }, [find]);

  // A heading followed in the tree: its line at the top of what can be seen.
  useEffect(() => {
    const view = viewRef.current;
    if (!view || !heading) return;
    const at = headingPosition(view.state.doc, heading.index);
    if (at === null) return;
    view.dispatch({
      effects: EditorView.scrollIntoView(at, { y: "start", yMargin: headingTop() }),
    });
  }, [heading]);

  // After each save, the frontmatter's dates follow the stored version.
  useEffect(() => {
    const view = viewRef.current;
    if (!view || !saved) return;
    const current = view.state.doc.toString();
    const next = withSavedDates(current, saved);
    if (next !== current) replaceInPlace(view, next);
  }, [saved]);

  // The library's tags, offered as one is typed; Enter on the very tag typed is a new line.
  const tagCompletion = useTagCompletion(
    tagTyping,
    (tag, typed) => {
      viewRef.current?.dispatch({
        changes: { from: typed.from, to: typed.to, insert: tag.spelling },
        selection: { anchor: typed.from + tag.spelling.length },
        userEvent: "input.complete",
        scrollIntoView: true,
      });
    },
    { passExact: true },
  );
  useEffect(() => {
    tagKeys.current = tagCompletion.keyDown;
  });
  const tagListAt = useCallback(
    (position: number) => viewRef.current?.coordsAtPos(position) ?? null,
    [],
  );
  useEffect(() => {
    const content = viewRef.current?.contentDOM;
    if (!content) return;
    if (tagCompletion.activeId === undefined) {
      content.removeAttribute("aria-activedescendant");
      content.removeAttribute("aria-controls");
    } else {
      content.setAttribute("aria-activedescendant", tagCompletion.activeId);
      content.setAttribute("aria-controls", tagCompletion.listId);
    }
  }, [tagCompletion.activeId, tagCompletion.listId]);

  return (
    <>
      <div ref={mountRef} className="markdown-source" />
      <CaretTagSuggestions completion={tagCompletion} at={tagListAt} />
      {deleteDialog}
      {/* Small screens: Undo and Redo in a bar over the island's Settings, as the Text editor's tools. */}
      {(canUndo || canRedo) && (
        <InIsland>
          <div className="island-editor">
            <HistoryButtons
              canUndo={canUndo}
              canRedo={canRedo}
              onUndo={() => {
                if (viewRef.current) undo(viewRef.current);
              }}
              onRedo={() => {
                if (viewRef.current) redo(viewRef.current);
              }}
            />
          </div>
        </InIsland>
      )}
    </>
  );
});
