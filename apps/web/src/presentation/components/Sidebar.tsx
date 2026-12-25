import {
  memo,
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type KeyboardEvent,
  type MouseEvent,
  type ReactNode,
  type Ref,
  type RefObject,
} from "react";
import { Link, useNavigate } from "react-router";
import { tagTree, type TagNode } from "../../domain/tag/tags";
import { navigable, navigableTree, secretIds, useSecrets } from "./secrets";
import {
  notesInFolder,
  untaggedNotes,
  type NoteCatalog,
  type NoteSummary,
} from "../../application/notes/note-catalog";
import type { NoteRepository } from "../../application/notes/note-repository";
import { NO_FOLDER, type FolderRoots, type RootFolder } from "../../application/notes/folder-roots";
import { savesSettled } from "../../application/notes/autosave";
import { recentWithPins } from "../../application/notes/note-pins";
import type { TagNames, TreeHeadings } from "../../domain/settings/settings";
import { formatKeys, SHORTCUTS } from "../app/shortcuts";
import {
  AddFolderIcon,
  ChevronIcon,
  GearIcon,
  NewNoteIcon,
  SidebarIcon,
} from "@konspecter/ui/icons";
import type { LibraryControls, LibraryFolder } from "../app/library";
import { addFolderRefusal } from "./LibraryFolders";
import { FolderActionDialog, folderMenuItems, type FolderAction } from "./FolderActions";
import type { NewNoteState } from "./new-note";
import { ConfirmDialog } from "./ConfirmDialog";
import { ContextMenu, type ContextMenuItem } from "./ContextMenu";
import { shareTitle, useSharing } from "./share-context";
import { hasShares, SidebarShares } from "./SidebarShares";
import { summaryTitle } from "./note-title";
import { FolderRoot, TagTreeView, TreeDocument } from "./TagTreeView";
import { useFold, type FoldEdge } from "../hooks/use-fold";
import { useLongPress } from "../hooks/use-long-press";
import { isNarrow, useNarrow } from "../hooks/use-narrow";
import { useSlide } from "../hooks/use-slide";
import { useErrorMessage } from "../hooks/use-error-message";
import { t } from "../i18n/i18n";
import { rich } from "../i18n/rich";

type SidebarProps = {
  store: NoteRepository;
  catalog: NoteCatalog;
  /** Desktop: the connected folders, for their roots' menus. */
  library?: LibraryControls | undefined;
  /** The synced folders: several are the tree's roots (ADR-030, ADR-031). */
  roots?: FolderRoots | undefined;
  open: boolean;
  /** The note open in the main area, if any. */
  currentNoteId: string | null;
  /** The note shared by someone else open there, if any: `<share id>/<note id>`. */
  currentSharedId?: string | null;
  /** The tag the note list is filtered by, if any. */
  activeTag: string | null;
  /** What a new note starts with (the filter's tag), if anything. */
  newNote?: NewNoteState | undefined;
  tagNames: TagNames;
  treeHeadings?: TreeHeadings;
  onToggle: () => void;
  /** Called when a link in the sidebar is followed (narrow screens close it). */
  onNavigate: () => void;
  toggleRef?: Ref<HTMLButtonElement>;
  /** Receives the footer element where the open page shows its details. */
  detailsRef?: (element: HTMLDivElement | null) => void;
};

/**
 * The rows of the panes: the folders' roots (several folders), the tag
 * folders and notes of the tree, what is shared, then the recent notes.
 */
export const SIDEBAR_ROWS = ".tree-row > .tree-label:is(a, button), .tree-document, .recent-link";

/** What ↑/↓ move between: the panes' headers and their rows. */
const MOVE_TARGETS = `.pane-toggle, ${SIDEBAR_ROWS}`;

/** Whether an element of the sidebar is in view: not inside a folded pane. */
export function inOpenPane(element: Element): boolean {
  return element.closest(".sidebar-pane-body[hidden]") === null;
}

/** The row an element belongs to (a folder's toggle belongs to its name). */
function rowOf(element: Element): HTMLElement | null {
  const row = element.closest<HTMLElement>(".tree-document, .recent-link, .tree-row, .pane-toggle");
  return row?.matches(".tree-document, .recent-link, .pane-toggle")
    ? row
    : (row?.querySelector<HTMLElement>(".tree-label:is(a, button)") ?? null);
}

/** ↑/↓: the previous or next header or visible row, all the panes as one flat list. */
function moveBetweenRows(event: KeyboardEvent<HTMLElement>): void {
  if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
  if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
  if (!(event.target instanceof Element)) return;
  const row = rowOf(event.target);
  if (row === null) return;
  const rows = [...event.currentTarget.querySelectorAll<HTMLElement>(MOVE_TARGETS)].filter(
    inOpenPane,
  );
  const next = rows[rows.indexOf(row) + (event.key === "ArrowDown" ? 1 : -1)];
  event.preventDefault();
  next?.focus();
}

/**
 * A clicked header or row takes the focus, so ↑/↓ go on from there. Chromium
 * focuses a clicked link itself; WebKit (Safari, the macOS app) does not, and
 * the keys had no row to start from. A click shows no ring: only the keys do.
 */
function focusClickedRow(event: MouseEvent<HTMLElement>): void {
  if (!(event.target instanceof Element)) return;
  rowOf(event.target)?.focus({ focusVisible: false, preventScroll: true });
}

/** A row's context menu: where it opened and the row it acts on. */
type RowMenu = {
  x: number;
  y: number;
  row: HTMLElement;
  /** The note the row is (`data-note-id`); null for a folder or a heading. */
  noteId: string | null;
  /** The connected folder the row is the root of (`data-folder-id`), if it is one. */
  folderId: string | null;
  /** The tag the row is the folder of (`data-tag`), if it is one. */
  tag: string | null;
  /** The share the row is, in the Share pane (`data-share-id`), if it is one. */
  shareId: string | null;
};

/**
 * The context menu asked for on a row (a right click, a long press, the menu
 * key): the app's own, not the browser's. Null off the rows.
 */
function rowMenuAt(target: EventTarget | null, x: number, y: number): RowMenu | null {
  if (!(target instanceof Element)) return null;
  const row = rowOf(target);
  if (row === null || row.matches(".pane-toggle")) return null;
  if (x === 0 && y === 0) {
    // From the keyboard, without a pointer: under the row.
    const box = row.getBoundingClientRect();
    x = box.left;
    y = box.bottom;
  }
  const { noteId = null, folderId = null, tag = null, shareId = null } = row.dataset;
  return { x, y, row, noteId, folderId, tag, shareId };
}

/** The row's name, as its menu is named. */
function rowName(row: HTMLElement): string {
  const label = row.matches(".tree-label") ? row : row.querySelector(".tree-label");
  return (label ?? row).textContent.trim();
}

/**
 * Deletes notes from the sidebar. The open note is left first, for the note
 * list: its editor hands its last changes over as the page goes, and the note
 * is deleted once no save of it is running, so nothing brings it back.
 */
function useNoteDeletion(store: NoteRepository, currentNoteId: string | null) {
  const navigate = useNavigate();
  const [failure, setFailure] = useState<unknown>(null);
  const leaving = useRef<string | null>(null);

  const remove = useCallback(
    (id: string) => {
      void savesSettled(store, id)
        .then(() => store.delete(id))
        .catch(setFailure);
    },
    [store],
  );

  // The open note's page is gone, and with it its editor's last save began.
  useEffect(() => {
    const id = leaving.current;
    if (id === null || id === currentNoteId) return;
    leaving.current = null;
    remove(id);
  }, [currentNoteId, remove]);

  const deleteNote = (id: string) => {
    setFailure(null);
    if (id !== currentNoteId) {
      remove(id);
      return;
    }
    leaving.current = id;
    void navigate("/", { replace: true });
  };
  return { deleteNote, failure };
}

type PaneId = "share" | "recent" | "details";

const PANES: readonly PaneId[] = ["share", "recent", "details"];

const FOLDED_KEY = "konspecter.sidebar.folded";

/**
 * The panes folded on this device. Without a saved choice all are open, but
 * small screens keep the details behind their button.
 */
function initialFolded(): ReadonlySet<PaneId> {
  try {
    const saved = localStorage.getItem(FOLDED_KEY);
    if (saved !== null) {
      const ids: unknown = JSON.parse(saved);
      if (Array.isArray(ids)) return new Set(PANES.filter((pane) => ids.includes(pane)));
    }
  } catch {
    // Unreadable or no storage: the defaults.
  }
  return new Set(isNarrow() ? ["details"] : []);
}

function rememberFolded(folded: ReadonlySet<PaneId>): void {
  try {
    localStorage.setItem(FOLDED_KEY, JSON.stringify([...folded]));
  } catch {
    // A per-device convenience; without storage every pane opens again.
  }
}

/** Tooltip text with the shortcut, e.g. "Settings (⌘,)". */
export function withShortcut(label: string, keys: string): string {
  return `${label} (${formatKeys(keys)})`;
}

/**
 * The left panel: controls, the tag tree (always open, without a header), then
 * the foldable panes: what is shared, once something is (ADR-036), the
 * recently edited notes, and the open note's details (rendered there by the
 * note page). What is folded is remembered on the device.
 */
export const Sidebar = memo(function Sidebar({
  store,
  catalog,
  library: folderLibrary,
  roots,
  open,
  currentNoteId,
  currentSharedId = null,
  activeTag,
  newNote,
  tagNames,
  treeHeadings = "hidden",
  onToggle,
  onNavigate,
  toggleRef,
  detailsRef,
}: SidebarProps) {
  const library = useSyncExternalStore(catalog.subscribe, catalog.getSnapshot);
  const secrets = useSecrets();
  const sharing = useSharing();
  const sharesShown = sharing !== null && hasShares(sharing);
  const allNotes = library.status === "ready" ? library.notes : null;
  // With the secrets hidden, their notes are found only by a search (ADR-034).
  const notes = useMemo(() => allNotes && navigable(secrets, allNotes), [allNotes, secrets]);
  const secretNotes = useMemo(() => secretIds(secrets, allNotes ?? []), [allNotes, secrets]);
  const untagged = useMemo(() => untaggedNotes(notes ?? []), [notes]);
  // Read again with every change to the notes, so the week moves on with them;
  // the pins, at its top, are the notes' own (`pin` in the frontmatter).
  const recent = useMemo(() => (notes ? recentWithPins(notes, new Date()) : null), [notes]);
  const recentCount = recent ? recent.pinned.length + recent.recent.length : 0;
  const [folded, setFolded] = useState(initialFolded);
  // On small screens the full-screen sidebar slides in from the left and out again.
  const [panel, setPanel] = useState<HTMLElement | null>(null);
  const shown = useSlide(panel, open, useNarrow());
  const toggle = (pane: PaneId) => {
    const next = new Set(folded);
    if (!next.delete(pane)) next.add(pane);
    rememberFolded(next);
    setFolded(next);
  };

  const handleClick = (event: MouseEvent<HTMLElement>) => {
    if (event.target instanceof Element && event.target.closest("a")) onNavigate();
  };

  const [menu, setMenu] = useState<RowMenu | null>(null);
  const [confirming, setConfirming] = useState<NoteSummary | null>(null);
  const { deleteNote, failure } = useNoteDeletion(store, currentNoteId);
  const failureText = useErrorMessage(failure);
  const openMenu = (event: MouseEvent<HTMLElement>) => {
    const next = rowMenuAt(event.target, event.clientX, event.clientY);
    if (next === null) return;
    event.preventDefault();
    setMenu(next);
  };
  // Touch screens: a long press on a row opens its menu, as a right click does.
  const [panes, setPanes] = useState<HTMLDivElement | null>(null);
  useLongPress(panes, (target, x, y) => {
    const next = rowMenuAt(target, x, y);
    if (next !== null) setMenu(next);
    return next !== null;
  });
  const [addError, setAddError] = useState<unknown>(null);
  const addErrorText = useErrorMessage(addError);
  const addRefusal = addFolderRefusal(addError);
  const navigate = useNavigate();
  /** Web and mobile: the synced folder whose disconnection is being confirmed. */
  const [disconnecting, setDisconnecting] = useState<string | null>(null);
  const disconnect = (folder: string) => {
    if (!roots?.disconnect) return;
    // The open note goes with its folder: back to the start.
    const leaving = currentNoteId !== null && roots.folderOf(currentNoteId) === folder;
    roots
      .disconnect(folder)
      .then(() => {
        if (leaving) void navigate("/");
      })
      .catch(setAddError);
  };
  /** A folder's menu item that asked for a dialog, and the folder. */
  const [folderAction, setFolderAction] = useState<{
    folder: LibraryFolder;
    action: FolderAction;
  } | null>(null);
  const menuItems = (target: RowMenu): ContextMenuItem[] => {
    const { folderId } = target;
    const folder =
      folderId === null
        ? undefined
        : folderLibrary?.folders.getSnapshot().find((f) => f.id === folderId);
    // Web and mobile: a synced folder's root makes new notes in it, and
    // disconnects it from every device (ADR-032).
    if (folderId !== null && !folder) {
      const items: ContextMenuItem[] = [
        {
          label: t("folder.newNote"),
          onSelect: () => {
            onNavigate();
            const state: NewNoteState =
              folderId === NO_FOLDER ? {} : { folder: folderId, folderChosen: true };
            void navigate("/conspects/new", { state });
          },
        },
      ];
      if (folderId !== NO_FOLDER && roots?.disconnect) {
        items.push({
          label: t("folder.remove"),
          danger: true,
          onSelect: () => {
            setDisconnecting(folderId);
          },
        });
      }
      return items;
    }
    if (folder && folderLibrary) {
      return folderMenuItems(folder, folderLibrary, {
        newNote: () => {
          onNavigate();
          const state: NewNoteState = { folder: folder.id, folderChosen: true };
          void navigate("/conspects/new", { state });
        },
        ask: (action) => {
          setFolderAction({ folder, action });
        },
        fail: (error) => {
          setAddError(error);
        },
      });
    }
    const received = sharing?.index.received.find((share) => share.id === target.shareId);
    const own = sharing?.index.mine.find((share) => share.id === target.shareId);
    const items: ContextMenuItem[] = [
      {
        // A person, or a tag someone shares, has no page: its name folds it (ADR-036).
        label:
          target.row.getAttribute("aria-expanded") === "true"
            ? t("tree.collapseFolder", { folder: target.row.textContent.trim() })
            : t("sidebar.open"),
        // As a click on the row: it opens, a folder unfolds, a narrow sidebar closes.
        onSelect: () => {
          target.row.click();
        },
      },
    ];
    if (sharing && received) {
      items.push({
        label: t("share.leave"),
        danger: true,
        onSelect: () => {
          sharing.leave(received, shareTitle(received) || t("note.untitled"));
        },
      });
      return items;
    }
    const note = target.noteId === null ? undefined : notes?.find((n) => n.id === target.noteId);
    const { tag } = target;
    // A secret tag has nothing to share: its notes are left out (ADR-036).
    if (sharing && tag !== null && !secrets.secrets.tags.includes(tag)) {
      items.push({
        label: t("share.menu"),
        onSelect: () => {
          sharing.share({ tag, title: `#${tag}` });
        },
      });
    }
    if (sharing && note) {
      items.push({
        label: t("share.menu"),
        onSelect: () => {
          sharing.share({ noteId: note.id, title: summaryTitle(note) });
        },
      });
    }
    if (sharing && own) {
      const title = own.tag === null && note ? summaryTitle(note) : shareTitle(own);
      items.push({
        label: t("share.unshare"),
        onSelect: () => {
          sharing.unshare(own, title || t("note.untitled"));
        },
      });
    }
    if (note) {
      items.push({
        label: t("sidebar.delete"),
        danger: true,
        onSelect: () => {
          setConfirming(note);
        },
      });
    }
    return items;
  };

  return (
    <aside
      ref={setPanel}
      id="sidebar"
      className="sidebar"
      aria-label={t("sidebar.label")}
      hidden={!shown}
      // Sliding out, it is no longer there to tap or to focus.
      inert={!open}
      onClick={handleClick}
    >
      <div className="sidebar-bar" data-tauri-drag-region="">
        <button
          ref={toggleRef}
          type="button"
          className="icon-button"
          aria-label={t("sidebar.hide")}
          aria-expanded="true"
          aria-controls="sidebar"
          title={withShortcut(t("sidebar.hide"), SHORTCUTS.toggleSidebar.keys)}
          onClick={onToggle}
        >
          <SidebarIcon />
        </button>
        <span className="sidebar-bar-space" data-tauri-drag-region="" />
        <Link
          to="/settings"
          className="icon-button"
          aria-label={t("sidebar.settings")}
          title={withShortcut(t("sidebar.settings"), SHORTCUTS.settings.keys)}
        >
          <GearIcon />
        </Link>
        {folderLibrary && (
          <button
            type="button"
            className="icon-button"
            aria-label={t("sidebar.addFolder")}
            title={t("sidebar.addFolder")}
            onClick={() => {
              setAddError(null);
              folderLibrary.add().catch(setAddError);
            }}
          >
            <AddFolderIcon />
          </button>
        )}
        <Link
          to="/conspects/new"
          state={newNote}
          className="icon-button"
          aria-label={t("sidebar.newNote")}
          title={withShortcut(t("sidebar.newNote"), SHORTCUTS.newNote.keys)}
        >
          <NewNoteIcon />
        </Link>
      </div>
      {failureText !== null && (
        <p role="alert" className="inline-error sidebar-error">
          {t("details.deleteFailed", { error: failureText })}
        </p>
      )}
      {addError !== null && (
        <p role="alert" className="inline-error sidebar-error">
          {addRefusal ?? addErrorText}
        </p>
      )}
      <div
        ref={setPanes}
        className="sidebar-panes"
        data-recent={folded.has("recent") ? "folded" : "open"}
        data-share={sharesShown && !folded.has("share") ? "open" : "folded"}
        onKeyDown={moveBetweenRows}
        onClick={focusClickedRow}
        onContextMenu={openMenu}
      >
        <SidebarTags
          store={store}
          roots={roots}
          library={library}
          untagged={untagged}
          secretNotes={secretNotes}
          activeTag={activeTag}
          currentNoteId={currentNoteId}
          tagNames={tagNames}
          headings={treeHeadings === "shown"}
        />
        {sharesShown && (
          <SidebarPane
            title={t("sidebar.share")}
            className="share-pane"
            landmark
            open={!folded.has("share")}
            onToggle={() => {
              toggle("share");
            }}
          >
            <SidebarShares
              sharing={sharing}
              store={store}
              library={library}
              allNotes={allNotes ?? []}
              notes={notes ?? []}
              secretNotes={secretNotes}
              currentNoteId={currentNoteId}
              currentSharedId={currentSharedId}
              tagNames={tagNames}
            />
          </SidebarPane>
        )}
        <SidebarPane
          title={t("sidebar.recent")}
          className="recent-pane"
          landmark
          open={!folded.has("recent")}
          onToggle={() => {
            toggle("recent");
          }}
        >
          {notes && notes.length === 0 && <p className="sidebar-hint">{t("sidebar.noNotes")}</p>}
          {notes && notes.length > 0 && recentCount === 0 && (
            <p className="sidebar-hint">{t("sidebar.noRecent")}</p>
          )}
          {recent && recentCount > 0 && (
            <ul className="tree">
              {recent.pinned.map(({ key, note }) => (
                <TreeDocument
                  key={note.id}
                  note={note}
                  depth={0}
                  current={note.id === currentNoteId}
                  className="recent-link"
                  pin={key}
                />
              ))}
              {recent.recent.map((note) => (
                <TreeDocument
                  key={note.id}
                  note={note}
                  depth={0}
                  current={note.id === currentNoteId}
                  className="recent-link"
                />
              ))}
            </ul>
          )}
        </SidebarPane>
        <SidebarPane
          title={t("details.title")}
          className="details-pane"
          edge="bottom"
          bodyRef={detailsRef}
          open={!folded.has("details")}
          onToggle={() => {
            toggle("details");
          }}
        />
      </div>
      {menu && (
        <ContextMenu
          x={menu.x}
          y={menu.y}
          label={rowName(menu.row)}
          items={menuItems(menu)}
          onClose={() => {
            setMenu(null);
          }}
        />
      )}
      {folderAction && folderLibrary && (
        <FolderActionDialog
          library={folderLibrary}
          folder={folderAction.folder}
          action={folderAction.action}
          onDone={() => {
            setFolderAction(null);
          }}
          onError={setAddError}
        />
      )}
      {disconnecting !== null && (
        <ConfirmDialog
          title={t("folder.disconnectTitle", { folder: disconnecting })}
          message={t("folder.disconnectMessage")}
          confirmLabel={t("folder.disconnect")}
          danger
          onConfirm={() => {
            setDisconnecting(null);
            disconnect(disconnecting);
          }}
          onCancel={() => {
            setDisconnecting(null);
          }}
        />
      )}
      {confirming && (
        <ConfirmDialog
          title={t("details.deleteTitle")}
          message={t(store.reveal ? "details.confirmDeleteFile" : "details.confirmDelete", {
            title: summaryTitle(confirming),
          })}
          confirmLabel={t("sidebar.delete")}
          danger
          onConfirm={() => {
            setConfirming(null);
            deleteNote(confirming.id);
          }}
          onCancel={() => {
            setConfirming(null);
          }}
        />
      )}
    </aside>
  );
});

type SidebarPaneProps = {
  title: string;
  open: boolean;
  onToggle: () => void;
  /** A navigation landmark named by the title (the tags, the recent notes). */
  landmark?: boolean;
  className: string;
  /** The edge its body keeps to as it folds and opens: the bottom for the pane at the foot. */
  edge?: FoldEdge;
  /** Receives the body element (pages render the details into it). */
  bodyRef?: ((element: HTMLDivElement | null) => void) | undefined;
  children?: ReactNode;
};

/**
 * A foldable block of the sidebar, as in VS Code's side bar: a header that
 * folds or opens it, and a body that scrolls on its own. Any number are open.
 * Folding and opening are animated (`useFold`).
 */
function SidebarPane({
  title,
  open,
  onToggle,
  landmark = false,
  className,
  edge = "top",
  bodyRef,
  children,
}: SidebarPaneProps) {
  const headingId = useId();
  const bodyId = useId();
  const [body, setBodyElement] = useState<HTMLDivElement | null>(null);
  const shown = useFold(body, open, edge);
  const setBody = useCallback(
    (element: HTMLDivElement | null) => {
      setBodyElement(element);
      bodyRef?.(element);
    },
    [bodyRef],
  );
  const Pane = landmark ? "nav" : "div";
  return (
    <Pane
      className={`sidebar-pane ${className}`}
      {...(landmark ? { "aria-labelledby": headingId } : {})}
    >
      <h2 id={headingId} className="sidebar-heading">
        <button
          type="button"
          className="pane-toggle"
          aria-expanded={open}
          aria-controls={bodyId}
          onClick={onToggle}
        >
          <ChevronIcon />
          {title}
        </button>
      </h2>
      <div ref={setBody} id={bodyId} className="sidebar-pane-body" hidden={!shown}>
        {children}
      </div>
    </Pane>
  );
}

type SidebarTagsProps = {
  store: NoteRepository;
  /** The synced folders; with several, each is a root. */
  roots?: FolderRoots | undefined;
  /** Changes whenever a note changes: the tags are read again then. */
  library: unknown;
  /** The notes without a tag, by title: at the tree's root. */
  untagged: readonly NoteSummary[];
  /** The secret notes' ids: left out of the tree when the secrets are hidden. */
  secretNotes: ReadonlySet<string>;
  activeTag: string | null;
  currentNoteId: string | null;
  tagNames: TagNames;
  /** The notes list their headings. */
  headings: boolean;
};

const ROOTS_KEY = "konspecter.sidebar.roots";

/** The folders' roots folded on this device. */
function foldedRoots(): ReadonlySet<string> {
  try {
    const ids: unknown = JSON.parse(localStorage.getItem(ROOTS_KEY) ?? "[]");
    return new Set(Array.isArray(ids) ? ids.filter((id) => typeof id === "string") : []);
  } catch {
    return new Set();
  }
}

function rememberFoldedRoots(folded: ReadonlySet<string>): void {
  try {
    localStorage.setItem(ROOTS_KEY, JSON.stringify([...folded]));
  } catch {
    // A per-device convenience; without storage every root opens again.
  }
}

/**
 * The tag tree: not a pane, so neither folded nor titled; it scrolls on its
 * own. With several folders, each is a root holding its own tree (ADR-030).
 */
const NO_ROOTS: readonly RootFolder[] = [];
const noRoots = { subscribe: () => () => undefined, getSnapshot: () => NO_ROOTS };

function SidebarTags(props: SidebarTagsProps) {
  const { roots } = props;
  const folders = useSyncExternalStore(
    (roots ?? noRoots).subscribe,
    (roots ?? noRoots).getSnapshot,
  );
  const [folded, setFolded] = useState(foldedRoots);
  if (!roots || folders.length < 2) return <SingleTree {...props} />;
  const toggle = (id: string, expanded: boolean) => {
    const next = new Set(folded);
    if (expanded) next.delete(id);
    else next.add(id);
    rememberFoldedRoots(next);
    setFolded(next);
  };
  return (
    <nav className="sidebar-pane tags-pane" aria-label={t("sidebar.tags")}>
      <div className="sidebar-pane-body">
        <ul className="tree">
          {folders.map((folder) => (
            <FolderRoot
              key={folder.id}
              id={folder.id}
              label={folder.name ?? t("tree.noFolder")}
              available={folder.available}
              expanded={!folded.has(folder.id)}
              onExpandedChange={(expanded) => {
                toggle(folder.id, expanded);
              }}
            >
              {(parent) => <FolderTree {...props} roots={roots} folder={folder} parent={parent} />}
            </FolderRoot>
          ))}
        </ul>
      </div>
    </nav>
  );
}

/** One folder's tags and notes, under its root. */
function FolderTree({
  store,
  roots,
  folder,
  parent,
  library,
  untagged,
  secretNotes,
  activeTag,
  currentNoteId,
  tagNames,
  headings,
}: SidebarTagsProps & {
  roots: FolderRoots;
  folder: RootFolder;
  parent: RefObject<HTMLElement | null>;
}) {
  const [tree, setTree] = useState<readonly TagNode[] | null>(null);
  const loadNotes = useCallback(
    (noteIds: readonly string[]) => notesInFolder(store, noteIds, { headings }),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- library marks the change
    [store, library, headings],
  );
  const notes = useMemo(
    () => untagged.filter((note) => (roots.folderOf(note.id) ?? NO_FOLDER) === folder.id),
    [untagged, roots, folder.id],
  );
  const secrets = useSecrets();
  useEffect(() => {
    let current = true;
    roots
      .tags(folder.id)
      .then((counts) => tagTree(counts, { capitalize: tagNames === "capitalized" }))
      .then((next) => navigableTree(secrets, next, secretNotes))
      .then(
        (next) => {
          if (current) setTree(next);
        },
        () => undefined, // The tree is a convenience; the note list shows errors.
      );
    return () => {
      current = false;
    };
  }, [roots, folder.id, library, tagNames, secrets, secretNotes]);

  if (tree === null) return null;
  return (
    <TagTreeView
      nodes={tree}
      notes={notes}
      activeTag={activeTag}
      currentNoteId={currentNoteId}
      headings={headings}
      loadNotes={loadNotes}
      depth={1}
      parent={parent}
    />
  );
}

/** One folder, or the app library: the tags at the root. */
function SingleTree({
  store,
  library,
  untagged,
  secretNotes,
  activeTag,
  currentNoteId,
  tagNames,
  headings,
}: SidebarTagsProps) {
  const [tree, setTree] = useState<readonly TagNode[] | null>(null);
  // A new loader for every change, so open folders read their notes again.
  const loadNotes = useCallback(
    (noteIds: readonly string[]) => notesInFolder(store, noteIds, { headings }),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- library marks the change
    [store, library, headings],
  );
  // Read again whenever a note changes; the old tree stays until then.
  const secrets = useSecrets();
  useEffect(() => {
    let current = true;
    store
      .tags()
      .then((counts) => tagTree(counts, { capitalize: tagNames === "capitalized" }))
      .then((next) => navigableTree(secrets, next, secretNotes))
      .then(
        (next) => {
          if (current) setTree(next);
        },
        () => undefined, // The tree is a convenience; the note list shows errors.
      );
    return () => {
      current = false;
    };
  }, [store, library, tagNames, secrets, secretNotes]);

  if (tree === null) return null;
  return (
    <nav className="sidebar-pane tags-pane" aria-label={t("sidebar.tags")}>
      <div className="sidebar-pane-body">
        {/* The hint is for an empty library only: tagged or not, any note is listed instead. */}
        {tree.length === 0 && untagged.length === 0 ? (
          <p className="sidebar-hint">
            {rich("sidebar.tagsHint", {
              tag: <code>#tag</code>,
              nested: <code>#parent#child</code>,
            })}
          </p>
        ) : (
          <TagTreeView
            nodes={tree}
            notes={untagged}
            activeTag={activeTag}
            currentNoteId={currentNoteId}
            headings={headings}
            loadNotes={loadNotes}
          />
        )}
      </div>
    </nav>
  );
}
