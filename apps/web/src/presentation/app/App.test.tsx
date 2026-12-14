import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { openDB } from "idb";
import { MemoryRouter } from "react-router";
import { frontmatterTags, parseDocument } from "../../domain/document/document";
import { parseQuery } from "../../domain/search/query";
import { DEFAULT_SETTINGS, type Settings } from "../../domain/settings/settings";
import { DEFAULT_IGNORE } from "../../domain/note/ignore";
import { hashPin, pinMatches, type Secrets } from "../../domain/secret/secrets";
import { createNote, type Note } from "../../domain/note/note";
import { openNoteStore, type NoteStore } from "../../infrastructure/storage/note-store";
import { NoteRoots } from "../../infrastructure/storage/note-roots";
import { setSourceValue, sourceValue, sourceView } from "../editors/test-helpers";
import { FakeFolder } from "../../infrastructure/folder/fake-folder";
import { FolderLibrary } from "../../infrastructure/folder/folder-library";
import { FolderStore } from "../../infrastructure/folder/folder-store";
import { FolderError } from "../../infrastructure/desktop/desktop";
import { FakeServer, TEST_PASSPHRASE } from "../../infrastructure/sync/fake-server";
import { SyncEngine } from "../../infrastructure/sync/sync-engine";
import type { NoteRepository } from "../../application/notes/note-repository";
import { applyLanguage } from "../i18n/setup";
import { LONG_PRESS_MS } from "../hooks/use-long-press";
import { App } from "./App";
import type { CheckForRelease } from "./updates";
import type { LibraryControls } from "./library";
import type { FolderRoots } from "../../application/notes/folder-roots";

let databaseCount = 0;
async function newStore() {
  databaseCount += 1;
  return openNoteStore(`app-test-${String(databaseCount)}`);
}

function renderApp(store: NoteRepository, path = "/", settings?: Settings) {
  render(
    <MemoryRouter initialEntries={[path]}>
      <App store={store} {...(settings ? { initialSettings: settings } : {})} />
    </MemoryRouter>,
  );
}

beforeEach(() => {
  localStorage.clear();
});

type TestFolder = {
  readonly id: string;
  readonly path: string;
  readonly alias?: string;
  readonly files?: FakeFolder;
  readonly available?: boolean;
};

/**
 * The desktop's library as main.tsx builds it, on folders in memory; the
 * native parts (the picker, the file manager, the saved list) are fakes.
 */
async function desktopLibrary(folders: readonly TestFolder[]) {
  const db = await newStore();
  const library = new FolderLibrary(
    folders.map((f) => ({
      folder: {
        id: f.id,
        path: f.path,
        alias: f.alias ?? null,
        addedMs: Date.UTC(2026, 10, 11, 12),
        available: f.available ?? true,
      },
      store:
        (f.available ?? true)
          ? new FolderStore(f.files ?? new FakeFolder(), db, {
              graceMs: 5,
              readingPrefix: `file:${f.id}/`,
            })
          : null,
    })),
    { setAlias: () => Promise.resolve(), remove: () => Promise.resolve() },
  );
  const add = vi.fn(() => Promise.resolve());
  const remove = vi.fn<(folder: string) => Promise<void>>(() => Promise.resolve());
  const reveal = vi.fn<(folder: string) => Promise<void>>(() => Promise.resolve());
  const controls: LibraryControls = {
    folders: {
      subscribe: (listener) => library.subscribeFolders(listener),
      getSnapshot: () => library.folders(),
    },
    folderOf: (noteId) => library.folderOf(noteId),
    tags: (folder) => library.folderTags(folder),
    add,
    remove,
    setAlias: (folder, alias) => library.setAlias(folder, alias),
    reveal,
    reformat: (folder) => ({
      misplaced: () => library.misplaced(folder),
      apply: () => library.reformat(folder),
    }),
    ignore: (folder) => ({
      read: () => library.ignoreText(folder),
      save: (text) => library.setIgnore(folder, text),
    }),
  };
  const roots: FolderRoots = {
    subscribe: (listener) => library.subscribeFolders(listener),
    getSnapshot: () => library.roots(),
    folderOf: (noteId) => library.folderOf(noteId),
    tags: (folder) => library.folderTags(folder),
  };
  const show = (path = "/", settings?: Settings) =>
    render(
      <MemoryRouter initialEntries={[path]}>
        <App
          store={library}
          library={controls}
          roots={roots}
          {...(settings ? { initialSettings: settings } : {})}
        />
      </MemoryRouter>,
    );
  return { library, controls, add, remove, reveal, show };
}

/** The rich-text editor (the default mode). It is loaded lazily. */
const textEditor = () => screen.findByRole("textbox", { name: "Conspect text" });

/** Switches to Markdown mode (the top bar's toggle) and returns the source text box. */
async function markdownEditor() {
  await userEvent.click(topBarButton("Markdown"));
  return screen.findByRole("textbox", { name: "Markdown" });
}

const sidebar = () => screen.getByRole("complementary", { name: "Sidebar" });
const topBar = () => screen.getByRole("banner");
const topBarButton = (name: string) => within(topBar()).getByRole("button", { name });
const searchBox = () => screen.getByRole("searchbox", { name: "Search conspects" });
/** The same box on the note page, where it searches the note. */
const findBox = () => screen.getByRole("searchbox", { name: "Search in this conspect" });
const noteList = () => screen.findByRole("list", { name: "Conspects" });
const recentNav = () => within(sidebar()).getByRole("navigation", { name: "Recent" });
const recentTitles = () =>
  within(recentNav())
    .queryAllByRole("link")
    .map((link) => link.textContent);
const antenna = () => screen.getByRole("img", { name: /stored on this device|Saving/ });

/** Titles in the main list, in order. */
async function listTitles() {
  const list = await noteList();
  return [...list.querySelectorAll(".note-result-title")].map((title) => title.textContent);
}

/** Puts the caret after the last character (user-event cannot press End in contenteditable). */
function caretAtEnd(box: HTMLElement) {
  const walker = document.createTreeWalker(box, NodeFilter.SHOW_TEXT);
  let last: Text | null = null;
  while (walker.nextNode()) last = walker.currentNode as Text;
  if (last) document.getSelection()?.collapse(last, last.length);
  document.dispatchEvent(new Event("selectionchange"));
}

async function stored(store: NoteRepository, id: string, check: (markdown: string) => boolean) {
  await waitFor(
    async () => {
      expect(check((await store.get(id))?.markdown ?? "")).toBe(true);
    },
    { timeout: 3000 },
  );
}

const javaNote = createNote(
  "# Java Collections\n\nArrayList — dynamic array.",
  new Date("2020-09-28T10:15:00.000Z"),
  "java",
);
/** A moment `days` ago: notes edited then are still in Recent (the last week). */
const daysAgo = (days: number) => new Date(Date.now() - days * 24 * 60 * 60 * 1000);
/** javaNote, edited yesterday: in Recent. */
const recentJavaNote = createNote(
  "# Java Collections\n\nArrayList — dynamic array.",
  daysAgo(1),
  "java",
);
const emptyNote = createNote("", new Date("2020-09-27T08:00:00.000Z"), "empty");
const brokenNote: Note = { id: "broken", markdown: "---\ntitle: [\n---\n\nStill here." };

describe("layout", () => {
  it("is two panels, without an app header, menu or loading text", async () => {
    const store = await newStore();
    await store.put(javaNote);
    renderApp(store);

    expect(sidebar()).toBeInTheDocument();
    expect(within(topBar()).getByRole("search")).toBeInTheDocument();
    expect(topBarButton("Dark theme")).toBeInTheDocument();
    expect(topBarButton("Markdown")).toHaveAttribute("aria-pressed", "false");
    expect(antenna()).toHaveAccessibleName("Everything is stored on this device");
    expect(screen.queryByRole("navigation", { name: "Main" })).not.toBeInTheDocument();
    expect(screen.queryByText("Konspecter")).not.toBeInTheDocument();
    expect(screen.queryByText(/Loading/)).not.toBeInTheDocument();
    expect(await listTitles()).toEqual(["Java Collections"]);
  });

  it("goes back and forward from the search box", async () => {
    const store = await newStore();
    await store.put(javaNote);
    renderApp(store);
    const search = () => within(topBar()).getByRole("search");
    const back = () => within(search()).getByRole("button", { name: "Back" });
    const forward = () => within(search()).getByRole("button", { name: "Forward" });
    expect(back()).toBeDisabled();
    expect(forward()).toBeDisabled();

    await userEvent.click(within(await noteList()).getByRole("link", { name: /Java Collections/ }));
    await textEditor();
    expect(back()).toBeEnabled();
    expect(forward()).toBeDisabled();

    await userEvent.click(back());
    expect(await listTitles()).toEqual(["Java Collections"]);
    expect(back()).toBeDisabled();
    expect(forward()).toBeEnabled();

    await userEvent.click(forward());
    await textEditor();
    expect(forward()).toBeDisabled();
  });

  it("goes back and forward with Mod+← and Mod+→, but not while typing", async () => {
    const store = await newStore();
    await store.put(javaNote);
    renderApp(store);
    await userEvent.click(within(await noteList()).getByRole("link", { name: /Java Collections/ }));
    const editor = await textEditor();

    // In the text, the keys are the editor's (to the line's start).
    await userEvent.click(editor);
    await userEvent.keyboard("{Control>}{ArrowLeft}{/Control}");
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(screen.getByRole("textbox", { name: "Conspect text" })).toBeInTheDocument();

    act(() => {
      (document.activeElement as HTMLElement | null)?.blur();
    });
    await userEvent.keyboard("{Control>}{ArrowLeft}{/Control}");
    expect(await listTitles()).toEqual(["Java Collections"]);
    // Nowhere further back within the app: the list stays.
    await userEvent.keyboard("{Control>}{ArrowLeft}{/Control}");
    expect(await listTitles()).toEqual(["Java Collections"]);

    await userEvent.keyboard("{Control>}{ArrowRight}{/Control}");
    await textEditor();
    expect(within(topBar()).getByRole("button", { name: "Back" })).toHaveAttribute(
      "title",
      "Back (Ctrl+←)",
    );
  });

  it("goes round the recent notes with Mod+Alt+← and Mod+Alt+→, also while typing", async () => {
    const store = await newStore();
    await store.put(createNote("# Oldest\n\nOne.", daysAgo(3), "oldest"));
    await store.put(createNote("# Middle\n\nTwo.", daysAgo(2), "middle"));
    await store.put(createNote("# Newest\n\nThree.", daysAgo(1), "newest"));
    renderApp(store);
    await noteList();
    const open = async () => {
      await textEditor();
      return within(recentNav()).getByRole("link", { current: "page" }).textContent;
    };
    const press = (arrow: "ArrowLeft" | "ArrowRight") =>
      userEvent.keyboard(`{Control>}{Alt>}{${arrow}}{/Alt}{/Control}`);

    // From the list: → opens the newest, ← the oldest.
    await press("ArrowRight");
    expect(await open()).toBe("Newest");
    await userEvent.click(await textEditor());
    await press("ArrowRight");
    await waitFor(async () => {
      expect(await open()).toBe("Middle");
    });
    await press("ArrowRight");
    await waitFor(async () => {
      expect(await open()).toBe("Oldest");
    });
    // Round from the last to the first, and back.
    await press("ArrowRight");
    await waitFor(async () => {
      expect(await open()).toBe("Newest");
    });
    await press("ArrowLeft");
    await waitFor(async () => {
      expect(await open()).toBe("Oldest");
    });
  });

  it("toggles to the note opened before with Ctrl+Tab, and goes round while Ctrl is held", async () => {
    const store = await newStore();
    await store.put(createNote("# Oldest\n\nOne.", daysAgo(3), "oldest"));
    await store.put(createNote("# Middle\n\nTwo.", daysAgo(2), "middle"));
    await store.put(createNote("# Newest\n\nThree.", daysAgo(1), "newest"));
    renderApp(store, "/conspects/oldest");
    await textEditor();
    await userEvent.click(within(recentNav()).getByRole("link", { name: "Middle" }));
    const open = () =>
      waitFor(() => within(recentNav()).getByRole("link", { current: "page" }).textContent);
    const opens = async (title: string) => {
      await waitFor(async () => {
        expect(await open()).toBe(title);
      });
    };
    expect(await open()).toBe("Middle");

    // Pressed and let go, from the text too: a toggle between the last two.
    await userEvent.click(await textEditor());
    await userEvent.keyboard("{Control>}{Tab}{/Control}");
    await opens("Oldest");
    await userEvent.keyboard("{Control>}{Tab}{/Control}");
    await opens("Middle");

    // Held: the one before, then on into Recent, round in a loop.
    const user = userEvent.setup();
    await user.keyboard("{Control>}{Tab}");
    await opens("Oldest");
    await user.keyboard("{Tab}");
    await opens("Newest");
    await user.keyboard("{Tab}");
    await opens("Middle");
    await user.keyboard("{Tab}{Tab}");
    await opens("Newest");
    // Shift steps back in the loop.
    await user.keyboard("{Shift>}{Tab}{/Shift}");
    await opens("Oldest");
    await user.keyboard("{Tab}{/Control}");
    // Settled on Newest: the one it came from is the one before.
    await userEvent.keyboard("{Control>}{Tab}{/Control}");
    await opens("Middle");
  });

  it("pins the open note to the top of Recent with Mod+Alt+1…0, in its frontmatter, and unpins it", async () => {
    const store = await newStore();
    await store.put(createNote("# Old\n\nA month ago.", daysAgo(30), "old"));
    await store.put(createNote("# Middle\n\nTwo.", daysAgo(2), "middle"));
    await store.put(createNote("# Newest\n\nThree.", daysAgo(1), "newest"));
    renderApp(store, "/conspects/old");
    await userEvent.click(await textEditor());
    await waitFor(() => {
      expect(recentTitles()).toEqual(["Newest", "Middle"]);
    });
    const pinOf = async (id: string) =>
      parseDocument((await store.get(id))?.markdown ?? "").metadata.pin;

    // Also while typing; the key is shown before the icon, with the regular document icon.
    await userEvent.keyboard("{Control>}{Alt>}3{/Alt}{/Control}");
    await waitFor(() => {
      expect(recentTitles()).toEqual(["3Old", "Newest", "Middle"]);
    });
    expect(await pinOf("old")).toBe("3");
    const pinned = within(recentNav()).getByRole("link", { name: "Old" });
    expect(pinned).toHaveAttribute("aria-keyshortcuts", "Control+3");
    expect(pinned).toHaveAttribute("aria-current", "page");
    expect(pinned.firstElementChild).toHaveClass("tree-pin");
    expect(pinned.querySelector(".icon-document")).not.toBeNull();

    // Pinned notes come before the week's, by key; a pinned note leaves the week.
    await userEvent.click(within(recentNav()).getByRole("link", { name: "Middle" }));
    await textEditor();
    await userEvent.keyboard("{Control>}{Alt>}1{/Alt}{/Control}");
    await waitFor(() => {
      expect(recentTitles()).toEqual(["1Middle", "3Old", "Newest"]);
    });

    // A taken key moves to this note: the other lets it go. That is an edit
    // of it (synced like any other), so it is among the week's notes now.
    await userEvent.keyboard("{Control>}{Alt>}3{/Alt}{/Control}");
    await waitFor(() => {
      expect(recentTitles()).toEqual(["3Middle", "Old", "Newest"]);
    });
    expect(await pinOf("old")).toBeNull();

    // The same key again unpins.
    await userEvent.keyboard("{Control>}{Alt>}3{/Alt}{/Control}");
    await waitFor(() => {
      expect(recentTitles()).toEqual(["Middle", "Old", "Newest"]);
    });
    expect(await pinOf("middle")).toBeNull();
  });

  it("unpins with the same key pressed again before the pin is stored", async () => {
    const store = await newStore();
    await store.put(createNote("# Old\n\nA month ago.", daysAgo(30), "old"));
    renderApp(store, "/conspects/old");
    await userEvent.click(await textEditor());
    // A slow save (a big library, a file on a slow disk): the note list learns of the pin late.
    let release = () => {};
    const stored = new Promise<void>((resolve) => {
      release = resolve;
    });
    const put = store.put.bind(store);
    const slowPut = vi.spyOn(store, "put").mockImplementation(async (note) => {
      await stored;
      return put(note);
    });

    await userEvent.keyboard("{Control>}{Alt>}3{/Alt}{/Control}");
    await userEvent.keyboard("{Control>}{Alt>}3{/Alt}{/Control}");
    release();

    // Both saves are written: the pin, then its removal.
    await waitFor(() => {
      expect(slowPut).toHaveBeenCalledTimes(2);
    });
    await waitFor(async () => {
      expect(parseDocument((await store.get("old"))?.markdown ?? "").metadata.pin).toBeNull();
      expect(recentTitles()).toEqual(["Old"]);
    });
  });

  it("moves pins kept on the device into the notes", async () => {
    localStorage.setItem("konspecter.pins", JSON.stringify({ 2: "old" }));
    const store = await newStore();
    await store.put(createNote("# Old\n\nA month ago.", daysAgo(30), "old"));
    renderApp(store, "/settings");
    await waitFor(() => {
      expect(recentTitles()).toEqual(["2Old"]);
    });
    expect(parseDocument((await store.get("old"))?.markdown ?? "").metadata.pin).toBe("2");
    expect(localStorage.getItem("konspecter.pins")).toBeNull();
  });

  it("opens the note pinned to a digit with Mod+1…0 from anywhere, also while typing", async () => {
    const store = await newStore();
    await store.put(createNote("---\npin: 2\n---\n\n# Old\n\nA month ago.", daysAgo(30), "old"));
    await store.put(createNote("# Newest\n\nThree.", daysAgo(1), "newest"));
    renderApp(store, "/settings");
    await waitFor(() => {
      expect(recentTitles()).toEqual(["2Old", "Newest"]);
    });
    const open = () => within(recentNav()).queryByRole("link", { current: "page" })?.textContent;

    await userEvent.keyboard("{Control>}2{/Control}");
    await textEditor();
    await waitFor(() => {
      expect(open()).toBe("2Old");
    });

    // From the editor too; the digit alone is typed.
    await userEvent.click(within(recentNav()).getByRole("link", { name: "Newest" }));
    await waitFor(() => {
      expect(open()).toBe("Newest");
    });
    await userEvent.click(await textEditor());
    await userEvent.keyboard("2");
    expect(open()).toBe("Newest");
    expect(await textEditor()).toHaveTextContent("2");
    await userEvent.keyboard("{Control>}2{/Control}");
    await waitFor(() => {
      expect(open()).toBe("2Old");
    });

    // A key that holds no note is left to the browser.
    const unpinned = new KeyboardEvent("keydown", {
      key: "5",
      code: "Digit5",
      ctrlKey: true,
      bubbles: true,
      cancelable: true,
    });
    document.body.dispatchEvent(unpinned);
    expect(unpinned.defaultPrevented).toBe(false);
    expect(open()).toBe("2Old");
  });

  it("goes back with a swipe to the right and forward with one to the left, past Settings", async () => {
    const store = await newStore();
    await store.put(createNote("# Bee\n\nB.", daysAgo(1), "bee"));
    await store.put(createNote("# Sea\n\nC.", daysAgo(2), "sea"));
    renderApp(store);
    await noteList();
    const swipe = (fromX: number, toX: number) => {
      fireEvent.touchStart(document.body, { touches: [{ clientX: fromX, clientY: 300 }] });
      fireEvent.touchEnd(document.body, {
        touches: [],
        changedTouches: [{ clientX: toX, clientY: 310 }],
      });
    };
    const openInRecent = async (name: string) => {
      await userEvent.click(within(recentNav()).getByRole("link", { name }));
      await waitFor(() => {
        expect(within(recentNav()).getByRole("link", { current: "page" })).toHaveTextContent(name);
      });
    };
    const settingsHeading = () => screen.queryByRole("heading", { level: 1, name: "Settings" });

    // A (the list) ← B ← Settings ← C.
    await openInRecent("Bee");
    await userEvent.click(within(sidebar()).getByRole("link", { name: "Settings" }));
    await screen.findByRole("heading", { level: 1, name: "Settings" });
    await openInRecent("Sea");

    // Back from C to B (past Settings), then A; nothing further back.
    swipe(100, 300);
    expect(await textEditor()).toHaveTextContent("B.");
    expect(settingsHeading()).not.toBeInTheDocument();
    swipe(100, 300);
    expect(await listTitles()).toEqual(["Bee", "Sea"]);
    swipe(100, 300);
    expect(await listTitles()).toEqual(["Bee", "Sea"]);

    // Forward from A to B, then C (past Settings).
    swipe(300, 100);
    expect(await textEditor()).toHaveTextContent("B.");
    swipe(300, 100);
    expect(await textEditor()).toHaveTextContent("C.");
    expect(settingsHeading()).not.toBeInTheDocument();
    // The sidebar stays as it was.
    expect(sidebar()).toBeInTheDocument();
  });

  it("hides and shows the sidebar, and remembers the choice", async () => {
    renderApp(await newStore());

    await userEvent.click(within(sidebar()).getByRole("button", { name: "Hide sidebar" }));
    expect(screen.queryByRole("complementary", { name: "Sidebar" })).not.toBeInTheDocument();
    expect(localStorage.getItem("konspecter.sidebar")).toBe("closed");
    // Its controls move to the top bar meanwhile.
    expect(within(topBar()).getByRole("link", { name: "New conspect" })).toBeInTheDocument();

    await userEvent.click(topBarButton("Show sidebar"));
    expect(sidebar()).toBeInTheDocument();
    expect(localStorage.getItem("konspecter.sidebar")).toBe("open");
  });

  it("starts with the sidebar hidden when it was hidden before", async () => {
    localStorage.setItem("konspecter.sidebar", "closed");
    renderApp(await newStore());

    expect(screen.queryByRole("complementary", { name: "Sidebar" })).not.toBeInTheDocument();
    expect(topBarButton("Show sidebar")).toHaveAttribute("aria-expanded", "false");
  });

  it("opens settings and a new note from the sidebar", async () => {
    renderApp(await newStore());

    await userEvent.click(within(sidebar()).getByRole("link", { name: "Settings" }));
    expect(screen.getByRole("heading", { level: 1, name: "Settings" })).toBeInTheDocument();

    await userEvent.click(within(sidebar()).getByRole("link", { name: "New conspect" }));
    expect(await textEditor()).toHaveFocus();
  });

  it("opens every note from the top bar, right before the search, whether or not the sidebar is shown", async () => {
    const store = await newStore();
    await store.put(javaNote);
    renderApp(store, "/settings");

    expect(
      within(sidebar()).queryByRole("link", { name: "All conspects" }),
    ).not.toBeInTheDocument();
    const allNotes = within(topBar()).getByRole("link", { name: "All conspects" });
    expect(allNotes).toHaveAttribute("href", "/");
    expect(allNotes).toHaveAttribute("title", "All conspects");
    expect(allNotes.parentElement?.nextElementSibling).toBe(within(topBar()).getByRole("search"));
    await userEvent.click(allNotes);
    expect(await listTitles()).toEqual(["Java Collections"]);

    await userEvent.click(within(sidebar()).getByRole("button", { name: "Hide sidebar" }));
    expect(within(topBar()).getByRole("link", { name: "All conspects" })).toBeInTheDocument();
  });

  it("shows not found for an unknown route", async () => {
    renderApp(await newStore(), "/nowhere");

    expect(screen.getByRole("heading", { name: "Page not found" })).toBeInTheDocument();
  });

  it("opens a conspect at /conspects/:id, and an old /notes/ link there too", async () => {
    const store = await newStore();
    await store.put(recentJavaNote);
    renderApp(store, "/notes/java");

    expect(await textEditor()).toHaveTextContent("ArrayList");
    const link = within(recentNav()).getByRole("link", { name: "Java Collections" });
    expect(link).toHaveAttribute("href", "/conspects/java");
    expect(link).toHaveAttribute("aria-current", "page");
  });
});

describe("sidebar panes", () => {
  const paneToggle = (name: string) => within(sidebar()).getByRole("button", { name });
  const taggedStore = async () => {
    const store = await newStore();
    await store.put(createNote("# Java Collections\n\nArrayList. #java", new Date(), "java"));
    return store;
  };

  it("folds each pane on its header, any number open, and remembers it", async () => {
    renderApp(await taggedStore(), "/conspects/java");
    await textEditor();
    const tags = await within(sidebar()).findByRole("navigation", { name: "Tags" });
    const javaTag = within(tags).getByRole("link", { name: "Java" });
    const recentNote = within(recentNav()).getByRole("link", { name: "Java Collections" });
    const details = within(sidebar()).getByRole("region", { name: "Details" });
    for (const name of ["Recent", "Details"]) {
      expect(paneToggle(name)).toHaveAttribute("aria-expanded", "true");
    }

    await userEvent.click(paneToggle("Recent"));
    expect(paneToggle("Recent")).toHaveAttribute("aria-expanded", "false");
    expect(recentNote).not.toBeVisible();
    expect(javaTag).toBeVisible();
    expect(details).toBeVisible();
    await userEvent.click(paneToggle("Details"));
    expect(details).not.toBeVisible();
    expect(javaTag).toBeVisible();

    cleanup();
    renderApp(await taggedStore(), "/conspects/java");
    await textEditor();
    await within(sidebar()).findByRole("navigation", { name: "Tags" });
    expect(paneToggle("Recent")).toHaveAttribute("aria-expanded", "false");
    expect(paneToggle("Details")).toHaveAttribute("aria-expanded", "false");
    await userEvent.click(paneToggle("Recent"));
    expect(within(recentNav()).getByRole("link", { name: "Java Collections" })).toBeVisible();
  });

  it("keeps the tag tree open, with no header to fold it", async () => {
    renderApp(await taggedStore());
    const tags = await within(sidebar()).findByRole("navigation", { name: "Tags" });
    expect(within(sidebar()).queryByRole("button", { name: "Tags" })).not.toBeInTheDocument();
    expect(within(tags).getByRole("link", { name: "Java" })).toBeVisible();
  });

  it("moves with ↑/↓ through the tree, the headers and the rows of open panes", async () => {
    renderApp(await taggedStore());
    const tags = await within(sidebar()).findByRole("navigation", { name: "Tags" });
    const java = within(tags).getByRole("link", { name: "Java" });
    act(() => {
      java.focus();
    });

    await userEvent.keyboard("{ArrowDown}");
    expect(paneToggle("Recent")).toHaveFocus();
    await userEvent.keyboard("{ArrowDown}");
    expect(within(recentNav()).getByRole("link", { name: "Java Collections" })).toHaveFocus();

    // A folded pane's rows are skipped.
    await userEvent.click(paneToggle("Recent"));
    await userEvent.keyboard("{ArrowUp}");
    expect(java).toHaveFocus();
    await userEvent.keyboard("{ArrowDown}");
    expect(paneToggle("Recent")).toHaveFocus();
  });

  it("moves with ↑/↓ from a clicked row, also where a click does not focus it (WebKit)", async () => {
    renderApp(await taggedStore());
    const tags = await within(sidebar()).findByRole("navigation", { name: "Tags" });
    // A bare click event, as WebKit sends it: no focus of its own.
    const java = within(tags).getByRole("link", { name: "Java" });
    fireEvent.click(java);
    expect(java).toHaveFocus();
    // The chosen tag's folder opens.
    const note = await within(tags).findByRole("link", { name: "Java Collections" });

    await userEvent.keyboard("{ArrowDown}");
    expect(note).toHaveFocus();
  });

  it("enters the sidebar with Ctrl+\\ on an open pane only", async () => {
    renderApp(await taggedStore(), "/conspects/java");
    const tags = await within(sidebar()).findByRole("navigation", { name: "Tags" });
    await userEvent.click(paneToggle("Recent"));
    await userEvent.click(await textEditor());

    await userEvent.keyboard("{Control>}\\{/Control}{Control>}\\{/Control}");
    expect(tags).toContainElement(document.activeElement as HTMLElement);
  });
});

describe("the note list", () => {
  it("lists every note, most recently edited first, here and in the sidebar", async () => {
    const store = await newStore();
    await store.put(emptyNote);
    await store.put(javaNote);
    await store.put(brokenNote);
    renderApp(store);

    expect(await listTitles()).toEqual(["Java Collections", "Untitled", "Unreadable conspect"]);
    const list = await noteList();
    expect(within(list).getByRole("link", { name: "Java Collections" })).toHaveAttribute(
      "href",
      "/conspects/java",
    );
    // A row is the cover, title, date and tags, and the start of the text.
    expect(within(list).getByText(/ArrayList — dynamic array\./)).toBeInTheDocument();
    expect(list.querySelector("time")).toHaveAttribute("datetime", "2020-09-28T10:15:00Z");
    // None of them was created or edited in the last week: Recent says so.
    expect(recentTitles()).toEqual([]);
    expect(sidebar()).toHaveTextContent("No activity in 7 days");
  });

  it("shows each note's cover, tags and text, and a letter where there is no cover", async () => {
    const store = await newStore();
    const date = new Date("2020-01-01");
    await store.put(
      createNote(
        "---\ncover: https://example.com/maps.png\ntags: [java#maps]\n---\n# Hash maps\n\n#algorithms",
        date,
        "maps",
      ),
    );
    await store.put(createNote("# ёжик\n\nText.", date, "hedgehog"));
    renderApp(store);

    const list = await noteList();
    // The same date: by id.
    const [hedgehog, maps] = within(list).getAllByRole("listitem");
    expect(maps?.querySelector("img")).toHaveAttribute("src", "https://example.com/maps.png");
    expect(maps).toHaveTextContent("#java #maps #algorithms");
    expect(hedgehog?.querySelector("img")).toBeNull();
    expect(hedgehog?.querySelector(".note-result-letter")).toHaveTextContent("Ё");
    expect(hedgehog?.querySelector(".search-snippet")).toHaveTextContent(/^Text\.$/);
  });

  it("shows an error when notes cannot be loaded, and retries", async () => {
    const store = await newStore();
    await store.put(javaNote);
    const failure = new Error("Disk on fire");
    vi.spyOn(store, "list").mockRejectedValueOnce(failure);
    const log = vi.spyOn(console, "error").mockImplementation(() => undefined);
    renderApp(store);

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("Could not load conspects");
    // A library's message is not shown; it goes to the log.
    expect(alert).toHaveTextContent("Oops, something went wrong.");
    expect(alert).not.toHaveTextContent("Disk on fire");
    expect(log).toHaveBeenCalledWith(failure);

    await userEvent.click(within(alert).getByRole("button", { name: "Try again" }));

    expect(await listTitles()).toEqual(["Java Collections"]);
  });

  it("shows notes arriving by sync without reloading the page", async () => {
    const store = await newStore();
    renderApp(store);
    expect(
      await screen.findByRole("heading", { name: "Welcome to Konspecter" }),
    ).toBeInTheDocument();

    await store.applyRemote({
      id: "r1",
      markdown: `---\nupdated: ${daysAgo(0).toISOString()}\n---\n# From the server`,
      revision: 1,
      deleted: false,
    });

    await waitFor(async () => {
      expect(await listTitles()).toEqual(["From the server"]);
    });
    expect(recentTitles()).toEqual(["From the server"]);
  });
});

describe("creating a note", () => {
  it("saves as you type, with created and updated dates, and lists it at once", async () => {
    const store = await newStore();
    renderApp(store);

    await userEvent.click(within(sidebar()).getByRole("link", { name: "New conspect" }));
    await userEvent.type(await textEditor(), "# Hash maps{Enter}Buckets.");

    await waitFor(async () => {
      expect(await store.list()).toHaveLength(1);
    });
    const [saved] = await store.list();
    await stored(store, saved?.id ?? "", (markdown) => markdown.includes("Buckets."));
    const { metadata, body } = parseDocument((await store.get(saved?.id ?? ""))?.markdown ?? "");
    expect(body).toBe("# Hash maps\n\nBuckets.");
    expect(metadata.created).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/);
    await waitFor(() => {
      expect(document.title).toBe("Hash maps · Konspecter");
    });
    // The title follows the text; the address moves to the saved note's a moment later.
    await waitFor(() => {
      expect(recentTitles()).toEqual(["Hash maps"]);
      expect(within(recentNav()).getByRole("link", { name: "Hash maps" })).toHaveAttribute(
        "aria-current",
        "page",
      );
    });
    // There is no save button to press.
    expect(screen.queryByRole("button", { name: "Save" })).not.toBeInTheDocument();
  });

  it("stores nothing when left blank", async () => {
    const store = await newStore();
    renderApp(store, "/conspects/new");

    await textEditor();
    await userEvent.click(within(sidebar()).getByRole("link", { name: "Settings" }));
    await new Promise((resolve) => setTimeout(resolve, 50));

    expect(await store.list()).toEqual([]);
  });

  it("does not save invalid frontmatter, and explains why", async () => {
    const store = await newStore();
    renderApp(store, "/conspects/new");

    const editor = await markdownEditor();
    setSourceValue(editor, "---\ncreated: tomorrow\n---\nText");

    expect(await screen.findByRole("alert", {}, { timeout: 3000 })).toHaveTextContent(
      'Not saved: Frontmatter "created" must be an ISO 8601 date',
    );
    expect(sourceValue(editor)).toBe("---\ncreated: tomorrow\n---\nText");
    expect(await store.list()).toEqual([]);
  });

  it("keeps the text and tries again when saving fails", async () => {
    const store = await newStore();
    vi.spyOn(store, "put").mockRejectedValueOnce(new Error("Quota exceeded"));
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    renderApp(store, "/conspects/new");

    const editor = await textEditor();
    await userEvent.type(editor, "Important{Enter}text");

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Could not save the conspect: Oops, something went wrong. Your text is kept",
    );
    expect(editor).toHaveTextContent("Important");
    await userEvent.type(editor, "Still here");
    await waitFor(async () => {
      expect((await store.list())[0]?.markdown).toContain("Still here");
    });
    await waitFor(() => {
      expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    });
  });
});

describe("a note", () => {
  it("opens in the editor, with its title, dates and cover", async () => {
    const store = await newStore();
    await store.put({
      id: "c",
      markdown:
        "---\ntitle: Covered\ncreated: 2026-09-01T00:00:00Z\nupdated: 2026-09-28T00:00:00Z\ncover: https://example.com/c.png\n---\n\nBody",
    });
    renderApp(store, "/conspects/c");

    expect(await textEditor()).toHaveTextContent("Body");
    expect(screen.getByRole("heading", { level: 1, name: "Covered" })).toBeInTheDocument();
    expect(screen.getByRole("textbox", { name: "Title" })).toHaveValue("Covered");
    expect(document.querySelector("img.note-cover")).toHaveAttribute(
      "src",
      "https://example.com/c.png",
    );
    const times = [...document.querySelectorAll(".details-list time")];
    expect(times.map((time) => time.getAttribute("datetime"))).toEqual([
      "2026-09-01T00:00:00Z",
      "2026-09-28T00:00:00Z",
    ]);
    expect(screen.queryByRole("toolbar", { name: "Formatting" })).not.toBeInTheDocument();
  });

  it("keeps empty fields out of the way until asked for, and a title that is the first line", async () => {
    const store = await newStore();
    await store.put(javaNote);
    renderApp(store, "/conspects/java");

    await textEditor();
    expect(screen.queryByRole("textbox", { name: "Cover image" })).not.toBeInTheDocument();
    const toggle = screen.getByRole("button", { name: "Properties" });
    await userEvent.click(toggle);

    expect(toggle).toHaveAttribute("aria-expanded", "true");
    expect(screen.queryByRole("textbox", { name: "Title" })).not.toBeInTheDocument();
    await userEvent.type(screen.getByRole("textbox", { name: "Cover image" }), "c.png");
    await stored(store, "java", (markdown) => markdown.includes("cover: c.png"));
    expect(await textEditor()).toHaveTextContent("ArrayList");
  });

  it("saves an author set in the properties into the frontmatter", async () => {
    const store = await newStore();
    await store.put(javaNote);
    renderApp(store, "/conspects/java");

    await textEditor();
    await userEvent.click(screen.getByRole("button", { name: "Properties" }));
    await userEvent.type(screen.getByRole("textbox", { name: "Author" }), "Ann");
    expect(screen.queryByRole("textbox", { name: "Tags" })).not.toBeInTheDocument();

    await stored(store, "java", (markdown) => markdown.includes("author: Ann\n"));
    const details = within(sidebar()).getByRole("region", { name: "Details" });
    await waitFor(() => {
      expect(details).toHaveTextContent("AuthorAnn");
    });
  });

  it("shows notes the text editor cannot represent rendered, with highlighted code", async () => {
    const store = await newStore();
    await store.put(
      createNote(
        "# Maps\n\n| Map | Order |\n| - | - |\n| TreeMap | sorted |\n\n```java\nvar m = new HashMap<>();\n```",
        new Date("2020-09-28T10:15:00.000Z"),
        "maps",
      ),
    );
    renderApp(store, "/conspects/maps");

    expect(await screen.findByRole("table")).toHaveTextContent("TreeMap");
    expect(screen.getByRole("status")).toHaveTextContent("This conspect uses tables");
    expect(document.querySelector("pre code.language-java .hljs-keyword")).toHaveTextContent("new");

    const editor = await markdownEditor();
    expect(sourceValue(editor)).toContain("| TreeMap | sorted |");
  });

  it("edits the whole document and bumps only the updated date", async () => {
    const store = await newStore();
    await store.put(javaNote);
    renderApp(store, "/conspects/java");

    await textEditor();
    const editor = await markdownEditor();
    expect(sourceValue(editor)).toBe(javaNote.markdown);
    setSourceValue(editor, javaNote.markdown.replace("Collections", "Collections, revised"));

    await stored(store, "java", (markdown) => markdown.includes("revised"));
    const { metadata, body } = parseDocument((await store.get("java"))?.markdown ?? "");
    expect(body).toBe("# Java Collections, revised\n\nArrayList — dynamic array.");
    expect(metadata.created).toBe("2020-09-28T10:15:00Z");
    expect(metadata.updated && metadata.updated > "2020-09-28T10:15:00Z").toBe(true);
    await waitFor(() => {
      expect(
        screen.getByRole("heading", { level: 1, name: "Java Collections, revised" }),
      ).toBeInTheDocument();
    });
  });

  it("moves lines with Alt+↑ and Alt+↓ in the Markdown editor", async () => {
    const store = await newStore();
    await store.put(javaNote);
    renderApp(store, "/conspects/java");
    await textEditor();
    const editor = await markdownEditor();
    const view = sourceView(editor);
    const at = view.state.doc.toString().indexOf("ArrayList");
    view.dispatch({ selection: { anchor: at } });
    const press = (key: string) => {
      view.contentDOM.dispatchEvent(
        new KeyboardEvent("keydown", { key, altKey: true, bubbles: true, cancelable: true }),
      );
    };

    press("ArrowUp");
    // Past the blank line above it.
    expect(sourceValue(editor)).toMatch(/# Java Collections\nArrayList — dynamic array\.\n$/);
    press("ArrowDown");
    expect(sourceValue(editor)).toBe(javaNote.markdown);
  });

  it("moves to the top of Recent as soon as it is edited", async () => {
    const store = await newStore();
    await store.put(
      createNote("# Java Collections\n\nArrayList — dynamic array.", daysAgo(2), "java"),
    );
    await store.put(createNote("# Newer", daysAgo(1), "newer"));
    renderApp(store, "/conspects/java");

    const box = await textEditor();
    await waitFor(() => {
      expect(recentTitles()).toEqual(["Newer", "Java Collections"]);
    });
    await userEvent.click(box);
    caretAtEnd(box);
    await userEvent.keyboard(" Edited.");

    await waitFor(() => {
      expect(recentTitles()).toEqual(["Java Collections", "Newer"]);
    });
    expect(await textEditor()).toBe(box);
  });

  it("opens a note with invalid frontmatter as source, and saves the fix", async () => {
    const store = await newStore();
    await store.put(brokenNote);
    renderApp(store, "/conspects/broken");

    const source = await screen.findByRole("textbox", { name: "Markdown" });
    expect(screen.getByRole("status")).toHaveTextContent("Text editing is unavailable");
    setSourceValue(source, "---\ntitle: Repaired\n---\n\nStill here.");

    await stored(store, "broken", (markdown) => markdown.includes("Repaired"));
    expect(await screen.findByRole("heading", { level: 1, name: "Repaired" })).toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("shows not found for an unknown note", async () => {
    renderApp(await newStore(), "/conspects/missing");

    expect(await screen.findByRole("heading", { name: "Conspect not found" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Back to conspects" })).toHaveAttribute("href", "/");
  });

  it("is deleted after confirmation", async () => {
    const store = await newStore();
    await store.put(javaNote);
    renderApp(store, "/conspects/java");

    await userEvent.click(await screen.findByRole("button", { name: "Delete" }));
    const dialog = screen.getByRole("alertdialog", { name: "Delete this conspect?" });
    expect(dialog).toHaveAccessibleDescription(
      "“Java Collections” will be deleted. This cannot be undone.",
    );
    expect(within(dialog).getByRole("button", { name: "Delete" })).toHaveFocus();
    expect(await store.get("java")).toEqual(javaNote);
    await userEvent.click(within(dialog).getByRole("button", { name: "Delete" }));

    expect(
      await screen.findByRole("heading", { name: "Welcome to Konspecter" }),
    ).toBeInTheDocument();
    expect(await store.get("java")).toBeUndefined();
  });

  it("is kept when the deletion is cancelled", async () => {
    const store = await newStore();
    await store.put(javaNote);
    renderApp(store, "/conspects/java");

    await userEvent.click(await screen.findByRole("button", { name: "Delete" }));
    await userEvent.keyboard("{Escape}");
    expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Delete" }));
    await userEvent.click(screen.getByRole("button", { name: "Cancel" }));

    expect(await textEditor()).toHaveTextContent("ArrayList");
    expect(await store.get("java")).toEqual(javaNote);
  });
});

describe("tags", () => {
  async function storeWithTaggedNotes() {
    const store = await newStore();
    await store.put(createNote("# Lists\n\n#java#collections", daysAgo(1), "lists"));
    await store.put(createNote("# Streams\n\n#java#streams #fp", daysAgo(2), "streams"));
    await store.put(createNote("# Untagged", daysAgo(3), "plain"));
    return store;
  }
  const tagTree = () => within(sidebar()).findByRole("navigation", { name: "Tags" });

  it("shows the tags as folders with their notes inside, with counts, collapsed", async () => {
    renderApp(await storeWithTaggedNotes());

    const tree = await tagTree();
    const java = within(tree).getByRole("link", { name: "Java" });
    const javaRow = java.closest("li") as HTMLElement;
    expect(within(javaRow).getByLabelText("2 conspects")).toBeInTheDocument();
    expect(within(tree).queryByRole("link", { name: "Collections" })).not.toBeInTheDocument();

    await userEvent.click(within(tree).getByRole("button", { name: "Expand #java" }));
    // A folder is its tag: its link filters by that tag alone.
    expect(within(tree).getByRole("link", { name: "Collections" })).toHaveAttribute(
      "href",
      "/?q=%23collections",
    );
    expect(within(tree).getByRole("button", { name: "Collapse #java" })).toHaveAttribute(
      "aria-expanded",
      "true",
    );
    // #java has only child tags; its notes sit inside them.
    expect(within(javaRow).queryByRole("link", { name: "Lists" })).not.toBeInTheDocument();

    await userEvent.click(within(tree).getByRole("button", { name: "Expand #collections" }));
    expect(await within(tree).findByRole("link", { name: "Lists" })).toHaveAttribute(
      "href",
      "/conspects/lists",
    );
    await userEvent.click(within(tree).getByRole("button", { name: "Expand #fp" }));
    // The note "Streams" (in #fp), beside the tag folder of the same name.
    await waitFor(() => {
      expect(
        within(tree)
          .getAllByRole("link", { name: "Streams" })
          .map((link) => link.getAttribute("href")),
      ).toEqual(["/conspects/streams", "/?q=%23streams"]);
    });
    // A note without a tag is at the root, after the folders.
    const untagged = within(tree).getByRole("link", { name: "Untagged" });
    expect(untagged).toHaveAttribute("href", "/conspects/plain");
    expect(untagged.closest("li")?.parentElement).toBe(tree.querySelector(".tree"));
  });

  it("starts a new note with the chain of the tree folder the list is filtered by", async () => {
    const store = await storeWithTaggedNotes();
    renderApp(store);

    const tree = await tagTree();
    await userEvent.click(within(tree).getByRole("button", { name: "Expand #java" }));
    await userEvent.click(within(tree).getByRole("link", { name: "Collections" }));
    await userEvent.click(within(sidebar()).getByRole("link", { name: "New conspect" }));
    // Left blank, it is not stored: the tag alone is no text.
    await textEditor();
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(await store.list()).toHaveLength(3);

    await userEvent.type(await textEditor(), "Hash maps");
    await waitFor(async () => {
      expect(await store.list()).toHaveLength(4);
    });
    const created = (await store.list()).find(
      (note) => !["lists", "streams", "plain"].includes(note.id),
    );
    await stored(store, created?.id ?? "", (markdown) => markdown.includes("Hash maps"));
    const markdown = (await store.get(created?.id ?? ""))?.markdown ?? "";
    expect(frontmatterTags(markdown)).toEqual(["java#collections"]);
    expect(parseDocument(markdown).body).toBe("Hash maps");
  });

  it("starts a new note with the tag alone when it was chosen outside the tree", async () => {
    const store = await storeWithTaggedNotes();
    renderApp(store, "/?q=%23collections");

    await userEvent.click(within(sidebar()).getByRole("link", { name: "New conspect" }));
    const source = await markdownEditor();
    expect(sourceValue(source)).toBe("---\ntags:\n  - collections\n---\n\n");
  });

  it("lists the notes without a tag at the root, A to z, after the folders", async () => {
    const store = await newStore();
    await store.put(createNote("# Lists\n\n#java", new Date("2020-01-04"), "lists"));
    await store.put(createNote("# banana", new Date("2020-01-03"), "banana"));
    await store.put(createNote("cherry pie", new Date("2020-01-02"), "cherry"));
    await store.put(createNote("# Apple", new Date("2020-01-01"), "apple"));
    renderApp(store);

    const tree = await tagTree();
    await waitFor(() => {
      expect(
        [...tree.querySelectorAll(".tree > li > :is(.tree-row, a)")].map((row) =>
          row.textContent.trim(),
        ),
      ).toEqual(["Java1", "Apple", "banana", "cherry pie"]);
    });
    expect(within(tree).getByRole("link", { name: "Apple" })).toHaveAttribute(
      "href",
      "/conspects/apple",
    );
  });

  it("walks the tree with the arrow keys: ↑/↓ row by row, → into a folder, ← out of it", async () => {
    renderApp(await storeWithTaggedNotes());
    const tree = await tagTree();
    const java = within(tree).getByRole("link", { name: "Java" });
    act(() => {
      java.focus();
    });

    await userEvent.keyboard("{ArrowRight}");
    expect(within(tree).getByRole("button", { name: "Collapse #java" })).toBeInTheDocument();
    expect(java).toHaveFocus();
    await userEvent.keyboard("{ArrowRight}");
    expect(within(tree).getByRole("link", { name: "Collections" })).toHaveFocus();
    await userEvent.keyboard("{ArrowDown}");
    const streams = within(tree)
      .getAllByRole("link", { name: "Streams" })
      .find((link) => link.getAttribute("href") === "/?q=%23streams");
    expect(streams).toHaveFocus();
    await userEvent.keyboard("{ArrowRight}");
    const note = await waitFor(() => {
      const link = within(tree)
        .getAllByRole("link", { name: "Streams" })
        .find((each) => each.getAttribute("href") === "/conspects/streams");
      expect(link).toBeDefined();
      return link;
    });
    await userEvent.keyboard("{ArrowRight}");
    expect(note).toHaveFocus();

    await userEvent.keyboard("{ArrowLeft}");
    expect(streams).toHaveFocus();
    await userEvent.keyboard("{ArrowLeft}");
    expect(within(tree).getByRole("button", { name: "Expand #streams" })).toBeInTheDocument();
    await userEvent.keyboard("{ArrowLeft}");
    expect(java).toHaveFocus();
    await userEvent.keyboard("{ArrowUp}");
    expect(within(tree).getByRole("link", { name: "Fp" })).toHaveFocus();

    // The untagged note at the tree's root, then the recent notes' header and the notes: one list.
    await userEvent.keyboard("{ArrowDown}{ArrowLeft}{ArrowDown}");
    expect(within(tree).getByRole("link", { name: "Untagged" })).toHaveFocus();
    await userEvent.keyboard("{ArrowDown}");
    expect(within(sidebar()).getByRole("button", { name: "Recent" })).toHaveFocus();
    await userEvent.keyboard("{ArrowDown}");
    expect(within(recentNav()).getByRole("link", { name: "Lists" })).toHaveFocus();
  });

  it("shows tags as the notes write them, with underscores as spaces", async () => {
    const store = await newStore();
    await store.put(createNote("# Lists\n\n#Java#Linked_List", new Date(), "lists"));
    renderApp(store);

    const tree = await tagTree();
    await userEvent.click(await within(tree).findByRole("button", { name: "Expand #java" }));
    expect(within(tree).getByRole("link", { name: "Java" })).toHaveAttribute("href", "/?q=%23java");
    expect(within(tree).getByRole("link", { name: "Linked List" })).toHaveAttribute(
      "href",
      "/?q=%23linked_list",
    );
  });

  it("shows the tags listed in the frontmatter in the tree", async () => {
    const store = await newStore();
    await store.put(
      createNote("---\ntags:\n  - parent_1#child\n  - parent_2\n---\n# Meta", new Date(), "m"),
    );
    renderApp(store);

    const tree = await tagTree();
    expect(await within(tree).findByRole("link", { name: "Parent 1" })).toBeInTheDocument();
    expect(within(tree).getByRole("link", { name: "Parent 2" })).toBeInTheDocument();
    // A tag with a parent is never a root.
    expect(within(tree).queryByRole("link", { name: "Child" })).not.toBeInTheDocument();
    await userEvent.click(within(tree).getByRole("button", { name: "Expand #parent_1" }));
    await userEvent.click(within(tree).getByRole("button", { name: "Expand #child" }));
    expect(await within(tree).findByRole("link", { name: "Meta" })).toHaveAttribute(
      "href",
      "/conspects/m",
    );
  });

  it("shows a tag under each of its parents, holding the notes whose chains lead there", async () => {
    const store = await newStore();
    await store.put(createNote("# Lists\n\n#java#collections", new Date(), "lists"));
    await store.put(createNote("# Py\n\n#python#collections", new Date(), "py"));
    await store.put(createNote("# Bare\n\n#collections", new Date(), "bare"));
    renderApp(store, "/?q=%23collections");

    const tree = await tagTree();
    const roots = await within(tree).findAllByRole("link", { name: /^(Java|Python|Collections)$/ });
    // The active tag's folders start open, under both parents.
    expect(roots.map((link) => link.textContent)).toEqual([
      "Java",
      "Collections",
      "Python",
      "Collections",
    ]);
    for (const link of within(tree).getAllByRole("link", { name: "Collections" })) {
      expect(link).toHaveAttribute("aria-current", "page");
    }
    // #java#collections only in Java › Collections, #python#collections only in
    // Python › Collections; a bare #collections in both.
    await waitFor(() => {
      expect(
        within(tree)
          .getAllByRole("link", { name: /^(Bare|Lists|Py)$/ })
          .map((link) => link.textContent),
      ).toEqual(["Bare", "Lists", "Bare", "Py"]);
    });
    // Each folder counts what it holds.
    expect(within(tree).getAllByLabelText("2 conspects")).toHaveLength(4);
    // The search still takes each chain as both its tags.
    expect((await listTitles()).sort()).toEqual(["Bare", "Lists", "Py"]);
  });

  it("opens a note from the tag tree and marks it there", async () => {
    renderApp(await storeWithTaggedNotes());

    await userEvent.click(within(await tagTree()).getByRole("button", { name: "Expand #fp" }));
    await userEvent.click(await within(await tagTree()).findByRole("link", { name: "Streams" }));

    expect(await textEditor()).toHaveTextContent("Streams");
    expect(within(await tagTree()).getByRole("link", { name: "Streams" })).toHaveAttribute(
      "aria-current",
      "page",
    );
  });

  it("explains tags only while there are no notes at all", async () => {
    renderApp(await newStore());

    const tree = await tagTree();
    expect(tree).toHaveTextContent("Write #tag or #parent#child in a conspect.");
  });

  it("shows no tag hint once there is a note, even without tags", async () => {
    const store = await newStore();
    await store.put(createNote("# Plain\n\nNo tags here.", daysAgo(1), "plain"));
    renderApp(store);

    const tree = await tagTree();
    expect(await within(tree).findByRole("link", { name: "Plain" })).toBeInTheDocument();
    expect(tree).not.toHaveTextContent("Write #tag");
  });

  it("filters the list by a tag, including child tags, until the filter is removed", async () => {
    renderApp(await storeWithTaggedNotes());

    await userEvent.click(within(await tagTree()).getByRole("link", { name: "Java" }));

    await waitFor(async () => {
      expect(await listTitles()).toEqual(["Lists", "Streams"]);
    });
    // The tag is a chip in the search box, not text.
    expect(searchBox()).toHaveValue("");
    expect(
      within(screen.getByRole("list", { name: "Tag filters" })).getByRole("listitem"),
    ).toHaveTextContent("#java");
    expect(within(await tagTree()).getByRole("link", { name: "Java" })).toHaveAttribute(
      "aria-current",
      "page",
    );

    const filters = screen.getByRole("list", { name: "Tag filters" });
    await userEvent.click(within(filters).getByRole("button", { name: "Remove #java filter" }));
    expect(await listTitles()).toEqual(["Lists", "Streams", "Untagged"]);
  });

  it("narrows to every tag of a chain", async () => {
    renderApp(await storeWithTaggedNotes(), "/?q=%23java%23streams");

    await waitFor(async () => {
      expect(await listTitles()).toEqual(["Streams"]);
    });
  });

  it("updates the tree when a note gains a tag", async () => {
    const store = await storeWithTaggedNotes();
    renderApp(store);
    await tagTree();

    await store.put(createNote("# Rust\n\n#rust", new Date(), "rust"));

    expect(await within(await tagTree()).findByRole("link", { name: "Rust" })).toBeInTheDocument();
  });

  describe("the context menu", () => {
    /** A right click on the row: true when the browser's own menu would show. */
    async function rightClick(row: HTMLElement) {
      let native = true;
      const seen = (event: Event) => {
        native = !event.defaultPrevented;
      };
      window.addEventListener("contextmenu", seen);
      await userEvent.pointer({ keys: "[MouseRight]", target: row });
      window.removeEventListener("contextmenu", seen);
      return native;
    }
    const menu = (name: string) => screen.getByRole("menu", { name });
    const items = (name: string) =>
      within(menu(name))
        .getAllByRole("menuitem")
        .map((item) => item.textContent);

    it("offers Open on a tag folder, in place of the browser's menu", async () => {
      renderApp(await storeWithTaggedNotes());
      const tree = await tagTree();

      expect(await rightClick(within(tree).getByRole("link", { name: "Java" }))).toBe(false);
      expect(items("Java")).toEqual(["Open"]);
      expect(within(menu("Java")).getByRole("menuitem", { name: "Open" })).toHaveFocus();
      await userEvent.click(within(menu("Java")).getByRole("menuitem", { name: "Open" }));

      expect(screen.queryByRole("menu")).not.toBeInTheDocument();
      await waitFor(async () => {
        expect(await listTitles()).toEqual(["Lists", "Streams"]);
      });
      expect(within(tree).getByRole("button", { name: "Collapse #java" })).toBeInTheDocument();
    });

    it("offers Open and Delete on a note, and opens it", async () => {
      renderApp(await storeWithTaggedNotes());
      const tree = await tagTree();

      await rightClick(await within(tree).findByRole("link", { name: "Untagged" }));
      expect(items("Untagged")).toEqual(["Open", "Delete"]);
      await userEvent.keyboard("{ArrowDown}");
      expect(within(menu("Untagged")).getByRole("menuitem", { name: "Delete" })).toHaveFocus();
      await userEvent.keyboard("{ArrowDown}{Enter}");

      expect(await textEditor()).toHaveTextContent("Untagged");
    });

    it("opens on a long press, and the lifting finger opens nothing", async () => {
      renderApp(await storeWithTaggedNotes());
      const row = await within(await tagTree()).findByRole("link", { name: "Untagged" });
      const press = (type: string) =>
        fireEvent(
          row,
          new PointerEvent(type, {
            bubbles: true,
            pointerType: "touch",
            pointerId: 1,
            isPrimary: true,
            clientX: 30,
            clientY: 40,
          }),
        );

      press("pointerdown");
      await waitFor(
        () => {
          expect(items("Untagged")).toEqual(["Open", "Delete"]);
        },
        { timeout: LONG_PRESS_MS * 3 },
      );
      press("pointerup");
      fireEvent.click(row);

      expect(menu("Untagged")).toBeInTheDocument();
      await new Promise((resolve) => setTimeout(resolve, 100));
      expect(screen.queryByRole("textbox", { name: "Conspect text" })).not.toBeInTheDocument();
    });

    it("closes on Escape, giving the focus back", async () => {
      renderApp(await storeWithTaggedNotes());
      const java = within(await tagTree()).getByRole("link", { name: "Java" });
      java.focus();

      await rightClick(java);
      await userEvent.keyboard("{Escape}");

      expect(screen.queryByRole("menu")).not.toBeInTheDocument();
      expect(java).toHaveFocus();
    });

    it("deletes a note after confirmation, and keeps it when cancelled", async () => {
      const store = await storeWithTaggedNotes();
      renderApp(store);
      const tree = await tagTree();
      const untagged = await within(tree).findByRole("link", { name: "Untagged" });

      await rightClick(untagged);
      await userEvent.click(within(menu("Untagged")).getByRole("menuitem", { name: "Delete" }));
      let dialog = screen.getByRole("alertdialog", { name: "Delete this conspect?" });
      expect(dialog).toHaveAccessibleDescription(
        "“Untagged” will be deleted. This cannot be undone.",
      );
      expect(within(dialog).getByRole("button", { name: "Delete" })).toHaveFocus();
      await userEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));
      expect(await store.get("plain")).toBeDefined();

      await rightClick(untagged);
      await userEvent.click(within(menu("Untagged")).getByRole("menuitem", { name: "Delete" }));
      dialog = screen.getByRole("alertdialog", { name: "Delete this conspect?" });
      await userEvent.click(within(dialog).getByRole("button", { name: "Delete" }));

      await waitFor(async () => {
        expect(await store.get("plain")).toBeUndefined();
      });
      await waitFor(() => {
        expect(within(tree).queryByRole("link", { name: "Untagged" })).not.toBeInTheDocument();
      });
    });

    it("deletes the open note from Recent, leaving it first, unsaved changes and all", async () => {
      const store = await storeWithTaggedNotes();
      renderApp(store, "/conspects/plain");
      setSourceValue(await markdownEditor(), "# Untagged\n\nTyped just now.");

      const row = within(recentNav()).getByRole("link", { name: "Untagged" });
      await rightClick(row);
      await userEvent.click(within(menu("Untagged")).getByRole("menuitem", { name: "Delete" }));
      await userEvent.click(
        within(screen.getByRole("alertdialog")).getByRole("button", { name: "Delete" }),
      );

      expect(await screen.findByRole("list", { name: "Conspects" })).toBeInTheDocument();
      await waitFor(async () => {
        expect(await store.get("plain")).toBeUndefined();
      });
      // The editor's last save does not bring the note back.
      await new Promise((resolve) => setTimeout(resolve, 100));
      expect(await store.get("plain")).toBeUndefined();
    });
  });
});

describe("tag suggestions", () => {
  async function storeWithTags() {
    const store = await newStore();
    await store.put(createNote("# Lists\n\n#java #javascript", new Date("2020-01-01"), "lists"));
    await store.put(
      createNote("# Scripts\n\n#JavaScript #jakarta", new Date("2020-01-02"), "scripts"),
    );
    await store.put(createNote("# Draft\n\nNo tags yet.", new Date("2020-01-03"), "draft"));
    return store;
  }
  const suggestions = () => screen.queryByRole("listbox", { name: "Tags to choose from" });
  const options = () =>
    screen
      .getAllByRole("option")
      .map((option) => [option.textContent, option.getAttribute("aria-selected")]);

  it("offers the library's tags in the search box, and the one taken becomes a filter", async () => {
    renderApp(await storeWithTags());
    await noteList();

    await userEvent.click(searchBox());
    await userEvent.keyboard("#ja");
    // In most notes first, then by name; the count beside each.
    expect(options()).toEqual([
      ["#JavaScript2", "true"],
      ["#jakarta1", "false"],
      ["#java1", "false"],
    ]);
    expect(searchBox()).toHaveAttribute(
      "aria-activedescendant",
      screen.getByRole("option", { selected: true }).id,
    );

    await userEvent.keyboard("{ArrowDown}{ArrowDown}{Enter}");

    expect(suggestions()).not.toBeInTheDocument();
    expect(
      within(screen.getByRole("list", { name: "Tag filters" })).getByRole("listitem"),
    ).toHaveTextContent("#java");
    expect(searchBox()).toHaveValue("");
    await waitFor(async () => {
      expect(await listTitles()).toEqual(["Lists"]);
    });
  });

  it("moves ↑/↓ as the suggestions are drawn: up the list a phone shows bottom-up", async () => {
    renderApp(await storeWithTags());
    await noteList();
    await userEvent.click(searchBox());
    await userEvent.keyboard("#ja");
    // The phone's style sheet (app.css), which the tests do not load.
    suggestions()?.style.setProperty("flex-direction", "column-reverse");

    await userEvent.keyboard("{ArrowUp}");
    expect(screen.getByRole("option", { selected: true })).toHaveTextContent("#jakarta");
    await userEvent.keyboard("{ArrowDown}{ArrowDown}");
    expect(screen.getByRole("option", { selected: true })).toHaveTextContent(/^#java1$/);
  });

  it("closes the suggestions with Escape, and takes one that is clicked", async () => {
    renderApp(await storeWithTags());
    await noteList();
    await userEvent.click(searchBox());
    await userEvent.keyboard("#ja");

    await userEvent.keyboard("{Escape}");
    expect(suggestions()).not.toBeInTheDocument();
    expect(searchBox()).toHaveFocus();
    expect(searchBox()).toHaveValue("#ja");

    await userEvent.clear(searchBox());
    await userEvent.keyboard("#jak");
    await userEvent.click(screen.getByRole("option", { name: "#jakarta1" }));
    expect(
      within(screen.getByRole("list", { name: "Tag filters" })).getByRole("listitem"),
    ).toHaveTextContent("#jakarta");
  });

  it("types a # from the search box's button, offering the tags in most notes", async () => {
    renderApp(await storeWithTags());
    await noteList();
    const hash = within(topBar()).getByRole("button", { name: "Type a tag" });

    await userEvent.click(hash);
    expect(searchBox()).toHaveFocus();
    expect(searchBox()).toHaveValue("#");
    expect(options()).toEqual([
      ["#JavaScript2", "true"],
      ["#jakarta1", "false"],
      ["#java1", "false"],
    ]);

    await userEvent.keyboard("{Escape}{Backspace}lists");
    await userEvent.click(hash);
    expect(searchBox()).toHaveValue("lists #");
    expect(searchBox()).toHaveFocus();
    await userEvent.keyboard("jak{Enter}");
    expect(
      within(screen.getByRole("list", { name: "Tag filters" })).getByRole("listitem"),
    ).toHaveTextContent("#jakarta");
    expect(searchBox()).toHaveValue("lists ");
  });

  it("moves a note's search to the library when a tag is begun there, by # or the button", async () => {
    renderApp(await storeWithTags(), "/conspects/draft");
    await textEditor();

    await userEvent.click(within(topBar()).getByRole("button", { name: "Type a tag" }));
    expect(await screen.findByRole("list", { name: "Conspects" })).toBeInTheDocument();
    expect(searchBox()).toHaveFocus();
    expect(searchBox()).toHaveValue("#");
    expect(options().map(([name]) => name)).toEqual(["#JavaScript2", "#jakarta1", "#java1"]);
    await userEvent.keyboard("jak{Enter}");
    await waitFor(async () => {
      expect(await listTitles()).toEqual(["Scripts"]);
    });

    // Back to the note: a tag typed in its search does the same, the words going along.
    await userEvent.clear(searchBox());
    await userEvent.keyboard("{Backspace}");
    await textEditor();
    await userEvent.click(findBox());
    await userEvent.keyboard("yet #");
    expect(findBox()).toHaveValue("yet #");
    await userEvent.keyboard("j");
    expect(await screen.findByRole("searchbox", { name: "Search conspects" })).toHaveValue(
      "yet #j",
    );
    expect(searchBox()).toHaveFocus();
    expect(options().map(([name]) => name)).toEqual(["#JavaScript2", "#jakarta1", "#java1"]);
  });

  it("keeps a # that begins no tag in the note's search", async () => {
    renderApp(await storeWithTags(), "/conspects/draft");
    await textEditor();
    await userEvent.click(findBox());
    await userEvent.keyboard("C# # No");
    expect(findBox()).toHaveValue("C# # No");
    expect(suggestions()).not.toBeInTheDocument();
  });

  it("offers them in the text editor, and Enter writes the one chosen", async () => {
    const store = await storeWithTags();
    renderApp(store, "/conspects/draft");
    const editor = await textEditor();
    await userEvent.click(editor);
    caretAtEnd(editor);

    await userEvent.keyboard(" #ja");
    expect(options().map(([name]) => name)).toEqual(["#JavaScript2", "#jakarta1", "#java1"]);
    await userEvent.keyboard("{ArrowUp}{Enter}");

    expect(suggestions()).not.toBeInTheDocument();
    expect(editor).toHaveTextContent("No tags yet. #java");
    expect(editor.querySelectorAll("p")).toHaveLength(1);
    await stored(store, "draft", (markdown) => markdown.includes("No tags yet. #java"));
  });

  it("lets Enter on the very tag typed start a new line", async () => {
    renderApp(await storeWithTags(), "/conspects/draft");
    const editor = await textEditor();
    await userEvent.click(editor);
    caretAtEnd(editor);

    await userEvent.keyboard(" #java");
    expect(options().map(([name]) => name)).toEqual(["#java1", "#JavaScript2"]);
    await userEvent.keyboard("{Enter}");

    expect(suggestions()).not.toBeInTheDocument();
    expect(editor.querySelectorAll("p")).toHaveLength(2);
    expect(editor).toHaveTextContent("No tags yet. #java");
  });

  it("leaves out the open note's own tags", async () => {
    renderApp(await storeWithTags(), "/conspects/scripts");
    const editor = await textEditor();
    await userEvent.click(editor);
    caretAtEnd(editor);

    await userEvent.keyboard(" #jak");
    expect(suggestions()).not.toBeInTheDocument();
  });

  it("offers them in the Markdown editor too, not in code", async () => {
    renderApp(await storeWithTags(), "/conspects/draft", {
      ...DEFAULT_SETTINGS,
      defaultEditor: "markdown",
    });
    const source = await screen.findByRole("textbox", { name: "Markdown" });
    const view = sourceView(source);
    view.focus();
    view.dispatch({ selection: { anchor: view.state.doc.length } });

    // Inside inline code "#" is no tag.
    await userEvent.keyboard(" ``{ArrowLeft}#ja");
    expect(suggestions()).not.toBeInTheDocument();
    await userEvent.keyboard("{ArrowRight} #ja");
    expect(options().map(([name]) => name)).toEqual(["#JavaScript2", "#jakarta1", "#java1"]);
    await userEvent.keyboard("{ArrowDown}{Enter}");

    expect(suggestions()).not.toBeInTheDocument();
    expect(sourceValue(source)).toMatch(/No tags yet\. `#ja` #jakarta$/);
  });
});

describe("headings in the tree", () => {
  const MAPS = [
    "# Hash maps",
    "",
    "## Buckets",
    "",
    "### Load factor",
    "",
    "## Collisions",
    "",
    "#### Too deep",
    "",
    "```md",
    "# Not a heading",
    "```",
  ].join("\n");
  async function storeWithMaps() {
    const store = await newStore();
    await store.put(createNote(MAPS, daysAgo(1), "maps"));
    await store.put(createNote("# Plain\n\nNo headings.", daysAgo(2), "plain"));
    return store;
  }
  const tagTree = () => within(sidebar()).findByRole("navigation", { name: "Tags" });
  const shown: Settings = { ...DEFAULT_SETTINGS, treeHeadings: "shown" };

  it("lists a note's headings up to h3 under it, nested, folded until opened", async () => {
    renderApp(await storeWithMaps(), "/", shown);
    const tree = await tagTree();

    const toggle = await within(tree).findByRole("button", {
      name: "Show the headings of Hash maps",
    });
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    expect(within(tree).queryByRole("link", { name: "Buckets" })).not.toBeInTheDocument();
    // A note without headings is a plain row.
    expect(within(tree).getByRole("link", { name: "Plain" })).toHaveClass("tree-document");

    await userEvent.click(toggle);
    const buckets = within(tree).getByRole("link", { name: "Buckets" });
    // The title heading is the note's own row; the hash counts it.
    expect(buckets).toHaveAttribute("href", "/conspects/maps#heading-2");
    const loadFactor = within(tree).getByRole("link", { name: "Load factor" });
    expect(loadFactor).toHaveAttribute("href", "/conspects/maps#heading-3");
    expect(buckets.closest("li")).toContainElement(loadFactor);
    expect(within(tree).getByRole("link", { name: "Collisions" })).toHaveAttribute(
      "href",
      "/conspects/maps#heading-4",
    );
    expect(within(tree).queryByRole("link", { name: "Hash maps" })).toHaveAttribute(
      "href",
      "/conspects/maps",
    );
    expect(tree).not.toHaveTextContent("Too deep");
    expect(tree).not.toHaveTextContent("Not a heading");

    await userEvent.click(within(tree).getByRole("button", { name: "Collapse Buckets" }));
    expect(within(tree).queryByRole("link", { name: "Load factor" })).not.toBeInTheDocument();
  });

  it("opens the open note's outline, and the note at a heading followed", async () => {
    renderApp(await storeWithMaps(), "/conspects/maps", shown);
    const tree = await tagTree();

    expect(
      await within(tree).findByRole("button", { name: "Hide the headings of Hash maps" }),
    ).toHaveAttribute("aria-expanded", "true");
    await userEvent.click(within(tree).getByRole("link", { name: "Collisions" }));

    expect(await textEditor()).toHaveTextContent("Collisions");
    expect(within(tree).getByRole("link", { name: "Hash maps" })).toHaveAttribute(
      "aria-current",
      "page",
    );
  });

  it("walks the outline with the arrow keys like folders", async () => {
    renderApp(await storeWithMaps(), "/", shown);
    const tree = await tagTree();
    const note = await within(tree).findByRole("link", { name: "Hash maps" });
    act(() => {
      note.focus();
    });

    await userEvent.keyboard("{ArrowRight}");
    expect(
      within(tree).getByRole("button", { name: "Hide the headings of Hash maps" }),
    ).toBeInTheDocument();
    await userEvent.keyboard("{ArrowRight}");
    expect(within(tree).getByRole("link", { name: "Buckets" })).toHaveFocus();
    await userEvent.keyboard("{ArrowDown}");
    const loadFactor = within(tree).getByRole("link", { name: "Load factor" });
    expect(loadFactor).toHaveFocus();
    await userEvent.keyboard("{ArrowLeft}");
    expect(within(tree).getByRole("link", { name: "Buckets" })).toHaveFocus();
    await userEvent.keyboard("{ArrowLeft}{ArrowLeft}");
    expect(loadFactor).not.toBeInTheDocument();
    expect(note).toHaveFocus();
    await userEvent.keyboard("{ArrowLeft}");
    expect(within(tree).queryByRole("link", { name: "Buckets" })).not.toBeInTheDocument();
  });

  it("keeps the notes flat by default, and always in Recent", async () => {
    renderApp(await storeWithMaps(), "/conspects/maps");
    const tree = await tagTree();

    expect(await within(tree).findByRole("link", { name: "Hash maps" })).toHaveClass(
      "tree-document",
    );
    expect(
      within(sidebar()).queryByRole("button", { name: /headings of/ }),
    ).not.toBeInTheDocument();
    expect(within(recentNav()).getByRole("link", { name: "Hash maps" })).toBeInTheDocument();
  });
});

describe("search", () => {
  async function storeWithNotes() {
    const store = await newStore();
    await store.put(
      createNote("# Hash maps\n\nBuckets and collisions.", new Date("2020-01-01"), "maps"),
    );
    await store.put(createNote("# Networking\n\nTCP handshakes.", new Date("2020-02-01"), "net"));
    await store.put(
      createNote("# Хеш-таблицы\n\nКоллизии и корзины.", new Date("2020-03-01"), "ru"),
    );
    return store;
  }

  it("opens with Ctrl+P, listing every note by recent edit", async () => {
    renderApp(await storeWithNotes(), "/settings");
    await screen.findByRole("heading", { level: 1, name: "Settings" });

    await userEvent.keyboard("{Control>}p{/Control}");

    expect(searchBox()).toHaveFocus();
    expect(await listTitles()).toEqual(["Хеш-таблицы", "Networking", "Hash maps"]);
  });

  it("keeps an open note until something is typed, and returns to it when cleared", async () => {
    renderApp(await storeWithNotes(), "/conspects/maps");
    const editor = await textEditor();
    await userEvent.click(editor);

    await userEvent.keyboard("{Control>}p{/Control}");
    expect(searchBox()).toHaveFocus();
    expect(await textEditor()).toHaveTextContent("Buckets and collisions.");
    expect(screen.queryByRole("list", { name: "Conspects" })).not.toBeInTheDocument();

    await userEvent.keyboard("tcp");
    await waitFor(async () => {
      expect(await listTitles()).toEqual(["Networking"]);
    });

    await userEvent.clear(searchBox());
    expect(await textEditor()).toHaveTextContent("Buckets and collisions.");
    expect(screen.queryByRole("list", { name: "Conspects" })).not.toBeInTheDocument();
  });

  it("keeps a new note when the search box is focused", async () => {
    renderApp(await storeWithNotes(), "/conspects/new");
    await textEditor();

    await userEvent.click(findBox());

    expect(await textEditor()).toBeInTheDocument();
    expect(screen.queryByRole("list", { name: "Conspects" })).not.toBeInTheDocument();
  });

  it("filters as you type and marks the matching fragments", async () => {
    renderApp(await storeWithNotes());
    await noteList();

    await userEvent.type(searchBox(), "collis");

    await waitFor(async () => {
      expect(await listTitles()).toEqual(["Hash maps"]);
    });
    const list = await noteList();
    expect(within(list).getByRole("link", { name: "Hash maps" })).toHaveAttribute(
      "href",
      "/conspects/maps",
    );
    expect(list.querySelector("mark")).toHaveTextContent("collisions");
  });

  it("finds and highlights Cyrillic text, in titles too", async () => {
    renderApp(await storeWithNotes());
    await noteList();

    await userEvent.type(searchBox(), "хеш");

    await waitFor(async () => {
      expect(await listTitles()).toEqual(["Хеш-таблицы"]);
    });
    const marks = [...(await noteList()).querySelectorAll("mark")].map((mark) => mark.textContent);
    expect(marks).toContain("Хеш");
  });

  it("blurs spoilers in the list and its search results, a tap showing one there", async () => {
    const store = await newStore();
    await store.put(createNote("# Keys\n\nThe ||abc123|| token", new Date("2020-01-01"), "k"));
    renderApp(store, "/");
    const list = await noteList();
    const spoiler = await within(list).findByRole("button", { name: "abc123" });
    expect(spoiler).toHaveClass("spoiler");

    await userEvent.click(spoiler);
    expect(spoiler).toHaveAttribute("data-revealed");
    expect(within(list).getByRole("link", { name: "Keys" })).toBeInTheDocument();

    cleanup();
    renderApp(store, "/?q=abc123");
    const found = await within(await noteList()).findByRole("button", { name: "abc123" });
    expect(found.querySelector("mark")).toHaveTextContent("abc123");
    expect(found).not.toHaveAttribute("data-revealed");
  });

  it("keeps the query in the URL", async () => {
    renderApp(await storeWithNotes(), "/?q=tcp");

    await waitFor(async () => {
      expect(await listTitles()).toEqual(["Networking"]);
    });
    expect(searchBox()).toHaveValue("tcp");
  });

  it("lists the best matches first for words, the newest first for tags alone", async () => {
    const store = await newStore();
    await store.put(
      createNote("# Raft\n\nConsensus. #distributed", new Date("2020-01-01"), "raft"),
    );
    await store.put(
      createNote("# Gossip\n\nUnlike raft, no leader. #distributed", new Date("2020-02-01"), "g"),
    );
    renderApp(store, "/?q=raft");

    // The title match ranks over a newer note that mentions the word once.
    await waitFor(async () => {
      expect(await listTitles()).toEqual(["Raft", "Gossip"]);
    });

    cleanup();
    renderApp(store, "/?q=%23distributed");
    await waitFor(async () => {
      expect(await listTitles()).toEqual(["Gossip", "Raft"]);
    });
  });

  it("combines words with tag filters that can be removed", async () => {
    const store = await newStore();
    await store.put(createNote("# Java maps\n\nhashmap #java", new Date("2020-01-02"), "j"));
    await store.put(createNote("# Go maps\n\nhashmap #go", new Date("2020-01-01"), "g"));
    renderApp(store, "/?q=hashmap%20%23java");

    await waitFor(async () => {
      expect(await listTitles()).toEqual(["Java maps"]);
    });

    const filters = screen.getByRole("list", { name: "Tag filters" });
    await userEvent.click(within(filters).getByRole("button", { name: "Remove #java filter" }));

    expect(searchBox()).toHaveValue("hashmap");
    await waitFor(async () => {
      expect(await listTitles()).toEqual(["Java maps", "Go maps"]);
    });
  });

  it("turns a typed tag into a chip once a space follows it, and Backspace removes it", async () => {
    const store = await newStore();
    await store.put(createNote("# Java maps\n\nhashmap #java", new Date("2020-01-02"), "j"));
    await store.put(createNote("# Go maps\n\nhashmap #go", new Date("2020-01-01"), "g"));
    renderApp(store, "/");

    await userEvent.type(searchBox(), "#jav");
    expect(screen.queryByRole("list", { name: "Tag filters" })).not.toBeInTheDocument();
    await userEvent.type(searchBox(), "a hash");
    expect(searchBox()).toHaveValue("hash");
    const filters = screen.getByRole("list", { name: "Tag filters" });
    expect(filters).toHaveTextContent("#java");
    await waitFor(async () => {
      expect(await listTitles()).toEqual(["Java maps"]);
    });

    await userEvent.clear(searchBox());
    await userEvent.keyboard("{Backspace}");
    expect(screen.queryByRole("list", { name: "Tag filters" })).not.toBeInTheDocument();
    await waitFor(async () => {
      expect(await listTitles()).toEqual(["Java maps", "Go maps"]);
    });
  });

  it("has no heading over the list or the results", async () => {
    renderApp(await storeWithNotes(), "/?q=tcp");

    await waitFor(async () => {
      expect(await listTitles()).toEqual(["Networking"]);
    });
    // Only a heading for screen readers.
    expect(screen.getByRole("heading", { level: 1, name: "Search results" })).toHaveClass(
      "visually-hidden",
    );
    expect(screen.queryByText("All notes")).not.toBeInTheDocument();
  });

  it("says when nothing matches", async () => {
    renderApp(await storeWithNotes(), "/?q=quantum");

    expect(
      await screen.findByRole("heading", { name: "No matching conspects" }),
    ).toBeInTheDocument();
  });

  it("finds a note saved after the index was built", async () => {
    const store = await storeWithNotes();
    await store.search(parseQuery("warm up"));
    await store.put(createNote("# Fresh\n\nnew words", new Date(), "fresh"));
    renderApp(store, "/?q=fresh");

    await waitFor(async () => {
      expect(await listTitles()).toEqual(["Fresh"]);
    });
  });

  it("searches the library from a note with Ctrl+P and opens results", async () => {
    renderApp(await storeWithNotes(), "/conspects/maps");
    await textEditor();

    await userEvent.keyboard("{Control>}p{/Control}");
    await userEvent.keyboard("tcp");
    await waitFor(async () => {
      expect(await listTitles()).toEqual(["Networking"]);
    });
    await userEvent.keyboard("{Enter}");

    expect(await textEditor()).toHaveTextContent("TCP handshakes.");
  });
  it("moves through two columns with the arrow keys", async () => {
    renderApp(await storeWithNotes());
    const list = await noteList();
    // The layout's two columns (jsdom lays nothing out).
    list.style.gridTemplateColumns = "320px 320px";
    const link = (name: string) => within(list).getByRole("link", { name });

    await userEvent.click(searchBox());
    await userEvent.keyboard("{ArrowDown}");
    expect(link("Хеш-таблицы")).toHaveFocus();
    await userEvent.keyboard("{ArrowRight}");
    expect(link("Networking")).toHaveFocus();
    // Nothing under it in the short last row: its last note.
    await userEvent.keyboard("{ArrowDown}");
    expect(link("Hash maps")).toHaveFocus();
    await userEvent.keyboard("{ArrowUp}");
    expect(link("Хеш-таблицы")).toHaveFocus();
    await userEvent.keyboard("{ArrowRight}{ArrowLeft}");
    expect(link("Хеш-таблицы")).toHaveFocus();
    await userEvent.keyboard("{ArrowUp}");
    expect(searchBox()).toHaveFocus();
  });

  it("moves through the results with ↑ and ↓, back to the search box from the first", async () => {
    renderApp(await storeWithNotes());
    const list = await noteList();
    const link = (name: string) => within(list).getByRole("link", { name });

    await userEvent.click(searchBox());
    await userEvent.keyboard("{ArrowDown}");
    expect(link("Хеш-таблицы")).toHaveFocus();
    await userEvent.keyboard("{ArrowDown}{ArrowDown}");
    expect(link("Hash maps")).toHaveFocus();
    await userEvent.keyboard("{ArrowDown}");
    expect(link("Hash maps")).toHaveFocus();
    await userEvent.keyboard("{ArrowUp}");
    expect(link("Networking")).toHaveFocus();
    await userEvent.keyboard("{ArrowUp}{ArrowUp}");
    expect(searchBox()).toHaveFocus();

    await userEvent.keyboard("{ArrowDown}{ArrowDown}{Enter}");
    expect(await textEditor()).toHaveTextContent("TCP handshakes.");
  });

  it("moves through the results with Tab, back to the search box with Shift+Tab", async () => {
    renderApp(await storeWithNotes());
    const list = await noteList();
    const link = (name: string) => within(list).getByRole("link", { name });

    await userEvent.click(searchBox());
    await userEvent.keyboard("ha");
    const [first = "", second = ""] = await waitFor(async () => {
      const titles = await listTitles();
      expect(titles).toHaveLength(2);
      return titles;
    });
    await userEvent.tab();
    expect(link(first)).toHaveFocus();
    await userEvent.tab();
    expect(link(second)).toHaveFocus();
    await userEvent.tab({ shift: true });
    expect(link(first)).toHaveFocus();
    await userEvent.tab({ shift: true });
    expect(searchBox()).toHaveFocus();
  });
});

describe("secrets", () => {
  async function secretSettings(secrets: Partial<Secrets> = {}): Promise<Settings> {
    return {
      ...DEFAULT_SETTINGS,
      secrets: {
        tags: ["secret"],
        hidden: false,
        pin: await hashPin("1234"),
        updated: null,
        ...secrets,
      },
    };
  }

  async function storeWithSecret() {
    const store = await newStore();
    await store.put(createNote("# Diary\n\nMy words #Secret", daysAgo(1), "diary"));
    await store.put(createNote("# Plans\n\nOpen words #work", daysAgo(2), "plans"));
    return store;
  }

  it("shows a secret conspect only after its PIN, and locks it again once left", async () => {
    const store = await storeWithSecret();
    renderApp(store, "/conspects/diary", await secretSettings());

    expect(await screen.findByRole("heading", { name: "Secret conspect" })).toBeInTheDocument();
    expect(screen.queryByText(/My words/)).not.toBeInTheDocument();
    expect(screen.queryByRole("textbox", { name: "Conspect text" })).not.toBeInTheDocument();

    const pin = screen.getByLabelText("PIN");
    expect(pin).toHaveFocus();
    await userEvent.type(pin, "1111");
    expect(await screen.findByRole("alert")).toHaveTextContent("Wrong PIN");
    expect(pin).toHaveValue("");

    await userEvent.type(pin, "12a34");
    expect(await textEditor()).toHaveTextContent("My words");

    await userEvent.click(within(sidebar()).getByRole("link", { name: "Plans" }));
    expect(await textEditor()).toHaveTextContent("Open words");
    await userEvent.click(within(sidebar()).getByRole("link", { name: "Diary" }));
    expect(await screen.findByRole("heading", { name: "Secret conspect" })).toBeInTheDocument();
  });

  it("offers no PIN reset on a device that does not sync", async () => {
    renderApp(await storeWithSecret(), "/conspects/diary", await secretSettings());
    await screen.findByRole("heading", { name: "Secret conspect" });
    expect(screen.queryByText("Forgot the PIN?")).not.toBeInTheDocument();
  });

  it("does nothing without a PIN", async () => {
    renderApp(await storeWithSecret(), "/conspects/diary", await secretSettings({ pin: null }));
    expect(await textEditor()).toHaveTextContent("My words");
  });

  it("lists a secret conspect by its title, without its text", async () => {
    renderApp(await storeWithSecret(), "/", await secretSettings());

    await waitFor(async () => {
      expect(await listTitles()).toEqual(["Diary", "Plans"]);
    });
    const list = await noteList();
    expect(within(list).getByText("Secret")).toHaveClass("secret-mark");
    expect(within(list).queryByText(/My words/)).not.toBeInTheDocument();
    expect(within(list).getByText(/Open words/)).toBeInTheDocument();

    cleanup();
    renderApp(await storeWithSecret(), "/?q=words", await secretSettings());
    await waitFor(async () => {
      expect(await listTitles()).toEqual(["Diary", "Plans"]);
    });
    expect(within(await noteList()).queryByText(/My/)).not.toBeInTheDocument();
  });

  it("leaves the secrets out of navigation when hidden, a search still finding them", async () => {
    renderApp(await storeWithSecret(), "/", await secretSettings({ hidden: true }));

    await waitFor(async () => {
      expect(await listTitles()).toEqual(["Plans"]);
    });
    expect(recentTitles()).toEqual(["Plans"]);
    const tree = await within(sidebar()).findByRole("navigation", { name: "Tags" });
    await waitFor(() => {
      expect(within(tree).getByRole("link", { name: "Work" })).toBeInTheDocument();
    });
    expect(within(tree).queryByRole("link", { name: "Secret" })).not.toBeInTheDocument();

    cleanup();
    renderApp(await storeWithSecret(), "/?q=%23secret", await secretSettings({ hidden: true }));
    await waitFor(async () => {
      expect(await listTitles()).toEqual(["Diary"]);
    });
  });

  it("sets a PIN in Settings, then opens the secret tags with it", async () => {
    const store = await newStore();
    render(
      <MemoryRouter initialEntries={["/settings"]}>
        <App store={store} saveSettings={(next) => store.saveSettings(next)} />
      </MemoryRouter>,
    );
    const group = screen.getByRole("region", { name: "Secrets" });
    expect(within(group).queryByRole("textbox", { name: "Secret tag" })).not.toBeInTheDocument();

    await userEvent.type(within(group).getByLabelText("New PIN"), "1234");
    await userEvent.type(within(group).getByLabelText("Repeat"), "4321");
    await userEvent.click(within(group).getByRole("button", { name: "Set PIN" }));
    expect(within(group).getByRole("alert")).toHaveTextContent("The two PINs differ.");
    await userEvent.clear(within(group).getByLabelText("Repeat"));
    await userEvent.type(within(group).getByLabelText("Repeat"), "1234");
    await userEvent.click(within(group).getByRole("button", { name: "Set PIN" }));

    const tag = await within(group).findByRole("textbox", { name: "Secret tag" });
    // Without sync, nothing can restore the PIN: the section says so.
    expect(within(group).getByRole("status")).toHaveTextContent(
      "The PIN is saved. Keep it in a safe place: if you lose it, it cannot be restored.",
    );
    await userEvent.type(tag, "two#tags{Enter}");
    expect(within(group).getByRole("alert")).toHaveTextContent("Write one tag");
    await userEvent.clear(tag);
    await userEvent.type(tag, "#Secret{Enter}");
    await userEvent.click(within(group).getByRole("checkbox", { name: "Hide in navigation" }));
    expect(within(group).getByRole("list", { name: "Secret tags" })).toHaveTextContent("#secret");

    await waitFor(async () => {
      const saved = (await store.loadSettings()).secrets;
      expect(saved).toMatchObject({ tags: ["secret"], hidden: true });
    });
    const { pin } = (await store.loadSettings()).secrets;
    expect(pin && (await pinMatches("1234", pin))).toBe(true);

    // Folded again, the tags open only with the PIN.
    await userEvent.click(within(group).getByRole("button", { name: "Fold" }));
    expect(within(group).queryByRole("list", { name: "Secret tags" })).not.toBeInTheDocument();
    expect(within(group).getByLabelText("PIN")).toHaveAccessibleDescription(
      "Enter the PIN to show it.",
    );
    expect(within(group).queryByText("Forgot the PIN?")).not.toBeInTheDocument();
    await userEvent.type(within(group).getByLabelText("PIN"), "1234");
    expect(await within(group).findByRole("list", { name: "Secret tags" })).toBeInTheDocument();
  });

  it("changes the PIN inside the open section, without asking for it again", async () => {
    const store = await newStore();
    const settings = await secretSettings();
    render(
      <MemoryRouter initialEntries={["/settings"]}>
        <App
          store={store}
          initialSettings={settings}
          saveSettings={(next) => store.saveSettings(next)}
        />
      </MemoryRouter>,
    );
    const group = screen.getByRole("region", { name: "Secrets" });
    await userEvent.type(within(group).getByLabelText("PIN"), "1234");
    const form = await within(group).findByRole("form", { name: "Change PIN" });
    expect(within(form).queryByLabelText("Current PIN")).not.toBeInTheDocument();
    await userEvent.type(within(form).getByLabelText("New PIN"), "5678");
    await userEvent.type(within(form).getByLabelText("Repeat"), "5679");
    await userEvent.click(within(form).getByRole("button", { name: "Change PIN" }));
    expect(await within(form).findByRole("alert")).toHaveTextContent("The two PINs differ.");

    await userEvent.clear(within(form).getByLabelText("Repeat"));
    await userEvent.type(within(form).getByLabelText("Repeat"), "5678");
    await userEvent.click(within(form).getByRole("button", { name: "Change PIN" }));
    expect(await within(form).findByRole("status")).toHaveTextContent(
      "The PIN is saved. Keep it in a safe place: if you lose it, it cannot be restored.",
    );
    const { pin } = (await store.loadSettings()).secrets;
    expect(pin && (await pinMatches("5678", pin))).toBe(true);
  });

  it("disables Secrets inside the open section, keeping the tags", async () => {
    const store = await storeWithSecret();
    const settings = await secretSettings({ hidden: true });
    await store.saveSettings(settings);
    render(
      <MemoryRouter initialEntries={["/settings"]}>
        <App
          store={store}
          initialSettings={settings}
          saveSettings={(next) => store.saveSettings(next)}
        />
      </MemoryRouter>,
    );
    const group = screen.getByRole("region", { name: "Secrets" });
    await userEvent.type(within(group).getByLabelText("PIN"), "1234");
    await userEvent.click(await within(group).findByRole("button", { name: "Disable" }));
    expect(await within(group).findByRole("status")).toHaveTextContent("Secrets are disabled.");
    expect(within(group).getByRole("button", { name: "Set PIN" })).toBeInTheDocument();
    await waitFor(async () => {
      expect((await store.loadSettings()).secrets).toMatchObject({
        pin: null,
        tags: ["secret"],
        hidden: true,
      });
    });

    // No PIN, so nothing is secret: the conspect is back in navigation and opens as usual.
    await userEvent.click(await within(sidebar()).findByRole("link", { name: "Diary" }));
    expect(await textEditor()).toHaveTextContent("My words");
  });
});

describe("search in the note", () => {
  const maps = createNote(
    "# Hash maps\n\nA HashMap maps keys.\n\nTreeMap keeps them sorted.",
    new Date("2020-01-01"),
    "maps",
  );
  // A match is scrolled to the middle of what can be seen (`centreInView`).
  let scrollBy: ReturnType<typeof vi.fn>;
  beforeEach(() => {
    scrollBy = vi.fn();
    window.scrollBy = scrollBy as unknown as typeof window.scrollBy;
  });

  async function openMaps(settings?: Settings) {
    const store = await newStore();
    await store.put(maps);
    renderApp(store, "/conspects/maps", settings);
    return store;
  }

  const count = () => within(topBar()).getByRole("status");
  const marked = (root: ParentNode = document) =>
    [...root.querySelectorAll(".find-match")].map((match) => match.textContent);
  const current = () => document.querySelector(".find-current")?.textContent;

  it("marks the matches in the note and scrolls to the first", async () => {
    await openMaps();
    const editor = await textEditor();
    await userEvent.click(findBox());
    scrollBy.mockClear();

    await userEvent.keyboard("map");

    expect(marked(editor)).toEqual(["map", "Map", "map", "Map"]);
    expect(current()).toBe("map");
    expect(count()).toHaveTextContent("Match 1 of 4");
    expect(scrollBy).toHaveBeenCalled();
    // The note stays; the library is not searched.
    expect(screen.queryByRole("list", { name: "Conspects" })).not.toBeInTheDocument();
    expect(editor).toHaveTextContent("A HashMap maps keys.");
  });

  it("opens a note from the list's search with its words searched there, at the first match", async () => {
    const store = await newStore();
    await store.put(maps);
    renderApp(store, "/?q=treemap");
    const result = within(await noteList()).getByRole("link", { name: "Hash maps" });
    scrollBy.mockClear();

    await userEvent.click(result);

    const editor = await textEditor();
    // The marks come first; the count reaches the top bar a moment later.
    await waitFor(() => {
      expect(marked(editor)).toEqual(["TreeMap"]);
      expect(count()).toHaveTextContent("Match 1 of 1");
      expect(scrollBy).toHaveBeenCalled();
    });
    expect(findBox()).toHaveValue("treemap");
  });

  it("opens a note from the list with nothing searched in it", async () => {
    const store = await newStore();
    await store.put(maps);
    renderApp(store);
    await userEvent.click(within(await noteList()).getByRole("link", { name: "Hash maps" }));

    const editor = await textEditor();
    expect(findBox()).toHaveValue("");
    expect(marked(editor)).toEqual([]);
  });

  it("moves between the matches with ↓, ↑, Enter and the buttons, around the ends", async () => {
    await openMaps();
    const editor = await textEditor();
    await userEvent.click(findBox());
    await userEvent.keyboard("map");
    const selected = () =>
      [...editor.querySelectorAll(".find-match")].findIndex((match) =>
        match.classList.contains("find-current"),
      );

    await userEvent.keyboard("{ArrowDown}");
    expect(selected()).toBe(1);
    expect(findBox()).toHaveFocus();
    await userEvent.keyboard("{Enter}");
    expect(selected()).toBe(2);
    await userEvent.click(within(topBar()).getByRole("button", { name: "Next match" }));
    expect(selected()).toBe(3);
    expect(count()).toHaveTextContent("Match 4 of 4");
    await userEvent.keyboard("{ArrowDown}");
    expect(selected()).toBe(0);
    await userEvent.keyboard("{ArrowUp}");
    expect(selected()).toBe(3);
    await userEvent.keyboard("{Shift>}{Enter}{/Shift}");
    expect(selected()).toBe(2);
    await userEvent.click(within(topBar()).getByRole("button", { name: "Previous match" }));
    expect(selected()).toBe(1);
    expect(findBox()).toHaveFocus();
  });

  it("lets Tab leave the box, with or without matches", async () => {
    await openMaps();
    const editor = await textEditor();
    await userEvent.click(findBox());
    await userEvent.keyboard("queue");

    expect(marked(editor)).toEqual([]);
    expect(count()).toHaveTextContent("Match 0 of 0");
    expect(within(topBar()).getByRole("button", { name: "Next match" })).toBeDisabled();
    await userEvent.keyboard("{Tab}");
    expect(findBox()).not.toHaveFocus();

    await userEvent.click(findBox());
    await userEvent.clear(findBox());
    await userEvent.keyboard("map");
    expect(count()).toHaveTextContent("Match 1 of 4");
    await userEvent.keyboard("{Tab}");
    expect(findBox()).not.toHaveFocus();
    expect(count()).toHaveTextContent("Match 1 of 4");
  });

  it("opens with Ctrl+F from the editor; Ctrl+P searches the library instead", async () => {
    await openMaps();
    await userEvent.click(await textEditor());

    await userEvent.keyboard("{Control>}f{/Control}");
    expect(findBox()).toHaveFocus();
    await userEvent.keyboard("sorted");
    expect(current()).toBe("sorted");

    await userEvent.keyboard("{Control>}p{/Control}");
    expect(searchBox()).toHaveFocus();
    expect(searchBox()).toHaveValue("");
    // Leaving the box brings the note's search back.
    await userEvent.click(await textEditor());
    expect(findBox()).toHaveValue("sorted");
    expect(current()).toBe("sorted");
  });

  it("ends with the note: the list's search box is empty and nothing stays marked", async () => {
    await openMaps();
    await textEditor();
    await userEvent.click(findBox());
    await userEvent.keyboard("map");

    await userEvent.click(within(topBar()).getByRole("link", { name: "All conspects" }));
    expect(await listTitles()).toEqual(["Hash maps"]);
    expect(searchBox()).toHaveValue("");

    await userEvent.click(within(await noteList()).getByRole("link", { name: "Hash maps" }));
    expect(await textEditor()).toHaveTextContent("A HashMap maps keys.");
    expect(findBox()).toHaveValue("");
    expect(marked()).toEqual([]);
  });

  it("searches the Markdown source in Markdown mode, frontmatter and marks included", async () => {
    await openMaps({ ...DEFAULT_SETTINGS, defaultEditor: "markdown" });
    const source = await screen.findByRole("textbox", { name: "Markdown" });

    await userEvent.click(findBox());
    await userEvent.keyboard("# hash");

    expect(marked(source)).toEqual(["# Hash"]);
    expect(count()).toHaveTextContent("Match 1 of 1");
  });

  it("follows the note as it changes, and keeps the matches when the mode is switched", async () => {
    await openMaps();
    const editor = await textEditor();
    await userEvent.click(findBox());
    await userEvent.keyboard("keys");
    expect(count()).toHaveTextContent("Match 1 of 1");

    await userEvent.click(editor);
    caretAtEnd(editor);
    await userEvent.keyboard(" More keys.");
    expect(marked(editor)).toEqual(["keys", "keys"]);

    await userEvent.keyboard("{Control>}/{/Control}");
    const source = await screen.findByRole("textbox", { name: "Markdown" });
    expect(marked(source)).toEqual(["keys", "keys"]);
    expect(count()).toHaveTextContent("Match 1 of 2");
  });

  it("counts the matches in a note shown rendered", async () => {
    const store = await newStore();
    await store.put(
      createNote(
        "# Maps\n\n| Map | Order |\n| --- | --- |\n| TreeMap | sorted |",
        new Date("2020-01-01"),
        "table",
      ),
    );
    renderApp(store, "/conspects/table");
    await screen.findByRole("table");

    await userEvent.click(findBox());
    await userEvent.keyboard("map");

    // "Maps" is the page's title, not repeated in the text: the table's two.
    expect(count()).toHaveTextContent("Match 1 of 2");
  });
});

describe("settings and the top bar", () => {
  afterEach(() => {
    applyLanguage("system");
  });

  function renderWithSettings(
    store: NoteStore,
    path: string,
    settings?: Settings,
    checkForRelease?: CheckForRelease,
  ) {
    render(
      <MemoryRouter initialEntries={[path]}>
        <App
          store={store}
          saveSettings={(next) => store.saveSettings(next)}
          {...(settings ? { initialSettings: settings } : {})}
          checkForRelease={checkForRelease}
        />
      </MemoryRouter>,
    );
  }

  it("edits the app's .konspecterignore in a text box and keeps it", async () => {
    const store = await newStore();
    renderWithSettings(store, "/settings");

    const rules = screen.getByRole("textbox", { name: "Rules (.konspecterignore)" });
    expect(rules).toHaveValue(DEFAULT_IGNORE);
    const save = screen.getByRole("button", { name: "Save" });
    expect(save).toBeDisabled();

    await userEvent.clear(rules);
    await userEvent.type(rules, "drafts/{Enter}");
    await userEvent.click(save);
    expect(await screen.findByText("Saved.")).toBeInTheDocument();
    expect(save).toBeDisabled();
    expect(await store.loadSettings()).toMatchObject({ ignore: "drafts/\n" });

    await userEvent.click(screen.getByRole("button", { name: "Restore default" }));
    expect(rules).toHaveValue(DEFAULT_IGNORE);
    expect(save).toBeEnabled();
  });

  it("names tags with a capital first letter, or as written", async () => {
    const store = await newStore();
    await store.put(createNote("# N\n\n#новые_технологии", new Date(), "n"));
    renderWithSettings(store, "/settings");

    const tree = await within(sidebar()).findByRole("navigation", { name: "Tags" });
    expect(await within(tree).findByRole("link", { name: "Новые технологии" })).toBeInTheDocument();
    await userEvent.selectOptions(
      screen.getByRole("combobox", { name: "Tag names" }),
      "As written in conspects",
    );
    expect(await within(tree).findByRole("link", { name: "новые технологии" })).toBeInTheDocument();
    await waitFor(async () => {
      expect(await store.loadSettings()).toMatchObject({ tagNames: "as-written" });
    });
  });

  it("shows the notes' headings in the tree once they are turned on", async () => {
    const store = await newStore();
    await store.put(createNote("# Maps\n\n## Buckets", new Date(), "maps"));
    renderWithSettings(store, "/settings");

    const tree = await within(sidebar()).findByRole("navigation", { name: "Tags" });
    expect(await within(tree).findByRole("link", { name: "Maps" })).toHaveClass("tree-document");
    const headings = screen.getByRole("radiogroup", { name: "Headings in the sidebar" });
    expect(within(headings).getByRole("radio", { name: "Hidden" })).toBeChecked();
    await userEvent.click(within(headings).getByRole("radio", { name: "Shown" }));
    expect(
      await within(tree).findByRole("button", { name: "Show the headings of Maps" }),
    ).toBeInTheDocument();
    await waitFor(async () => {
      expect(await store.loadSettings()).toMatchObject({ treeHeadings: "shown" });
    });
  });

  it("lets the desktop app stop checking for new versions, and keeps it", async () => {
    const store = await newStore();
    renderWithSettings(store, "/settings", undefined, () => Promise.resolve(null));

    const versions = screen.getByRole("radiogroup", { name: "New versions" });
    expect(within(versions).getByRole("radio", { name: "Check daily" })).toBeChecked();
    await userEvent.click(within(versions).getByRole("radio", { name: "Don't check" }));
    await waitFor(async () => {
      expect(await store.loadSettings()).toMatchObject({ updateCheck: "off" });
    });
  });

  it("checks for a new version on request, even with the daily check off", async () => {
    const off: Settings = { ...DEFAULT_SETTINGS, updateCheck: "off" };
    const answers = [
      () => Promise.resolve(null),
      () => Promise.reject(new Error("offline")),
      () =>
        Promise.resolve({
          version: "0.9.0",
          url: "https://github.com/konspecter/konspecter/releases/tag/v0.9.0",
        }),
    ];
    const check = vi.fn(() => (answers.shift() ?? (() => Promise.resolve(null)))());
    const logged = vi.spyOn(console, "error").mockImplementation(() => undefined);
    renderWithSettings(await newStore(), "/settings", off, check);

    const button = screen.getByRole("button", { name: "Check now" });
    await userEvent.click(button);
    expect(await screen.findByText("This is the latest version.")).toBeInTheDocument();
    await userEvent.click(button);
    expect(await screen.findByText("Could not reach GitHub. Try again later.")).toBeInTheDocument();
    await userEvent.click(button);
    expect(await screen.findByText("Konspecter 0.9.0 is available.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Download" })).toBeInTheDocument();
    expect(check).toHaveBeenCalledTimes(3);
    logged.mockRestore();
  });

  it("asks nothing about new versions outside the desktop app", async () => {
    renderWithSettings(await newStore(), "/settings");
    expect(screen.queryByRole("radiogroup", { name: "New versions" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Check now" })).not.toBeInTheDocument();
  });

  it("switches the interface language at once and keeps it", async () => {
    const store = await newStore();
    renderWithSettings(store, "/settings");

    await userEvent.selectOptions(screen.getByRole("combobox", { name: "Language" }), "Русский");

    expect(screen.getByRole("heading", { level: 1, name: "Настройки" })).toBeInTheDocument();
    const russianSidebar = screen.getByRole("complementary", { name: "Боковая панель" });
    expect(within(russianSidebar).getByRole("link", { name: "Настройки" })).toBeInTheDocument();
    expect(document.documentElement.lang).toBe("ru");
    const language = screen.getByRole("combobox", { name: "Язык" });
    expect(language).toHaveValue("ru");
    await waitFor(async () => {
      expect(await store.loadSettings()).toMatchObject({ language: "ru" });
    });

    await userEvent.selectOptions(language, "Как в системе");
    expect(screen.getByRole("heading", { level: 1, name: "Settings" })).toBeInTheDocument();
    expect(document.documentElement.lang).toBe("en");
  });

  it("highlights the editing area unless turned off", async () => {
    const store = await newStore();
    renderWithSettings(store, "/settings");

    expect(document.documentElement.dataset.editingArea).toBe("highlighted");
    await userEvent.click(screen.getByRole("radio", { name: "Plain" }));
    expect(document.documentElement.dataset.editingArea).toBe("plain");
  });

  it("applies and saves the theme and text size immediately", async () => {
    const store = await newStore();
    renderWithSettings(store, "/settings");
    expect(document.documentElement.dataset.theme).toBe("system");

    await userEvent.click(screen.getByRole("radio", { name: "Dark" }));
    await userEvent.click(screen.getByRole("radio", { name: "Larger" }));

    expect(document.documentElement.dataset.theme).toBe("dark");
    expect(document.documentElement.style.getPropertyValue("--font-scale")).toBe("1.3");
    expect(screen.getByRole("radio", { name: "Dark" })).toBeChecked();
    expect(await store.loadSettings()).toMatchObject({ theme: "dark", fontScale: 1.3 });
  });

  it("toggles the theme from the top bar and keeps it", async () => {
    const store = await newStore();
    renderWithSettings(store, "/");

    const toggle = topBarButton("Dark theme");
    expect(toggle).toHaveAttribute("aria-pressed", "false");
    await userEvent.click(toggle);

    expect(document.documentElement.dataset.theme).toBe("dark");
    expect(toggle).toHaveAttribute("aria-pressed", "true");
    await waitFor(async () => {
      expect(await store.loadSettings()).toMatchObject({ theme: "dark" });
    });
    await userEvent.click(toggle);
    expect(document.documentElement.dataset.theme).toBe("light");
  });

  it("switches the open note between Text and Markdown from the top bar, and keeps the mode", async () => {
    const store = await newStore();
    await store.put(javaNote);
    renderWithSettings(store, "/conspects/java");

    await textEditor();
    expect(topBarButton("Markdown")).toHaveAttribute("aria-pressed", "false");
    const source = await markdownEditor();

    expect(sourceValue(source)).toBe(javaNote.markdown);
    expect(topBarButton("Markdown")).toHaveAttribute("aria-pressed", "true");
    await waitFor(async () => {
      expect(await store.loadSettings()).toMatchObject({ defaultEditor: "markdown" });
    });

    await userEvent.click(within(sidebar()).getByRole("link", { name: "New conspect" }));
    expect(await screen.findByRole("textbox", { name: "Markdown" })).toBeInTheDocument();
    expect(screen.queryByRole("textbox", { name: "Conspect text" })).not.toBeInTheDocument();
  });

  it("opens editors in the default mode chosen in settings", async () => {
    const store = await newStore();
    renderWithSettings(store, "/settings");

    await userEvent.click(screen.getByRole("radio", { name: "Markdown" }));
    await userEvent.click(within(sidebar()).getByRole("link", { name: "New conspect" }));

    expect(await screen.findByRole("textbox", { name: "Markdown" })).toBeInTheDocument();
  });

  it("passes the reading position behaviour to notes", async () => {
    const store = await newStore();
    await store.put(javaNote);
    await store.saveReadingPosition("java", 0.5);
    Object.defineProperty(document.documentElement, "scrollHeight", {
      configurable: true,
      value: 3000,
    });
    renderWithSettings(store, "/conspects/java", { ...DEFAULT_SETTINGS, readingPosition: "ask" });

    expect(await screen.findByText("You were 50% through this conspect.")).toBeInTheDocument();
  });

  it("shows whether notes are stored persistently and can ask for it", async () => {
    let persisted = false;
    Object.defineProperty(navigator, "storage", {
      configurable: true,
      value: {
        persisted: () => Promise.resolve(persisted),
        persist: () => {
          persisted = true;
          return Promise.resolve(true);
        },
      },
    });
    renderWithSettings(await newStore(), "/settings");

    expect(await screen.findByText(/the browser may clear them/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Keep my conspects on this device" }));

    expect(await screen.findByText(/stored persistently on this device/)).toBeInTheDocument();
    Object.defineProperty(navigator, "storage", { configurable: true, value: undefined });
  });

  it("shows an error but keeps the change when saving fails", async () => {
    const store = await newStore();
    vi.spyOn(store, "saveSettings").mockRejectedValueOnce(new Error("Read-only"));
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    renderWithSettings(store, "/settings");

    await userEvent.click(screen.getByRole("radio", { name: "Light" }));

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Could not save settings: Oops, something went wrong. They apply until you reload.",
    );
    expect(document.documentElement.dataset.theme).toBe("light");
  });

  it("lists the keyboard shortcuts", async () => {
    renderWithSettings(await newStore(), "/settings");

    const section = screen.getByRole("region", { name: "Keyboard shortcuts" });
    // One row per action, with every key that does it.
    expect(section).toHaveTextContent("Ctrl+Por/Search");
    expect(section).toHaveTextContent("Ctrl+NornNew conspect");
    expect(section).toHaveTextContent("Ctrl+,Settings");
  });
});

describe("the dates a save writes", () => {
  it("appear in the Markdown source at once, next to what is typed", async () => {
    const store = await newStore();
    const settings: Settings = { ...DEFAULT_SETTINGS, defaultEditor: "markdown" };
    renderApp(store, "/conspects/new", settings);
    const source = await screen.findByRole("textbox", { name: "Markdown" });

    setSourceValue(source, "# Dated\n\nbody");
    await waitFor(async () => {
      const notes = await store.list();
      expect(notes).toHaveLength(1);
      expect(sourceValue(source)).toBe(notes[0]?.markdown);
    });
  });
});

describe("a new note's first line", () => {
  async function typedNote(keys: string, settings?: Settings) {
    const store = await newStore();
    renderApp(store, "/conspects/new", settings);
    const box = await screen.findByRole("textbox", {
      name: settings?.defaultEditor === "markdown" ? "Markdown" : "Conspect text",
    });
    await userEvent.click(box);
    await userEvent.keyboard(keys);
    let markdown = "";
    await waitFor(async () => {
      const [note] = await store.list();
      markdown = note?.markdown ?? "";
      expect(markdown).toContain("milk");
    });
    return parseDocument(markdown).body;
  }

  it("becomes the title when it is short and Enter ends it", async () => {
    expect(await typedNote("Shopping list{Enter}milk")).toBe("# Shopping list\n\nmilk");
  });

  it("stays text when it is long", async () => {
    const long = "A first line that is far too long to be taken as the note title";
    expect(await typedNote(`${long}{Enter}milk`)).toBe(`${long}\n\nmilk`);
  });

  it("becomes the title in Markdown mode too", async () => {
    const settings: Settings = { ...DEFAULT_SETTINGS, defaultEditor: "markdown" };
    expect(await typedNote("Shopping list{Enter}milk", settings)).toBe("# Shopping list\nmilk");
  });
});

describe("note details", () => {
  const details = () => within(sidebar()).queryByRole("region", { name: "Details" });

  it("shows the open note's details in the sidebar, and only on the note page", async () => {
    const store = await newStore();
    await store.put(
      createNote(
        "---\nauthor: Ann\n---\n# Maps\n\nHash maps and trees. #java#collections",
        daysAgo(1),
        "maps",
      ),
    );
    renderApp(store, "/conspects/maps");

    await textEditor();
    const region = await within(sidebar()).findByRole("region", { name: "Details" });
    expect(region).toHaveTextContent("Created");
    expect(region).toHaveTextContent("7 words");
    // A chain is listed as its separate tags.
    expect(within(region).getByRole("link", { name: "#java" })).toHaveAttribute(
      "href",
      "/?q=%23java",
    );
    expect(within(region).getByRole("link", { name: "#collections" })).toHaveAttribute(
      "href",
      "/?q=%23collections",
    );
    expect(region).toHaveTextContent("AuthorAnn");
    const actions = within(region).getByRole("group", { name: "Conspect actions" });
    expect(within(actions).getByRole("button", { name: "Delete" })).toHaveAttribute(
      "title",
      "Delete",
    );

    await userEvent.click(within(sidebar()).getByRole("link", { name: "Maps" }));
    await userEvent.click(within(sidebar()).getByRole("link", { name: "Settings" }));
    expect(details()).not.toBeInTheDocument();
  });

  it("shows a new note's details before it is saved", async () => {
    renderApp(await newStore(), "/conspects/new");

    const region = await within(sidebar()).findByRole("region", { name: "Details" });
    expect(region).toHaveTextContent("Not saved yet");
    expect(within(region).getByRole("button", { name: "Properties" })).toBeInTheDocument();
    expect(within(region).queryByRole("button", { name: "Delete" })).not.toBeInTheDocument();
  });
});

describe("the antenna", () => {
  it("transmits while a change is being saved, then rests", async () => {
    const store = await newStore();
    await store.put(javaNote);
    renderApp(store, "/conspects/java");

    const box = await textEditor();
    await userEvent.click(box);
    caretAtEnd(box);
    await userEvent.keyboard("!");

    expect(antenna()).toHaveAttribute("data-active", "true");
    expect(antenna()).toHaveAccessibleName("Saving and syncing");
    await stored(store, "java", (markdown) => markdown.includes("array.!"));
    await waitFor(
      () => {
        expect(antenna()).toHaveAttribute("data-active", "false");
      },
      { timeout: 3000 },
    );
  });
});

describe("sync", () => {
  function syncFor(store: NoteStore, server: FakeServer) {
    return new SyncEngine(store, {
      fetch: server.fetch,
      scheduler: { set: () => null, clear: () => undefined },
      isOnline: () => true,
    });
  }

  it("connects from settings, shows the status and disconnects", async () => {
    const store = await newStore();
    await store.put(javaNote);
    const server = new FakeServer();
    const sync = syncFor(store, server);
    render(
      <MemoryRouter initialEntries={["/settings"]}>
        <App store={store} sync={sync} />
      </MemoryRouter>,
    );

    await userEvent.clear(screen.getByLabelText("Server URL"));
    await userEvent.type(screen.getByLabelText("Server URL"), "https://sync.example.com");
    await userEvent.type(screen.getByLabelText("Access token"), "ksp_ada");
    await userEvent.click(screen.getByRole("button", { name: "Connect" }));
    await userEvent.type(await screen.findByLabelText("Encryption passphrase"), TEST_PASSPHRASE);
    await userEvent.click(screen.getByRole("button", { name: "Unlock" }));

    expect(await screen.findByText(/Up to date/)).toBeInTheDocument();
    expect(screen.getByText("ada@example.com")).toBeInTheDocument();
    expect(server.notes.has("java")).toBe(true);

    await userEvent.click(screen.getByRole("button", { name: "Disconnect" }));
    expect(await screen.findByRole("button", { name: "Connect" })).toBeInTheDocument();
  });

  it("takes the PIN set on another device, and sends one set here (ADR-035)", async () => {
    const store = await newStore();
    await store.put(createNote("# Diary\n\nMy words #Secret", daysAgo(1), "diary"));
    const server = new FakeServer();
    await server.writeSecrets({
      tags: ["secret"],
      hidden: false,
      pin: await hashPin("1234"),
      updated: "2026-12-14T10:00:00.000Z",
    });
    const sync = new SyncEngine(store, {
      fetch: server.fetch,
      scheduler: { set: () => null, clear: () => undefined },
      isOnline: () => true,
      secrets: {
        read: async () => (await store.loadSettings()).secrets,
        async write(secrets) {
          await store.saveSettings({ ...(await store.loadSettings()), secrets });
        },
      },
    });
    const open = vi.spyOn(window, "open").mockReturnValue(null);
    render(
      <MemoryRouter initialEntries={["/conspects/diary"]}>
        <App store={store} sync={sync} saveSettings={(next) => store.saveSettings(next)} />
      </MemoryRouter>,
    );
    expect(await textEditor()).toHaveTextContent("My words");

    await act(async () => {
      await sync.connect({ serverUrl: "https://sync.example.com", token: "ksp_ada" });
      await sync.unlock(TEST_PASSPHRASE);
    });

    expect(await screen.findByRole("heading", { name: "Secret conspect" })).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Forgot the PIN?" }));
    expect(open).toHaveBeenCalledWith(
      "https://sync.example.com/settings#secrets",
      "_blank",
      "noopener",
    );
    open.mockRestore();

    // Hidden in navigation here: the change is stamped and goes to the account.
    await userEvent.click(within(sidebar()).getByRole("link", { name: "Settings" }));
    const group = await screen.findByRole("region", { name: "Secrets" });
    expect(within(group).getByRole("button", { name: "Forgot the PIN?" })).toBeInTheDocument();
    await userEvent.type(within(group).getByLabelText("PIN"), "1234");
    await userEvent.click(
      await within(group).findByRole("checkbox", { name: "Hide in navigation" }),
    );
    await act(() => sync.syncNow());
    expect(server.secretsInside).toMatchObject({ tags: ["secret"], hidden: true });
    expect(server.secretsInside?.updated).not.toBe("2026-12-14T10:00:00.000Z");

    // With sync the site resets a lost PIN, so a new one comes without a warning.
    const change = within(group).getByRole("form", { name: "Change PIN" });
    await userEvent.type(within(change).getByLabelText("New PIN"), "5678");
    await userEvent.type(within(change).getByLabelText("Repeat"), "5678");
    await userEvent.click(within(change).getByRole("button", { name: "Change PIN" }));
    expect(await within(change).findByRole("status")).toHaveTextContent(/^The PIN is saved\.$/);

    // Disabled here, the PIN leaves the account, and so every device.
    await userEvent.click(within(group).getByRole("button", { name: "Disable" }));
    expect(await within(group).findByRole("status")).toHaveTextContent("Secrets are disabled.");
    await act(() => sync.syncNow());
    expect(server.secretsInside).toMatchObject({ pin: null, tags: ["secret"], hidden: true });
  });

  it("offers sync on the mobile app's welcome, opening settings on it", async () => {
    vi.stubGlobal("Capacitor", { isNativePlatform: () => true });
    const scrolled = vi.fn<(this: Element) => void>(function (this: Element) {});
    Element.prototype.scrollIntoView = scrolled;
    try {
      const store = await newStore();
      render(
        <MemoryRouter>
          <App store={store} sync={syncFor(store, new FakeServer())} />
        </MemoryRouter>,
      );

      const welcome = await screen.findByRole("region", { name: "Welcome to Konspecter" });
      await userEvent.click(within(welcome).getByRole("link", { name: "Sync" }));

      const heading = await screen.findByRole("heading", { level: 2, name: "Sync" });
      expect(scrolled.mock.contexts).toEqual([heading.closest("section")]);
    } finally {
      vi.unstubAllGlobals();
      Reflect.deleteProperty(Element.prototype, "scrollIntoView");
    }
  });

  it("explains a failed connection", async () => {
    const store = await newStore();
    render(
      <MemoryRouter initialEntries={["/settings"]}>
        <App store={store} sync={syncFor(store, new FakeServer())} />
      </MemoryRouter>,
    );

    await userEvent.clear(screen.getByLabelText("Server URL"));
    await userEvent.type(screen.getByLabelText("Server URL"), "https://sync.example.com");
    await userEvent.type(screen.getByLabelText("Access token"), "ksp_wrong");
    await userEvent.click(screen.getByRole("button", { name: "Connect" }));

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Could not connect: a valid bearer token is required",
    );
  });

  it("shows held-back notes in the top bar", async () => {
    const store = await newStore();
    const server = new FakeServer();
    const sync = syncFor(store, server);
    await store.put(createNote("x".repeat(2000), new Date(), "huge"));
    await sync.connect({ serverUrl: "https://sync.example.com", token: "ksp_ada" });
    await sync.unlock(TEST_PASSPHRASE);
    render(
      <MemoryRouter>
        <App store={store} sync={sync} />
      </MemoryRouter>,
    );

    expect(
      await within(topBar()).findByRole("link", { name: "Sync: 1 not synced" }),
    ).toHaveAttribute("href", "/settings");
  });

  it("keeps an edit made while a sync replaced the note: the later edit wins", async () => {
    const store = await newStore();
    await store.put(javaNote);
    // Synced: the server's version may replace it.
    await store.markPushed("java", { revision: 1, markdown: javaNote.markdown });
    renderApp(store, "/conspects/java");
    await textEditor();
    const editor = await markdownEditor();
    setSourceValue(editor, "# My edit");

    await store.applyRemote({
      id: "java",
      markdown: "# From another device",
      revision: 7,
      deleted: false,
    });

    await waitFor(
      async () => {
        expect((await store.get("java"))?.markdown).toContain("# My edit");
      },
      { timeout: 3000 },
    );
    expect(await store.list()).toHaveLength(1);
    expect(screen.queryByRole("note")).not.toBeInTheDocument();
  });
});

describe("file mode", () => {
  async function folderApp(path = "/", { followTitles = false } = {}) {
    const folder = new FakeFolder();
    const store = new FolderStore(folder, await newStore(), { graceMs: 5, followTitles });
    return {
      folder,
      store,
      render: () => {
        renderApp(store, path);
      },
    };
  }

  it("lists, opens and edits Markdown files", async () => {
    const { folder, render: show } = await folderApp();
    folder.edit("java.md", "# Java\n\nCollections. #java");
    show();

    await userEvent.click(within(await noteList()).getByRole("link", { name: "Java" }));
    expect(await textEditor()).toHaveTextContent("Collections. #java");

    const source = await markdownEditor();
    setSourceValue(source, "# Java\n\nStreams too.");

    await waitFor(() => {
      expect(folder.files.get("java.md")?.text).toContain("Streams too.");
    });
  });

  it("creates a file for a new note and trashes deleted ones", async () => {
    const { folder, render: show } = await folderApp("/conspects/new");
    show();

    await userEvent.type(await textEditor(), "# Fresh idea{Enter}Body");
    await waitFor(() => {
      expect(folder.files.has("fresh-idea.md")).toBe(true);
    });

    await userEvent.click(await screen.findByRole("button", { name: "Delete" }));
    const dialog = screen.getByRole("alertdialog", { name: "Delete this conspect?" });
    expect(dialog).toHaveTextContent("will be moved to the system trash");
    await userEvent.click(within(dialog).getByRole("button", { name: "Delete" }));
    expect(
      await screen.findByRole("heading", { name: "Welcome to Konspecter" }),
    ).toBeInTheDocument();
    expect(folder.trashed).toEqual(["fresh-idea.md"]);
  });

  it("updates the list and the open note when files change on disk", async () => {
    const { folder, store, render: show } = await folderApp("/conspects/live.md");
    folder.edit("live.md", "# Live\n\nfirst version");
    await store.watch();
    show();
    expect(await textEditor()).toHaveTextContent("first version");

    folder.edit("live.md", "# Live\n\nsaved in Vim");
    folder.notify({ paths: ["live.md"], rescan: false });

    await waitFor(async () => {
      expect(await textEditor()).toHaveTextContent("saved in Vim");
    });
  });

  it("follows a note whose file was renamed", async () => {
    const { folder, store, render: show } = await folderApp("/conspects/old.md");
    folder.edit("old.md", "# Moving");
    await store.watch();
    show();
    expect(await textEditor()).toHaveTextContent("Moving");

    folder.move("old.md", "archive/new.md");
    folder.notify({ paths: ["old.md", "archive/new.md"], rescan: false });

    await waitFor(() => {
      const link = within(recentNav()).getByRole("link", { name: "Moving" });
      expect(link).toHaveAttribute("href", "/conspects/archive%2Fnew.md");
      expect(link).toHaveAttribute("aria-current", "page");
    });
    expect(await textEditor()).toHaveTextContent("Moving");
  });

  it("renames the open note's file after its title, and the editing goes on", async () => {
    const { folder, render: show } = await folderApp("/conspects/test.md", { followTitles: true });
    folder.edit("test.md", "# Test\n\nBody");
    show();

    const editor = await markdownEditor();
    setSourceValue(editor, "# Hello мир!\n\nBody");
    await waitFor(() => {
      expect([...folder.files.keys()]).toEqual(["hello-mir.md"]);
    });
    await waitFor(() => {
      const link = within(recentNav()).getByRole("link", { name: "Hello мир!" });
      expect(link).toHaveAttribute("href", "/conspects/hello-mir.md");
      expect(link).toHaveAttribute("aria-current", "page");
    });

    // The same editor keeps saving, now to the renamed file.
    expect(editor).toBeInTheDocument();
    setSourceValue(editor, "# Hello мир!\n\nMore");
    await waitFor(() => {
      expect(folder.files.get("hello-mir.md")?.text).toContain("More");
    });
    expect([...folder.files.keys()]).toEqual(["hello-mir.md"]);
  });

  it("keeps file names when titles change, unless the setting says otherwise", async () => {
    const { folder, render: show } = await folderApp("/conspects/test.md");
    folder.edit("test.md", "# Test");
    show();

    setSourceValue(await markdownEditor(), "# Hello мир!");
    await waitFor(() => {
      expect(folder.files.get("test.md")?.text).toContain("Hello мир!");
    });
    expect([...folder.files.keys()]).toEqual(["test.md"]);
  });

  it("opens a note in the external editor", async () => {
    const { folder, render: show } = await folderApp("/conspects/ext.md");
    folder.edit("ext.md", "# External");
    show();

    await userEvent.click(await screen.findByRole("button", { name: "Open in external editor" }));
    await userEvent.click(screen.getByRole("button", { name: "Show in folder" }));

    expect(folder.opened).toEqual(["ext.md"]);
    expect(folder.revealed).toEqual(["ext.md"]);
  });

  it("writes an edit over a file changed on disk meanwhile: the later edit wins", async () => {
    const { folder, store, render: show } = await folderApp("/conspects/race.md");
    folder.edit("race.md", "# Race\n\noriginal");
    await store.watch();
    show();
    await textEditor();
    const editor = await markdownEditor();
    setSourceValue(editor, "# Race\n\nmy edit");

    folder.edit("race.md", "# Race\n\nsaved in VS Code");
    folder.notify({ paths: ["race.md"], rescan: false });

    await waitFor(
      () => {
        expect(folder.files.get("race.md")?.text).toContain("my edit");
      },
      { timeout: 3000 },
    );
    expect([...folder.files.keys()]).toEqual(["race.md"]);
    expect(screen.queryByText(/conflict copy/)).not.toBeInTheDocument();
  });

  it("writes over a change another program made just before saving", async () => {
    const { folder, render: show } = await folderApp("/conspects/race.md");
    folder.edit("race.md", "# Race\n\noriginal");
    show();
    await textEditor();
    const editor = await markdownEditor();
    // Written by another program, not yet reported by the watcher.
    folder.edit("race.md", "# Race\n\nunreported change");
    setSourceValue(editor, "# Race\n\nmy edit");

    await waitFor(
      () => {
        expect(folder.files.get("race.md")?.text).toContain("my edit");
      },
      { timeout: 3000 },
    );
    expect([...folder.files.keys()]).toEqual(["race.md"]);
  });

  describe("folders following tags", () => {
    async function reformatApp(path = "/") {
      const folder = new FakeFolder();
      folder.edit("x.md", "# X\n\n#java");
      folder.edit("java/placed.md", "# Placed\n\n#java");
      const desktop = await desktopLibrary([{ id: "a", path: "/Users/ada/Notes", files: folder }]);
      const show = () => desktop.show(path);
      return { folder, show };
    }
    const question = () =>
      screen.findByRole("alertdialog", { name: "Reformat your local files collection?" });

    it("asks once whether to reformat, and moves files with tags into their folders", async () => {
      const { folder, show } = await reformatApp();
      show();

      expect(await question()).toHaveTextContent(
        "1 conspect with tags is elsewhere and would move into its tags' folder.",
      );
      await userEvent.click(screen.getByRole("button", { name: "Reformat" }));
      await waitFor(() => {
        expect([...folder.files.keys()].sort()).toEqual(["java/placed.md", "java/x.md"]);
      });

      cleanup();
      folder.edit("y.md", "# Y\n\n#go");
      show();
      await listTitles();
      expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
    });

    it("keeps the files as they are when told so, until reformatted from settings", async () => {
      const { folder, show } = await reformatApp("/settings");
      show();

      await userEvent.click(within(await question()).getByRole("button", { name: "Keep as is" }));
      expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
      expect(folder.files.has("x.md")).toBe(true);

      await userEvent.click(screen.getByRole("button", { name: "Reformat the folders…" }));
      await userEvent.click(within(await question()).getByRole("button", { name: "Reformat" }));
      expect(
        await screen.findByText("Moved 1 conspect into its tags' folder."),
      ).toBeInTheDocument();
      expect(folder.files.has("java/x.md")).toBe(true);

      await userEvent.click(screen.getByRole("button", { name: "Reformat the folders…" }));
      expect(
        await screen.findByText("Every conspect with tags is in its tags' folder already."),
      ).toBeInTheDocument();
    });
  });

  it("edits the folder's .konspecterignore, and the list follows it", async () => {
    const folder = new FakeFolder();
    folder.edit("note.md", "# Note");
    folder.edit("drafts/draft.md", "# Draft");
    folder.edit(".hidden/secret.md", "# Secret");
    const { library: store, show } = await desktopLibrary([
      { id: "a", path: "/Users/ada/Notes", files: folder },
    ]);
    show("/settings");

    const rules = await screen.findByRole("textbox", { name: "Rules (.konspecterignore)" });
    expect(rules).toHaveValue(DEFAULT_IGNORE);
    expect(screen.getByText(/Kept in the folder as/)).toBeInTheDocument();

    await userEvent.clear(rules);
    await userEvent.type(rules, "drafts/");
    await userEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(await screen.findByText("Saved.")).toBeInTheDocument();
    expect(folder.ignoreFile).toBe("drafts/");
    expect((await store.list()).map((note) => note.id).sort()).toEqual([
      "a/.hidden/secret.md",
      "a/note.md",
    ]);
  });

  it("shows the folder in settings, and adds another", async () => {
    const { add, show } = await desktopLibrary([{ id: "a", path: "/Users/ada/Konspecter" }]);
    show("/settings");

    const table = await screen.findByRole("table");
    expect(
      within(table)
        .getAllByRole("columnheader")
        .map((cell) => cell.textContent),
    ).toEqual(["Path", "Date added", "Actions"]);
    expect(within(table).getByRole("cell", { name: "/Users/ada/Konspecter" })).toBeInTheDocument();
    expect(screen.getByText(/Sync covers every folder/)).toBeInTheDocument();
    // One folder: nothing to choose for new conspects.
    expect(screen.queryByRole("radiogroup", { name: "New conspects" })).not.toBeInTheDocument();
    const fileNames = screen.getByRole("combobox", { name: "File names" });
    expect(fileNames).toHaveDisplayValue("Keep the name when the title changes");
    await userEvent.selectOptions(fileNames, "Rename the file after the title");
    expect(fileNames).toHaveDisplayValue("Rename the file after the title");
    expect(
      screen.queryByRole("button", { name: "Import into the app library" }),
    ).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Add folder…" }));
    expect(add).toHaveBeenCalled();
  });
});

describe("synced folders on the web", () => {
  it("shows the folders the conspects are filed in as roots, and files a new one there", async () => {
    const store = await newStore();
    await store.create("---\ntags: [lang]\n---\n# Go", new Date(), { folder: "Work" });
    await store.create("# Java", new Date(), { folder: "Konspecter" });
    await store.create("# Loose", new Date());
    const roots = await NoteRoots.open(store);
    render(
      <MemoryRouter>
        <App store={store} roots={roots} />
      </MemoryRouter>,
    );

    const tree = () => within(sidebar()).getByRole("navigation", { name: "Tags" });
    await within(tree()).findByRole("button", { name: "Work" });
    expect(
      within(tree())
        .getAllByRole("button", { expanded: true })
        .filter((button) => button.classList.contains("tree-root"))
        .map((button) => button.textContent),
    ).toEqual(["Konspecter", "Work", "Not in a folder"]);
    const work = within(tree()).getByRole("button", { name: "Work" }).closest("li");
    expect(await within(work ?? tree()).findByRole("link", { name: "Lang" })).toBeInTheDocument();

    await userEvent.pointer({
      keys: "[MouseRight]",
      target: within(tree()).getByRole("button", { name: "Work" }),
    });
    await userEvent.click(screen.getByRole("menuitem", { name: "New conspect here" }));
    await userEvent.type(await textEditor(), "Standup");
    await waitFor(async () => {
      const notes = await store.list();
      expect(notes.find((note) => note.markdown.includes("Standup"))?.folder).toBe("Work");
    });
  });

  it("disconnects a folder from its root's menu once confirmed, and the tree is one again", async () => {
    const store = await newStore();
    await store.create("# Go", new Date(), { folder: "Work" });
    await store.create("# Plans", new Date(), { folder: "Plans" });
    const roots = await NoteRoots.open(store);
    render(
      <MemoryRouter>
        <App store={store} roots={roots} />
      </MemoryRouter>,
    );
    const tree = () => within(sidebar()).getByRole("navigation", { name: "Tags" });
    const plans = await within(tree()).findByRole("button", { name: "Plans" });

    await userEvent.pointer({ keys: "[MouseRight]", target: plans });
    await userEvent.click(screen.getByRole("menuitem", { name: "Disconnect…" }));
    const dialog = screen.getByRole("alertdialog", { name: "Disconnect Plans?" });
    expect(dialog).toHaveTextContent("If no computer has the folder, its conspects are lost.");
    await userEvent.click(within(dialog).getByRole("button", { name: "Disconnect" }));

    await waitFor(() => {
      expect(within(tree()).queryByRole("button", { name: "Plans" })).not.toBeInTheDocument();
    });
    expect(within(tree()).queryByRole("button", { name: "Work" })).not.toBeInTheDocument();
    expect((await store.list()).map((note) => note.folder)).toEqual(["Work"]);
  });
});

describe("several folders", () => {
  const home = () => {
    const files = new FakeFolder();
    files.edit("lang/java.md", "# Java\n\n#lang");
    files.edit("diary.md", "# Diary");
    return files;
  };
  const work = () => {
    const files = new FakeFolder();
    files.edit("lang/go.md", "# Go\n\n#lang");
    files.edit("plans.md", "# Plans");
    return files;
  };
  const twoFolders = (homeFiles = home(), workFiles = work()) =>
    desktopLibrary([
      { id: "a", path: "/Users/ada/Konspecter", files: homeFiles },
      { id: "b", path: "/Users/ada/Work", files: workFiles },
    ]);
  const tree = () => within(sidebar()).getByRole("navigation", { name: "Tags" });
  const root = (name: string) => within(tree()).getByRole("button", { name, expanded: true });

  it("shows no root for a single folder", async () => {
    const { show } = await desktopLibrary([
      { id: "a", path: "/Users/ada/Konspecter", files: home() },
    ]);
    show();

    expect(await within(sidebar()).findByRole("link", { name: "Lang" })).toBeInTheDocument();
    expect(within(tree()).queryByRole("button", { name: "Konspecter" })).not.toBeInTheDocument();
  });

  it("puts every folder at the root, with its own tags and notes, folding each", async () => {
    const { show } = await twoFolders();
    show();

    await waitFor(() => {
      expect(within(tree()).getAllByRole("link", { name: "Lang" })).toHaveLength(2);
    });
    const homeRoot = root("Konspecter").closest("li");
    const workRoot = root("Work").closest("li");
    if (!homeRoot || !workRoot) throw new Error("no roots");
    expect(within(homeRoot).getByRole("link", { name: "Diary" })).toBeInTheDocument();
    expect(within(homeRoot).queryByRole("link", { name: "Plans" })).not.toBeInTheDocument();
    expect(within(workRoot).getByRole("link", { name: "Plans" })).toBeInTheDocument();

    await userEvent.click(root("Work"));
    expect(within(workRoot).queryByRole("link", { name: "Plans" })).not.toBeInTheDocument();
    expect(localStorage.getItem("konspecter.sidebar.roots")).toBe(JSON.stringify(["b"]));
  });

  it("walks from a root into its tree with the arrow keys, and back", async () => {
    const { show } = await twoFolders();
    show();

    await waitFor(() => {
      expect(within(tree()).getAllByRole("link", { name: "Lang" })).toHaveLength(2);
    });
    root("Konspecter").focus();
    await userEvent.keyboard("{ArrowRight}");
    const lang = within(root("Konspecter").closest("li") ?? tree()).getByRole("link", {
      name: "Lang",
    });
    expect(lang).toHaveFocus();
    await userEvent.keyboard("{ArrowLeft}");
    expect(root("Konspecter")).toHaveFocus();
    await userEvent.keyboard("{ArrowLeft}");
    expect(
      within(tree()).getByRole("button", { name: "Konspecter", expanded: false }),
    ).toHaveFocus();
  });

  it("shows a root's folder in the file manager from its context menu", async () => {
    const { reveal, show } = await twoFolders();
    show();

    const workRoot = await within(tree()).findByRole("button", { name: "Work" });
    await userEvent.pointer({ keys: "[MouseRight]", target: workRoot });
    const menu = screen.getByRole("menu", { name: "Work" });
    await userEvent.click(within(menu).getByRole("menuitem", { name: /^Show in / }));
    expect(reveal).toHaveBeenCalledWith("b");
  });

  it("offers every folder operation in a root's context menu", async () => {
    const { add, remove, show } = await twoFolders();
    show();
    const openMenu = async () => {
      const workRoot = await within(tree()).findByRole("button", { name: /^Work/ });
      await userEvent.pointer({ keys: "[MouseRight]", target: workRoot });
      return screen.getByRole("menu");
    };

    expect(
      within(await openMenu())
        .getAllByRole("menuitem")
        .map((item) => item.textContent),
    ).toEqual([
      "New conspect here",
      expect.stringMatching(/^Show in /),
      "Alias…",
      "Ignored files…",
      "Reformat…",
      "Add folder…",
      "Disconnect…",
    ]);
    await userEvent.keyboard("{Escape}");

    // The alias names the root.
    await userEvent.click(within(await openMenu()).getByRole("menuitem", { name: "Alias…" }));
    await userEvent.type(screen.getByRole("textbox", { name: "Alias" }), "Job{Enter}");
    expect(await within(tree()).findByRole("button", { name: "Job" })).toBeInTheDocument();

    // The folder's ignore rules, saved to its file.
    const jobMenu = async () => {
      await userEvent.pointer({
        keys: "[MouseRight]",
        target: within(tree()).getByRole("button", { name: "Job" }),
      });
      return screen.getByRole("menu");
    };
    await userEvent.click(
      within(await jobMenu()).getByRole("menuitem", { name: "Ignored files…" }),
    );
    const rules = await screen.findByRole("textbox", { name: /^Rules/ });
    expect(rules).toHaveValue(DEFAULT_IGNORE);
    await userEvent.type(rules, "drafts/");
    await userEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => {
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    });

    // Nothing to reformat: it says so.
    await userEvent.click(within(await jobMenu()).getByRole("menuitem", { name: "Reformat…" }));
    expect(await screen.findByRole("dialog", { name: "Job" })).toHaveTextContent(
      "Every conspect with tags is in its tags' folder already.",
    );
    await userEvent.click(screen.getByRole("button", { name: "Close" }));

    await userEvent.click(within(await jobMenu()).getByRole("menuitem", { name: "Add folder…" }));
    expect(add).toHaveBeenCalledTimes(1);

    // Disconnecting asks first.
    await userEvent.click(within(await jobMenu()).getByRole("menuitem", { name: "Disconnect…" }));
    await userEvent.click(
      within(screen.getByRole("alertdialog")).getByRole("button", { name: "Disconnect" }),
    );
    expect(remove).toHaveBeenCalledWith("b");
  });

  it("makes a new conspect in the folder whose menu asked for it", async () => {
    const { library, show } = await twoFolders();
    show();

    const workRoot = await within(tree()).findByRole("button", { name: "Work" });
    await userEvent.pointer({ keys: "[MouseRight]", target: workRoot });
    await userEvent.click(screen.getByRole("menuitem", { name: "New conspect here" }));
    await userEvent.type(await textEditor(), "Standup");
    await waitFor(async () => {
      const notes = await library.list();
      expect(notes.find((note) => note.markdown.includes("Standup"))?.id).toMatch(/^b\//);
    });
  });

  it("adds a folder from the sidebar, and says why one was refused", async () => {
    const { add, show } = await twoFolders();
    show();

    await userEvent.click(within(sidebar()).getByRole("button", { name: "Add folder" }));
    expect(add).toHaveBeenCalledTimes(1);

    add.mockRejectedValueOnce(new FolderError("folder_overlaps", "overlaps"));
    await userEvent.click(within(sidebar()).getByRole("button", { name: "Add folder" }));
    expect(await within(sidebar()).findByRole("alert")).toHaveTextContent(
      "This folder is inside a connected folder, or holds one.",
    );
  });

  it("lists the folders in settings, removes one only when confirmed, and names one", async () => {
    const { remove, show } = await twoFolders();
    show("/settings");

    const table = await screen.findByRole("table");
    const rows = within(table).getAllByRole("row").slice(1);
    expect(rows.map((row) => within(row).getAllByRole("cell")[0]?.textContent)).toEqual([
      "/Users/ada/Konspecter",
      "/Users/ada/Work",
    ]);

    await userEvent.click(within(table).getByRole("button", { name: "Disconnect Work" }));
    const dialog = screen.getByRole("alertdialog", { name: "Disconnect Work?" });
    expect(dialog).toHaveTextContent("No file is deleted: the files in /Users/ada/Work stay");
    expect(dialog).toHaveTextContent("disconnected on all your devices");
    await userEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));
    expect(remove).not.toHaveBeenCalled();
    await userEvent.click(within(table).getByRole("button", { name: "Disconnect Work" }));
    await userEvent.click(
      within(screen.getByRole("alertdialog")).getByRole("button", { name: "Disconnect" }),
    );
    expect(remove).toHaveBeenCalledWith("b");

    await userEvent.click(within(table).getByRole("button", { name: "Alias… Work" }));
    const naming = screen.getByRole("dialog", { name: "Alias for Work" });
    await userEvent.type(within(naming).getByRole("textbox", { name: "Alias" }), "Job");
    await userEvent.click(within(naming).getByRole("button", { name: "Save" }));
    expect(await within(table).findByText("Job")).toBeInTheDocument();
    expect(within(tree()).getByRole("button", { name: "Job" })).toBeInTheDocument();
  });

  it("makes a new conspect in the open conspect's folder", async () => {
    const workFiles = work();
    const { show } = await twoFolders(home(), workFiles);
    show("/conspects/b%2Fplans.md");
    expect(await textEditor()).toHaveTextContent("Plans");

    await userEvent.click(within(sidebar()).getByRole("link", { name: "New conspect" }));
    await userEvent.type(await textEditor(), "# Sprint{Enter}Body");

    await waitFor(() => {
      expect(workFiles.files.has("sprint.md")).toBe(true);
    });
  });

  it("asks where a new conspect goes when set to", async () => {
    const workFiles = work();
    const { show } = await twoFolders(home(), workFiles);
    show("/conspects/new", { ...DEFAULT_SETTINGS, newNoteFolder: "ask" });

    const chooser = await screen.findByRole("dialog", {
      name: "Where should the new conspect go?",
    });
    await userEvent.click(within(chooser).getByRole("button", { name: /Work/ }));
    await userEvent.type(await textEditor(), "# Retro{Enter}Body");

    await waitFor(() => {
      expect(workFiles.files.has("retro.md")).toBe(true);
    });
  });

  it("offers the choice for new conspects in settings", async () => {
    const { show } = await twoFolders();
    show("/settings");

    const choice = await screen.findByRole("radiogroup", { name: "New conspects" });
    expect(within(choice).getByRole("radio", { name: "Open conspect's folder" })).toBeChecked();
  });

  it("asks for a folder first when none is connected", async () => {
    const { add, show } = await desktopLibrary([]);
    show();

    const welcome = await screen.findByRole("region", { name: "Welcome to Konspecter" });
    expect(welcome).toHaveTextContent("Add a folder to start");
    expect(
      within(welcome).queryByRole("link", { name: "Create your first conspect" }),
    ).not.toBeInTheDocument();
    await userEvent.click(within(welcome).getByRole("button", { name: "Add a folder…" }));
    expect(add).toHaveBeenCalled();

    cleanup();
    show("/conspects/new");
    expect(await screen.findByText(/Add a folder first/)).toBeInTheDocument();
  });

  it("names the file after its folder in the details", async () => {
    const { show } = await twoFolders();
    show("/conspects/b%2Flang%2Fgo.md");

    expect(await screen.findByText("Work/lang/go.md")).toBeInTheDocument();
  });
});

describe("import and export", () => {
  it("imports .md files from settings and reports the result", async () => {
    const store = await newStore();
    renderApp(store, "/settings");

    // Bypass the picker's filter to check the app's own validation.
    const user = userEvent.setup({ applyAccept: false });
    await user.upload(screen.getByLabelText("Import .md files…"), [
      new File(["# Imported\n\nfrom disk"], "imported.md", { type: "text/markdown" }),
      new File(["no"], "notes.txt"),
    ]);

    expect(await screen.findByText("Imported 1 conspect, 1 not imported.")).toBeInTheDocument();
    expect(screen.getByText("notes.txt: not a Markdown file")).toBeInTheDocument();
    expect((await store.list())[0]?.markdown).toContain("from disk");
  });

  it("exports the library as a ZIP and a note as a .md file", async () => {
    const store = await newStore();
    await store.put(recentJavaNote);
    const downloads: string[] = [];
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (
      this: HTMLAnchorElement,
    ) {
      downloads.push(this.download);
    });
    URL.createObjectURL = () => "blob:export";
    URL.revokeObjectURL = () => undefined;
    renderApp(store, "/settings");

    await userEvent.click(screen.getByRole("button", { name: "Export all (.zip)" }));
    expect(
      await screen.findByText("Exported 1 conspect as konspecter-conspects.zip."),
    ).toBeInTheDocument();

    await userEvent.click(within(recentNav()).getByRole("link", { name: "Java Collections" }));
    await userEvent.click(await screen.findByRole("button", { name: "Download .md" }));

    expect(downloads).toEqual(["konspecter-conspects.zip", "Java Collections.md"]);
  });
});

describe("backup and recovery", () => {
  async function storeWithCorruptedRecord() {
    databaseCount += 1;
    const name = `app-test-${String(databaseCount)}`;
    const store = await openNoteStore(name);
    await store.put(javaNote);
    const raw = await openDB(name);
    await raw.put("notes", { id: "bad", markdown: 42 }, "bad");
    raw.close();
    return store;
  }

  it("keeps the list usable and points to recovery", async () => {
    renderApp(await storeWithCorruptedRecord());

    expect(await listTitles()).toEqual(["Java Collections"]);
    const banner = await screen.findByRole("note");
    expect(banner).toHaveTextContent("Some stored conspects could not be read");
    expect(within(banner).getByRole("link")).toHaveAttribute("href", "/settings");
  });

  it("lets unreadable records be downloaded, then removed", async () => {
    const store = await storeWithCorruptedRecord();
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => undefined);
    URL.createObjectURL = () => "blob:records";
    URL.revokeObjectURL = () => undefined;
    renderApp(store, "/settings");

    const alert = await screen.findByText(/1 stored record could not be read/);
    expect(alert).toBeInTheDocument();
    const remove = screen.getByRole("button", { name: "Remove them" });
    expect(remove).toBeDisabled();

    await userEvent.click(screen.getByRole("button", { name: "Download them (.json)" }));
    await userEvent.click(remove);

    expect(await screen.findByText("Unreadable records removed.")).toBeInTheDocument();
    expect(await store.unreadableRecords()).toEqual([]);
    expect(await store.list()).toHaveLength(1);
  });

  it("rebuilds the indexes on request", async () => {
    const store = await newStore();
    await store.put(createNote("#java", new Date(), "n1"));
    renderApp(store, "/settings");

    await userEvent.click(screen.getByRole("button", { name: "Rebuild indexes" }));

    expect(await screen.findByText("Indexes rebuilt from 1 conspect.")).toBeInTheDocument();
  });
});

describe("onboarding", () => {
  it("welcomes a new user and can add an example note", async () => {
    const store = await newStore();
    renderApp(store);

    const welcome = await screen.findByRole("region", { name: "Welcome to Konspecter" });
    expect(
      within(welcome).getByRole("link", { name: "Create your first conspect" }),
    ).toHaveAttribute("href", "/conspects/new");
    // Sync is offered on the mobile app only.
    expect(within(welcome).queryByRole("link", { name: "Sync" })).not.toBeInTheDocument();
    await userEvent.click(within(welcome).getByRole("button", { name: "Add an example conspect" }));

    await waitFor(() => {
      expect(document.title).toBe("Welcome to Konspecter · Konspecter");
    });
    // The example opens in the text editor, and its tags reach the sidebar.
    expect(await textEditor()).toHaveTextContent("Headings and lists");
    const tree = await within(sidebar()).findByRole("navigation", { name: "Tags" });
    expect(await within(tree).findByRole("link", { name: "Konspecter" })).toBeInTheDocument();
  });

  it("shows the first keys, and ? for the rest", async () => {
    renderApp(await newStore());

    const welcome = await screen.findByRole("region", { name: "Welcome to Konspecter" });
    expect(welcome).toHaveTextContent("Keys to start with. ? shows them all.");
    expect(
      within(welcome)
        .getAllByRole("definition")
        .map((row) => row.textContent),
    ).toEqual([
      "Search",
      "Search in the open conspect",
      "New conspect",
      "Show or hide the sidebar",
      "Switch between the text editor and Markdown",
    ]);
    // On the web there is no folder to choose.
    expect(within(welcome).queryByRole("button", { name: /folder/ })).not.toBeInTheDocument();
  });

  it("shows the desktop's folder, and can add another", async () => {
    const { add, show } = await desktopLibrary([{ id: "a", path: "/Users/ada/Konspecter" }]);
    show();

    const welcome = await screen.findByRole("region", { name: "Welcome to Konspecter" });
    expect(welcome).toHaveTextContent(
      "Your conspects are kept as Markdown files in /Users/ada/Konspecter. Add another folder",
    );
    await userEvent.click(within(welcome).getByRole("button", { name: "Add a folder…" }));
    expect(add).toHaveBeenCalled();
  });

  it("says why adding a folder failed", async () => {
    const { add, show } = await desktopLibrary([]);
    add.mockRejectedValueOnce(new Error("dialog crashed"));
    const logged = vi.spyOn(console, "error").mockImplementation(() => undefined);
    show();

    const welcome = await screen.findByRole("region", { name: "Welcome to Konspecter" });
    await userEvent.click(within(welcome).getByRole("button", { name: "Add a folder…" }));
    expect(await within(welcome).findByRole("alert")).toHaveTextContent(
      "Oops, something went wrong.",
    );
    expect(logged).toHaveBeenCalled();
    logged.mockRestore();
  });

  it("points to the settings in the case the sentence needs", async () => {
    // As main.tsx does before the first render.
    applyLanguage("ru");
    try {
      const store = await newStore();
      renderApp(store, "/", { ...DEFAULT_SETTINGS, language: "ru" });

      const welcome = await screen.findByRole("region", { name: "Добро пожаловать в Konspecter" });
      expect(welcome).toHaveTextContent("или папку в Настройках, там же");
      expect(within(welcome).getByRole("link", { name: "Настройках" })).toHaveAttribute(
        "href",
        "/settings",
      );
    } finally {
      applyLanguage("system");
    }
  });
});

describe("keyboard shortcuts", () => {
  it("opens a new note with Ctrl+N and settings with Ctrl+, from anywhere", async () => {
    const store = await newStore();
    await store.put(javaNote);
    renderApp(store, "/conspects/java");
    await userEvent.click(await textEditor());

    await userEvent.keyboard("{Control>},{/Control}");
    expect(screen.getByRole("heading", { level: 1, name: "Settings" })).toBeInTheDocument();

    await userEvent.keyboard("{Control>}n{/Control}");
    expect(await textEditor()).toHaveFocus();
    expect(await textEditor()).toHaveTextContent("");
  });

  it("toggles the sidebar with Ctrl+\\: in to the open note when shown, back to the editor", async () => {
    const store = await newStore();
    await store.put(recentJavaNote);
    renderApp(store, "/conspects/java");
    await userEvent.click(await textEditor());

    await userEvent.keyboard("{Control>}\\{/Control}");
    expect(screen.queryByRole("complementary", { name: "Sidebar" })).not.toBeInTheDocument();
    expect(await textEditor()).toHaveFocus();
    await userEvent.keyboard("{Control>}\\{/Control}");
    expect(sidebar()).toBeVisible();
    expect(within(recentNav()).getByRole("link", { name: "Java Collections" })).toHaveFocus();
    await userEvent.keyboard("{Control>}\\{/Control}");
    expect(screen.queryByRole("complementary", { name: "Sidebar" })).not.toBeInTheDocument();
    expect(await textEditor()).toHaveFocus();
  });

  it("switches between the text and Markdown editors with Ctrl+/, the caret following", async () => {
    const store = await newStore();
    await store.put(javaNote);
    renderApp(store, "/conspects/java");
    await userEvent.click(await textEditor());

    await userEvent.keyboard("{Control>}/{/Control}");
    const source = await screen.findByRole("textbox", { name: "Markdown" });
    expect(source).toHaveFocus();
    expect(topBarButton("Markdown")).toHaveAttribute("aria-pressed", "true");
    await userEvent.keyboard("{Control>}/{/Control}");
    expect(await textEditor()).toHaveFocus();
    // Only the switch: CodeMirror's own Mod-/ (comment the line) did not run.
    expect(await store.get("java")).toEqual(javaNote);
  });

  it("starts another new note on Ctrl+N from a new note", async () => {
    const store = await newStore();
    renderApp(store, "/conspects/new");
    await userEvent.type(await textEditor(), "# First{Enter}one");
    await waitFor(async () => {
      expect(await store.list()).toHaveLength(1);
    });

    await userEvent.keyboard("{Control>}n{/Control}");

    await waitFor(async () => {
      expect(await textEditor()).toHaveTextContent("");
    });
    expect(await store.list()).toHaveLength(1);
  });

  it("navigates with single keys, but not while typing", async () => {
    const store = await newStore();
    await store.put(javaNote);
    renderApp(store, "/conspects/java");
    const editor = await textEditor();
    await userEvent.click(editor);
    caretAtEnd(editor);

    await userEvent.keyboard("n/");
    expect(await textEditor()).toBe(editor);
    expect(editor).toHaveTextContent("dynamic array.n/");
    expect(findBox()).not.toHaveFocus();

    await userEvent.click(within(sidebar()).getByRole("link", { name: "Settings" }));
    await userEvent.keyboard("/");
    expect(searchBox()).toHaveFocus();
    expect(await listTitles()).toHaveLength(1);
  });

  it("never goes anywhere with Escape: not from the editor, a search or Settings", async () => {
    const store = await newStore();
    await store.put(javaNote);
    renderApp(store);
    await userEvent.click(searchBox());
    await userEvent.keyboard("java");
    await userEvent.click(within(await noteList()).getByRole("link", { name: /Java Collections/ }));
    await userEvent.click(await textEditor());

    await userEvent.keyboard("{Escape}");
    expect(await textEditor()).toHaveTextContent("ArrayList");

    await userEvent.click(within(sidebar()).getByRole("link", { name: "Settings" }));
    await screen.findByRole("heading", { level: 1, name: "Settings" });
    await userEvent.keyboard("{Escape}");
    expect(screen.getByRole("heading", { level: 1, name: "Settings" })).toBeInTheDocument();
  });

  it("leaves Escape to dialogs and the search box", async () => {
    const store = await newStore();
    await store.put(javaNote);
    renderApp(store, "/conspects/java", { ...DEFAULT_SETTINGS, defaultEditor: "markdown" });
    const source = await screen.findByRole("textbox", { name: "Markdown" });

    await userEvent.click(screen.getByRole("button", { name: "Delete" }));
    await userEvent.keyboard("{Escape}");
    expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();

    await userEvent.click(findBox());
    await userEvent.keyboard("{Escape}");
    expect(findBox()).not.toHaveFocus();

    // Ctrl+F is the top bar's search, not CodeMirror's panel.
    await userEvent.click(source);
    await userEvent.keyboard("{Control>}f{/Control}");
    expect(findBox()).toHaveFocus();
    expect(document.querySelector(".cm-search")).toBeNull();
    await userEvent.keyboard("{Escape}");
    expect(findBox()).not.toHaveFocus();

    expect(screen.getByRole("textbox", { name: "Markdown" })).toBeInTheDocument();
    expect(await store.get("java")).toEqual(javaNote);
  });

  it("shows the shortcuts dialog and closes it with Escape", async () => {
    renderApp(await newStore());

    await userEvent.keyboard("?");
    const dialog = await screen.findByRole("dialog", { name: "Keyboard shortcuts" });
    expect(dialog).toHaveTextContent("New conspect");
    expect(dialog).toHaveTextContent("Ctrl+P");
    expect(within(dialog).getByRole("button", { name: "Close" })).toHaveFocus();

    await userEvent.keyboard("{Escape}");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();

    // The close button (an icon in the dialog's corner) closes it too.
    await userEvent.keyboard("?");
    const reopened = await screen.findByRole("dialog", { name: "Keyboard shortcuts" });
    await userEvent.click(within(reopened).getByRole("button", { name: "Close" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });
});

describe("the window's width", () => {
  // A window that can be made narrow and wide again.
  let narrow = false;
  const listeners = new Set<EventListener>();
  beforeEach(() => {
    narrow = false;
    vi.stubGlobal("matchMedia", (query: string): Partial<MediaQueryList> => ({
      get matches() {
        return narrow && query === "(max-width: 760px)";
      },
      media: query,
      addEventListener: (_type: string, listener: EventListener) => {
        listeners.add(listener);
      },
      removeEventListener: (_type: string, listener: EventListener) => {
        listeners.delete(listener);
      },
    }));
    vi.stubGlobal("scrollTo", vi.fn());
  });
  afterEach(() => {
    listeners.clear();
    vi.unstubAllGlobals();
  });

  const resize = (to: "narrow" | "wide") => {
    act(() => {
      narrow = to === "narrow";
      for (const listener of listeners) listener(new Event("change"));
    });
  };
  const sidebarShown = () => screen.queryByRole("complementary", { name: "Sidebar" }) !== null;
  async function renderWindow(desktop: boolean) {
    render(
      <MemoryRouter>
        <App store={await newStore()} desktop={desktop} />
      </MemoryRouter>,
    );
    await screen.findByRole("complementary", { name: "Sidebar" });
  }

  it("hides the shown sidebar in the desktop app when the window is made narrow, and shows it again", async () => {
    await renderWindow(true);
    expect(sidebarShown()).toBe(true);

    resize("narrow");
    expect(sidebarShown()).toBe(false);
    resize("wide");
    expect(sidebarShown()).toBe(true);
    expect(localStorage.getItem("konspecter.sidebar")).not.toBe("closed");
  });

  it("keeps the sidebar hidden at every width once it is hidden", async () => {
    await renderWindow(true);
    await userEvent.click(within(sidebar()).getByRole("button", { name: "Hide sidebar" }));

    resize("narrow");
    expect(sidebarShown()).toBe(false);
    resize("wide");
    expect(sidebarShown()).toBe(false);
  });

  it("leaves the sidebar as it is in a browser", async () => {
    await renderWindow(false);

    resize("narrow");
    expect(sidebarShown()).toBe(true);
  });
});

describe("small screens", () => {
  beforeEach(() => {
    vi.stubGlobal("matchMedia", (query: string): Partial<MediaQueryList> => ({
      matches: query === "(max-width: 760px)",
      media: query,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
    }));
    vi.stubGlobal("scrollTo", vi.fn());
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  const island = () => screen.getByRole("navigation", { name: "Main actions" });
  const islandButton = (name: string) => within(island()).getByRole("button", { name });
  const islandLink = (name: string) => within(island()).getByRole("link", { name });
  /** The island's search: a panel of its own above the island. */
  const islandSearch = () => {
    const panel = document.querySelector<HTMLElement>(".island-search");
    if (!panel) throw new Error("no island search");
    return panel;
  };

  /** The text editor's tools: a bar of their own above the island. */
  const editorBar = () => {
    const bar = document.querySelector<HTMLElement>(".island-editor");
    if (!bar) throw new Error("no editor bar");
    return bar;
  };

  async function storeWithNotes() {
    const store = await newStore();
    await store.put(createNote("# Hash maps\n\nBuckets. #java", new Date("2020-01-01"), "maps"));
    await store.put(createNote("# Networking\n\nTCP handshakes.", new Date("2020-02-01"), "net"));
    return store;
  }

  it("gathers the sidebar, the list, new note, search and settings in the island", async () => {
    renderApp(await storeWithNotes());
    expect(await listTitles()).toEqual(["Networking", "Hash maps"]);

    expect(
      [...island().querySelectorAll("button, a")].map((control) =>
        control.getAttribute("aria-label"),
      ),
    ).toEqual(["Show sidebar", "All conspects", "New conspect", "Search conspects", "Settings"]);
    // The top bar keeps theme, mode and activity; the search is in the island.
    expect(within(topBar()).queryByRole("search")).not.toBeInTheDocument();
    expect(within(topBar()).queryByRole("link")).not.toBeInTheDocument();
    expect(topBarButton("Dark theme")).toBeInTheDocument();

    // The sidebar starts hidden; the island opens and closes it.
    expect(screen.queryByRole("complementary", { name: "Sidebar" })).not.toBeInTheDocument();
    await userEvent.click(islandButton("Show sidebar"));
    expect(sidebar()).toBeInTheDocument();
    expect(islandButton("Hide sidebar")).toHaveAttribute("aria-expanded", "true");
    await userEvent.click(islandButton("Hide sidebar"));
    expect(screen.queryByRole("complementary", { name: "Sidebar" })).not.toBeInTheDocument();

    // A link in the island closes the sidebar it covers.
    await userEvent.click(islandButton("Show sidebar"));
    await userEvent.click(islandLink("Settings"));
    expect(await screen.findByRole("heading", { level: 1, name: "Settings" })).toBeInTheDocument();
    expect(screen.queryByRole("complementary", { name: "Sidebar" })).not.toBeInTheDocument();
    await userEvent.click(islandLink("New conspect"));
    expect(await textEditor()).toHaveFocus();
  });

  it("closes Settings by the island's Settings button pressed again, or by its ×", async () => {
    renderApp(await storeWithNotes());
    await noteList();
    await userEvent.click(await screen.findByRole("link", { name: /Networking/ }));
    expect(await textEditor()).toBeInTheDocument();

    // The island's Settings button opens Settings, pressed, and closes it back to the note.
    await userEvent.click(islandLink("Settings"));
    expect(await screen.findByRole("heading", { level: 1, name: "Settings" })).toBeInTheDocument();
    expect(islandButton("Close settings")).toHaveAttribute("aria-pressed", "true");
    await userEvent.click(islandButton("Close settings"));
    expect(await textEditor()).toBeInTheDocument();
    expect(screen.queryByRole("heading", { level: 1, name: "Settings" })).not.toBeInTheDocument();
    expect(islandLink("Settings")).toBeInTheDocument();

    // The × by the title does the same.
    await userEvent.click(islandLink("Settings"));
    const heading = await screen.findByRole("heading", { level: 1, name: "Settings" });
    const close = within(heading.parentElement ?? document.body).getByRole("button", {
      name: "Close settings",
    });
    await userEvent.click(close);
    expect(await textEditor()).toBeInTheDocument();
  });

  it("ends the island's search when the sidebar opens over it", async () => {
    renderApp(await storeWithNotes());
    await noteList();

    await userEvent.click(islandButton("Search conspects"));
    await userEvent.keyboard("tcp");
    await waitFor(async () => {
      expect(await listTitles()).toEqual(["Networking"]);
    });

    await userEvent.click(islandButton("Show sidebar"));
    expect(sidebar()).toBeInTheDocument();
    expect(screen.queryByRole("searchbox")).not.toBeInTheDocument();
    expect(islandButton("Search conspects")).toHaveAttribute("aria-expanded", "false");
    await userEvent.click(islandButton("Hide sidebar"));
    await waitFor(async () => {
      expect(await listTitles()).toEqual(["Networking", "Hash maps"]);
    });
  });

  it("opens the search box above the island, keeping its buttons, and closes it", async () => {
    renderApp(await storeWithNotes());
    await noteList();

    const search = islandButton("Search conspects");
    expect(search).toHaveAttribute("aria-expanded", "false");
    await userEvent.click(search);
    expect(searchBox()).toHaveFocus();
    expect(islandSearch()).toContainElement(searchBox());
    expect(island()).not.toContainElement(searchBox());
    expect(search).toHaveAttribute("aria-expanded", "true");
    expect(search).toHaveAttribute("aria-controls", islandSearch().id);
    // The island keeps every button.
    expect(
      [...island().querySelectorAll("button, a")].map((control) =>
        control.getAttribute("aria-label"),
      ),
    ).toEqual(["Show sidebar", "All conspects", "New conspect", "Search conspects", "Settings"]);
    await userEvent.keyboard("tcp");
    await waitFor(async () => {
      expect(await listTitles()).toEqual(["Networking"]);
    });

    await userEvent.click(within(islandSearch()).getByRole("button", { name: "Close search" }));
    expect(screen.queryByRole("searchbox")).not.toBeInTheDocument();
    await waitFor(async () => {
      expect(await listTitles()).toEqual(["Networking", "Hash maps"]);
    });
    expect(search).toHaveAttribute("aria-expanded", "false");

    // The search button closes it too, emptying the query as × does.
    await userEvent.click(search);
    await userEvent.keyboard("tcp");
    await waitFor(async () => {
      expect(await listTitles()).toEqual(["Networking"]);
    });
    await userEvent.click(search);
    expect(screen.queryByRole("searchbox")).not.toBeInTheDocument();
    await waitFor(async () => {
      expect(await listTitles()).toEqual(["Networking", "Hash maps"]);
    });
  });

  it("shows the search while a tag filters the list, and ends it when a result opens", async () => {
    renderApp(await storeWithNotes(), "/?q=%23java");
    await waitFor(async () => {
      expect(await listTitles()).toEqual(["Hash maps"]);
    });
    expect(within(islandSearch()).getByRole("list", { name: "Tag filters" })).toHaveTextContent(
      "#java",
    );

    await userEvent.click(screen.getByRole("link", { name: "Hash maps" }));
    expect(await textEditor()).toHaveTextContent("Buckets.");
    expect(screen.queryByRole("searchbox")).not.toBeInTheDocument();
  });

  it("searches the open note from the island", async () => {
    renderApp(await storeWithNotes(), "/conspects/maps");
    const editor = await textEditor();

    await userEvent.click(islandButton("Search in this conspect"));
    expect(findBox()).toHaveFocus();
    await userEvent.keyboard("buck");
    expect(editor.querySelector(".find-match")).toHaveTextContent("Buck");

    await userEvent.click(within(islandSearch()).getByRole("button", { name: "Close search" }));
    expect(editor.querySelector(".find-match")).toBeNull();
  });

  it("moves the island's note search to the library from its # button", async () => {
    renderApp(await storeWithNotes(), "/conspects/maps");
    await textEditor();

    await userEvent.click(islandButton("Search in this conspect"));
    await userEvent.click(within(islandSearch()).getByRole("button", { name: "Type a tag" }));

    expect(await screen.findByRole("list", { name: "Conspects" })).toBeInTheDocument();
    expect(searchBox()).toHaveFocus();
    expect(searchBox()).toHaveValue("#");
    expect(within(islandSearch()).getByRole("listbox")).toBeInTheDocument();
  });

  it("keeps the note's details behind a button in the sidebar", async () => {
    renderApp(await storeWithNotes(), "/conspects/maps");
    await textEditor();
    await userEvent.click(islandButton("Show sidebar"));

    const toggle = within(sidebar()).getByRole("button", { name: "Details" });
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    const details = document.getElementById(toggle.getAttribute("aria-controls") ?? "");
    expect(details).toHaveTextContent("Created");
    await userEvent.click(toggle);
    expect(toggle).toHaveAttribute("aria-expanded", "true");
  });

  it("holds the text editor's tools: the one in effect, and every tool until one is used", async () => {
    renderApp(await storeWithNotes(), "/conspects/maps");
    const editor = await textEditor();
    // The tools are a bar of their own above the island, not one of its buttons.
    expect(
      [...island().querySelectorAll("button, a")].map((control) =>
        control.getAttribute("aria-label"),
      ),
    ).toEqual([
      "Show sidebar",
      "All conspects",
      "New conspect",
      "Search in this conspect",
      "Settings",
    ]);
    const bar = editorBar();
    expect(bar.parentElement).toHaveClass("island-editor-slot");
    expect(bar.parentElement?.nextElementSibling).toBe(island());
    // No toolbar beside the text; the bar's one button shows the folded toolbar's tool.
    const tools = within(bar).getByRole("button", { name: "Formatting" });
    expect(tools).toHaveTextContent("B");
    expect(screen.queryByRole("toolbar", { name: "Formatting" })).not.toBeInTheDocument();

    // The island's search shares the row with it.
    await userEvent.click(islandButton("Search in this conspect"));
    expect(islandSearch().nextElementSibling).toBe(bar.parentElement);
    await userEvent.click(within(islandSearch()).getByRole("button", { name: "Close search" }));
    expect(editorBar()).toBe(bar);

    await userEvent.click(editor);
    caretAtEnd(editor);
    await userEvent.click(tools);
    expect(tools).toHaveAttribute("aria-expanded", "true");
    const toolbar = within(bar).getByRole("toolbar", { name: "Formatting" });
    await userEvent.click(within(toolbar).getByRole("button", { name: "Heading" }));

    expect(editor.querySelector("h2")).toHaveTextContent("Buckets.");
    expect(screen.queryByRole("toolbar", { name: "Formatting" })).not.toBeInTheDocument();
    expect(tools).toHaveAttribute("aria-expanded", "false");
    // The caret is in the heading now: that is the tool in effect.
    expect(tools).toHaveTextContent("H2");

    // Tapping elsewhere closes the tools unused.
    await userEvent.click(tools);
    await userEvent.click(editor);
    expect(screen.queryByRole("toolbar", { name: "Formatting" })).not.toBeInTheDocument();
  });

  it("turns typing in the text on and off with Edit, leaving the tools to work either way", async () => {
    renderApp(await storeWithNotes(), "/conspects/maps");
    const editor = await textEditor();
    const bar = editorBar();
    // Under the tool in effect, a toggle that opens nothing.
    const tools = within(bar).getByRole("button", { name: "Formatting" });
    const edit = within(bar).getByRole("button", { name: "Edit" });
    expect(within(bar).getAllByRole("button")).toEqual([tools, edit]);
    expect(edit).not.toHaveAttribute("aria-expanded");
    expect(edit).toHaveAttribute("aria-pressed", "true");
    expect(editor).toHaveAttribute("contenteditable", "true");

    await userEvent.click(editor);
    caretAtEnd(editor);
    await userEvent.click(edit);
    expect(edit).toHaveAttribute("aria-pressed", "false");
    expect(editor).toHaveAttribute("contenteditable", "false");
    expect(editor).not.toHaveFocus();
    expect(screen.queryByRole("toolbar", { name: "Formatting" })).not.toBeInTheDocument();
    expect(localStorage.getItem("konspecter.toolbar.editing")).toBe("off");

    // The formatting tools still apply where the caret was.
    await userEvent.click(tools);
    await userEvent.click(
      within(within(bar).getByRole("toolbar", { name: "Formatting" })).getByRole("button", {
        name: "Heading",
      }),
    );
    expect(editor.querySelector("h2")).toHaveTextContent("Buckets.");
    expect(editor).toHaveAttribute("contenteditable", "false");

    // On again: the caret is back in the text.
    await userEvent.click(edit);
    expect(edit).toHaveAttribute("aria-pressed", "true");
    expect(editor).toHaveAttribute("contenteditable", "true");
    expect(editor).toHaveFocus();
    expect(localStorage.getItem("konspecter.toolbar.editing")).toBe("on");
  });

  it("undoes and redoes from the editor's bar, right above Edit, showing only what can be used", async () => {
    renderApp(await storeWithNotes(), "/conspects/maps");
    const editor = await textEditor();
    const barButtons = () =>
      within(editorBar())
        .getAllByRole("button")
        .map((button) => button.getAttribute("aria-label"));
    // Nothing to undo yet: neither is there.
    expect(barButtons()).toEqual(["Formatting", "Edit"]);

    await userEvent.click(editor);
    caretAtEnd(editor);
    await userEvent.keyboard(" More.");
    expect(barButtons()).toEqual(["Formatting", "Undo", "Edit"]);

    await userEvent.click(within(editorBar()).getByRole("button", { name: "Undo" }));
    expect(editor).toHaveTextContent(/Buckets\. #java$/);
    expect(editor).toHaveFocus();
    // Redo comes in above Undo, which stays by Edit, disabled with nothing left to undo.
    expect(barButtons()).toEqual(["Formatting", "Redo", "Undo", "Edit"]);
    expect(within(editorBar()).getByRole("button", { name: "Undo" })).toBeDisabled();

    await userEvent.click(within(editorBar()).getByRole("button", { name: "Redo" }));
    expect(editor).toHaveTextContent("Buckets. #java More.");
    expect(barButtons()).toEqual(["Formatting", "Undo", "Edit"]);

    // The Markdown editor has a bar only for them, with its own history.
    const source = await markdownEditor();
    expect(document.querySelector(".island-editor")).toBeNull();
    act(() => {
      sourceView(source).dispatch({ changes: { from: 0, insert: "Intro. " }, userEvent: "input" });
    });
    expect(barButtons()).toEqual(["Undo"]);
    await userEvent.click(within(editorBar()).getByRole("button", { name: "Undo" }));
    expect(sourceView(source).state.doc.toString()).not.toContain("Intro.");
    expect(barButtons()).toEqual(["Redo", "Undo"]);
    await userEvent.click(within(editorBar()).getByRole("button", { name: "Redo" }));
    expect(sourceView(source).state.doc.toString()).toContain("Intro.");
  });

  it("opens a conspect with Edit off once it was turned off on this device", async () => {
    localStorage.setItem("konspecter.toolbar.editing", "off");
    renderApp(await storeWithNotes(), "/conspects/maps");
    const editor = await textEditor();
    expect(within(editorBar()).getByRole("button", { name: "Edit" })).toHaveAttribute(
      "aria-pressed",
      "false",
    );
    expect(editor).toHaveAttribute("contenteditable", "false");
  });

  it("groups a tag's list by the tags below it, each a link to its own list", async () => {
    const store = await newStore();
    await store.put(createNote("# Basics\n\n#java", daysAgo(1), "basics"));
    await store.put(createNote("# Lists\n\n#java#collections", daysAgo(2), "lists"));
    await store.put(createNote("# Sorting\n\n#java#collections#algo", daysAgo(3), "sorting"));
    await store.put(createNote("# Plain", daysAgo(4), "plain"));
    renderApp(store);
    await noteList();
    await userEvent.click(islandButton("Show sidebar"));

    // The sidebar keeps its tree: a chevron opens a folder, its name selects it.
    const tags = await within(sidebar()).findByRole("navigation", { name: "Tags" });
    expect(within(tags).getByRole("button", { name: "Expand #java" })).toBeInTheDocument();
    await userEvent.click(within(tags).getByRole("link", { name: "Java" }));

    // The tag's own notes first, then each tag below it under a line, a little further in.
    const collections = await screen.findByRole("list", { name: "Collections" });
    const own = screen.getByRole("list", { name: "Conspects" });
    expect(within(own).getByRole("link", { name: "Basics" })).toBeInTheDocument();
    expect(within(own).queryByRole("link", { name: "Lists" })).not.toBeInTheDocument();
    // On the cover, the date of the last edit in numbers only, the year in two digits.
    const chip = own.querySelector(".note-result-date-chip time");
    expect(chip?.textContent).toMatch(/^\d{2}\D\d{2}\D\d{2}$/);
    expect(within(collections).getByRole("link", { name: "Lists" })).toBeInTheDocument();
    expect(within(collections).queryByRole("link", { name: "Sorting" })).not.toBeInTheDocument();
    const algo = screen.getByRole("list", { name: "Algo" });
    expect(within(algo).getByRole("link", { name: "Sorting" })).toBeInTheDocument();
    expect(algo.closest("section")?.style.getPropertyValue("--level")).toBe("2");
    // A group holds those below it: its line stays stacked at the top while they are read.
    expect(algo.closest("section")?.parentElement?.closest("section")).toContainElement(
      collections,
    );

    // A tag's name in its line opens that tag's list.
    await userEvent.click(screen.getByRole("link", { name: "Collections" }));
    await waitFor(() => {
      expect(screen.queryByRole("link", { name: "Basics" })).not.toBeInTheDocument();
    });
    const inCollections = screen.getByRole("list", { name: "Conspects" });
    expect(within(inCollections).getByRole("link", { name: "Lists" })).toBeInTheDocument();
    const algoHere = screen.getByRole("list", { name: "Algo" });
    expect(within(algoHere).getByRole("link", { name: "Sorting" })).toBeInTheDocument();
    expect(algoHere.closest("section")?.style.getPropertyValue("--level")).toBe("1");
  });

  it("shows the editor tools' bar only in the text editor", async () => {
    renderApp(await storeWithNotes(), "/conspects/maps");
    await textEditor();
    expect(editorBar()).toBeInTheDocument();
    await markdownEditor();
    expect(document.querySelector(".island-editor")).toBeNull();
    expect(screen.queryByRole("button", { name: "Formatting" })).not.toBeInTheDocument();

    await userEvent.click(islandLink("All conspects"));
    await noteList();
    expect(document.querySelector(".island-editor")).toBeNull();
  });

  describe("the mobile app's back button", () => {
    /** Renders the app with a fake back button; `back()` presses it. */
    function renderWithBackButton(store: NoteRepository, path = "/") {
      let handle: (() => boolean) | null = null;
      render(
        <MemoryRouter initialEntries={[path]}>
          <App
            store={store}
            backButton={(next) => {
              handle = next;
              return () => {
                handle = null;
              };
            }}
          />
        </MemoryRouter>,
      );
      /** Presses back; whether the app did anything (else it goes to the background). */
      return () => {
        let handled = false;
        act(() => {
          handled = handle?.() ?? false;
        });
        return handled;
      };
    }

    it("closes what is open, then goes back, and then leaves the app to the system", async () => {
      const back = renderWithBackButton(await storeWithNotes());
      await noteList();
      await userEvent.click(screen.getByRole("link", { name: "Hash maps" }));
      expect(await textEditor()).toHaveTextContent("Buckets.");

      await userEvent.keyboard("?");
      await screen.findByRole("dialog", { name: "Keyboard shortcuts" });
      expect(back()).toBe(true);
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();

      await userEvent.click(islandButton("Search in this conspect"));
      expect(back()).toBe(true);
      expect(screen.queryByRole("searchbox")).not.toBeInTheDocument();
      expect(screen.getByRole("textbox", { name: "Conspect text" })).toBeInTheDocument();

      await userEvent.click(islandButton("Show sidebar"));
      expect(back()).toBe(true);
      expect(screen.queryByRole("complementary", { name: "Sidebar" })).not.toBeInTheDocument();
      expect(screen.getByRole("textbox", { name: "Conspect text" })).toBeInTheDocument();

      expect(back()).toBe(true);
      expect(await listTitles()).toEqual(["Networking", "Hash maps"]);
      expect(back()).toBe(false);
      expect(await listTitles()).toEqual(["Networking", "Hash maps"]);
    });

    it("closes the list's search as its × does, emptying the query", async () => {
      const back = renderWithBackButton(await storeWithNotes());
      await noteList();
      await userEvent.click(islandButton("Search conspects"));
      await userEvent.type(screen.getByRole("searchbox"), "buckets");
      expect(await listTitles()).toEqual(["Hash maps"]);

      expect(back()).toBe(true);
      expect(screen.queryByRole("searchbox")).not.toBeInTheDocument();
      expect(await listTitles()).toEqual(["Networking", "Hash maps"]);
    });

    it("cancels a confirmation, staying on the page", async () => {
      const back = renderWithBackButton(await storeWithNotes(), "/conspects/maps");
      await textEditor();
      await userEvent.click(islandButton("Show sidebar"));
      await userEvent.click(within(sidebar()).getByRole("button", { name: "Details" }));
      await userEvent.click(within(sidebar()).getByRole("button", { name: "Delete" }));
      await screen.findByRole("alertdialog", { name: "Delete this conspect?" });

      expect(back()).toBe(true);
      expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
      expect(screen.getByRole("textbox", { name: "Conspect text" })).toBeInTheDocument();
    });

    it("goes from a note the app opened on to the list, and no further", async () => {
      const back = renderWithBackButton(await storeWithNotes(), "/conspects/maps");
      await textEditor();

      expect(back()).toBe(true);
      expect(await listTitles()).toEqual(["Networking", "Hash maps"]);
      // The list came in place of the note: back does not return to it.
      expect(back()).toBe(false);
      expect(screen.queryByRole("textbox", { name: "Conspect text" })).not.toBeInTheDocument();
    });
  });
});
