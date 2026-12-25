import { openKeyTransfer, unlock } from "@konspecter/crypto";
import { NO_SECRETS, type Secrets } from "../../domain/secret/secrets";
import {
  secretsText,
  settleSecrets,
  takenSecrets,
  type RemoteSecrets,
} from "../../domain/secret/synced";
import { noteTags, readNote } from "../../domain/note/note";
import {
  NO_SHARES,
  parseShareIndex,
  planPublishing,
  withCopy,
  type CopyChange,
  type SettledNote,
  type ShareIndex,
  type SharedNote,
} from "../../domain/share/shares";
import { planResolution } from "../../domain/sync/conflicts";
import type { ConnectLink } from "../../domain/sync/connect-link";
import { isSettled, type RemoteNote, type SyncEntry } from "../../domain/sync/sync-state";
import {
  ApiClient,
  ApiError,
  connectDevice,
  NetworkError,
  RevisionConflictError,
  SecretsConflictError,
  type Account,
  type Cipher,
  type DeviceAuthorization,
  type DeviceDescription,
  type HandedKey,
  type AccountState,
  type ServerConfig,
  type ShareRequest,
  type SyncAccess,
  type SyncStorage,
} from "../http/api-client";
import type { NoteStore } from "../storage/note-store";
import { ChangeStream } from "./change-stream";
import { deviceLogin } from "./device-login";

/**
 * "disconnected": the server stopped accepting this device (disconnected on
 * the site, or the account deleted). Nothing syncs until it signs in again;
 * every note and its sync state stay.
 *
 * "locked": connected, but without the account's content key, so no note
 * can be sent or read: encryption must be set up on the site first, or the
 * passphrase entered (see SyncStatus.lock).
 *
 * "unpaid": connected, but the server wants a subscription (paid sync).
 * Nothing is lost or held back: local changes wait, and sync carries on by
 * itself once the account is paid again.
 *
 * "full": the account's storage on the server is full (its quota). Changes
 * that need more room wait, everything else syncs, and they go once there is
 * room again (notes deleted, or a larger quota).
 */
export type SyncState =
  | "disabled"
  | "idle"
  | "syncing"
  | "offline"
  | "error"
  | "disconnected"
  | "locked"
  | "unpaid"
  | "full"
  /** Disconnected on the site to be wiped: erasing what the device holds. */
  | "wiping";

/** Why sync is locked: no key on the server yet ("setup"), or one to unlock ("unlock"). */
export type SyncLock = "setup" | "unlock";

export type SyncStatus = {
  readonly state: SyncState;
  readonly account: Account | null;
  readonly serverUrl: string | null;
  /** ISO 8601 time of the last completed cycle. */
  readonly lastSyncedAt: string | null;
  /** Local changes waiting to be pushed. */
  readonly pending: number;
  /** Notes held back: changes the server refused. */
  readonly blocked: number;
  /** Why the last cycle failed (not set when offline); the interface words it. */
  readonly error: Error | null;
  /** Set while the state is "locked". */
  readonly lock: SyncLock | null;
  /** Whether the account may sync and until when, as the server last said. */
  readonly access: SyncAccess | null;
  /** How full the account's storage is, as the server last said. */
  readonly storage: SyncStorage | null;
};

/** There is no key to unlock: encryption is not set up on the server. */
export class NoKeyError extends Error {
  override readonly name = "NoKeyError";
  constructor() {
    super("Encryption is not set up for this account");
  }
}

/** The server's key is not the one this device holds (reset, or set up anew). */
class KeyChangedError extends Error {
  constructor(readonly keyId: string | null) {
    super("The account's key changed");
  }
}

/**
 * Where sync reads and writes the device's notes, by their server ids: the app
 * library (`NoteStore`), or on the desktop the folder (`folder/folder-sync.ts`).
 */
export type SyncStore = Pick<
  NoteStore,
  | "get"
  | "onChange"
  | "pendingSync"
  | "syncEntries"
  | "markPushed"
  | "blockSync"
  | "applyRemote"
  | "applyResolution"
  | "resetSync"
  | "syncCursor"
  | "setSyncCursor"
  | "loadMeta"
  | "saveMeta"
  | "syncedNote"
  | "sharedNotes"
  | "sharedNote"
  | "saveSharedNote"
  | "dropSharedNotes"
> & {
  /** The app's id of a synced note, null when it is not here; without it, the ids are the same. */
  localId?(noteId: string): string | null;
  /** The server's id of a note of the app, null when it has none yet. */
  serverId?(localId: string): string | null;
  /**
   * Every change on the server is applied. Returns whether notes held back
   * until then are ready to push (a folder new to sync, once matched).
   */
  pulled?(): Promise<boolean>;
};

/** What the account shares and is offered, as the screens show it (ADR-036). */
export type Shares = {
  /** Whether the server shares notes at all: not before the first sync, nor an older one. */
  readonly available: boolean;
  readonly index: ShareIndex;
  /** The invitations answered with "Later" on this device: not asked about again. */
  readonly postponed: readonly string[];
};

const SHARING_UNAVAILABLE: Shares = { available: false, index: NO_SHARES, postponed: [] };

type StoredConfig = ServerConfig & { readonly account: Account };

/** Where this device was connected before the server let it go. */
type Disconnected = { readonly serverUrl: string; readonly account: Account };

/**
 * Where the access token is kept. Without one, it is stored with the rest of
 * the connection in IndexedDB; the desktop app keeps it in the OS keychain.
 */
export type CredentialStore = {
  load(): Promise<string | null>;
  save(token: string): Promise<void>;
  clear(): Promise<void>;
};

/**
 * Where the device keeps its Secrets settings (ADR-035): the app's settings.
 * The engine reads them to send a change, and writes those of another
 * device.
 */
export type SecretsSettings = {
  read(): Promise<Secrets>;
  write(secrets: Secrets): Promise<void>;
};

export type Scheduler = {
  set: (callback: () => void, delayMs: number) => unknown;
  clear: (handle: unknown) => void;
};

export type SyncEngineOptions = {
  fetch?: (input: string, init?: RequestInit) => Promise<Response>;
  scheduler?: Scheduler;
  now?: () => Date;
  random?: () => number;
  isOnline?: () => boolean;
  /** Whether the page is shown; the change stream is closed while it is hidden. */
  isVisible?: () => boolean;
  credentials?: CredentialStore;
  /**
   * Erases what the device holds, once the server says it was disconnected
   * to be wiped (401 device_wiped). The engine has stopped for good by then.
   * The receipt is what tells the server, afterwards, that the wipe is done
   * (`confirmWiped`). Without it, such a device is only disconnected.
   */
  onWiped?: (receipt: WipeReceipt) => Promise<void>;
  /** The Secrets settings, synced with the account's; without them they are not synced. */
  secrets?: SecretsSettings;
};

/**
 * What a wiped device keeps to tell the server the wipe is done: its own
 * token, which the server now takes for nothing but signing out.
 */
export type WipeReceipt = { readonly serverUrl: string; readonly token: string };

const CONFIG_KEY = "syncConfig";
/**
 * The content key: `{ keyId, key }`, the key a non-extractable CryptoKey,
 * or null once it was dropped (its id is kept, to tell whether a key
 * unlocked later is the same one).
 */
const KEY_KEY = "syncKey";
/**
 * The Secrets settings last sent or taken: `{ revision, synced }`, the
 * server's revision and `secretsText` of the settings then. Settings that
 * differ from them are a change to send.
 */
const SECRETS_KEY = "secretsSync";
type SecretsSync = { readonly revision: number; readonly synced: string };
const NEVER_SYNCED: SecretsSync = { revision: 0, synced: secretsText(NO_SECRETS) };

/** What the account shares and is offered, as last read: `Shares` without `available`. */
const SHARES_KEY = "shares";

function parseStoredShares(value: unknown): Shares {
  if (typeof value !== "object" || value === null) return SHARING_UNAVAILABLE;
  const { index, postponed } = value as Record<string, unknown>;
  try {
    return {
      available: true,
      index: parseShareIndex(index),
      postponed: Array.isArray(postponed)
        ? postponed.filter((id): id is string => typeof id === "string")
        : [],
    };
  } catch {
    return SHARING_UNAVAILABLE; // Read again from the server.
  }
}

function parseSecretsSync(value: unknown): SecretsSync {
  if (typeof value !== "object" || value === null) return NEVER_SYNCED;
  const { revision, synced } = value as Record<string, unknown>;
  return typeof revision === "number" && typeof synced === "string"
    ? { revision, synced }
    : NEVER_SYNCED;
}

/** Between cycles while the change stream reports changes as they happen. */
const INTERVAL_MS = 60_000;
/** Between cycles while it is down (or the server has none). */
const POLL_MS = 10_000;
/**
 * After a local save: long enough to gather the writes of one action (an
 * import), short enough that other devices see an edit about half a second
 * after the typing pauses.
 */
const LOCAL_CHANGE_DELAY_MS = 100;
const FIRST_RETRY_MS = 2_000;
const MAX_RETRY_MS = 5 * 60_000;
/** Between checks whether the account was paid again, while sync waits for it. */
const UNPAID_CHECK_MS = 10 * 60_000;
/** How old the account's sync state may get before it is asked again. */
const ACCESS_TTL_MS = 60 * 60_000;
/** How long a factory reset waits for the server to sign the device out. */
const SIGN_OUT_WAIT_MS = 3_000;

/** The handed-over content key, opened with the link's secret; null when it does not open. */
async function openHandedKey(handed: HandedKey, secret: string): Promise<Cipher | null> {
  try {
    return {
      keyId: handed.keyId,
      key: await openKeyTransfer(handed.keyId, handed.sealedKey, secret),
    };
  } catch (error) {
    console.error("The key handed over with the connect code does not open:", error);
    return null;
  }
}

const browserScheduler: Scheduler = {
  set: (callback, delayMs) => setTimeout(callback, delayMs),
  clear: (handle) => {
    clearTimeout(handle as ReturnType<typeof setTimeout>);
  },
};

/**
 * Keeps the local notes and the server in step in the background. The UI
 * never waits for it: every read and write goes to local storage, and the
 * engine exchanges changes whenever it can.
 *
 * A cycle pushes local changes (each based on the revision it was edited
 * from) and then pulls the server's changes since the last cursor. A note
 * changed on both sides is settled at the end of the cycle: the later edit
 * wins (see domain/sync/conflicts.ts). The server's change stream starts a
 * cycle whenever something changes there.
 */
export class SyncEngine {
  readonly #store: SyncStore;
  readonly #fetch: SyncEngineOptions["fetch"];
  readonly #scheduler: Scheduler;
  readonly #now: () => Date;
  readonly #random: () => number;
  readonly #isOnline: () => boolean;
  readonly #isVisible: () => boolean;
  readonly #credentials: CredentialStore | null;
  readonly #onWiped: ((receipt: WipeReceipt) => Promise<void>) | null;
  readonly #secrets: SecretsSettings | null;
  readonly #secretsListeners = new Set<(secrets: Secrets) => void>();
  #shares: Shares = SHARING_UNAVAILABLE;
  readonly #sharesListeners = new Set<() => void>();
  /** The tags of notes as of a revision, so a cycle reads only the changed ones. */
  readonly #tags = new Map<string, SettledNote>();
  /** Copies the server refused for good (too large, not text), by revision. */
  readonly #refusedCopies = new Set<string>();
  /** Told to wipe itself: no cycle, timer or stream starts again. */
  #wiped = false;

  #config: StoredConfig | null = null;
  #disconnected: Disconnected | null = null;
  #cipher: Cipher | null = null;
  /** The id of the key this device last held; null if it never held one. */
  #keyId: string | null = null;
  #status: SyncStatus = {
    state: "disabled",
    account: null,
    serverUrl: null,
    lastSyncedAt: null,
    pending: 0,
    blocked: 0,
    error: null,
    lock: null,
    access: null,
    storage: null,
  };
  /** When the account's sync state was last asked (ms). */
  #accessAt = 0;
  readonly #listeners = new Set<() => void>();
  #timer: unknown = null;
  #running: Promise<void> | null = null;
  /** The cycle queued to follow the running one. */
  #next: Promise<void> | null = null;
  #failures = 0;
  #stopListening: (() => void) | null = null;
  #stream: ChangeStream | null = null;
  #streaming = false;

  constructor(store: SyncStore, options: SyncEngineOptions = {}) {
    this.#store = store;
    this.#fetch = options.fetch;
    this.#scheduler = options.scheduler ?? browserScheduler;
    this.#now = options.now ?? (() => new Date());
    this.#random = options.random ?? Math.random;
    this.#isOnline = options.isOnline ?? (() => navigator.onLine);
    this.#isVisible = options.isVisible ?? (() => document.visibilityState === "visible");
    this.#credentials = options.credentials ?? null;
    this.#onWiped = options.onWiped ?? null;
    this.#secrets = options.secrets ?? null;
  }

  // --- Status for the UI (useSyncExternalStore) -------------------------

  getStatus = (): SyncStatus => this.#status;

  subscribe = (listener: () => void): (() => void) => {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  };

  /** Calls `listener` with the Secrets settings another device changed, once they are stored. */
  onSecrets = (listener: (secrets: Secrets) => void): (() => void) => {
    this.#secretsListeners.add(listener);
    return () => this.#secretsListeners.delete(listener);
  };

  /** The owner changed the Secrets settings here: send them soon. */
  secretsChanged(): void {
    this.#schedule(LOCAL_CHANGE_DELAY_MS, { sooner: true });
  }

  /** What the account shares and is offered (useSyncExternalStore). */
  getShares = (): Shares => this.#shares;

  subscribeShares = (listener: () => void): (() => void) => {
    this.#sharesListeners.add(listener);
    return () => this.#sharesListeners.delete(listener);
  };

  #setStatus(changes: Partial<SyncStatus>): void {
    this.#status = { ...this.#status, ...changes };
    for (const listener of this.#listeners) listener();
  }

  // --- Lifecycle ---------------------------------------------------------

  /** Loads the saved server connection and starts syncing if there is one. */
  async start(): Promise<void> {
    await this.#loadKey();
    this.#showShares(parseStoredShares(await this.#store.loadMeta(SHARES_KEY)));
    const saved = parseStoredConfig(await this.#store.loadMeta(CONFIG_KEY));
    if (saved?.disconnected) {
      this.#disconnected = { serverUrl: saved.serverUrl, account: saved.account };
      this.#listen();
      await this.#refreshCounts({ state: "disconnected", ...this.#disconnected });
      return;
    }
    this.#config = await this.#loadConfig();
    this.#listen();
    if (this.#config) {
      this.#setStatus({
        state: "idle",
        account: this.#config.account,
        serverUrl: this.#config.serverUrl,
      });
      this.#openStream();
      await this.syncNow();
    }
  }

  stop(): void {
    this.#stopListening?.();
    this.#stopListening = null;
    this.#closeStream();
    this.#cancelTimer();
  }

  /**
   * Checks the credentials, saves them and syncs. Connecting to another
   * account queues every local note for upload to it.
   */
  async connect(config: ServerConfig): Promise<Account> {
    return this.#connect(config, null);
  }

  /** Connects as `connect` does, unlocked at once with `handed` if there is one. */
  async #connect(config: ServerConfig, handed: Cipher | null): Promise<Account> {
    const serverUrl = normalizeServerUrl(config.serverUrl);
    const token = config.token.trim();
    const account = await this.#client({ serverUrl, token }).me();
    // Back to the account this device was disconnected from: carry on.
    const previous = this.#config ?? this.#disconnected;
    const sameAccount = previous?.serverUrl === serverUrl && previous.account.id === account.id;
    if (!sameAccount) {
      await this.#resetSync();
      await this.#saveKey(null, null); // Another account has another key.
    }
    if (handed) {
      // As unlocking: a key this device has not held means the server's notes were made without it.
      if (handed.keyId !== this.#keyId) await this.#resetSync();
      await this.#saveKey(handed.keyId, handed.key);
    }
    this.#closeStream();
    this.#disconnected = null;
    this.#config = { serverUrl, token, account };
    await this.#saveConfig(this.#config);
    this.#failures = 0;
    this.#setStatus({ state: "idle", account, serverUrl, error: null, lock: null });
    this.#openStream();
    await this.syncNow();
    return account;
  }

  /**
   * Unlocks the account's content key with the passphrase and syncs. A key
   * this device has not held before (the first, or a new one after a reset)
   * means the server's notes were made without this device: everything is
   * uploaded again. Throws WrongSecretError for a wrong passphrase and
   * NoKeyError when encryption is not set up.
   */
  async unlock(passphrase: string): Promise<void> {
    const config = this.#config;
    if (!config) throw new Error("Not connected");
    const record = await this.#client(config).key();
    if (!record) {
      this.#setStatus({ state: "locked", lock: "setup" });
      throw new NoKeyError();
    }
    const key = await unlock(record, passphrase);
    if (record.keyId !== this.#keyId) await this.#resetSync();
    await this.#saveKey(record.keyId, key);
    this.#failures = 0;
    this.#setStatus({ state: "idle", lock: null, error: null });
    await this.syncNow();
  }

  /**
   * Signs in through the browser: shows the owner a code (`onCode`), waits
   * while they approve it on the site, then connects with the token the
   * server hands over. Aborting `signal` cancels the wait.
   */
  async signInWithBrowser(
    serverUrl: string,
    device: DeviceDescription,
    onCode: (authorization: DeviceAuthorization) => void,
    signal?: AbortSignal,
  ): Promise<Account> {
    const url = normalizeServerUrl(serverUrl);
    const token = await deviceLogin(url, device, {
      fetch: this.#fetch,
      onCode,
      sleep: (ms) => this.#sleep(ms, signal),
    });
    signal?.throwIfAborted();
    return this.connect({ serverUrl: url, token });
  }

  /**
   * Connects with a link from the account site (scanned as a QR code, or
   * pasted): the server trades its one-time code for this device's token.
   * When the site's browser handed the content key over too, the link's
   * secret opens it and no passphrase is needed; a key that does not open
   * leaves sync locked, to unlock with the passphrase as usual.
   */
  async connectWithLink(link: ConnectLink, device: DeviceDescription): Promise<Account> {
    const { token, key } = await connectDevice(link.serverUrl, link.code, device, this.#fetch);
    const handed = key && link.keySecret ? await openHandedKey(key, link.keySecret) : null;
    return this.#connect({ serverUrl: link.serverUrl, token }, handed);
  }

  #sleep(ms: number, signal: AbortSignal | undefined): Promise<void> {
    return new Promise((resolve, reject) => {
      if (signal?.aborted) {
        reject(signal.reason as Error);
        return;
      }
      const handle = this.#scheduler.set(resolve, ms);
      signal?.addEventListener(
        "abort",
        () => {
          this.#scheduler.clear(handle);
          reject(signal.reason as Error);
        },
        { once: true },
      );
    });
  }

  /**
   * Stops syncing and signs this device out of the server (when it can be
   * reached; the device then leaves the account's list). Local notes stay;
   * reconnecting to the same account resumes.
   */
  async disconnect(): Promise<void> {
    await this.#signOut();
  }

  /**
   * Factory reset: disconnects and stops for good. The page reloads next, so
   * this waits (a few seconds at most) for the server to sign the device out.
   */
  async forget(): Promise<void> {
    const signedOut = await this.#signOut();
    this.stop();
    let timer: unknown = null;
    await Promise.race([
      signedOut.done,
      new Promise<void>((resolve) => {
        timer = this.#scheduler.set(resolve, SIGN_OUT_WAIT_MS);
      }),
    ]);
    this.#scheduler.clear(timer);
  }

  /** Disconnects; `done` settles once the server has answered the sign-out (or failed to). */
  async #signOut(): Promise<{ done: Promise<void> }> {
    this.#closeStream();
    this.#cancelTimer();
    await this.#running;
    const config = this.#config;
    const done = config
      ? this.#client(config)
          .revokeCurrentToken()
          .catch(() => undefined)
      : Promise.resolve();
    this.#config = null;
    this.#disconnected = null;
    await this.#store.saveMeta(CONFIG_KEY, undefined);
    await this.#credentials?.clear();
    await this.#saveKey(null, null);
    await this.#forgetShares();
    this.#setStatus({
      state: "disabled",
      account: null,
      serverUrl: null,
      error: null,
      lock: null,
      access: null,
      storage: null,
    });
    return { done };
  }

  /**
   * Another account or key: everything here is sent to it as new, the
   * Secrets settings too, and what it has is taken in.
   */
  async #resetSync(): Promise<void> {
    await this.#store.resetSync();
    await this.#store.saveMeta(SECRETS_KEY, undefined);
    await this.#forgetShares();
  }

  async #loadKey(): Promise<void> {
    const { keyId, key } = parseStoredKey(await this.#store.loadMeta(KEY_KEY));
    this.#keyId = keyId;
    this.#cipher = keyId !== null && key !== null ? { keyId, key } : null;
  }

  async #saveKey(keyId: string | null, key: CryptoKey | null): Promise<void> {
    this.#keyId = keyId;
    this.#cipher = keyId !== null && key !== null ? { keyId, key } : null;
    await this.#store.saveMeta(KEY_KEY, keyId === null ? undefined : { keyId, key });
  }

  /** Sync stops until the owner sets up encryption or enters the passphrase. */
  async #lock(serverKeyId: string | null, client: ApiClient | null): Promise<void> {
    if (this.#cipher && this.#cipher.keyId !== serverKeyId) {
      await this.#saveKey(this.#keyId, null); // That key is gone; keep its id.
    }
    let lock: SyncLock = serverKeyId === null ? "setup" : "unlock";
    if (serverKeyId === null && client) lock = (await client.key()) ? "unlock" : "setup";
    await this.#refreshCounts({ state: "locked", lock, error: null });
    // Set-up on the site wakes the stream; meanwhile look now and then.
    this.#schedule(INTERVAL_MS);
  }

  /**
   * The server no longer accepts this device. Forget its token, keep every
   * note and its sync state, and remember the account to resume it after
   * signing in again.
   */
  async #becomeDisconnected(config: StoredConfig, error: ApiError): Promise<void> {
    this.#closeStream();
    this.#cancelTimer();
    this.#config = null;
    this.#disconnected = { serverUrl: config.serverUrl, account: config.account };
    await this.#store.saveMeta(CONFIG_KEY, { ...this.#disconnected, disconnected: true });
    await this.#credentials?.clear();
    await this.#saveKey(this.#keyId, null); // Forget the key; its id tells the same one again.
    await this.#forgetShares(); // Other people's notes; they come back with the connection.
    await this.#refreshCounts({ state: "disconnected", error, lock: null, ...this.#disconnected });
  }

  /** The saved connection, with the token from the credential store if there is one. */
  async #loadConfig(): Promise<StoredConfig | null> {
    const stored = parseStoredConfig(await this.#store.loadMeta(CONFIG_KEY));
    if (!stored || stored.disconnected) return null;
    const { serverUrl, account } = stored;
    if (!this.#credentials)
      return stored.token ? { serverUrl, account, token: stored.token } : null;
    if (stored.token) {
      // Saved before the credential store was used: move the token there.
      const config = { serverUrl, account, token: stored.token };
      await this.#saveConfig(config);
      return config;
    }
    const token = await this.#credentials.load();
    return token ? { serverUrl, account, token } : null;
  }

  async #saveConfig(config: StoredConfig): Promise<void> {
    if (!this.#credentials) {
      await this.#store.saveMeta(CONFIG_KEY, config);
      return;
    }
    await this.#credentials.save(config.token);
    const { token: _token, ...withoutToken } = config;
    await this.#store.saveMeta(CONFIG_KEY, withoutToken);
  }

  #listen(): void {
    if (this.#stopListening) return;
    const onOnline = () => {
      this.#openStream();
      void this.syncNow();
    };
    const onVisible = () => {
      if (!this.#isVisible()) {
        this.#closeStream(); // Nothing to show meanwhile; saves the connection.
        return;
      }
      this.#openStream();
      void this.syncNow();
    };
    const offChange = this.#store.onChange((change) => {
      if (change.source === "local") this.#schedule(LOCAL_CHANGE_DELAY_MS, { sooner: true });
    });
    window.addEventListener("online", onOnline);
    document.addEventListener("visibilitychange", onVisible);
    this.#stopListening = () => {
      offChange();
      window.removeEventListener("online", onOnline);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }

  // --- The change stream ---------------------------------------------------

  #openStream(): void {
    const config = this.#config;
    // While unpaid the stream is refused; a cycle that goes through opens it.
    if (!config || this.#wiped || !this.#isVisible() || this.#status.state === "unpaid") return;
    this.#stream ??= new ChangeStream(
      this.#client(config),
      {
        onChange: () => void this.syncNow(),
        onConnected: (connected) => {
          this.#streaming = connected;
          if (!connected) this.#schedule(POLL_MS, { sooner: true });
        },
      },
      { scheduler: this.#scheduler, random: this.#random },
    );
    this.#stream.start();
  }

  #closeStream(): void {
    this.#stream?.stop();
    this.#stream = null;
    this.#streaming = false;
  }

  // --- Scheduling ----------------------------------------------------------

  #scheduledAt: number | null = null;

  #schedule(delayMs: number, { sooner = false } = {}): void {
    if (!this.#config || this.#wiped) return;
    const at = this.#now().getTime() + delayMs;
    if (sooner && this.#scheduledAt !== null && this.#scheduledAt <= at) return;
    this.#cancelTimer();
    this.#scheduledAt = at;
    this.#timer = this.#scheduler.set(() => {
      this.#timer = null;
      this.#scheduledAt = null;
      void this.syncNow();
    }, delayMs);
  }

  #cancelTimer(): void {
    if (this.#timer !== null) this.#scheduler.clear(this.#timer);
    this.#timer = null;
    this.#scheduledAt = null;
  }

  // --- A sync cycle --------------------------------------------------------

  /**
   * Runs a cycle now. If one is running, another follows it (one, however
   * often this is called meanwhile), and the promise waits for that one: it
   * sees every change made before the call.
   */
  syncNow(): Promise<void> {
    if (!this.#config || this.#wiped) return Promise.resolve();
    if (this.#running) {
      this.#next ??= this.#running.then(() => {
        this.#next = null;
        return this.syncNow();
      });
      return this.#next;
    }
    this.#running = this.#cycle().finally(() => {
      this.#running = null;
    });
    return this.#running;
  }

  async #cycle(): Promise<void> {
    const config = this.#config;
    if (!config) return;
    this.#cancelTimer();
    if (!this.#isOnline()) {
      await this.#refreshCounts({ state: "offline", error: null });
      return; // The "online" event starts the next cycle.
    }
    const wasUnpaid = this.#status.state === "unpaid";
    // Locked or unpaid, a cycle only looks whether that is still so: the
    // status stays as it is meanwhile, so Settings keeps its form (and what
    // is typed in it) instead of flashing the syncing state.
    if (this.#cipher && !wasUnpaid) this.#setStatus({ state: "syncing" });
    const client = this.#client(config);
    try {
      if (!this.#cipher) {
        // Nothing can be sent or read without the key: say what is missing.
        const record = await client.key();
        await this.#lock(record?.keyId ?? null, null);
        return;
      }
      let pushed = await this.#push(client);
      const pulled = await this.#pull(client);
      let changed = pushed.tried + pulled.count;
      const released = (await this.#store.pulled?.()) ?? false;
      if ((await this.#resolveConflicts(client)) || released) {
        // Upload the local versions that won right away, and what the pull released.
        pushed = await this.#push(client);
        changed += pushed.tried;
      }
      await this.#syncSecrets(client, pulled.secretsRevision);
      const copies = await this.#syncShares(client, pulled.sharesRevision);
      changed += copies.sent;
      this.#failures = 0;
      // What was sent or received changes how full the storage is.
      const known = await this.#accountState(client, wasUnpaid || changed > 0);
      await this.#refreshCounts({
        state: pushed.full || copies.full ? "full" : "idle",
        lastSyncedAt: this.#now().toISOString(),
        error: null,
        lock: null,
        ...known,
      });
      if (wasUnpaid) this.#openStream();
      this.#schedule(this.#streaming ? INTERVAL_MS : POLL_MS);
    } catch (error) {
      if (error instanceof KeyChangedError) {
        await this.#lock(error.keyId, error.keyId === null ? client : null);
        return;
      }
      if (error instanceof ApiError && error.status === 401) {
        if (error.code === "device_wiped" && this.#onWiped) {
          this.#beWiped(config, this.#onWiped);
          return;
        }
        // Disconnected on the site, the account deleted, or the token revoked.
        await this.#becomeDisconnected(config, error);
        return;
      }
      if (isSubscriptionRequired(error)) {
        await this.#becomeUnpaid(client);
        return;
      }
      this.#failures += 1;
      const offline = error instanceof NetworkError;
      await this.#refreshCounts({
        state: offline ? "offline" : "error",
        error: offline ? null : error instanceof Error ? error : new Error(String(error)),
      });
      this.#schedule(this.#retryDelay());
    }
  }

  /**
   * Disconnected on the site to be wiped: stop for good and hand over to
   * `onWiped`, after this cycle. A wipe that fails shows as the status's
   * error; nothing was confirmed, so the next start wipes again.
   */
  #beWiped(config: StoredConfig, onWiped: (receipt: WipeReceipt) => Promise<void>): void {
    this.#wiped = true;
    this.stop();
    this.#setStatus({ state: "wiping", error: null, lock: null });
    const receipt = { serverUrl: config.serverUrl, token: config.token };
    void Promise.resolve(this.#running)
      .then(() => onWiped(receipt))
      .catch((failure: unknown) => {
        this.#setStatus({ error: failure instanceof Error ? failure : new Error(String(failure)) });
      });
  }

  /**
   * Wiping: forgets the token kept outside the database (the desktop's
   * keychain). The database itself is erased with the rest.
   */
  async forgetToken(): Promise<void> {
    await this.#credentials?.clear();
  }

  /**
   * Tells the server a wipe is done, by signing the wiped device's token
   * out. True once the server has heard it, or no longer knows the token;
   * false when it should be tried again (offline, a refusal for now).
   */
  async confirmWiped(receipt: WipeReceipt): Promise<boolean> {
    try {
      await this.#client(receipt).revokeCurrentToken();
      return true;
    } catch (error) {
      return error instanceof ApiError && error.status === 401;
    }
  }

  /**
   * The server wants a subscription. Keep the connection, the key and every
   * pending change; stop the change stream and look again now and then (and
   * whenever the window comes back, or the owner asks).
   */
  async #becomeUnpaid(client: ApiClient): Promise<void> {
    this.#closeStream();
    this.#failures = 0;
    const known = await this.#accountState(client, true);
    await this.#refreshCounts({ state: "unpaid", error: null, lock: null, ...known });
    this.#schedule(UNPAID_CHECK_MS);
  }

  /**
   * Whether the account may sync, and how full its storage is: asked again
   * when stale (or `fresh`), else as last known.
   */
  async #accountState(
    client: ApiClient,
    fresh: boolean,
  ): Promise<{ access: SyncAccess | null; storage: SyncStorage | null }> {
    const known = { access: this.#status.access, storage: this.#status.storage };
    const at = this.#now().getTime();
    if (!fresh && known.access && at - this.#accessAt < ACCESS_TTL_MS) return known;
    try {
      const state: AccountState = await client.accountState();
      this.#accessAt = at;
      return state;
    } catch {
      return known; // Not worth failing a cycle over.
    }
  }

  /** Exponential backoff with jitter: about 2 s, 4 s, 8 s … up to 5 minutes. */
  #retryDelay(): number {
    const base = Math.min(MAX_RETRY_MS, FIRST_RETRY_MS * 2 ** (this.#failures - 1));
    return Math.round(base * (0.75 + this.#random() * 0.5));
  }

  async #refreshCounts(changes: Partial<SyncStatus>): Promise<void> {
    const entries = await this.#store.syncEntries();
    this.#setStatus({
      ...changes,
      pending: entries.filter((entry) => entry.dirty && entry.blocked === null).length,
      blocked: entries.filter((entry) => entry.blocked !== null).length,
    });
  }

  /**
   * Sends every local change. Returns how many it tried, and whether any of
   * them waits for room in the account's storage.
   */
  async #push(client: ApiClient): Promise<{ tried: number; full: boolean }> {
    const pending = await this.#store.pendingSync();
    let full = false;
    for (const entry of pending) {
      if (await this.#pushOne(client, entry)) full = true;
    }
    return { tried: pending.length, full };
  }

  /** Sends one change; returns true when it waits for room in the account's storage. */
  async #pushOne(client: ApiClient, entry: SyncEntry): Promise<boolean> {
    const { noteId, baseRevision } = entry;
    try {
      if (entry.deleted) {
        if (baseRevision !== null) await client.deleteNote(noteId, baseRevision, entry.leftFolder);
        await this.#store.markPushed(noteId, "deleted");
        return false;
      }
      const note = await this.#store.get(noteId);
      if (!note) return false; // Deleted meanwhile; its deletion is queued.
      const remote =
        baseRevision === null
          ? await client.createNote(noteId, note.markdown, note.folder)
          : await client.updateNote(noteId, note.markdown, baseRevision, note.folder);
      await this.#store.markPushed(noteId, {
        revision: remote.revision,
        markdown: note.markdown,
        ...(note.folder === undefined ? {} : { folder: note.folder }),
      });
    } catch (error) {
      if (
        error instanceof ApiError &&
        error.status === 409 &&
        (error.code === "key_mismatch" || error.code === "encryption_required")
      ) {
        throw new KeyChangedError(null); // Not this note's fault: the key changed.
      }
      // No room for this version: it waits (not held back), and the rest still go.
      if (isQuotaExceeded(error)) return true;
      if (error instanceof RevisionConflictError && entry.deleted && error.current.deleted) {
        await this.#store.markPushed(noteId, "deleted"); // Deleted on both sides.
      } else if (error instanceof RevisionConflictError) {
        await this.#store.blockSync(noteId, { reason: "conflict", remote: error.current });
      } else if (error instanceof ApiError && error.status === 404) {
        if (entry.deleted) {
          await this.#store.markPushed(noteId, "deleted"); // Already gone.
        } else {
          await this.#store.blockSync(noteId, { reason: "conflict", remote: null });
        }
      } else if (
        error instanceof ApiError &&
        error.status >= 400 &&
        error.status < 500 &&
        error.status !== 401 &&
        error.status !== 402 &&
        error.status !== 429
      ) {
        // The server will never accept this version (e.g. too large); hold it
        // back instead of retrying forever, and keep syncing the rest.
        await this.#store.blockSync(noteId, { reason: "rejected", message: error.message });
      } else {
        // Offline, server error, bad credentials, no subscription: the cycle
        // deals with it, and this note is sent later.
        throw error;
      }
    }
    return false;
  }

  /**
   * Applies every change on the server; returns how many there were, and the
   * revisions of the account's Secrets settings and shares (null: the server
   * has none).
   */
  async #pull(client: ApiClient): Promise<{
    count: number;
    secretsRevision: number | null;
    sharesRevision: number | null;
  }> {
    let cursor = await this.#store.syncCursor();
    let count = 0;
    for (;;) {
      const page = await client.changes(cursor);
      if (page.keyId !== this.#cipher?.keyId) throw new KeyChangedError(page.keyId);
      for (const remote of page.notes) {
        await this.#store.applyRemote(remote);
      }
      count += page.notes.length;
      cursor = page.cursor;
      await this.#store.setSyncCursor(cursor);
      const { secretsRevision, sharesRevision } = page;
      if (!page.more) return { count, secretsRevision, sharesRevision };
    }
  }

  /**
   * Keeps the Secrets settings in step with the account's (ADR-035): sends
   * them when they changed here, takes the server's when its revision moved.
   * Changed on both sides, the later change wins. A server from before
   * synced secrets (`serverRevision` null) is left alone.
   */
  async #syncSecrets(client: ApiClient, serverRevision: number | null): Promise<void> {
    const settings = this.#secrets;
    if (!settings || serverRevision === null) return;
    let state = parseSecretsSync(await this.#store.loadMeta(SECRETS_KEY));
    const local = await settings.read();
    if (secretsText(local) === state.synced) {
      if (serverRevision === state.revision) return;
      const remote = await client.secrets();
      if (remote.secrets !== null) {
        await this.#takeSecrets(remote, local);
        return;
      }
      // The server has none (or none it can open): ours, if any, go there.
      state = { revision: remote.revision, synced: secretsText(NO_SECRETS) };
      if (secretsText(local) === state.synced) {
        await this.#store.saveMeta(SECRETS_KEY, state);
        return;
      }
    }
    let send = local;
    let base = state.revision;
    // Twice at most: once over what this device knew, once over what it
    // learned from a conflict. Another change still in between waits for
    // the next cycle.
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const stored = await client.putSecrets(send, base);
        if (send !== local) await this.#writeSecrets(send, local);
        await this.#store.saveMeta(SECRETS_KEY, {
          revision: stored.revision,
          synced: secretsText(send),
        } satisfies SecretsSync);
        return;
      } catch (error) {
        if (
          error instanceof ApiError &&
          error.status === 409 &&
          (error.code === "key_mismatch" || error.code === "encryption_required")
        ) {
          throw new KeyChangedError(null);
        }
        if (!(error instanceof SecretsConflictError)) throw error;
        const settled = settleSecrets(local, error.current);
        if ("take" in settled) {
          await this.#takeSecrets(error.current, local);
          return;
        }
        send = settled.push;
        base = error.current.revision;
      }
    }
  }

  /** Takes the server's Secrets settings in place of `local`, the ones read before. */
  async #takeSecrets(remote: RemoteSecrets, local: Secrets): Promise<void> {
    const taken = takenSecrets(remote);
    if (secretsText(taken) !== secretsText(local) && !(await this.#writeSecrets(taken, local))) {
      return; // Changed here meanwhile: the next cycle settles it.
    }
    await this.#store.saveMeta(SECRETS_KEY, {
      revision: remote.revision,
      synced: secretsText(taken),
    } satisfies SecretsSync);
  }

  /**
   * Stores `secrets` in place of `local`, unless the owner changed them here
   * meanwhile, and tells the app; returns whether it did.
   */
  async #writeSecrets(secrets: Secrets, local: Secrets): Promise<boolean> {
    const settings = this.#secrets;
    if (!settings) return false;
    if (secretsText(await settings.read()) !== secretsText(local)) return false;
    await settings.write(secrets);
    for (const listener of this.#secretsListeners) listener(secrets);
    return true;
  }

  // --- Sharing (ADR-036) -----------------------------------------------------

  /** The app's id of one of the account's notes; null when it is not on this device. */
  localNoteId(noteId: string): string | null {
    return this.#store.localId ? this.#store.localId(noteId) : noteId;
  }

  /** The server's id of a note of the app; null for one sync has not taken up yet. */
  serverNoteId(localId: string): string | null {
    return this.#store.serverId ? this.#store.serverId(localId) : localId;
  }

  /** The notes shared with this account, with their texts. */
  sharedNotes(): Promise<SharedNote[]> {
    return this.#store.sharedNotes();
  }

  sharedNote(shareId: string, noteId: string): Promise<SharedNote | null> {
    return this.#store.sharedNote(shareId, noteId);
  }

  /**
   * Shares a note (by its server id) or a tag, and uploads its copies: from
   * here on the server and the people invited can read it. One never synced
   * is sent first. Throws SharePeopleError when someone cannot be invited.
   */
  async share(request: ShareRequest): Promise<void> {
    if (request.noteId !== undefined && !(await this.#store.syncedNote(request.noteId))) {
      await this.syncNow();
    }
    await this.#changeShares((client) => client.createShare(request));
  }

  /** Stops sharing: the server deletes the copies. */
  unshare(shareId: string): Promise<void> {
    return this.#changeShares((client) => client.deleteShare(shareId));
  }

  removeSharePerson(shareId: string, personId: string): Promise<void> {
    return this.#changeShares((client) => client.removeSharePerson(shareId, personId));
  }

  /** Accepts an invitation, or declines it, or leaves a share accepted before. */
  answerShare(shareId: string, accept: boolean): Promise<void> {
    return this.#changeShares((client) => client.answerShare(shareId, accept));
  }

  /** "Later": the invitation stays in the inbox, and this device does not ask again. */
  async postponeShare(shareId: string): Promise<void> {
    if (this.#shares.postponed.includes(shareId)) return;
    await this.#keepShares({
      ...this.#shares,
      postponed: [...this.#shares.postponed, shareId],
    });
  }

  /** Makes a change on the server, then syncs, so the screens and the copies follow it. */
  async #changeShares(change: (client: ApiClient) => Promise<void>): Promise<void> {
    const config = this.#config;
    if (!config) throw new Error("Not connected");
    try {
      await change(this.#client(config));
    } catch (error) {
      // Gone already (unshared, or removed, elsewhere): show what is left.
      if (error instanceof ApiError && error.status === 404) void this.syncNow();
      throw error;
    }
    await this.syncNow();
  }

  #showShares(shares: Shares): void {
    this.#shares = shares;
    for (const listener of this.#sharesListeners) listener();
  }

  async #keepShares(shares: Shares): Promise<void> {
    const { index, postponed } = shares;
    await this.#store.saveMeta(SHARES_KEY, { index, postponed });
    this.#showShares(shares);
  }

  async #forgetShares(): Promise<void> {
    this.#tags.clear();
    this.#refusedCopies.clear();
    if (!this.#shares.available) return;
    await this.#store.saveMeta(SHARES_KEY, undefined);
    await this.#store.dropSharedNotes();
    this.#showShares(SHARING_UNAVAILABLE);
  }

  /**
   * Takes in what changed in the shares when their revision moved, then
   * brings the copies of the notes shared from here up to date. Returns how
   * many copies were sent, and whether any waits for room in the storage.
   */
  async #syncShares(
    client: ApiClient,
    serverRevision: number | null,
  ): Promise<{ sent: number; full: boolean }> {
    if (serverRevision === null) {
      await this.#forgetShares();
      return { sent: 0, full: false };
    }
    if (!this.#shares.available || this.#shares.index.revision !== serverRevision) {
      const index = serverRevision === 0 ? NO_SHARES : await client.shares();
      await this.#receiveCopies(client, index);
      const waiting = new Set(index.received.map((share) => share.id));
      // Saved last: a cycle cut short reads them again.
      await this.#keepShares({
        available: true,
        index,
        postponed: this.#shares.postponed.filter((id) => waiting.has(id)),
      });
    }
    return this.#publishCopies(client);
  }

  /** Reads the notes shared with this account that changed, and drops those no longer shared. */
  async #receiveCopies(client: ApiClient, index: ShareIndex): Promise<void> {
    const key = (shareId: string, noteId: string) => `${shareId}/${noteId}`;
    const offered = new Set(
      index.received.flatMap((share) => share.copies.map((copy) => key(share.id, copy.noteId))),
    );
    await this.#store.dropSharedNotes((note) => offered.has(key(note.shareId, note.noteId)));
    const kept = new Map(
      (await this.#store.sharedNotes()).map((note) => [
        key(note.shareId, note.noteId),
        note.revision,
      ]),
    );
    for (const { id: shareId, copies } of index.received) {
      for (const { noteId, revision } of copies) {
        if (kept.get(key(shareId, noteId)) === revision) continue;
        const copy = await client.sharedCopy(shareId, noteId);
        // Withdrawn meanwhile: the shares' revision moved, and the next cycle drops it.
        if (copy) await this.#store.saveSharedNote({ shareId, noteId, ...copy });
      }
    }
  }

  /**
   * Uploads the copies that are missing or behind and withdraws those that
   * left their share. It compares states, so what one cycle did not finish
   * the next one does, on any of the owner's devices.
   */
  async #publishCopies(client: ApiClient): Promise<{ sent: number; full: boolean }> {
    const { mine } = this.#shares.index;
    if (mine.length === 0) return { sent: 0, full: false };
    const secretTags = new Set((await this.#secrets?.read())?.tags);
    const notes = await this.#settledNotes(mine.some((share) => share.tag !== null));
    const { upload, withdraw } = planPublishing(mine, notes, secretTags);
    let sent = 0;
    let full = false;
    for (const change of withdraw) {
      if ((await this.#sendCopy(client, change, null)) === "sent") sent += 1;
    }
    for (const change of upload) {
      if (this.#refusedCopies.has(refusalKey(change))) continue;
      const note = await this.#store.syncedNote(change.noteId);
      if (note?.revision !== change.revision) continue; // Edited meanwhile: next time.
      const result = await this.#sendCopy(client, change, note.markdown);
      if (result === "sent") sent += 1;
      if (result === "full") full = true;
    }
    return { sent, full };
  }

  /** The notes with nothing to send, with their tags if the shares need them. */
  async #settledNotes(withTags: boolean): Promise<SettledNote[]> {
    const notes: SettledNote[] = [];
    for (const entry of (await this.#store.syncEntries()).filter(isSettled)) {
      const { noteId: id, baseRevision: revision } = entry;
      if (!withTags) {
        notes.push({ id, revision, tags: [] });
        continue;
      }
      let known = this.#tags.get(id);
      if (known?.revision !== revision) {
        const note = await this.#store.syncedNote(id);
        if (!note) continue;
        const tags = noteTags(readNote({ id, markdown: note.markdown })).map((tag) => tag.name);
        known = { id, revision: note.revision, tags };
        this.#tags.set(id, known);
      }
      notes.push(known);
    }
    return notes;
  }

  /** Uploads a copy (`markdown`), or withdraws it (null). */
  async #sendCopy(
    client: ApiClient,
    change: CopyChange,
    markdown: string | null,
  ): Promise<"sent" | "full" | "skipped"> {
    const { shareId, noteId, revision } = change;
    try {
      if (markdown === null) await client.deleteSharedCopy(shareId, noteId, revision);
      else await client.putSharedCopy(shareId, noteId, markdown, revision);
    } catch (error) {
      if (isQuotaExceeded(error)) return "full";
      if (!(error instanceof ApiError)) throw error;
      // Unshared, deleted or changed on another device: the next cycle knows.
      if (error.status === 404 || error.code === "stale_copy") return "skipped";
      if (error.status === 400 || error.status === 413) {
        console.error("The server refused the copy of a shared note:", error);
        this.#refusedCopies.add(refusalKey(change));
        return "skipped";
      }
      throw error;
    }
    const shares = this.#shares;
    await this.#keepShares({
      ...shares,
      index: withCopy(shares.index, change, markdown !== null),
    });
    return "sent";
  }

  /**
   * Settles every note held back as a conflict: the later edit wins (see
   * domain/sync/conflicts.ts). Returns whether any conflict was settled.
   */
  async #resolveConflicts(client: ApiClient): Promise<boolean> {
    let resolved = false;
    for (const entry of await this.#store.syncEntries()) {
      if (entry.blocked?.reason !== "conflict") continue;
      const remote = entry.blocked.remote ?? (await this.#serverVersion(client, entry.noteId));
      const local = entry.deleted ? null : ((await this.#store.get(entry.noteId)) ?? null);
      await this.#store.applyResolution(entry.noteId, planResolution(local, remote));
      resolved = true;
    }
    return resolved;
  }

  /** The server's version, or (revision 0) none: the note is not on the server. */
  async #serverVersion(client: ApiClient, noteId: string): Promise<RemoteNote> {
    return (
      (await client.getNote(noteId)) ?? { id: noteId, markdown: "", revision: 0, deleted: true }
    );
  }

  #client(config: ServerConfig): ApiClient {
    return new ApiClient(config, this.#fetch, this.#cipher);
  }
}

function refusalKey({ shareId, noteId, revision }: CopyChange): string {
  return `${shareId}/${noteId}/${String(revision)}`;
}

/** The account's storage on the server has no room for the change (its quota). */
export function isQuotaExceeded(error: unknown): boolean {
  return error instanceof ApiError && error.code === "quota_exceeded";
}

/** The server wants a subscription before it syncs (paid sync). */
export function isSubscriptionRequired(error: unknown): boolean {
  return error instanceof ApiError && error.status === 402;
}

/** The stored content key; a key that is not a CryptoKey (or is missing) reads as null. */
function parseStoredKey(value: unknown): { keyId: string | null; key: CryptoKey | null } {
  if (typeof value !== "object" || value === null) return { keyId: null, key: null };
  const { keyId, key } = value as Record<string, unknown>;
  return {
    keyId: typeof keyId === "string" ? keyId : null,
    key: key instanceof CryptoKey ? key : null,
  };
}

function normalizeServerUrl(serverUrl: string): string {
  return serverUrl.trim().replace(/\/+$/, "");
}

/**
 * The saved connection; the token is absent when a credential store holds
 * it, or when the server disconnected this device.
 */
function parseStoredConfig(value: unknown): {
  serverUrl: string;
  token: string | null;
  account: Account;
  disconnected: boolean;
} | null {
  if (typeof value !== "object" || value === null) return null;
  const { serverUrl, token, account, disconnected } = value as Record<string, unknown>;
  const { id, email } = (typeof account === "object" && account !== null ? account : {}) as Record<
    string,
    unknown
  >;
  if (typeof serverUrl !== "string") return null;
  if (typeof id !== "string" || typeof email !== "string") return null;
  return {
    serverUrl,
    token: typeof token === "string" ? token : null,
    account: { id, email },
    disconnected: disconnected === true,
  };
}
