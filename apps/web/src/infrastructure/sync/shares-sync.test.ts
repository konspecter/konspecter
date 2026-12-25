import { NO_SECRETS } from "../../domain/secret/secrets";
import { SharePeopleError } from "../http/api-client";
import { openNoteStore, type NoteStore } from "../storage/note-store";
import { mustGet } from "../storage/test-utils";
import { FakeServer, TEST_PASSPHRASE } from "./fake-server";
import { FakeShares } from "./fake-shares";
import { SyncEngine, type Scheduler } from "./sync-engine";

let databaseCount = 0;
const scheduler: Scheduler = { set: () => null, clear: () => undefined };
const now = new Date("2026-12-25T10:00:00Z");
const BOB = "bob@example.com";

type Device = { store: NoteStore; engine: SyncEngine; server: FakeServer };

function engineOn(store: NoteStore, server: FakeServer): SyncEngine {
  return new SyncEngine(store, {
    fetch: server.fetch,
    scheduler,
    isOnline: () => true,
    isVisible: () => true,
    secrets: {
      read: async () => (await store.loadSettings()).secrets,
      async write(secrets) {
        await store.saveSettings({ ...(await store.loadSettings()), secrets });
      },
    },
  });
}

async function device(server: FakeServer, token: string): Promise<Device> {
  databaseCount += 1;
  const store = await openNoteStore(`shares-sync-test-${String(databaseCount)}`);
  const engine = engineOn(store, server);
  await engine.connect({ serverUrl: "https://sync.example.com", token });
  await engine.unlock(TEST_PASSPHRASE);
  return { store, engine, server };
}

/** Two accounts on one server, each with a device. */
async function adaAndBob() {
  const shares = new FakeShares();
  const ada = await device(new FakeServer({ shares }), "ksp_ada");
  const bob = await device(new FakeServer({ shares, email: BOB }), "ksp_bob");
  return { shares, ada, bob };
}

async function add(d: Device, markdown: string): Promise<string> {
  const { id } = await d.store.create(markdown, now);
  await d.engine.syncNow();
  return id;
}

async function edit(d: Device, id: string, markdown: string): Promise<void> {
  await d.store.put({ ...(await mustGet(d.store, id)), markdown });
  await d.engine.syncNow();
}

/** What a device holds of other people's notes. */
async function received(d: Device): Promise<string[]> {
  await d.engine.syncNow();
  return (await d.engine.sharedNotes())
    .map((note) => note.markdown.split("\n").at(-1) ?? "")
    .sort();
}

async function shareTag(from: Device, tag: string, to: Device): Promise<string> {
  await from.engine.share({ tag, title: `#${tag}`, people: [BOB] });
  await to.engine.syncNow();
  const id = to.engine.getShares().index.received.find((share) => share.tag === tag)?.id ?? "";
  await to.engine.answerShare(id, true);
  return id;
}

describe("SyncEngine and sharing", () => {
  it("shares a note from the invitation to unsharing it", async () => {
    const { shares, ada, bob } = await adaAndBob();
    const id = await add(ada, "maps");
    await ada.engine.share({ noteId: id, title: "Maps", people: [BOB] });

    await bob.engine.syncNow();
    const [invitation] = bob.engine.getShares().index.received;
    expect(invitation).toMatchObject({ title: "Maps", accepted: false, copies: [] });
    expect(invitation?.owner.email).toBe("ada@example.com");
    expect(await received(bob)).toEqual([]);

    const shareId = invitation?.id ?? "";
    await bob.engine.answerShare(shareId, true);
    expect(await received(bob)).toEqual(["maps"]);
    expect(await bob.store.list()).toEqual([]); // Not one of Bob's own notes.

    await edit(ada, id, "maps and sets");
    expect(await received(bob)).toEqual(["maps and sets"]);
    await ada.engine.syncNow();
    expect(ada.engine.getShares().index.mine[0]?.people[0]).toMatchObject({
      name: "bob",
      accepted: true,
    });

    await ada.engine.unshare(shareId);
    expect(shares.readable).toEqual({});
    expect(await received(bob)).toEqual([]);
    expect(bob.engine.getShares().index.received).toEqual([]);
  });

  it("sends nothing readable of a note that is not shared", async () => {
    const { shares, ada, bob } = await adaAndBob();
    await add(ada, "a private thought");
    await add(ada, "#java streams");
    await shareTag(ada, "java", bob);

    expect(Object.values(shares.readable)).toHaveLength(1);
    expect(ada.server.bodies.filter((body) => body.includes("streams"))).toHaveLength(1);
    expect(ada.server.bodies.some((body) => body.includes("private thought"))).toBe(false);
  });

  it("follows a shared tag: notes that get it join, those that lose it leave", async () => {
    const { ada, bob } = await adaAndBob();
    const first = await add(ada, "#java one");
    await shareTag(ada, "java", bob);
    expect(await received(bob)).toEqual(["#java one"]);

    await add(ada, "#java two");
    expect(await received(bob)).toEqual(["#java one", "#java two"]);

    await edit(ada, first, "#go one");
    expect(await received(bob)).toEqual(["#java two"]);
  });

  it("keeps secret notes out of a shared tag, a PIN or not", async () => {
    const { ada, bob } = await adaAndBob();
    const both = await add(ada, "#java #diary dear");
    await add(ada, "#java open");
    await shareTag(ada, "java", bob);
    expect(await received(bob)).toHaveLength(2);

    const settings = await ada.store.loadSettings();
    const secrets = { ...NO_SECRETS, tags: ["diary"], updated: now.toISOString() };
    await ada.store.saveSettings({ ...settings, secrets });
    await ada.engine.syncNow();
    expect(await received(bob)).toEqual(["#java open"]);

    // On its own it is shared on purpose.
    await ada.engine.share({ noteId: both, title: "Dear", people: [BOB] });
    await bob.engine.syncNow();
    const id = bob.engine.getShares().index.received.find((share) => share.noteId === both)?.id;
    await bob.engine.answerShare(id ?? "", true);
    expect(await received(bob)).toEqual(["#java #diary dear", "#java open"]);
  });

  it("withdraws a deleted note, and its own share with it", async () => {
    const { shares, ada, bob } = await adaAndBob();
    const id = await add(ada, "#java one");
    await shareTag(ada, "java", bob);
    await ada.engine.share({ noteId: id, title: "One", people: [BOB] });

    await ada.store.delete(id);
    await ada.engine.syncNow();

    expect(shares.readable).toEqual({});
    expect(await received(bob)).toEqual([]);
    expect(ada.engine.getShares().index.mine.map((share) => share.tag)).toEqual(["java"]);
  });

  it("lets another device of the owner publish what the first did not", async () => {
    const { shares, ada, bob } = await adaAndBob();
    await add(ada, "#java one");
    shares.full = true;
    await shareTag(ada, "java", bob);
    expect(ada.engine.getStatus().state).toBe("full");
    expect(await received(bob)).toEqual([]);

    shares.full = false;
    const laptop = await device(ada.server, "ksp_ada");
    expect(await received(bob)).toEqual(["#java one"]);
    await ada.engine.syncNow();
    expect(ada.engine.getStatus().state).toBe("idle");
    expect(laptop.engine.getShares().index.mine).toEqual(ada.engine.getShares().index.mine);
  });

  it("does not send a copy the server refused again until the note changes", async () => {
    const { ada, bob } = await adaAndBob();
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const id = await add(ada, "#java a\0b");
    await shareTag(ada, "java", bob);
    const uploads = () => ada.server.requests.filter((r) => r.startsWith("PUT /api/shares")).length;
    await ada.engine.syncNow();
    expect(uploads()).toBe(1);
    expect(ada.engine.getStatus().state).toBe("idle");

    await edit(ada, id, "#java ab");
    expect(await received(bob)).toEqual(["#java ab"]);
  });

  it("asks for the shares only when they moved", async () => {
    const { ada, bob } = await adaAndBob();
    await add(ada, "#java one");
    await shareTag(ada, "java", bob);
    await ada.engine.syncNow();
    await bob.engine.syncNow();
    const asked = (d: Device) => d.server.requests.filter((r) => r.includes("/api/shares")).length;
    const before = [asked(ada), asked(bob)];
    await ada.engine.syncNow();
    await bob.engine.syncNow();
    expect([asked(ada), asked(bob)]).toEqual(before);
  });

  it("names the people it cannot invite, and shares nothing", async () => {
    const { shares, ada } = await adaAndBob();
    const id = await add(ada, "maps");
    const sharing = ada.engine.share({ noteId: id, title: "", people: [BOB, "ada@example.com"] });
    await expect(sharing).rejects.toBeInstanceOf(SharePeopleError);
    await expect(sharing).rejects.toMatchObject({
      code: "invalid_people",
      people: ["ada@example.com"],
    });
    expect(shares.shares).toEqual([]);
  });

  it("sends a new note before sharing it", async () => {
    const { shares, ada } = await adaAndBob();
    const { id } = await ada.store.create("just written", now);
    await ada.engine.share({ noteId: id, title: "", people: [BOB] });
    expect(shares.readable[id]).toContain("just written");
  });

  it("remembers a postponed invitation, and what was shared, over a restart", async () => {
    const { ada, bob } = await adaAndBob();
    await add(ada, "#java one");
    await shareTag(ada, "java", bob);
    await add(ada, "#go two");
    await ada.engine.share({ tag: "go", title: "#go", people: [BOB] });
    await bob.engine.syncNow();
    const later = bob.engine.getShares().index.received.find((share) => share.tag === "go")?.id;
    await bob.engine.postponeShare(later ?? "");

    const again = engineOn(bob.store, bob.server);
    bob.server.failWith = "network";
    await again.start();
    expect(again.getShares()).toMatchObject({ available: true, postponed: [later] });
    expect(await again.sharedNotes()).toHaveLength(1);
    again.stop();
  });

  it("forgets other people's notes when it disconnects", async () => {
    const { ada, bob } = await adaAndBob();
    await add(ada, "#java one");
    await shareTag(ada, "java", bob);
    expect(await received(bob)).toHaveLength(1);
    await bob.engine.disconnect();
    expect(await bob.engine.sharedNotes()).toEqual([]);
    expect(bob.engine.getShares().available).toBe(false);
  });

  it("has no sharing on a server from before it", async () => {
    const server = new FakeServer();
    const ada = await device(server, "ksp_ada");
    await add(ada, "#java one");
    expect(ada.engine.getShares().available).toBe(false);
    expect(ada.engine.getStatus().state).toBe("idle");
    expect(server.requests.some((request) => request.includes("shares"))).toBe(false);
  });
});
