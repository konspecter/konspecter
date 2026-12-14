import { redo, undo } from "prosemirror-history";
import type { Node } from "prosemirror-model";
import { TextSelection, type Command } from "prosemirror-state";
import { EditorView } from "prosemirror-view";
import "prosemirror-view/style/prosemirror.css";
import {
  memo,
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type FocusEvent,
  type ReactNode,
} from "react";
import {
  ChevronIcon,
  CopyIcon,
  ExternalIcon,
  PencilIcon,
  RedoIcon,
  UndoIcon,
} from "@konspecter/ui/icons";
import { OUTLINE_DEPTH } from "../../domain/document/outline";
import { openInBrowser } from "../../infrastructure/desktop/desktop";
import { reportError } from "../app/errors";
import { matchesShortcut } from "../app/shortcuts";
import { InIsland } from "../components/island-slot";
import { LinkDialog } from "../components/LinkDialog";
import { NO_FIND, type NoteFind } from "../components/note-find";
import { revealHeading, type HeadingTarget } from "../components/note-heading";
import { CaretTagSuggestions } from "../components/TagSuggestions";
import { useToolbarUnfold } from "../hooks/use-island-stretch";
import { useDeleteConfirm } from "../hooks/use-delete-confirm";
import { useTagCompletion } from "../hooks/use-tag-completion";
import {
  codeAtCaret,
  createTextEditorState,
  findTransaction,
  foundMatches,
  FROM_ELSEWHERE,
  isLinkActive,
  linkAtCaret,
  linkCommand,
  replaceDocument,
  tagAtCaret,
  TOOL_USED,
  toolbarActions,
  toolsInEffect,
} from "./text-editor-setup";
import { t, type TextKey } from "../i18n/i18n";
import { useNarrow } from "../hooks/use-narrow";
import { HistoryButtons, type History } from "./HistoryButtons";
import { centreInView, coveredBelow, visibleArea, type Place } from "./place";

type TextEditorProps = {
  /** Read once, when the editor mounts. */
  initialDoc: Node;
  /**
   * A version from elsewhere to show instead, in place: the caret and the
   * scroll position stay, and it is not reported as an edit (a new object
   * each time).
   */
  replacement?: { readonly doc: Node } | null;
  onChange: (doc: Node) => void;
  /** Where the caret goes when the editor opens (clamped to the document). */
  initialSelection?: Caret | null;
  /** The caret moved, or the editor gained or lost the focus. */
  onSelectionChange?: (caret: Caret) => void;
  autoFocus?: boolean;
  /** A new note: a short first line becomes the title when Enter ends it. */
  titleFromFirstLine?: boolean;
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

/** The element of the document's heading number `index` among those up to OUTLINE_DEPTH. */
function headingElement(view: EditorView, index: number): HTMLElement | null {
  let count = 0;
  let found: HTMLElement | null = null;
  view.state.doc.descendants((node, pos) => {
    if (found) return false;
    if (node.type.name !== "heading" || Number(node.attrs.level) > OUTLINE_DEPTH) return true;
    if (count === index) {
      const dom = view.nodeDOM(pos);
      found = dom instanceof HTMLElement ? dom : null;
    }
    count += 1;
    return false;
  });
  return found;
}

/** A caret in ProseMirror positions, and whether the editor has the focus. */
export type Caret = { readonly anchor: number; readonly head: number; readonly focused: boolean };

type Tool = {
  /** Identifies the tool (a message key). */
  readonly id: TextKey;
  readonly label: string;
  readonly title: string;
  readonly content: ReactNode;
  /** Whether it is in effect at the caret; undefined for tools that are not toggles. */
  readonly pressed: boolean | undefined;
  readonly disabled: boolean;
  /** What it does; null for the link tool, which asks for an address. */
  readonly command: Command | null;
};

/** A transaction that writes a tag taken from the suggestions: it does not offer them again. */
const TAG_TAKEN = "tagTaken";

/** The Link tool's shortcut, as `matchesShortcut` reads it. */
const LINK_KEYS = "Mod+K";

const TOOLBAR_KEY = "konspecter.toolbar";
const LAST_TOOL_KEY = "konspecter.toolbar.last";
const EDITING_KEY = "konspecter.toolbar.editing";

/** The toolbar starts folded unless it was last unfolded on this device. */
function initialFolded(): boolean {
  try {
    return localStorage.getItem(TOOLBAR_KEY) !== "open";
  } catch {
    return true;
  }
}

function rememberFolded(folded: boolean): void {
  try {
    localStorage.setItem(TOOLBAR_KEY, folded ? "folded" : "open");
  } catch {
    // A per-device convenience; without storage the toolbar starts folded.
  }
}

/** Small screens: whether the text takes typing (Edit), on unless turned off on this device. */
function initialEditing(): boolean {
  try {
    return localStorage.getItem(EDITING_KEY) !== "off";
  } catch {
    return true;
  }
}

function rememberEditing(editing: boolean): void {
  try {
    localStorage.setItem(EDITING_KEY, editing ? "on" : "off");
  } catch {
    // A per-device convenience; without storage the text always takes typing.
  }
}

/** The tool last used on this device (unchecked: it may no longer exist). */
function initialLastUsed(): string | null {
  try {
    return localStorage.getItem(LAST_TOOL_KEY);
  } catch {
    return null;
  }
}

function rememberLastUsed(id: TextKey): void {
  try {
    localStorage.setItem(LAST_TOOL_KEY, id);
  } catch {
    // A per-device convenience; without storage the folded toolbar shows Bold.
  }
}

function LinkIcon() {
  return (
    <svg
      className="icon"
      viewBox="0 0 24 24"
      width="16"
      height="16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      aria-hidden="true"
    >
      <path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1" />
      <path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1" />
    </svg>
  );
}

/** Lines of text with an arrow at their left, pointing in (`indent`) or out. */
function ShiftIcon({ indent }: { indent: boolean }) {
  return (
    <svg
      className="icon"
      viewBox="0 0 24 24"
      width="16"
      height="16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M4 5h16M11 10h9M11 14h9M4 19h16" />
      <path d={indent ? "M4 9l3 3-3 3" : "M7 9l-3 3 3 3"} />
    </svg>
  );
}

/** An eye struck through (the shared `EyeOffIcon`), at the toolbar's size: Blur. */
function BlurIcon() {
  return (
    <svg
      className="icon"
      viewBox="0 0 24 24"
      width="16"
      height="16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M9.9 5.8A9.6 9.6 0 0 1 12 5.5c6 0 9.5 6.5 9.5 6.5a17 17 0 0 1-2.6 3.4M6.6 6.9C4 8.6 2.5 12 2.5 12S6 18.5 12 18.5c1.9 0 3.5-.6 4.9-1.5M9.9 9.9a3 3 0 0 0 4.2 4.2M4 4l16 16" />
    </svg>
  );
}

/** Tools drawn with an icon rather than their text. */
const toolIcons: Partial<Record<TextKey, ReactNode>> = {
  "tool.spoiler": <BlurIcon />,
  "tool.outdent": <ShiftIcon indent={false} />,
  "tool.indent": <ShiftIcon indent />,
};

/** `position`, if it is in `doc`, else its end. */
function clamp(doc: Node, position: number): number {
  return Math.min(position, doc.content.size);
}

/** The text block holding the caret, or null when the selection is not in one. */
function activeBlock(view: EditorView): HTMLElement | null {
  const { $from } = view.state.selection;
  if ($from.depth === 0) return null;
  const block = view.nodeDOM($from.before($from.depth));
  return block instanceof HTMLElement ? block : null;
}

/**
 * Where the reader is: the selection, and the caret's line if it can be seen,
 * else the line in the middle of what can be seen of the text.
 */
function placeOf(view: EditorView): Place {
  const { anchor, head } = view.state.selection;
  const area = visibleArea();
  const caret = view.coordsAtPos(head);
  if (caret.top >= area.top && caret.bottom <= area.bottom) {
    return { anchor, head, shown: { at: head, top: caret.top } };
  }
  const text = view.dom.getBoundingClientRect();
  const top = Math.min(Math.max((area.top + area.bottom) / 2, text.top), text.bottom);
  const middle =
    top >= area.top && top <= area.bottom
      ? view.posAtCoords({ left: text.left + text.width / 2, top })
      : null;
  const shown = middle && { at: middle.pos, top: view.coordsAtPos(middle.pos).top };
  return { anchor, head, shown };
}

/**
 * Where the toolbar goes, relative to its container. It starts at the top of
 * the block and grows down; when it does not fit below within the window and
 * there is more room above, it ends at the block's bottom and grows up. It
 * stays on the same side of the text either way.
 */
export function toolbarTopFor(
  block: DOMRect,
  container: DOMRect,
  height: number,
  area: { top: number; bottom: number },
): number {
  const below = area.bottom - block.top;
  const above = block.bottom - area.top;
  const upward = height > below && above > below;
  return (upward ? block.bottom - height : block.top) - container.top;
}

/**
 * Where the button under the caret (open the link, copy the code) goes,
 * relative to its container: just
 * under the caret, starting at it, moved left as far as it must to stay
 * within the container.
 */
export function caretButtonSpotFor(
  caret: { left: number; bottom: number },
  container: DOMRect,
  width: number,
): { top: number; left: number } {
  const right = Math.max(0, container.width - width);
  return {
    top: caret.bottom - container.top + 4,
    left: Math.min(Math.max(0, caret.left - container.left), right),
  };
}

/** An address as the link button shows it: without `http(s)://`. */
function shownAddress(href: string): string {
  return href.replace(/^https?:\/\//i, "");
}

/**
 * A Telegraph-like rich-text editor whose document maps one-to-one to
 * Markdown. The formatting toolbar is contextual: a vertical strip beside
 * the block being edited, shown only while the editor has focus. It is
 * positioned absolutely, so it never takes space or shifts the text, and it
 * folds to a single tool and its toggle. Small screens have no margin for it:
 * there a bar of its own over the island's Settings button holds the tool a
 * folded toolbar would show, and pressing it opens every tool (`IslandTools`);
 * under it, Edit turns typing in the text on and off.
 */
export const TextEditor = memo(function TextEditor({
  initialDoc,
  replacement = null,
  onChange,
  initialSelection = null,
  onSelectionChange,
  autoFocus = false,
  titleFromFirstLine = false,
  find = NO_FIND,
  onFindCount,
  heading = null,
  onLeave,
  arrival,
}: TextEditorProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const toolbarRef = useRef<HTMLDivElement>(null);
  const caretButtonRef = useRef<HTMLButtonElement>(null);
  const mountRef = useRef<HTMLDivElement>(null);
  const viewRef = useRef<EditorView | null>(null);
  const onChangeRef = useRef(onChange);
  const onSelectionRef = useRef(onSelectionChange);
  const onLeaveRef = useRef(onLeave);
  // The keys of the tag suggestions, before the editor's own.
  const tagKeys = useRef<(event: KeyboardEvent) => boolean>(() => false);
  // The Link tool's shortcut, which opens a dialog and so is not in the editor's keymap.
  const linkKeys = useRef<(event: KeyboardEvent) => boolean>(() => false);
  const [arrive] = useState(() => arrival);
  const deleteConfirm = useDeleteConfirm();
  const [editorState, setEditorState] = useState(() => {
    const state = createTextEditorState(initialDoc, {
      titleFromFirstLine,
      askDelete: deleteConfirm.ask,
    });
    if (!initialSelection || arrival) return state;
    const at = (position: number) => state.doc.resolve(clamp(state.doc, position));
    const selection = TextSelection.between(at(initialSelection.anchor), at(initialSelection.head));
    return state.apply(state.tr.setSelection(selection));
  });
  const [initialState] = useState(editorState);
  const [initialFocus] = useState(autoFocus || initialSelection?.focused === true);
  const [focused, setFocused] = useState(false);
  // Whether the caret got where it is by typing: only then are tags offered.
  const [typing, setTyping] = useState(false);
  const narrow = useNarrow();
  const [toolbarTop, setToolbarTop] = useState<number | null>(null);
  const [caretButtonSpot, setCaretButtonSpot] = useState<{ top: number; left: number } | null>(
    null,
  );
  const [folded, setFolded] = useState(initialFolded);
  // Small screens: Edit off keeps the keyboard away (a conspect opened to write in has it on);
  // the text can still be selected and formatted.
  const [editing, setEditing] = useState(() => autoFocus || initialEditing());
  const editable = !narrow || editing;
  const editableRef = useRef(editable);
  const [lastUsed, setLastUsed] = useState(initialLastUsed);
  /** The link dialog is open, asking for the selection's address. */
  const [linking, setLinking] = useState(false);
  /** A tool was used, from the toolbar or by its shortcut. */
  const noteToolUsed = useCallback((id: TextKey) => {
    setLastUsed(id);
    rememberLastUsed(id);
  }, []);

  useEffect(() => {
    onChangeRef.current = onChange;
    onSelectionRef.current = onSelectionChange;
    onLeaveRef.current = onLeave;
  }, [onChange, onSelectionChange, onLeave]);

  useEffect(() => {
    const mount = mountRef.current;
    const container = containerRef.current;
    if (!mount || !container) return;
    const view: EditorView = new EditorView(mount, {
      state: initialState,
      editable: () => editableRef.current,
      attributes: {
        class: "markdown text-editor-content",
        role: "textbox",
        "aria-multiline": "true",
        "aria-label": t("editor.text"),
      },
      // The caret is scrolled into view above the island, measured each time.
      scrollMargin: {
        top: 5,
        left: 5,
        right: 5,
        get bottom() {
          return coveredBelow() + 5;
        },
      },
      dispatchTransaction(transaction) {
        const next = view.state.apply(transaction);
        view.updateState(next);
        setEditorState(next);
        if (transaction.docChanged && !transaction.getMeta(FROM_ELSEWHERE)) {
          onChangeRef.current(next.doc);
        }
        if (transaction.selectionSet || transaction.docChanged) {
          report();
          setTyping(
            transaction.docChanged &&
              !transaction.getMeta(FROM_ELSEWHERE) &&
              !transaction.getMeta(TAG_TAKEN),
          );
        }
        const tool: unknown = transaction.getMeta(TOOL_USED);
        if (typeof tool === "string") noteToolUsed(tool as TextKey);
      },
      handleKeyDown: (_view, event) => tagKeys.current(event) || linkKeys.current(event),
      handleDOMEvents: {
        focus: () => {
          report(true);
          return false;
        },
        blur: () => {
          // Once the focus has moved: a window that loses the focus (another
          // app, closing) keeps it in the editor, and so does the caret.
          setTimeout(() => {
            if (viewRef.current === view) report();
          }, 0);
          return false;
        },
      },
    });
    function report(focused = view.hasFocus()) {
      const { anchor, head } = view.state.selection;
      onSelectionRef.current?.({ anchor, head, focused });
    }
    viewRef.current = view;
    const place = arrive?.() ?? null;
    const at = (position: number) => view.state.doc.resolve(clamp(view.state.doc, position));
    if (place) {
      const selection = TextSelection.between(at(place.anchor), at(place.head));
      view.dispatch(view.state.tr.setSelection(selection));
    }
    if (initialFocus) view.focus();
    if (place?.shown) {
      const moved = view.coordsAtPos(at(place.shown.at).pos).top - place.shown.top;
      if (moved !== 0) window.scrollBy({ top: moved });
    }
    return () => {
      view.destroy();
      viewRef.current = null;
    };
  }, [initialState, initialFocus, noteToolUsed, arrive]);

  useEffect(() => {
    editableRef.current = editable;
    viewRef.current?.setProps({});
  }, [editable]);

  // While the text is still laid out: the effect above ends after it is gone.
  useLayoutEffect(
    () => () => {
      const view = viewRef.current;
      if (view) onLeaveRef.current?.(placeOf(view));
    },
    [],
  );

  useEffect(() => {
    const view = viewRef.current;
    if (!view || !replacement) return;
    const transaction = replaceDocument(view.state, replacement.doc);
    if (transaction) view.dispatch(transaction);
  }, [replacement]);

  // The search marks its matches; asked anew, it scrolls to the selected one
  // (not when the editor opens with a search under way).
  const revealed = useRef<number | null>(null);
  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    view.dispatch(findTransaction(view.state, find.query, find.selected));
    if (revealed.current !== null && revealed.current !== find.reveal) {
      const current = view.dom.querySelector(".find-current");
      if (current) centreInView(current.getBoundingClientRect());
    }
    revealed.current = find.reveal;
  }, [find]);
  // A heading followed in the tree: at the top of what can be seen.
  useEffect(() => {
    const view = viewRef.current;
    if (!view || !heading) return;
    const element = headingElement(view, heading.index);
    if (element) revealHeading(element.getBoundingClientRect());
  }, [heading]);
  const findCount = foundMatches(editorState).length;
  useEffect(() => {
    onFindCount?.(findCount);
  }, [findCount, onFindCount]);

  // Place the toolbar after every render that can move the caret's block or
  // change the toolbar's height (folding), and again once it shows, when its
  // height can be measured.
  const place = useCallback(() => {
    const view = viewRef.current;
    const container = containerRef.current;
    const toolbar = toolbarRef.current;
    if (!view || !container || !toolbar) return;
    const block = activeBlock(view);
    setToolbarTop(
      block
        ? toolbarTopFor(
            block.getBoundingClientRect(),
            container.getBoundingClientRect(),
            toolbar.offsetHeight,
            visibleArea(),
          )
        : null,
    );
  }, []);
  const placed = toolbarTop !== null;
  useLayoutEffect(() => {
    if (focused && !narrow) place();
  }, [focused, narrow, folded, editorState, placed, place]);
  // Scrolling or resizing moves the text under a toolbar that should stay visible.
  useEffect(() => {
    if (!focused || narrow) return;
    window.addEventListener("scroll", place, { passive: true });
    window.addEventListener("resize", place);
    return () => {
      window.removeEventListener("scroll", place);
      window.removeEventListener("resize", place);
    };
  }, [focused, narrow, place]);

  // Links cannot be followed by clicking in text being edited: while the caret
  // is in one, a button under it opens it. In code, the button copies the code.
  const link = focused ? linkAtCaret(editorState) : null;
  const code = focused && link === null ? codeAtCaret(editorState) : null;
  const caretButton = link !== null || code !== null;
  // The code just copied, while the button says so.
  const [copied, setCopied] = useState<string | null>(null);
  useEffect(() => {
    if (copied === null) return;
    const timer = setTimeout(() => {
      setCopied(null);
    }, 1500);
    return () => {
      clearTimeout(timer);
    };
  }, [copied]);
  const placeCaretButton = useCallback(() => {
    const view = viewRef.current;
    const container = containerRef.current;
    const button = caretButtonRef.current;
    if (!view || !container || !button) return;
    setCaretButtonSpot(
      caretButtonSpotFor(
        view.coordsAtPos(view.state.selection.head),
        container.getBoundingClientRect(),
        button.offsetWidth,
      ),
    );
  }, []);
  const caretButtonPlaced = caretButtonSpot !== null;
  useLayoutEffect(() => {
    if (caretButton) placeCaretButton();
  }, [caretButton, editorState, copied, caretButtonPlaced, placeCaretButton]);
  useEffect(() => {
    if (!caretButton) return;
    window.addEventListener("resize", placeCaretButton);
    return () => {
      window.removeEventListener("resize", placeCaretButton);
    };
  }, [caretButton, placeCaretButton]);

  // The library's tags, offered as one is typed; Enter on the very tag typed is a new line.
  const tagCompletion = useTagCompletion(
    focused && typing ? tagAtCaret(editorState) : null,
    (tag, typed) => {
      const view = viewRef.current;
      if (!view) return;
      const { tr } = view.state;
      view.dispatch(
        tr.insertText(tag.spelling, typed.from, typed.to).setMeta(TAG_TAKEN, true).scrollIntoView(),
      );
    },
    { passExact: true },
  );
  useEffect(() => {
    tagKeys.current = tagCompletion.keyDown;
  });
  const tagListAt = useCallback((position: number) => {
    const view = viewRef.current;
    return view ? view.coordsAtPos(position) : null;
  }, []);
  useEffect(() => {
    const dom = viewRef.current?.dom;
    if (!dom) return;
    if (tagCompletion.activeId === undefined) {
      dom.removeAttribute("aria-activedescendant");
      dom.removeAttribute("aria-controls");
    } else {
      dom.setAttribute("aria-activedescendant", tagCompletion.activeId);
      dom.setAttribute("aria-controls", tagCompletion.listId);
    }
  }, [tagCompletion.activeId, tagCompletion.listId]);

  function handleFocus() {
    setFocused(true);
  }

  function handleBlur(event: FocusEvent<HTMLDivElement>) {
    // Moving between the text and its toolbar keeps the toolbar.
    if (!event.currentTarget.contains(event.relatedTarget)) setFocused(false);
  }

  function run(command: Command) {
    const view = viewRef.current;
    if (!view) return;
    command(view.state, view.dispatch);
    view.focus();
  }

  /** Undo or Redo from the island's bar: the caret stays out of the text if it was, so no keyboard comes up. */
  function step(command: Command) {
    const view = viewRef.current;
    if (view) command(view.state, view.dispatch);
  }

  function handleLink() {
    const view = viewRef.current;
    if (!view) return;
    if (isLinkActive(view.state)) run(linkCommand(null));
    else setLinking(true);
  }

  /** Edit, on small screens: on, the caret is back in the text with the keyboard; off, both go. */
  function toggleEditing() {
    const next = !editing;
    setEditing(next);
    rememberEditing(next);
    const view = viewRef.current;
    if (!view) return;
    // Now, while the tap still counts as one: a phone brings up its keyboard only then.
    editableRef.current = next;
    view.setProps({});
    if (next) view.focus();
    else view.dom.blur();
  }

  function applyTool(tool: Tool) {
    // Undo and Redo are not formatting: never the tool a folded toolbar keeps.
    if (tool.id !== "tool.undo" && tool.id !== "tool.redo") noteToolUsed(tool.id);
    if (tool.command) run(tool.command);
    else handleLink();
  }

  const toolbarVisible = focused && toolbarTop !== null;
  const linkActive = isLinkActive(editorState);
  const tools: Tool[] = [
    ...toolbarActions.map((action) => ({
      id: action.label,
      label: t(action.label),
      title: action.shortcut ? `${t(action.label)} (${action.shortcut})` : t(action.label),
      content: toolIcons[action.label] ?? action.text,
      pressed: action.isActive?.(editorState),
      disabled: !action.command(editorState),
      command: action.command,
    })),
    {
      id: "tool.link",
      label: t("tool.link"),
      title: `${t("tool.link")} (${LINK_KEYS.replace("+", "-")})`,
      content: <LinkIcon />,
      pressed: linkActive,
      disabled: editorState.selection.empty && !linkActive,
      command: null,
    },
  ];
  // Unfolded, the toolbar starts with Undo and Redo (not on small screens, where they have an island).
  const canUndo = undo(editorState);
  const canRedo = redo(editorState);
  const historyTools: Tool[] = [
    {
      id: "tool.undo",
      label: t("tool.undo"),
      title: `${t("tool.undo")} (Mod-Z)`,
      content: <UndoIcon />,
      pressed: undefined,
      disabled: !canUndo,
      command: undo,
    },
    {
      id: "tool.redo",
      label: t("tool.redo"),
      title: `${t("tool.redo")} (Mod-Shift-Z)`,
      content: <RedoIcon />,
      pressed: undefined,
      disabled: !canRedo,
      command: redo,
    },
  ];
  // Folded, the toolbar keeps one tool: in formatted text, the closest one in
  // effect there (the last one used, if it is among them); in plain text, the
  // last one used, else Bold.
  const inEffect = toolsInEffect(editorState);
  const pinnedId = inEffect.find((id) => id === lastUsed) ?? inEffect[0] ?? lastUsed;
  const pinned = tools.find((tool) => tool.id === pinnedId) ?? tools[0];
  const shown = folded ? tools.filter((tool) => tool === pinned) : [...historyTools, ...tools];
  const linkTool = tools.find((tool) => tool.id === "tool.link");
  // Taken even when there is nothing to link, so the browser does not move to its search bar.
  useEffect(() => {
    linkKeys.current = (event) => {
      if (!matchesShortcut(LINK_KEYS, event)) return false;
      if (linkTool && !linkTool.disabled) applyTool(linkTool);
      return true;
    };
  });

  return (
    <div ref={containerRef} className="text-editor" onFocus={handleFocus} onBlur={handleBlur}>
      <div ref={mountRef} />
      <CaretTagSuggestions completion={tagCompletion} at={tagListAt} />
      {deleteConfirm.dialog}
      {linking && (
        <LinkDialog
          onAdd={(href) => {
            setLinking(false);
            run(linkCommand(href));
          }}
          onCancel={() => {
            setLinking(false);
            viewRef.current?.focus();
          }}
        />
      )}
      {link && (
        <button
          ref={caretButtonRef}
          type="button"
          className="caret-button"
          aria-label={t("editor.openLink", { address: link })}
          title={t("editor.openLinkHint")}
          hidden={caretButtonSpot === null}
          style={caretButtonSpot ?? undefined}
          // Keep the caret in the text when the button is clicked.
          onMouseDown={(event) => {
            event.preventDefault();
          }}
          onClick={() => {
            openInBrowser(link).catch(reportError);
          }}
        >
          <ExternalIcon />
          <span className="caret-button-label">{shownAddress(link)}</span>
        </button>
      )}
      {code !== null && (
        <button
          ref={caretButtonRef}
          type="button"
          className="caret-button"
          aria-label={t("editor.copyCode")}
          title={t("editor.copyCodeHint")}
          hidden={caretButtonSpot === null}
          style={caretButtonSpot ?? undefined}
          // Keep the caret in the code when the button is clicked.
          onMouseDown={(event) => {
            event.preventDefault();
          }}
          onClick={() => {
            navigator.clipboard.writeText(code).then(() => {
              setCopied(code);
            }, reportError);
          }}
        >
          <CopyIcon />
          <span className="caret-button-label">
            {copied === code ? t("editor.copied") : t("editor.copy")}
          </span>
        </button>
      )}
      {narrow ? (
        <InIsland>
          <IslandTools
            tools={tools}
            pinned={pinned}
            onUse={applyTool}
            editing={editing}
            onEdit={toggleEditing}
            history={{
              canUndo,
              canRedo,
              onUndo: () => {
                step(undo);
              },
              onRedo: () => {
                step(redo);
              },
            }}
          />
        </InIsland>
      ) : (
        <div
          ref={toolbarRef}
          role="toolbar"
          aria-label={t("editor.formatting")}
          aria-orientation="vertical"
          className="text-editor-toolbar"
          data-folded={folded}
          hidden={!toolbarVisible}
          style={toolbarTop === null ? undefined : { top: toolbarTop }}
        >
          {shown.map((tool) => (
            <ToolButton
              key={tool.id}
              tool={tool}
              onUse={() => {
                applyTool(tool);
              }}
            />
          ))}
          <button
            type="button"
            className="toolbar-button toolbar-fold"
            aria-label={t("editor.allTools")}
            title={folded ? t("editor.showTools") : t("editor.foldTools")}
            aria-expanded={!folded}
            onMouseDown={(event) => {
              event.preventDefault();
            }}
            onClick={() => {
              setFolded(!folded);
              rememberFolded(!folded);
            }}
          >
            <ChevronIcon />
          </button>
        </div>
      )}
    </div>
  );
});

function ToolButton({ tool, onUse }: { tool: Tool; onUse: () => void }) {
  return (
    <button
      type="button"
      className="toolbar-button"
      aria-label={tool.label}
      title={tool.title}
      {...(tool.pressed === undefined ? {} : { "aria-pressed": tool.pressed })}
      disabled={tool.disabled}
      // Keep the editor's selection when the toolbar is clicked.
      onMouseDown={(event) => {
        event.preventDefault();
      }}
      onClick={onUse}
    >
      {tool.content}
    </button>
  );
}

/**
 * The toolbar on small screens: a little island of its own over the island's
 * Settings button, with one button showing the tool a folded toolbar would
 * show; pressing it opens every tool in a column above it, growing up out of
 * a circle, and using one, or tapping elsewhere, closes them again. At the
 * bottom, Edit (a pencil) turns typing in the text on and off; it opens
 * nothing. Right above Edit, Undo and Redo, when there is something to undo or
 * redo (`HistoryButtons`).
 */
function IslandTools({
  tools,
  pinned,
  onUse,
  editing,
  onEdit,
  history,
}: {
  tools: readonly Tool[];
  pinned: Tool | undefined;
  onUse: (tool: Tool) => void;
  editing: boolean;
  onEdit: () => void;
  history: History;
}) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  // The column grows up out of a circle and shrinks back (`hooks/use-island-stretch.ts`).
  const toolbarRef = useRef<HTMLDivElement>(null);
  const toolbarRendered = useToolbarUnfold(open, toolbarRef);
  useEffect(() => {
    if (!open) return;
    const close = (event: PointerEvent) => {
      if (!(event.target instanceof Element && ref.current?.contains(event.target))) setOpen(false);
    };
    document.addEventListener("pointerdown", close);
    return () => {
      document.removeEventListener("pointerdown", close);
    };
  }, [open]);
  return (
    <div ref={ref} className="island-editor">
      <button
        type="button"
        className="island-button island-tool"
        aria-label={t("editor.formatting")}
        title={t("editor.showTools")}
        aria-expanded={open}
        aria-controls={id}
        data-pressed={pinned?.pressed === true}
        // Keep the editor's selection when the button is tapped.
        onMouseDown={(event) => {
          event.preventDefault();
        }}
        onClick={() => {
          setOpen(!open);
        }}
      >
        {pinned?.content}
      </button>
      <HistoryButtons
        {...history}
        onUndo={() => {
          setOpen(false);
          history.onUndo();
        }}
        onRedo={() => {
          setOpen(false);
          history.onRedo();
        }}
      />
      <button
        type="button"
        className="island-button island-tool island-edit"
        aria-label={t("editor.edit")}
        title={t("editor.editHint")}
        aria-pressed={editing}
        // Keep the editor's selection when the button is tapped.
        onMouseDown={(event) => {
          event.preventDefault();
        }}
        onClick={() => {
          setOpen(false);
          onEdit();
        }}
      >
        <PencilIcon />
      </button>
      {toolbarRendered && (
        <div
          ref={toolbarRef}
          id={id}
          role="toolbar"
          aria-label={t("editor.formatting")}
          aria-orientation="vertical"
          className="island-toolbar"
          // Shrinking back, it is no longer there to use.
          inert={!open}
        >
          {tools.map((tool) => (
            <ToolButton
              key={tool.id}
              tool={tool}
              onUse={() => {
                setOpen(false);
                onUse(tool);
              }}
            />
          ))}
        </div>
      )}
    </div>
  );
}
