import { createNote, updateNote } from "../../domain/note/note";
import { FakeServer, TEST_PASSPHRASE } from "../sync/fake-server";
import { SyncEngine } from "../sync/sync-engine";
import { NoteRoots } from "./note-roots";
import { openNoteStore } from "./note-store";
import { mustGet } from "./test-utils";

const date = new Date("2026-09-28T10:00:00Z");
let count = 0;
const newStore = () => openNoteStore(`note-roots-test-${String((count += 1))}`);

const rootNames = (roots: NoteRoots) => roots.getSnapshot().map((root) => root.name);

describe("NoteStore folders", () => {
  it("keeps a note's folder through edits, and files a new note in one", async () => {
    const store = await newStore();
    const note = await store.create("# Go #lang", date, { folder: "Work" });
    expect(note.folder).toBe("Work");

    await store.put(
      updateNote({ id: note.id, markdown: note.markdown }, "# Go, edited #lang", date),
    );
    expect((await mustGet(store, note.id)).folder).toBe("Work");
    await store.put(createNote("# Plain", date, "plain"));
    expect((await mustGet(store, "plain")).folder).toBeUndefined();

    expect((await store.folderTags("Work")).map((count) => count.tag.name)).toEqual(["lang"]);
    expect(await store.folderTags(null)).toEqual([]);
  });

  it("takes the folder a pulled note is filed in, and pushes the one it holds", async () => {
    const server = new FakeServer();
    await server.write("n1", "# Go", "Work");
    const store = await newStore();
    const engine = new SyncEngine(store, {
      fetch: server.fetch,
      scheduler: { set: () => null, clear: () => undefined },
      random: () => 0.5,
      isOnline: () => true,
      now: () => date,
      isVisible: () => true,
    });
    await engine.connect({ serverUrl: "https://sync.example.com", token: "ksp_ada" });
    await engine.unlock(TEST_PASSPHRASE);
    expect((await mustGet(store, "n1")).folder).toBe("Work");

    const made = await store.create("# Rust", date, { folder: "Work" });
    await engine.syncNow();
    expect(server.notes.get(made.id)?.folderName).toBe("Work");
    engine.stop();
  });

  it("disconnects a folder: its notes go, and each deletion names the folder", async () => {
    const server = new FakeServer();
    await server.write("n1", "# Go", "Work");
    await server.write("n2", "# Home", "Home");
    const store = await newStore();
    const engine = new SyncEngine(store, {
      fetch: server.fetch,
      scheduler: { set: () => null, clear: () => undefined },
      random: () => 0.5,
      isOnline: () => true,
      now: () => date,
      isVisible: () => true,
    });
    await engine.connect({ serverUrl: "https://sync.example.com", token: "ksp_ada" });
    await engine.unlock(TEST_PASSPHRASE);
    const unsynced = await store.create("# Draft", date, { folder: "Work" });

    expect(await store.disconnectFolder("Work")).toBe(2);
    expect(await store.get("n1")).toBeUndefined();
    expect(await store.get(unsynced.id)).toBeUndefined();
    expect(await store.get("n2")).toBeDefined();
    await engine.syncNow();
    // The note that never reached the server is not sent at all.
    expect(server.deletions).toEqual([{ id: "n1", leftFolder: "Work" }]);
    expect(server.notes.get("n1")?.folderName).toBe("Work");
    expect(await store.syncEntries()).toEqual([
      expect.objectContaining({ noteId: "n2", dirty: false }),
    ]);
    engine.stop();
  });

  it("drops the notes of a folder disconnected on another device", async () => {
    const server = new FakeServer();
    await server.write("n1", "# Go", "Work");
    const store = await newStore();
    const engine = new SyncEngine(store, {
      fetch: server.fetch,
      scheduler: { set: () => null, clear: () => undefined },
      random: () => 0.5,
      isOnline: () => true,
      now: () => date,
      isVisible: () => true,
    });
    await engine.connect({ serverUrl: "https://sync.example.com", token: "ksp_ada" });
    await engine.unlock(TEST_PASSPHRASE);
    await server.remove("n1", "Work");
    await engine.syncNow();
    expect(await store.get("n1")).toBeUndefined();
    engine.stop();
  });
});

describe("NoteRoots", () => {
  it("makes a root of every folder name once there are two, the notes in none last", async () => {
    const store = await newStore();
    await store.create("# Go", date, { folder: "Work" });
    const roots = await NoteRoots.open(store);
    expect(roots.getSnapshot()).toEqual([]);

    const listener = vi.fn();
    roots.subscribe(listener);
    const java = await store.create("# Java", date, { folder: "Konspecter" });
    await vi.waitFor(() => {
      expect(rootNames(roots)).toEqual(["Konspecter", "Work"]);
    });
    expect(listener).toHaveBeenCalled();
    expect(roots.folderOf(java.id)).toBe("Konspecter");

    const plain = await store.create("# Plain", date);
    await vi.waitFor(() => {
      expect(rootNames(roots)).toEqual(["Konspecter", "Work", null]);
    });
    expect(roots.folderOf(plain.id)).toBeNull();

    await store.delete(java.id);
    await vi.waitFor(() => {
      expect(rootNames(roots)).toEqual([]);
    });
  });

  it("names the only folder the notes are filed in, and none with several", async () => {
    const store = await newStore();
    await store.create("# Go", date, { folder: "Work" });
    await store.create("# Loose", date);
    const roots = await NoteRoots.open(store);
    expect(roots.soleFolder()).toBe("Work");

    await store.create("# Plans", date, { folder: "Plans" });
    await vi.waitFor(() => {
      expect(roots.soleFolder()).toBeNull();
    });
  });

  it("drops a disconnected folder's root", async () => {
    const store = await newStore();
    await store.create("# Go", date, { folder: "Work" });
    await store.create("# Plans", date, { folder: "Plans" });
    const roots = await NoteRoots.open(store);
    expect(rootNames(roots)).toEqual(["Plans", "Work"]);

    await roots.disconnect("Plans");
    await vi.waitFor(() => {
      expect(rootNames(roots)).toEqual([]);
    });
  });
});
