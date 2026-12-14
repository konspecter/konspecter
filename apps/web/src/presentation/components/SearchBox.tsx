import { useId, useImperativeHandle, useLayoutEffect, useRef, useState, type Ref } from "react";
import { useLocation, useMatch, useNavigate, useSearchParams } from "react-router";
import { joinQuery, queryParts, takeTags, type QueryParts } from "../../domain/search/query";
import { typedTag } from "../../domain/tag/tag-suggestions";
import type { Tag } from "../../domain/tag/tags";
import { formatKeys, SHORTCUTS } from "../app/shortcuts";
import { ChevronIcon, CloseIcon, HashIcon, SearchIcon } from "@konspecter/ui/icons";
import { t } from "../i18n/i18n";
import { useTagCompletion, type TagTyping } from "../hooks/use-tag-completion";
import { TagSuggestionList } from "./TagSuggestions";

type Shown = QueryParts & {
  /** The query the chips and text make up. */
  readonly query: string;
  /** Queries sent to the URL that it has not shown yet. */
  readonly sent: readonly string[];
};

/** The note a search was started over (router state), if it was. */
function startedOver(state: unknown): string | null {
  return typeof state === "object" &&
    state !== null &&
    "from" in state &&
    typeof state.from === "string"
    ? state.from
    : null;
}

function firstResult(): HTMLAnchorElement | null {
  return document.querySelector<HTMLAnchorElement>("#content .note-results a");
}

/** The search box searching the open note: its query and matches, owned by the layout. */
export type FindBox = {
  readonly query: string;
  readonly count: number;
  /** The selected match, counted from 0. */
  readonly selected: number;
  readonly onQuery: (query: string) => void;
  readonly onStep: (step: 1 | -1) => void;
};

type SearchBoxProps = {
  inputRef?: Ref<HTMLInputElement>;
  /** Searches the open note instead of the library (the note page). */
  find?: FindBox | null;
  /** The field lost the focus. */
  onLeave?: () => void;
  /** Ends the search: a close button at the end empties the query, then calls it (the island). */
  onClose?: () => void;
  /** With `onClose`, set to what the close button does (for the mobile app's back button). */
  closeRef?: Ref<() => void>;
  /** Back and forward buttons at the start, enabled where the history has somewhere to go. */
  history?: { readonly back: boolean; readonly forward: boolean } | null;
};

/**
 * The top bar's search. Focusing it shows the note list, except over an open
 * note: that stays while the field is empty, and emptying the field again
 * returns to it. Typing filters the list (the query lives in the list's URL,
 * `/?q=`). Tag filters are chips inside
 * the field, before the text: a tag becomes one when a space follows it, a
 * tag chosen elsewhere (the sidebar) arrives as one, × or Backspace at the
 * start removes one. ↓ or Tab moves into the results (↑ and ↓ move on there,
 * see `NotesPage`) and Enter opens the first one. A tag being typed offers the
 * library's tags from its "#" on; the # button at the start types one.
 *
 * With `find`, it searches the open note instead: no chips, no list; the
 * count and ↑/↓ at its end; the ↓ and ↑ keys (or Enter and Shift+Enter)
 * move between the matches. A tag begun there (a "#" and a letter typed, or
 * the # button) moves the search to the library, the words typed going with it.
 *
 * With `onClose` it ends in a close button, as the mobile island shows it.
 * With `history` it starts with back and forward buttons (the top bar on
 * wider screens: the desktop app has no browser buttons).
 */
export function SearchBox({
  inputRef,
  find = null,
  onLeave,
  onClose,
  closeRef,
  history = null,
}: SearchBoxProps) {
  const id = useId();
  const location = useLocation();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const onList = location.pathname === "/";
  const onNote = useMatch("/conspects/:id") !== null;
  const query = onList ? (searchParams.get("q") ?? "") : "";

  // The query split into chips and text. The URL is the truth: when it
  // changes from elsewhere (a tag in the sidebar, Back), it is split again.
  // The router applies navigations as transitions, so the URL can lag behind
  // what was typed: queries this box sent itself are not "from elsewhere".
  const [shown, setShown] = useState<Shown>(() => ({ query, ...queryParts(query), sent: [] }));
  const [seen, setSeen] = useState(query);
  let { tags, text } = shown;
  if (query !== seen) {
    setSeen(query);
    if (!shown.sent.includes(query)) {
      ({ tags, text } = queryParts(query));
      setShown({ query, tags, text, sent: [] });
    } else if (query === shown.query) {
      setShown({ ...shown, sent: [] });
    }
  }

  function change(nextTags: readonly Tag[], nextText: string) {
    const next = joinQuery(nextTags, nextText);
    setShown({ query: next, tags: nextTags, text: nextText, sent: [...shown.sent, next] });
    const from = onNote ? location.pathname : onList ? startedOver(location.state) : null;
    if (next === "" && onList && from !== null) {
      void navigate(from, { replace: true });
      return;
    }
    void navigate(next ? `/?q=${encodeURIComponent(next)}` : "/", {
      replace: onList,
      ...(from !== null ? { state: { from } } : {}),
    });
  }

  function withTags(added: readonly Tag[]): Tag[] {
    const known = new Set(tags.map((tag) => tag.name));
    return [...tags, ...added.filter((tag) => !known.has(tag.name))];
  }

  // The library's tags, offered as one is typed, from its bare "#" on: the
  // text typed and the caret after it, while that is what the field shows.
  const [typed, setTyped] = useState<{ value: string; caret: number } | null>(null);
  let tagTyping: TagTyping | null = null;
  if (!find && typed?.value === text) {
    const found = typedTag(text.slice(0, typed.caret), text.slice(typed.caret), { bare: true });
    if (found) tagTyping = { from: found.start, to: typed.caret, prefix: found.prefix };
  }
  // A tag taken becomes a chip, like one typed in full.
  const tagCompletion = useTagCompletion(tagTyping, (tag, at) => {
    const next = `${text.slice(0, at.from)}${tag.spelling} ${text.slice(at.to).trimStart()}`;
    const parts = takeTags(next);
    setTyped(null);
    change(withTags(parts.tags), parts.text);
  });

  // The caret to put back once the field shows the text a tag was begun in.
  const caretAfter = useRef<{ value: string; caret: number } | null>(null);
  useLayoutEffect(() => {
    const input = document.getElementById(id);
    const after = caretAfter.current;
    if (!after || !(input instanceof HTMLInputElement) || input.value !== after.value) return;
    input.setSelectionRange(after.caret, after.caret);
    caretAfter.current = null;
  });

  // A tag begun at `caret` in `value`: searched for in the library, with its
  // tags offered. From the note's search the words typed go along.
  function beginTag(value: string, caret: number) {
    const parts = takeTags(value);
    // Tags typed in full become chips: the caret keeps its place from the end.
    const rest = value.slice(caret);
    const at = parts.text.endsWith(rest) ? parts.text.length - rest.length : parts.text.length;
    caretAfter.current = { value: parts.text, caret: at };
    setTyped({ value: parts.text, caret: at });
    change(withTags(parts.tags), parts.text);
  }

  // The # button: a "#" at the caret (at the end when the field had no focus),
  // as if typed, set apart from the words around it.
  function typeHash(input: HTMLInputElement) {
    const field = find ? find.query : text;
    const focused = document.activeElement === input;
    const start = focused ? (input.selectionStart ?? field.length) : field.length;
    const end = focused ? (input.selectionEnd ?? start) : field.length;
    const before = field.slice(0, start);
    const after = field.slice(end);
    const hash = before === "" || /\s$/u.test(before) ? "#" : " #";
    const rest = after === "" || /^\s/u.test(after) ? after : ` ${after}`;
    if (!focused) input.focus();
    beginTag(before + hash + rest, before.length + hash.length);
  }

  // Ends the search: the query emptied, then the box closed.
  const close = () => {
    if (find) find.onQuery("");
    else if (tags.length > 0 || text !== "") change([], "");
    onClose?.();
  };
  useImperativeHandle(onClose ? closeRef : undefined, () => close);

  return (
    <form
      role="search"
      className="search-box"
      onSubmit={(event) => {
        event.preventDefault();
        if (!find) firstResult()?.click();
      }}
    >
      {history && <HistoryControls history={history} />}
      <SearchIcon />
      <button
        type="button"
        className="search-step search-hash"
        aria-label={t("topbar.typeTag")}
        title={t("topbar.typeTag")}
        // A focused field keeps the focus and its caret.
        onMouseDown={(event) => {
          event.preventDefault();
        }}
        onClick={(event) => {
          const input = event.currentTarget.form?.querySelector<HTMLInputElement>(".search-input");
          if (input) typeHash(input);
        }}
      >
        <HashIcon />
      </button>
      {!find && tags.length > 0 && (
        <ul className="search-chips" aria-label={t("list.tagFilters")}>
          {tags.map((tag) => (
            <li key={tag.name}>
              #{tag.name}
              <button
                type="button"
                aria-label={t("list.removeTag", { tag: tag.name })}
                onClick={() => {
                  change(
                    tags.filter((other) => other.name !== tag.name),
                    text,
                  );
                }}
              >
                ×
              </button>
            </li>
          ))}
        </ul>
      )}
      <label htmlFor={id} className="visually-hidden">
        {find ? t("topbar.find") : t("topbar.search")}
      </label>
      <input
        ref={inputRef}
        id={id}
        type="search"
        className="search-input"
        value={find ? find.query : text}
        placeholder={
          find ? t("topbar.findPlaceholder") : tags.length > 0 ? "" : t("topbar.searchPlaceholder")
        }
        autoComplete="off"
        spellCheck={false}
        aria-autocomplete={find ? undefined : "list"}
        aria-controls={tagCompletion.typing ? tagCompletion.listId : undefined}
        aria-activedescendant={tagCompletion.activeId}
        onFocus={() => {
          if (!onList && !onNote) void navigate("/");
        }}
        onChange={(event) => {
          const { value, selectionStart } = event.target;
          const caret = selectionStart ?? value.length;
          if (find) {
            // A tag begun (its first letter: "# " finds a Markdown heading):
            // the tags are the library's, so is the search.
            if (typedTag(value.slice(0, caret), value.slice(caret))) beginTag(value, caret);
            else find.onQuery(value);
            return;
          }
          setTyped({ value, caret });
          const typed = takeTags(value);
          change(withTags(typed.tags), typed.text);
        }}
        onSelect={(event) => {
          // The caret moved away from what was typed: no more suggestions.
          const { selectionStart, selectionEnd } = event.currentTarget;
          if (typed && (selectionStart !== typed.caret || selectionEnd !== typed.caret)) {
            setTyped(null);
          }
        }}
        onBlur={() => {
          setTyped(null);
          onLeave?.();
          if (find) return;
          // A tag typed at the end becomes a chip too once the field is left.
          const parts = queryParts(text);
          if (parts.tags.length > 0) change(withTags(parts.tags), parts.text);
        }}
        onKeyDown={(event) => {
          const input = event.currentTarget;
          if (tagCompletion.keyDown(event)) return;
          if (find && ["ArrowDown", "ArrowUp", "Enter"].includes(event.key)) {
            event.preventDefault();
            find.onStep(
              event.key === "ArrowUp" || (event.key === "Enter" && event.shiftKey) ? -1 : 1,
            );
          } else if (
            event.key === "ArrowDown" ||
            (event.key === "Tab" &&
              !event.shiftKey &&
              !event.altKey &&
              !event.ctrlKey &&
              !event.metaKey)
          ) {
            const result = firstResult();
            if (result) {
              event.preventDefault();
              result.focus();
            }
          } else if (event.key === "Escape") {
            input.blur();
          } else if (
            event.key === "Backspace" &&
            tags.length > 0 &&
            input.selectionStart === 0 &&
            input.selectionEnd === 0
          ) {
            event.preventDefault();
            change(tags.slice(0, -1), text);
          }
        }}
      />
      {(find ? find.query : query) === "" && (
        <kbd className="search-kbd" aria-hidden="true">
          {formatKeys((find ? SHORTCUTS.find : SHORTCUTS.search).keys)}
        </kbd>
      )}
      {find && find.query !== "" && <FindControls find={find} />}
      <TagSuggestionList completion={tagCompletion} />
      {onClose && (
        <button
          type="button"
          className="search-close"
          aria-label={t("topbar.closeSearch")}
          title={t("topbar.closeSearch")}
          onClick={close}
        >
          <CloseIcon />
        </button>
      )}
    </form>
  );
}

/** Back and forward in the app's history. */
function HistoryControls({ history }: { history: NonNullable<SearchBoxProps["history"]> }) {
  const navigate = useNavigate();
  const steps = [
    {
      step: -1,
      label: t("topbar.back"),
      keys: SHORTCUTS.back.keys,
      enabled: history.back,
      className: "search-back",
    },
    {
      step: 1,
      label: t("topbar.forward"),
      keys: SHORTCUTS.forward.keys,
      enabled: history.forward,
      className: "search-forward",
    },
  ] as const;
  return steps.map(({ step, label, keys, enabled, className }) => (
    <button
      key={step}
      type="button"
      className={`search-history ${className}`}
      aria-label={label}
      title={`${label} (${formatKeys(keys)})`}
      disabled={!enabled}
      onClick={() => {
        void navigate(step);
      }}
    >
      <ChevronIcon />
    </button>
  ));
}

/** The count of matches and the buttons that move between them. */
function FindControls({ find }: { find: FindBox }) {
  const current = find.count === 0 ? 0 : find.selected + 1;
  const steps = [
    { step: -1, label: t("topbar.findPrevious"), keys: "↑", className: "search-step-up" },
    { step: 1, label: t("topbar.findNext"), keys: "↓", className: "search-step-down" },
  ] as const;
  return (
    <>
      <span className="search-count" role="status">
        <span aria-hidden="true">{`${String(current)}/${String(find.count)}`}</span>
        <span className="visually-hidden">
          {t("topbar.findCount", { current, count: find.count })}
        </span>
      </span>
      {steps.map(({ step, label, keys, className }) => (
        <button
          key={step}
          type="button"
          className={`search-step ${className}`}
          aria-label={label}
          title={`${label} (${keys})`}
          disabled={find.count === 0}
          // The focus stays in the field, so typing and the keys go on there.
          onMouseDown={(event) => {
            event.preventDefault();
          }}
          onClick={() => {
            find.onStep(step);
          }}
        >
          <ChevronIcon />
        </button>
      ))}
    </>
  );
}
