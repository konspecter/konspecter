import { NO_SECRETS, touchSecrets, type Secrets } from "../../domain/secret/secrets";
import { openNoteStore, type NoteStore } from "../storage/note-store";
import { FakeServer, TEST_PASSPHRASE } from "./fake-server";
import { SyncEngine, type Scheduler } from "./sync-engine";

let databaseCount = 0;
const config = { serverUrl: "https://sync.example.com", token: "ksp_ada" };
const PIN = { salt: "0a", hash: "ff" };
const at = (hour: number) => new Date(Date.UTC(2026, 11, 14, hour));

const scheduler: Scheduler = { set: () => null, clear: () => undefined };

type Device = { store: NoteStore; engine: SyncEngine; heard: Secrets[] };

async function device(server: FakeServer): Promise<Device> {
  databaseCount += 1;
  const store = await openNoteStore(`secrets-sync-test-${String(databaseCount)}`);
  const engine = new SyncEngine(store, {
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
  const heard: Secrets[] = [];
  engine.onSecrets((secrets) => heard.push(secrets));
  return { store, engine, heard };
}

async function connected(d: Device): Promise<void> {
  await d.engine.connect(config);
  await d.engine.unlock(TEST_PASSPHRASE);
}

/** The owner changes the secrets on a device, as Settings does. */
async function change(d: Device, changes: Partial<Secrets>, when: Date): Promise<void> {
  const settings = await d.store.loadSettings();
  const secrets = touchSecrets({ ...settings.secrets, ...changes }, when);
  await d.store.saveSettings({ ...settings, secrets });
}

const secretsOf = async (d: Device) => (await d.store.loadSettings()).secrets;

describe("SyncEngine and the Secrets settings", () => {
  it("carries a PIN set on one device to the others, sealed", async () => {
    const server = new FakeServer();
    const a = await device(server);
    const b = await device(server);
    await connected(a);
    await connected(b);

    await change(a, { pin: PIN, tags: ["diary"], hidden: true }, at(10));
    await a.engine.syncNow();
    await b.engine.syncNow();

    const expected = { tags: ["diary"], hidden: true, pin: PIN, updated: at(10).toISOString() };
    expect(await secretsOf(b)).toEqual(expected);
    expect(b.heard).toEqual([expected]);
    expect(server.secretsInside).toEqual(expected);
    expect(server.secrets?.content).toMatch(/^ksp1\./);
    expect(server.secrets?.content).not.toContain("diary");
  });

  it("asks for the settings only when their revision moved", async () => {
    const server = new FakeServer();
    const a = await device(server);
    await connected(a);
    await change(a, { pin: PIN }, at(10));
    await a.engine.syncNow();
    const asked = () => server.requests.filter((r) => r.endsWith("/api/secrets")).length;
    const before = asked();

    await a.engine.syncNow();
    await a.engine.syncNow();

    expect(asked()).toBe(before);
  });

  it("sends secrets kept on the device from before they synced", async () => {
    const server = new FakeServer();
    const a = await device(server);
    const settings = await a.store.loadSettings();
    await a.store.saveSettings({ ...settings, secrets: { ...NO_SECRETS, pin: PIN, tags: ["x"] } });

    await connected(a);

    expect(server.secretsInside).toMatchObject({ pin: PIN, tags: ["x"] });
  });

  it("gives the account's secrets precedence over a device's older own", async () => {
    const server = new FakeServer();
    const a = await device(server);
    await connected(a);
    await change(a, { pin: PIN, tags: ["a"] }, at(10));
    await a.engine.syncNow();
    const b = await device(server);
    const settings = await b.store.loadSettings();
    await b.store.saveSettings({ ...settings, secrets: { ...NO_SECRETS, pin: PIN, tags: ["b"] } });

    await connected(b);

    expect((await secretsOf(b)).tags).toEqual(["a"]);
    expect(server.secretsInside).toMatchObject({ tags: ["a"] });
  });

  it("lets the later change win when both devices changed them", async () => {
    const server = new FakeServer();
    const a = await device(server);
    const b = await device(server);
    await connected(a);
    await connected(b);

    await change(b, { pin: PIN, tags: ["later"] }, at(11));
    await change(a, { pin: PIN, tags: ["earlier"] }, at(10));
    await a.engine.syncNow(); // Reaches the server first.
    await b.engine.syncNow(); // Later: it wins over A's.
    await a.engine.syncNow();

    expect((await secretsOf(a)).tags).toEqual(["later"]);
    expect((await secretsOf(b)).tags).toEqual(["later"]);
    expect(server.secretsInside).toMatchObject({ tags: ["later"] });
  });

  it("drops the PIN everywhere after a reset on the site, and takes a new one from any device", async () => {
    const server = new FakeServer();
    const a = await device(server);
    const b = await device(server);
    await connected(a);
    await connected(b);
    await change(a, { pin: PIN, tags: ["diary"] }, at(10));
    await a.engine.syncNow();
    await b.engine.syncNow();

    server.resetSecretPin();
    await a.engine.syncNow();
    await b.engine.syncNow();

    for (const d of [a, b]) {
      expect(await secretsOf(d)).toMatchObject({ pin: null, tags: ["diary"] });
    }
    const fresh = { salt: "0b", hash: "ee" };
    await change(b, { pin: fresh }, at(13));
    await b.engine.syncNow();
    await a.engine.syncNow();
    expect((await secretsOf(a)).pin).toEqual(fresh);
    expect(server.secrets?.pinResetAt).toBeNull();
  });

  it("does not keep a PIN changed offline against a reset made since", async () => {
    const server = new FakeServer();
    const a = await device(server);
    await connected(a);
    await change(a, { pin: PIN, tags: ["diary"] }, at(10));
    await a.engine.syncNow();

    server.resetSecretPin(at(11).toISOString());
    await change(a, { hidden: true }, at(12)); // Made before it heard of the reset.
    await a.engine.syncNow();

    expect(await secretsOf(a)).toMatchObject({ pin: null, hidden: true });
    expect(server.secretsInside).toMatchObject({ pin: null, hidden: true });
  });

  it("sends the secrets again under a new key", async () => {
    const server = new FakeServer();
    const a = await device(server);
    await connected(a);
    await change(a, { pin: PIN }, at(10));
    await a.engine.syncNow();

    server.resetKey();
    await server.setUpKey();
    await a.engine.syncNow(); // Locks: the key changed.
    await a.engine.unlock(TEST_PASSPHRASE);

    expect(server.secretsInside).toMatchObject({ pin: PIN });
  });

  it("leaves the secrets alone on a server from before they synced", async () => {
    const server = new FakeServer();
    server.syncsSecrets = false;
    const a = await device(server);
    await connected(a);
    await change(a, { pin: PIN }, at(10));
    await a.engine.syncNow();

    expect(server.requests.some((r) => r.endsWith("/api/secrets"))).toBe(false);
    expect(a.engine.getStatus().state).toBe("idle");
  });
});
