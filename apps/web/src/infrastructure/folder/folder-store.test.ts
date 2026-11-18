import { frontmatterTags, parseDocument } from "../../domain/document/document";
import { DEFAULT_IGNORE } from "../../domain/note/ignore";
import { readNotes, updateNote } from "../../domain/note/note";
import { parseQuery } from "../../domain/search/query";
import { openNoteStore } from "../storage/note-store";
import { mustGet } from "../storage/test-utils";
import { FakeFolder } from "./fake-folder";
import { FolderStore } from "./folder-store";

let databaseCount = 0;
async function setup({ followTitles = false } = {}) {
  databaseCount += 1;
  const library = await openNoteStore(`folder-test-${String(databaseCount)}`);
  const folder = new FakeFolder();
  return {
    folder,
    library,
    store: new FolderStore(folder, library, { graceMs: 5, followTitles }),
  };
}

const now = new Date("2026-09-28T10:00:00Z");

describe("FolderStore", () => {
  it("discovers Markdown files as notes, identified by path", async () => {
    const { folder, store } = await setup();
    folder.edit("java.md", "# Java\n\n#java");
    folder.edit("db/postgres.md", "---\ntitle: Postgres\n---\nIndexes #db");

    expect((await store.list()).map((note) => note.id).sort()).toEqual([
      "db/postgres.md",
      "java.md",
    ]);
    expect((await store.get("java.md"))?.markdown).toBe("# Java\n\n#java");
    expect(await store.get("missing.md")).toBeUndefined();
  });

  it("orders files without an updated date by modification time", async () => {
    const { folder, store } = await setup();
    folder.edit("old.md", "old");
    folder.edit("new.md", "new");
    folder.edit("dated.md", "---\nupdated: 2000-01-01\n---\nancient");

    expect(readNotes(await store.list()).map((read) => read.note.id)).toEqual([
      "new.md",
      "old.md",
      "dated.md",
    ]);
  });

  it("creates files named after the title's slug", async () => {
    const { folder, store } = await setup();
    folder.edit("Hello-Mir-2.md", "someone else's");

    const first = await store.create("# Hello мир!\n\nBuckets.", now);
    const second = await store.create("# Hello мир!\n\nAgain.", now);
    const untitled = await store.create("\n\n", now);

    // "Hello-Mir-2.md" takes "hello-mir-2.md" too: file names ignore case.
    expect([first.id, second.id, untitled.id]).toEqual([
      "hello-mir.md",
      "hello-mir-3.md",
      "untitled.md",
    ]);
    expect(parseDocument(folder.files.get("hello-mir.md")?.text ?? "").body).toBe(
      "# Hello мир!\n\nBuckets.",
    );
  });

  it("does not create over a file it has not seen yet", async () => {
    const { folder, store } = await setup();
    await store.list();
    folder.edit("maps.md", "written by another program, not reported yet");

    const note = await store.create("# Maps", now);

    expect(note.id).toBe("maps-2.md");
    expect(folder.files.get("maps.md")?.text).toBe("written by another program, not reported yet");
  });

  it("writes edits back to the file", async () => {
    const { folder, store } = await setup();
    folder.edit("note.md", "# Note");
    const note = await mustGet(store, "note.md");

    await store.put(updateNote(note, "# Note, edited", now));

    expect(folder.files.get("note.md")?.text).toContain("# Note, edited");
  });

  it("writes over a file another program changed: the last write wins", async () => {
    const { folder, store } = await setup();
    folder.edit("note.md", "# Mine");
    const note = await mustGet(store, "note.md");
    folder.edit("note.md", "# Changed in Vim");

    await store.put(updateNote(note, "# Overwrite", now));
    expect(folder.files.get("note.md")?.text).toContain("# Overwrite");
  });

  it("moves deleted notes to the trash", async () => {
    const { folder, store } = await setup();
    folder.edit("gone.md", "bye");

    await store.delete("gone.md");

    expect(folder.trashed).toEqual(["gone.md"]);
    expect(await store.list()).toEqual([]);
  });

  it("indexes tags and search from the files", async () => {
    const { folder, store } = await setup();
    folder.edit("a.md", "# Maps\n\nhashmap #java#collections");
    folder.edit("b.md", "# Go\n\nhashmap #go");

    expect((await store.tags()).map(({ tag: t, count }) => [t.name, count])).toEqual([
      ["collections", 1],
      ["go", 1],
      ["java", 1],
    ]);
    expect((await store.notesWithTag({ name: "java" })).map((n) => n.id)).toEqual(["a.md"]);
    expect((await store.search(parseQuery("hashmap #go"))).map((hit) => hit.id)).toEqual(["b.md"]);

    await store.create("# New\n\nhashmap #go", now);
    expect((await store.search(parseQuery("hashmap #go"))).map((hit) => hit.id).sort()).toEqual([
      "b.md",
      "go/new.md",
    ]);
  });

  describe("with files following their titles", () => {
    it("renames a file whose title changed, in its folder", async () => {
      const { folder, store } = await setup({ followTitles: true });
      folder.edit("sub/test.md", "# Test");
      const changes: string[] = [];
      store.onChange((change) => {
        changes.push(`${change.previousId ?? ""}→${change.noteId}`);
      });
      await store.saveReadingPosition("sub/test.md", 0.3);

      const note = await mustGet(store, "sub/test.md");
      const saved = await store.put(
        updateNote(note, note.markdown.replace("# Test", "# Hello мир!"), now),
      );

      expect(saved.id).toBe("sub/hello-mir.md");
      expect([...folder.files.keys()]).toEqual(["sub/hello-mir.md"]);
      expect(folder.files.get("sub/hello-mir.md")?.text).toContain("# Hello мир!");
      expect((await store.list()).map((note) => note.id)).toEqual(["sub/hello-mir.md"]);
      expect((await store.search(parseQuery("мир"))).map((hit) => hit.id)).toEqual([
        "sub/hello-mir.md",
      ]);
      expect((await store.readingState("sub/hello-mir.md"))?.position).toBe(0.3);
      expect(changes).toEqual(["sub/test.md→sub/hello-mir.md"]);
    });

    it("keeps names that fit the title, and only changes case when that is all", async () => {
      const { folder, store } = await setup({ followTitles: true });
      folder.edit("hello-mir-2.md", "# Hello мир!");
      folder.edit("Maps.md", "# Maps");

      const kept = await store.put(
        updateNote(await mustGet(store, "hello-mir-2.md"), "# Hello мир!\n\nMore", now),
      );
      const cased = await store.put(
        updateNote(await mustGet(store, "Maps.md"), "# Maps\n\nMore", now),
      );

      expect([kept.id, cased.id]).toEqual(["hello-mir-2.md", "maps.md"]);
      expect([...folder.files.keys()].sort()).toEqual(["hello-mir-2.md", "maps.md"]);
    });

    it("never renames over another file", async () => {
      const { folder, store } = await setup({ followTitles: true });
      folder.edit("go.md", "# Go");
      folder.edit("draft.md", "# Draft");
      await store.list();
      folder.edit("go-2.md", "not reported yet");

      const saved = await store.put(updateNote(await mustGet(store, "draft.md"), "# Go", now));

      expect(saved.id).toBe("go-3.md");
      expect(folder.files.get("go.md")?.text).toBe("# Go");
      expect(folder.files.get("go-2.md")?.text).toBe("not reported yet");
    });

    it("keeps names when the setting is off", async () => {
      const { folder, store } = await setup();
      folder.edit("test.md", "# Test");

      const saved = await store.put(updateNote(await mustGet(store, "test.md"), "# Hello", now));
      expect(saved.id).toBe("test.md");

      store.followTitles(true);
      const renamed = await store.put(updateNote(saved, "# Hello\n\nagain", now));
      expect(renamed.id).toBe("hello.md");
      expect([...folder.files.keys()]).toEqual(["hello.md"]);
    });

    it("names an untitled file after its title once it has one, with the setting off", async () => {
      const { folder, store } = await setup();
      folder.edit("test.md", "- ");
      const created = await store.create("- ", now);
      expect(created.id).toBe("untitled.md");

      // Saved in the middle of the title, then again: the name follows it to the end.
      const typing = await store.put(updateNote(created, "# Ha", now));
      const typed = await store.put(updateNote(typing, "# Hash maps\n\nBuckets", now));
      expect([typing.id, typed.id]).toEqual(["ha.md", "hash-maps.md"]);
      expect([...folder.files.keys()].sort()).toEqual(["hash-maps.md", "test.md"]);

      // A file named otherwise keeps its name.
      const kept = await store.put(updateNote(await mustGet(store, "test.md"), "# Test", now));
      expect(kept.id).toBe("test.md");
    });

    it("names a new note after its title until it is closed, with the setting off", async () => {
      const { folder, store } = await setup();

      // The first save caught a title typed in the wrong keyboard layout.
      const created = await store.create("# cnfnm", now, { followTitle: true });
      const typed = await store.put(updateNote(created, "# Статья\n\nText", now));
      expect([created.id, typed.id]).toEqual(["cnfnm.md", "statya.md"]);

      store.settleName(typed.id);
      const kept = await store.put(updateNote(typed, "# Другая статья\n\nText", now));
      expect(kept.id).toBe("statya.md");
      expect([...folder.files.keys()]).toEqual(["statya.md"]);
    });

    it("keeps the names of notes not written in the editor", async () => {
      const { store } = await setup();
      const imported = await store.create("# Imported", now);

      const saved = await store.put(updateNote(imported, "# Renamed", now));
      expect(saved.id).toBe("imported.md");
    });

    it("settles an untitled file's name when its note is closed", async () => {
      const { store } = await setup();
      const created = await store.create("- ", now);

      const typing = await store.put(updateNote(created, "# Ha", now));
      store.settleName(typing.id);
      const kept = await store.put(updateNote(typing, "# Hash maps", now));
      expect([typing.id, kept.id]).toEqual(["ha.md", "ha.md"]);
    });

    it("renames untitled files that have titles when the folder opens", async () => {
      const { folder, store } = await setup();
      folder.edit("untitled.md", "# Hash maps");
      folder.edit("go/untitled-2.md", "# Channels\n\n#go");
      folder.edit("untitled-3.md", "\n");
      folder.edit("drafts/Untitled.md", "# Named by another program\n\n#drafts");

      expect((await store.list()).map((note) => note.id).sort()).toEqual([
        "drafts/Untitled.md",
        "go/channels.md",
        "hash-maps.md",
        "untitled-3.md",
      ]);
      expect(folder.files.get("go/channels.md")?.text).toBe("# Channels\n\n#go");
    });

    it("ignores its own rename coming back from the watcher", async () => {
      const { folder, store } = await setup({ followTitles: true });
      folder.edit("test.md", "# Test");
      await store.watch();
      const changes: string[] = [];
      store.onChange((change) => {
        changes.push(`${change.source}:${change.noteId}`);
      });

      await store.put(updateNote(await mustGet(store, "test.md"), "# Renamed", now));
      folder.notify({ paths: ["test.md", "renamed.md"], rescan: false });
      await new Promise((resolve) => setTimeout(resolve, 25));

      expect(changes).toEqual(["local:renamed.md"]);
    });
  });

  it("keeps reading positions in the app database, not the files", async () => {
    const { folder, library, store } = await setup();
    folder.edit("note.md", "text");

    await store.saveReadingPosition("note.md", 0.4);

    expect((await store.readingState("note.md"))?.position).toBe(0.4);
    expect((await library.readingState("file:note.md"))?.position).toBe(0.4);
    expect(folder.files.get("note.md")?.text).toBe("text");
  });

  it("sees changes made outside the app after a refresh", async () => {
    const { folder, store } = await setup();
    folder.edit("note.md", "v1");
    await store.list();
    folder.edit("note.md", "v2");
    folder.edit("added.md", "new file");

    await store.refresh();

    expect((await store.get("note.md"))?.markdown).toBe("v2");
    expect(await store.get("added.md")).toBeDefined();
  });
});

describe("FolderStore with folders following tags", () => {
  const tagsOf = (folder: FakeFolder, path: string) =>
    frontmatterTags(folder.files.get(path)?.text ?? "");

  it("gives files without tags their folders' chain when the folder opens", async () => {
    const { folder, store } = await setup();
    folder.edit("folder1/folder2/file1.md", "# File 1");
    folder.edit("top.md", "# Top");
    folder.edit("notes/tagged.md", "# Tagged #go");

    expect((await store.tags()).map(({ tag }) => tag.name)).toEqual(["folder1", "folder2", "go"]);
    expect(tagsOf(folder, "folder1/folder2/file1.md")).toEqual(["folder1#folder2"]);
    expect(folder.files.get("top.md")?.text).toBe("# Top");
    expect(folder.files.get("notes/tagged.md")?.text).toBe("# Tagged #go");
  });

  it("creates a note in the folder of its first chain, using the folders there", async () => {
    const { folder, store } = await setup();
    folder.edit("Folder1/old.md", "# Old");

    const nested = await store.create("# File 1\n\n#folder1#folder2", now);
    const fresh = await store.create("# Go\n\n#go #web", now);

    expect([nested.id, fresh.id]).toEqual(["Folder1/folder2/file-1.md", "go/go.md"]);
    expect(folder.files.has("Folder1/folder2/file-1.md")).toBe(true);
  });

  it("names the folders it makes in lower kebab case, and the tags stay as written", async () => {
    const { folder, store } = await setup();

    const note = await store.create("# Plan\n\n#My_Work#Сети", now);

    expect(note.id).toBe("my-work/seti/plan.md");
    expect((await store.tags()).map(({ tag }) => tag.name)).toEqual(["my_work", "сети"]);
    expect(folder.files.get(note.id)?.text).toMatch(/\n#My_Work#Сети$/);
    expect(await store.misplaced()).toEqual([]);
    expect(folder.files.has("my-work/seti/plan.md")).toBe(true);
  });

  it("moves a file when a save changes its chain, and removes the folder left empty", async () => {
    const { folder, store } = await setup();
    folder.edit("java/note.md", "# Note");
    const changes: string[] = [];
    store.onChange((change) => changes.push(`${change.previousId ?? ""}→${change.noteId}`));
    const note = await mustGet(store, "java/note.md");
    await store.saveReadingPosition("java/note.md", 0.4);

    const saved = await store.put(
      updateNote(note, note.markdown.replace("- java", "- go#web"), now),
    );

    expect(saved.id).toBe("go/web/note.md");
    expect([...folder.files.keys()]).toEqual(["go/web/note.md"]);
    expect(folder.removedFolders).toEqual(["java"]);
    expect(changes).toEqual(["java/note.md→go/web/note.md"]);
    expect((await store.readingState("go/web/note.md"))?.position).toBe(0.4);

    const top = await store.put(
      updateNote(saved, saved.markdown.replace(/---[^]*?---\n\n/, ""), now),
    );
    expect(top.id).toBe("note.md");
  });

  it("leaves a file where it is while a save keeps its chain", async () => {
    const { folder, store } = await setup();
    folder.edit("notes/x.md", "# X #java");

    const saved = await store.put(updateNote(await mustGet(store, "notes/x.md"), "# Y #java", now));

    expect(saved.id).toBe("notes/x.md");
    expect(folder.removedFolders).toEqual([]);
  });

  it("gives a file moved by another program its new folders' chain", async () => {
    const { folder, store } = await setup();
    folder.edit("a/one.md", "# One");
    await store.watch();
    await store.list();

    folder.move("a/one.md", "b/c/one.md");
    folder.notify({ paths: ["a/one.md", "b/c/one.md"], rescan: false });
    await new Promise((resolve) => setTimeout(resolve, 25));

    expect(tagsOf(folder, "b/c/one.md")).toEqual(["b#c"]);
    expect((await store.tags()).map(({ tag }) => tag.name)).toEqual(["b", "c"]);
  });

  it("reformats the collection: files with tags move into their chains' folders", async () => {
    const { folder, store } = await setup();
    folder.edit("x.md", "# X #java");
    folder.edit("old/y.md", "# Y #go#web");
    folder.edit("java/x.md", "# Placed #java");
    folder.edit("untagged.md", "# Untagged");
    const changes: string[] = [];
    store.onChange((change) => changes.push(`${change.previousId ?? ""}→${change.noteId}`));

    expect(await store.misplaced()).toEqual(["old/y.md", "x.md"]);
    expect(await store.reformat()).toBe(2);

    expect([...folder.files.keys()].sort()).toEqual([
      "go/web/y.md",
      "java/x-2.md",
      "java/x.md",
      "untagged.md",
    ]);
    expect(changes).toEqual(["old/y.md→go/web/y.md", "x.md→java/x-2.md"]);
    expect(folder.removedFolders).toEqual(["old"]);
    expect(await store.misplaced()).toEqual([]);
  });
});

describe("FolderStore with ignore rules", () => {
  const ids = async (store: FolderStore) => (await store.list()).map((note) => note.id).sort();

  it("skips hidden files and the default folders", async () => {
    const { folder, store } = await setup();
    folder.edit("note.md", "# Note");
    folder.edit(".obsidian/x.md", "hidden");
    folder.edit("node_modules/pkg/README.md", "# Package");
    folder.edit("project/dist/out.md", "built");

    expect(await ids(store)).toEqual(["note.md"]);
    expect(await store.ignoreText()).toBe(DEFAULT_IGNORE);
  });

  it("writes the folder's file and reads the folder again by the new rules", async () => {
    const { folder, store } = await setup();
    const changes: string[] = [];
    store.onChange((change) => changes.push(change.noteId));
    folder.edit("note.md", "# Note");
    folder.edit(".notes/hidden.md", "# Hidden");
    folder.edit("drafts/draft.md", "# Draft");
    expect(await ids(store)).toEqual(["drafts/draft.md", "note.md"]);

    await store.setIgnore("drafts/\n");

    expect(folder.ignoreFile).toBe("drafts/\n");
    expect(await store.ignoreText()).toBe("drafts/\n");
    expect(await ids(store)).toEqual([".notes/hidden.md", "note.md"]);
    expect(changes.sort()).toEqual([".notes/hidden.md", "drafts/draft.md"]);
    expect(folder.files.has("drafts/draft.md")).toBe(true);
  });

  it("ignores watcher reports of skipped files", async () => {
    const { folder, store } = await setup();
    await store.watch();
    folder.edit("note.md", "# Note");
    await store.list();

    folder.edit("dist/out.md", "built");
    folder.notify({ paths: ["dist/out.md"], rescan: false });
    await new Promise((resolve) => setTimeout(resolve, 25));

    expect(await ids(store)).toEqual(["note.md"]);
  });

  it("puts no note into a folder the rules skip", async () => {
    const { folder, store } = await setup();
    folder.edit("notes/a.md", "# A\n\n#notes");
    await store.list();

    const created = await store.create("# Built\n\n#dist", now);
    expect(created.id).toBe("built.md");

    const note = await mustGet(store, "notes/a.md");
    const saved = await store.put({ ...note, markdown: "# A\n\n#bin" });
    expect(saved.id).toBe("notes/a.md");
    expect(await store.misplaced()).toEqual([]);
  });
});

describe("FolderStore following external changes", () => {
  async function watched() {
    const context = await setup();
    const changes: string[] = [];
    context.store.onChange((change) =>
      changes.push(
        change.previousId
          ? `${change.previousId}→${change.noteId}`
          : `${change.source}:${change.noteId}`,
      ),
    );
    await context.store.watch();
    return { ...context, changes };
  }

  /** Gives the store time to apply a watcher event that should change nothing. */
  const settle = () => new Promise((resolve) => setTimeout(resolve, 25));

  it("updates a file edited in another program", async () => {
    const { folder, store, changes } = await watched();
    folder.edit("note.md", "# v1 #old");
    await store.list();

    folder.edit("note.md", "# v2 #new");
    folder.notify({ paths: ["note.md"], rescan: false });
    await vi.waitFor(() => {
      expect(changes).toEqual(["remote:note.md"]);
    });

    expect((await store.get("note.md"))?.markdown).toBe("# v2 #new");
    expect((await store.tags()).map(({ tag }) => tag.name)).toEqual(["new"]);
  });

  it("adds new files and removes deleted ones", async () => {
    const { folder, store, changes } = await watched();
    folder.edit("keep.md", "keep");
    folder.edit("gone.md", "gone");
    await store.list();

    folder.edit("new.md", "fresh words");
    folder.files.delete("gone.md");
    folder.notify({ paths: ["new.md", "gone.md"], rescan: false });
    await vi.waitFor(() => {
      expect([...changes].sort()).toEqual(["remote:gone.md", "remote:new.md"]);
    });

    expect((await store.list()).map((note) => note.id).sort()).toEqual(["keep.md", "new.md"]);
    expect((await store.search(parseQuery("fresh"))).map((hit) => hit.id)).toEqual(["new.md"]);
  });

  it("recognizes a rename and moves the reading position", async () => {
    const { folder, store, changes } = await watched();
    folder.edit("draft.md", "# Same content");
    await store.list();
    await store.saveReadingPosition("draft.md", 0.6);

    folder.move("draft.md", "final/Published.md");
    folder.notify({ paths: ["draft.md", "final/Published.md"], rescan: false });
    await vi.waitFor(() => {
      expect(changes).toEqual(["draft.md→final/Published.md"]);
    });

    expect((await store.readingState("final/Published.md"))?.position).toBe(0.6);
  });

  it("ignores its own writes coming back from the watcher", async () => {
    const { folder, store, changes } = await watched();
    folder.edit("note.md", "# v1");
    const note = await mustGet(store, "note.md");
    await store.put(updateNote(note, "# v2", now));
    changes.length = 0;

    folder.notify({ paths: ["note.md"], rescan: false });
    await settle();

    expect(changes).toEqual([]);
    // The recorded modification time follows the file, so the next save is not refused.
    await store.put(updateNote(await mustGet(store, "note.md"), "# v3", now));
    expect(folder.files.get("note.md")?.text).toContain("# v3");
  });

  it("reads everything again when asked to rescan", async () => {
    const { folder, store, changes } = await watched();
    folder.edit("a/one.md", "one");
    await store.list();

    folder.move("a/one.md", "b/one.md");
    folder.edit("b/two.md", "two");
    folder.notify({ paths: [], rescan: true });
    await vi.waitFor(() => {
      expect([...changes].sort()).toEqual(["a/one.md→b/one.md", "remote:b/two.md"]);
    });

    expect((await store.list()).map((note) => note.id).sort()).toEqual(["b/one.md", "b/two.md"]);
  });
});

describe("FolderStore robust reload", () => {
  it("waits for a file that vanishes briefly while another program saves it", async () => {
    const { folder, store } = await setup();
    const changes: string[] = [];
    store.onChange((change) => changes.push(change.noteId));
    folder.edit("note.md", "v1");
    await store.list();
    await store.watch();

    // Delete-and-recreate save: gone when the watcher fires, back a moment later.
    folder.files.delete("note.md");
    folder.notify({ paths: ["note.md"], rescan: false });
    folder.edit("note.md", "v2 from the editor");
    await vi.waitFor(() => {
      expect(changes).toEqual(["note.md"]);
    });

    expect((await store.get("note.md"))?.markdown).toBe("v2 from the editor");
  });

  it("opens files in the external editor and reveals them", async () => {
    const { folder, store } = await setup();
    folder.edit("note.md", "x");

    await store.openExternally("note.md");
    await store.reveal("note.md");

    expect(folder.opened).toEqual(["note.md"]);
    expect(folder.revealed).toEqual(["note.md"]);
  });
});
