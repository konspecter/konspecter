import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState, type ReactNode } from "react";
import { Link, MemoryRouter, Route, Routes, useLocation } from "react-router";
import { parseDocument } from "../../domain/document/document";
import { createNote } from "../../domain/note/note";
import type { EditorMode } from "../../domain/settings/settings";
import { NoteCatalog } from "../../application/notes/note-catalog";
import type { NoteRepository } from "../../application/notes/note-repository";
import { FakeFolder } from "../../infrastructure/folder/fake-folder";
import { FolderStore } from "../../infrastructure/folder/folder-store";
import { openNoteStore, type NoteStore } from "../../infrastructure/storage/note-store";
import { Activity } from "../app/activity";
import { DetailsSlot } from "../components/details-slot";
import { rememberColor } from "../components/note-color";
import { preloadEditor } from "../editors/LazyNoteEditor";
import { NotePage } from "./NotePage";

// Simulates the renderer chunk failing to download, e.g. when offline.
vi.mock("../markdown/MarkdownView", () => {
  throw new Error("Failed to fetch dynamically imported module");
});

let databaseCount = 0;
async function newStore() {
  databaseCount += 1;
  return openNoteStore(`note-page-test-${String(databaseCount)}`);
}

function Where() {
  const location = useLocation();
  return <output aria-label="Location">{location.pathname}</output>;
}

/** A place for the page's details, as the sidebar provides in the app. */
function WithDetails({ children }: { children: ReactNode }) {
  const [slot, setSlot] = useState<HTMLDivElement | null>(null);
  return (
    <DetailsSlot value={slot}>
      {children}
      <div ref={setSlot} />
    </DetailsSlot>
  );
}

/**
 * Both routes render one element, as in App, so a saved new note keeps its
 * editor. `links` are paths to go to, as the sidebar's notes are.
 */
function renderNotePage(
  store: NoteRepository,
  path: string,
  activity = new Activity(),
  mode: EditorMode = "text",
  links: readonly string[] = [],
) {
  const page = (
    <NotePage store={store} catalog={new NoteCatalog(store)} mode={mode} activity={activity} />
  );
  render(
    <MemoryRouter initialEntries={[path]}>
      <WithDetails>
        <Routes>
          <Route path="conspects/new" element={page} />
          <Route path="conspects/:id" element={page} />
        </Routes>
      </WithDetails>
      <Where />
      {links.map((link) => (
        <Link key={link} to={link}>
          {link}
        </Link>
      ))}
    </MemoryRouter>,
  );
}

/** A note as the server has it (revision 1), with nothing waiting to be pushed. */
async function synced(store: NoteStore, id: string, markdown: string) {
  await store.applyRemote({ id, markdown, revision: 1, deleted: false });
}

const textBox = () => screen.findByRole("textbox", { name: "Conspect text" });
const location = () => screen.getByRole("status", { name: "Location" });

/** Puts the caret after the last character (user-event cannot press End in contenteditable). */
function caretAtEnd(box: HTMLElement) {
  const walker = document.createTreeWalker(box, NodeFilter.SHOW_TEXT);
  let last: Text | null = null;
  while (walker.nextNode()) last = walker.currentNode as Text;
  if (last) document.getSelection()?.collapse(last, last.length);
  document.dispatchEvent(new Event("selectionchange"));
}

// The editor loads on first use. Loading it once here keeps that cold import out of the first
// test's wait for the editor, which it outran in the stress run (four suites at once).
beforeAll(async () => {
  await preloadEditor();
}, 20_000);

describe("a new note", () => {
  it("opens focused, and is stored by typing alone, without a remount", async () => {
    const store = await newStore();
    renderNotePage(store, "/conspects/new");

    const box = await textBox();
    expect(box).toHaveFocus();
    await userEvent.keyboard("# Autosaved{Enter}Body");

    // Autosave may store the note mid-word first: wait for the save with the whole text.
    await waitFor(async () => {
      const notes = await store.list();
      expect(notes).toHaveLength(1);
      expect(parseDocument(notes[0]?.markdown ?? "").body).toBe("# Autosaved\n\nBody");
    });
    const [note] = await store.list();
    await waitFor(() => {
      expect(location()).toHaveTextContent(`/conspects/${note?.id ?? ""}`);
    });
    // The same editor, still focused: typing simply continues.
    expect(await textBox()).toBe(box);
    expect(box).toHaveFocus();
    await userEvent.keyboard(" text");
    await waitFor(async () => {
      expect((await store.get(note?.id ?? ""))?.markdown).toContain("Body text");
    });
    expect(await store.list()).toHaveLength(1);
  });

  it("shows all its text when opened again after another note", async () => {
    const folder = new FakeFolder();
    folder.edit("other.md", "# Other\n\nElsewhere");
    const store = new FolderStore(folder, await newStore(), { graceMs: 5 });
    const [other, mine] = ["/conspects/other.md", "/conspects/doc-one.md"];
    renderNotePage(store, "/conspects/new", new Activity(), "text", [other, mine]);

    await textBox();
    // A pause after the title: the first save stores the note with only that.
    await userEvent.keyboard("# Doc one{Enter}");
    await waitFor(() => {
      expect(location()).toHaveTextContent(mine);
    });
    await userEvent.keyboard("Body {Control>}b{/Control}bold");
    await waitFor(() => {
      expect(folder.files.get("doc-one.md")?.text).toContain("Body **bold**");
    });

    await userEvent.click(screen.getByRole("link", { name: other }));
    expect(await screen.findByText("Elsewhere")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("link", { name: mine }));

    const box = await screen.findByRole("textbox", { name: "Conspect text" });
    await waitFor(() => {
      expect(box).toHaveTextContent("Body bold");
    });
    expect(within(box).getByText("bold").tagName).toBe("STRONG");
  });

  it("stores nothing while it is blank", async () => {
    const store = await newStore();
    renderNotePage(store, "/conspects/new");

    await textBox();
    await new Promise((resolve) => setTimeout(resolve, 500));
    expect(await store.list()).toEqual([]);
  });
});

describe("an existing note", () => {
  it("saves edits as they happen and keeps the caret where it is", async () => {
    const store = await newStore();
    await store.put(createNote("# Java\n\nBody", new Date("2020-01-01T00:00:00Z"), "java"));
    const activity = new Activity({ linger: 0 });
    renderNotePage(store, "/conspects/java", activity);

    const box = await textBox();
    await userEvent.click(box);
    caretAtEnd(box);
    await userEvent.keyboard(" text");
    expect(activity.getSnapshot()).toBe(true);

    await waitFor(async () => {
      expect((await store.get("java"))?.markdown).toContain("Body text");
    });
    await userEvent.keyboard(" more");
    expect(await textBox()).toBe(box);
    expect(box).toHaveTextContent("Body text more");
    await waitFor(async () => {
      expect((await store.get("java"))?.markdown).toContain("Body text more");
    });
    await waitFor(() => {
      expect(activity.getSnapshot()).toBe(false);
    });
  });

  it("saves at once with Ctrl+S", async () => {
    const store = await newStore();
    await store.put(createNote("# Java", new Date("2020-01-01T00:00:00Z"), "java"));
    renderNotePage(store, "/conspects/java");

    const box = await textBox();
    await userEvent.click(box);
    caretAtEnd(box);
    await userEvent.keyboard("!{Control>}s{/Control}");

    await waitFor(async () => {
      expect((await store.get("java"))?.markdown).toContain("# Java!");
    });
  });

  it("shows a version changed elsewhere when nothing is unsaved", async () => {
    const store = await newStore();
    await synced(store, "java", "# Java\n\nold");
    renderNotePage(store, "/conspects/java");
    const box = await textBox();
    const put = vi.spyOn(store, "put");

    await store.applyRemote({
      id: "java",
      revision: 2,
      markdown: "# Java\n\nfrom the server",
      deleted: false,
    });

    expect(await screen.findByText("from the server")).toBeInTheDocument();
    // In place: the same editor (no reload, no blink), and nothing to save back.
    expect(await textBox()).toBe(box);
    await new Promise((resolve) => setTimeout(resolve, 500));
    expect(put).not.toHaveBeenCalled();
  });

  it("keeps an edit that crossed a change from elsewhere: the later edit wins", async () => {
    const store = await newStore();
    await synced(store, "shared", "# Shared\n\nold");
    renderNotePage(store, "/conspects/shared");

    const box = await textBox();
    await userEvent.click(box);
    caretAtEnd(box);
    await userEvent.keyboard(" mine");
    await store.applyRemote({
      id: "shared",
      revision: 2,
      markdown: "# Shared\n\ntheirs",
      deleted: false,
    });

    await waitFor(async () => {
      expect((await store.get("shared"))?.markdown).toContain("old mine");
    });
    expect(await store.list()).toHaveLength(1);
    expect(location()).toHaveTextContent("/conspects/shared");
    expect(await textBox()).toHaveTextContent("old mine");
    expect(screen.queryByRole("note")).not.toBeInTheDocument();
  });

  it("says when the open note was deleted elsewhere, and brings it back when edited", async () => {
    const store = await newStore();
    await synced(store, "gone", "# Gone\n\ntext");
    renderNotePage(store, "/conspects/gone");
    const box = await textBox();

    await store.applyRemote({ id: "gone", revision: 2, markdown: "", deleted: true });
    expect(await screen.findByRole("note")).toHaveTextContent(
      "This conspect was deleted elsewhere. Editing it brings it back.",
    );

    await userEvent.click(box);
    caretAtEnd(box);
    await userEvent.keyboard(" again");
    await waitFor(async () => {
      expect((await store.get("gone"))?.markdown).toContain("text again");
    });
    expect(screen.queryByRole("note")).not.toBeInTheDocument();
  });

  it("explains invalid frontmatter instead of saving it", async () => {
    const store = await newStore();
    await store.put({ id: "broken", markdown: "---\ntitle: [\n---\n\nStill here." });
    render(
      <MemoryRouter initialEntries={["/conspects/broken"]}>
        <Routes>
          <Route
            path="conspects/:id"
            element={
              <NotePage
                store={store}
                catalog={new NoteCatalog(store)}
                mode="markdown"
                activity={new Activity()}
              />
            }
          />
        </Routes>
      </MemoryRouter>,
    );

    const source = await screen.findByRole("textbox", { name: "Markdown" });
    await userEvent.click(source);
    await userEvent.keyboard("{Control>}{End}{/Control} more");

    expect(await screen.findByRole("alert", {}, { timeout: 2000 })).toHaveTextContent(
      "Not saved: Frontmatter",
    );
    expect((await store.get("broken"))?.markdown).toBe("---\ntitle: [\n---\n\nStill here.");
  });

  it("shows its length in the Details a line each, kept as it is typed", async () => {
    const store = await newStore();
    await store.put(createNote("# Java\n\nBody", new Date("2020-01-01T00:00:00Z"), "java"));
    renderNotePage(store, "/conspects/java");
    const details = await screen.findByRole("region", { name: "Details" });
    const length = () =>
      [
        ...(within(details)
          .getByText("Length")
          .nextElementSibling?.querySelectorAll(".details-length > span") ?? []),
      ].map((line) => line.textContent);
    expect(length()).toEqual(["2 words", "8 characters", "1 min read"]);

    const box = await textBox();
    await userEvent.click(box);
    caretAtEnd(box);
    await userEvent.keyboard(" text");
    await waitFor(() => {
      expect(length()).toEqual(["3 words", "13 characters", "1 min read"]);
    });
  });

  it("removes a tag only the frontmatter lists from the Details, in either editor", async () => {
    for (const mode of ["text", "markdown"] as const) {
      const store = await newStore();
      await store.put(createNote("---\ntags: [extra, go]\n---\n\n# N #go", new Date(), "n"));
      renderNotePage(store, "/conspects/n", new Activity(), mode);
      const details = await screen.findByRole("region", { name: "Details" });

      // #go is written in the text: it is removed there.
      expect(within(details).queryByRole("button", { name: "Remove #go" })).toBeNull();
      await userEvent.click(within(details).getByRole("button", { name: "Remove #extra" }));

      await waitFor(async () => {
        expect((await store.get("n"))?.markdown).toContain("tags: [go]\n");
      });
      expect(within(details).queryByRole("link", { name: "#extra" })).toBeNull();
      if (mode === "markdown") {
        const source = screen.getByRole("textbox", { name: "Markdown" });
        expect(source).toHaveTextContent("tags: [go]");
      }
      cleanup();
    }
  });

  it("writes the colour picked in the Details to its frontmatter, and removes it", async () => {
    rememberColor("#445566");
    const store = await newStore();
    await store.put(createNote("# N\n\nBody", new Date(), "n"));
    renderNotePage(store, "/conspects/n");
    const details = await screen.findByRole("region", { name: "Details" });
    await textBox();

    await userEvent.click(within(details).getByRole("button", { name: "Colour" }));
    await userEvent.click(screen.getByRole("button", { name: "#445566" }));

    await waitFor(async () => {
      expect((await store.get("n"))?.markdown).toContain('color: "#445566"\n');
    });
    const swatch = within(details).getByRole("button", { name: "Colour" }).firstElementChild;
    expect(swatch).toHaveStyle({ "--cover-color": "#445566" });

    await userEvent.click(within(details).getByRole("button", { name: "Colour" }));
    await userEvent.click(screen.getByRole("button", { name: "Default colour" }));
    await waitFor(async () => {
      expect((await store.get("n"))?.markdown).not.toContain("color:");
    });
  });

  it("keeps its editor and the focus while a tag being typed moves the file again and again", async () => {
    const folder = new FakeFolder();
    folder.edit("java.md", "# Java\n\nBody");
    const store = new FolderStore(folder, await newStore(), { graceMs: 5 });
    renderNotePage(store, "/conspects/java.md");

    const box = await textBox();
    await userEvent.click(box);
    caretAtEnd(box);
    // Each pause saves, and the file follows the tag typed so far.
    for (const [typed, path] of [
      [" #l", "l/java.md"],
      ["an", "lan/java.md"],
      ["g", "lang/java.md"],
    ] as const) {
      await userEvent.keyboard(typed);
      await waitFor(() => {
        expect(location()).toHaveTextContent(`/conspects/${encodeURIComponent(path)}`);
      });
      expect(await textBox()).toBe(box);
      expect(box).toHaveFocus();
    }
    expect(folder.files.get("lang/java.md")?.text).toContain("Body #lang");
  });

  it("shows the edits made after its file moved when opened again after another note", async () => {
    const folder = new FakeFolder();
    folder.edit("java.md", "# Java\n\nBody");
    folder.edit("other.md", "# Other\n\nElsewhere");
    const store = new FolderStore(folder, await newStore(), { graceMs: 5 });
    const [other, moved] = ["/conspects/other.md", `/conspects/${encodeURIComponent("l/java.md")}`];
    renderNotePage(store, "/conspects/java.md", new Activity(), "text", [other, moved]);

    const box = await textBox();
    await userEvent.click(box);
    caretAtEnd(box);
    await userEvent.keyboard(" #l");
    await waitFor(() => {
      expect(location()).toHaveTextContent(moved);
    });
    await userEvent.keyboard(" later");
    await waitFor(() => {
      expect(folder.files.get("l/java.md")?.text).toContain("Body #l later");
    });

    await userEvent.click(screen.getByRole("link", { name: other }));
    expect(await screen.findByText("Elsewhere")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("link", { name: moved }));

    await waitFor(() => {
      expect(screen.getByRole("textbox", { name: "Conspect text" })).toHaveTextContent(
        "Body #l later",
      );
    });
  });

  it("shows not found for an unknown note", async () => {
    const store = await newStore();
    renderNotePage(store, "/conspects/nowhere");

    expect(await screen.findByRole("heading", { name: "Conspect not found" })).toBeInTheDocument();
  });
});

it("shows an error instead of crashing when the renderer cannot be loaded", async () => {
  const store = await newStore();
  await store.put(createNote("# Table\n\n| a |\n| - |\n| b |", new Date(), "table"));
  renderNotePage(store, "/conspects/table");

  expect(await screen.findByRole("alert")).toHaveTextContent("Could not load the conspect reader");
  expect(screen.getByRole("heading", { level: 1, name: "Table" })).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Delete" })).toBeInTheDocument();
});
