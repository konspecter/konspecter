import { decryptNote, encryptNote, keyFromJson, type KeyRecord } from "@konspecter/crypto";
import { parseSecrets, type Secrets } from "../../domain/secret/secrets";
import type { RemoteSecrets } from "../../domain/secret/synced";
import { parseShareIndex, type ShareIndex } from "../../domain/share/shares";
import { parseRemoteNote, type RemoteNote } from "../../domain/sync/sync-state";

export type ServerConfig = {
  /** Base URL of the Konspecter server, e.g. "https://notes.example.com". */
  readonly serverUrl: string;
  readonly token: string;
};

export type Account = { readonly id: string; readonly email: string };

/**
 * Whether the account may sync (paid sync): "free" where sync costs
 * nothing, else the account's entitlement; "expired" waits for a payment,
 * and "unavailable" means the server offers no sync to the account (off, or
 * not sold in its language).
 * `until` is when sync stops by itself (an ISO 8601 time); an expired
 * account that never had any time has none.
 */
export type SyncAccess = {
  readonly state:
    | "free"
    | "trialing"
    | "granted"
    | "lifetime"
    | "active"
    | "past_due"
    | "canceled"
    | "expired"
    | "unavailable";
  readonly until: string | null;
};

/** How many bytes the account's notes take on the server, and how many they may: its quota. */
export type SyncStorage = { readonly used: number; readonly quota: number };

/**
 * What the server says of the account: whether it may sync, and how full its
 * storage is (null from a server that sets no quota).
 */
export type AccountState = { readonly access: SyncAccess; readonly storage: SyncStorage | null };

const ACCESS_STATES: readonly SyncAccess["state"][] = [
  "free",
  "trialing",
  "granted",
  "lifetime",
  "active",
  "past_due",
  "canceled",
  "expired",
  "unavailable",
];

export type ChangesPage = {
  readonly notes: readonly RemoteNote[];
  readonly cursor: number;
  readonly more: boolean;
  /** The account's current content key; null when encryption is not set up. */
  readonly keyId: string | null;
  /**
   * The revision of the account's Secrets settings (ADR-035); null from a
   * server from before they synced.
   */
  readonly secretsRevision: number | null;
  /**
   * The revision of what the account shares and is offered (ADR-036); null
   * from a server without sharing.
   */
  readonly sharesRevision: number | null;
};

/** What to share: a note, by its server id, or a tag, by its name. */
export type ShareRequest = (
  | { readonly noteId: string; readonly tag?: undefined }
  | { readonly tag: string; readonly noteId?: undefined }
) & {
  /** What the invitation calls it. */
  readonly title: string;
  /** Email addresses and account ids. */
  readonly people: readonly string[];
};

/** The account's content key, unlocked: notes are encrypted and decrypted with it. */
export type Cipher = { readonly keyId: string; readonly key: CryptoKey };

/** The client has no unlocked key, so it cannot send or read notes. */
export class LockedError extends Error {
  override readonly name = "LockedError";
}

/** The server answered with an error. */
export class ApiError extends Error {
  override readonly name: string = "ApiError";
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

/** The change was based on an old revision; `current` is the server's version. */
export class RevisionConflictError extends ApiError {
  override readonly name = "RevisionConflictError";
  constructor(
    message: string,
    readonly current: RemoteNote,
  ) {
    super(409, "revision_conflict", message);
  }
}

/** The Secrets settings changed meanwhile; `current` is the server's record. */
export class SecretsConflictError extends ApiError {
  override readonly name = "SecretsConflictError";
  constructor(
    message: string,
    readonly current: RemoteSecrets,
  ) {
    super(409, "revision_conflict", message);
  }
}

/**
 * An invitation names people it cannot reach: neither an address nor an id,
 * the owner (`invalid_people`), or ids no account has (`unknown_people`). No
 * one was invited.
 */
export class SharePeopleError extends ApiError {
  override readonly name = "SharePeopleError";
  constructor(
    code: string,
    message: string,
    readonly people: readonly string[],
  ) {
    super(400, code, message);
  }
}

/** The server could not be reached. */
export class NetworkError extends Error {
  override readonly name = "NetworkError";
}

type Fetch = (input: string, init?: RequestInit) => Promise<Response>;

/** A 409 revision conflict as the server sent it, before decryption. */
class WireConflict extends Error {
  constructor(
    message: string,
    readonly current: unknown,
  ) {
    super(message);
  }
}

/**
 * HTTP/JSON client for the server API. Every response is validated.
 *
 * It is the one place notes are encrypted: with a cipher, notes go out as
 * envelopes and come back decrypted, so everything above it (the sync
 * engine, conflict resolution, the note store) works with plain Markdown.
 * The one exception is `putSharedCopy`: a copy of a note its owner shares.
 */
export class ApiClient {
  readonly #base: string;
  readonly #token: string;
  readonly #fetch: Fetch;
  readonly #cipher: Cipher | null;

  constructor(
    config: ServerConfig,
    fetchFn: Fetch = (input, init) => fetch(input, init),
    cipher: Cipher | null = null,
  ) {
    this.#base = config.serverUrl.endsWith("/") ? config.serverUrl : `${config.serverUrl}/`;
    this.#token = config.token;
    this.#fetch = fetchFn;
    this.#cipher = cipher;
  }

  /** The account's wrapped content key, or null when encryption is not set up. */
  async key(): Promise<KeyRecord | null> {
    try {
      return parseKey(await this.#request("GET", "api/keys"));
    } catch (error) {
      if (error instanceof ApiError && error.status === 404) return null;
      throw error;
    }
  }

  #requireCipher(): Cipher {
    if (!this.#cipher) throw new LockedError("Encryption is locked");
    return this.#cipher;
  }

  async #encrypt(noteId: string, markdown: string): Promise<string> {
    const { key, keyId } = this.#requireCipher();
    return encryptNote(key, keyId, noteId, markdown);
  }

  /**
   * A note's text and, when it is filed in one, its folder's name, as the
   * request sends them. The folder is sealed for `<note id>/folder`, so it
   * cannot pass for the note's text (nor another note's folder). A server
   * from before synced folders refuses the field: then none is sent.
   */
  async #body(noteId: string, markdown: string, folder: string | undefined) {
    const content = await this.#encrypt(noteId, markdown);
    if (folder === undefined || folder === "" || this.#noFolders) return { content };
    return { content, folder: await this.#encrypt(folderAad(noteId), folder) };
  }

  /** Set once the server refused a folder: it is an older one. */
  #noFolders = false;

  /** Sends a note's write; again without its folder when the server knows none. */
  async #write(
    method: string,
    path: string,
    body: { content: string; folder?: string } & Record<string, unknown>,
  ): Promise<unknown> {
    try {
      return await this.#request(method, path, body);
    } catch (error) {
      if (!("folder" in body) || !(error instanceof ApiError) || error.code !== "invalid_json")
        throw error;
      this.#noFolders = true;
      const { folder: _folder, ...withoutFolder } = body;
      return this.#request(method, path, withoutFolder);
    }
  }

  /**
   * A note from the wire, decrypted. A deleted note's text is not needed (and
   * not read); its folder is, when it left with it (ADR-032).
   */
  async #remote(value: unknown): Promise<RemoteNote> {
    const wire = asRecord(value);
    const { id, content, folder: sealedFolder, deleted_at: deletedAt } = wire;
    const deleted = deletedAt !== undefined && deletedAt !== null;
    if (typeof id !== "string" || typeof content !== "string") throw invalid("note");
    let markdown = "";
    let folder: string | null = null;
    if (!deleted) {
      const { key, keyId } = this.#requireCipher();
      markdown = await decryptNote(key, keyId, id, content);
    }
    if (typeof sealedFolder === "string" && sealedFolder !== "") {
      // A folder that cannot be read is no folder: the note still syncs (a
      // deletion is then a plain one).
      folder = await this.#decryptFolder(id, sealedFolder);
    }
    return parseRemoteNote({ id, markdown, folder, revision: wire.revision, deleted });
  }

  async #decryptFolder(noteId: string, sealed: string): Promise<string | null> {
    try {
      const { key, keyId } = this.#requireCipher();
      return await decryptNote(key, keyId, folderAad(noteId), sealed);
    } catch {
      return null;
    }
  }

  /** Signs this device out: its token stops working and it leaves the account's device list. */
  async revokeCurrentToken(): Promise<void> {
    await this.#request("DELETE", "api/tokens/current");
  }

  async me(): Promise<Account> {
    const body = await this.#request("GET", ME);
    const { id, email } = asRecord(body);
    if (typeof id !== "string" || typeof email !== "string") throw invalid("account");
    return { id, email };
  }

  /**
   * Whether the account may sync (a server without paid sync says nothing:
   * free), and how full its storage is.
   */
  async accountState(): Promise<AccountState> {
    const { sync, storage } = asRecord(await this.#request("GET", ME));
    const { state, until } = asRecord(sync);
    const known = ACCESS_STATES.find((value) => value === state);
    const { used, quota } = asRecord(storage);
    return {
      access: { state: known ?? "free", until: typeof until === "string" ? until : null },
      storage:
        typeof used === "number" && typeof quota === "number" && used >= 0 && quota >= 0
          ? { used, quota }
          : null,
    };
  }

  /** The server's version of a note, or null if it has none (or deleted it). */
  async getNote(id: string): Promise<RemoteNote | null> {
    try {
      return await this.#remote(await this.#request("GET", `api/notes/${encodeURIComponent(id)}`));
    } catch (error) {
      if (error instanceof ApiError && error.status === 404) return null;
      throw error;
    }
  }

  /** Creates a note, filed in `folder` (its name) when one is given. */
  async createNote(id: string, markdown: string, folder?: string): Promise<RemoteNote> {
    const body = await this.#body(id, markdown, folder);
    return this.#remote(await this.#write("POST", "api/notes", { id, ...body }));
  }

  /** Updates a note; without a `folder` the server keeps the one it has. */
  async updateNote(
    id: string,
    markdown: string,
    baseRevision: number,
    folder?: string,
  ): Promise<RemoteNote> {
    const path = `api/notes/${encodeURIComponent(id)}`;
    const body = await this.#body(id, markdown, folder);
    return this.#remote(await this.#write("PUT", path, { ...body, base_revision: baseRevision }));
  }

  /**
   * Deletes a note. `leftFolder` names the folder it leaves with, when it
   * goes because that folder was disconnected (ADR-032): the other devices
   * then disconnect theirs, files kept, instead of deleting their copies.
   */
  async deleteNote(id: string, baseRevision: number, leftFolder?: string): Promise<void> {
    const path = `api/notes/${encodeURIComponent(id)}?base_revision=${String(baseRevision)}`;
    if (leftFolder === undefined || leftFolder === "" || this.#noFolders) {
      await this.#request("DELETE", path);
      return;
    }
    await this.#request("DELETE", path, {
      folder: await this.#encrypt(folderAad(id), leftFolder),
    });
  }

  async changes(since: number, limit = 100): Promise<ChangesPage> {
    const body = asRecord(
      await this.#request("GET", `api/sync?since=${String(since)}&limit=${String(limit)}`),
    );
    const { notes, cursor, more, key_id: keyId, secrets_revision: revision } = body;
    const { shares_revision: shares } = body;
    if (!Array.isArray(notes) || typeof cursor !== "number" || typeof more !== "boolean") {
      throw invalid("changes");
    }
    const current = typeof keyId === "string" ? keyId : null;
    const secretsRevision = typeof revision === "number" ? revision : null;
    const sharesRevision = typeof shares === "number" ? shares : null;
    const account = { keyId: current, secretsRevision, sharesRevision };
    // Notes of another key cannot be read: nothing is taken (the cursor stays),
    // and the caller sees keyId and unlocks the current key first.
    if (current !== this.#cipher?.keyId)
      return { notes: [], cursor: since, more: false, ...account };
    const remote: RemoteNote[] = [];
    for (const note of notes as unknown[]) remote.push(await this.#remote(note));
    return { notes: remote, cursor, more, ...account };
  }

  // --- Sharing (ADR-036) ---------------------------------------------------

  /** Everything the account shares and is offered, without the notes' texts. */
  async shares(): Promise<ShareIndex> {
    return parseShares(await this.#request("GET", "api/shares"));
  }

  /** Invites people to a note or a tag; one shared already gets them added. */
  async createShare({ noteId, tag, title, people }: ShareRequest): Promise<void> {
    await this.#request("POST", "api/shares", {
      ...(noteId === undefined ? { tag } : { note_id: noteId }),
      title,
      people,
    });
  }

  async deleteShare(shareId: string): Promise<void> {
    await this.#request("DELETE", sharePath(shareId));
  }

  async removeSharePerson(shareId: string, personId: string): Promise<void> {
    await this.#request("DELETE", `${sharePath(shareId)}/people/${encodeURIComponent(personId)}`);
  }

  /** Accepts an invitation, or declines it (which also leaves a share accepted before). */
  async answerShare(shareId: string, accept: boolean): Promise<void> {
    await this.#request("POST", `${sharePath(shareId)}/${accept ? "accept" : "decline"}`);
  }

  /**
   * Uploads the copy of a note its owner shares, made from its `revision`.
   * It is **not encrypted**: the server and the people invited can read it.
   */
  async putSharedCopy(
    shareId: string,
    noteId: string,
    markdown: string,
    revision: number,
  ): Promise<void> {
    await this.#request("PUT", copyPath(shareId, noteId), { markdown, revision });
  }

  async deleteSharedCopy(shareId: string, noteId: string, revision: number): Promise<void> {
    await this.#request("DELETE", `${copyPath(shareId, noteId)}?revision=${String(revision)}`);
  }

  /** A note shared with this account; null once it no longer is. */
  async sharedCopy(
    shareId: string,
    noteId: string,
  ): Promise<{ markdown: string; revision: number } | null> {
    try {
      const body = asRecord(await this.#request("GET", copyPath(shareId, noteId)));
      const { markdown, revision } = body;
      if (typeof markdown !== "string" || typeof revision !== "number") {
        throw invalid("shared note");
      }
      return { markdown, revision };
    } catch (error) {
      if (error instanceof ApiError && error.status === 404) return null;
      throw error;
    }
  }

  /** The account's Secrets settings (ADR-035), opened. */
  async secrets(): Promise<RemoteSecrets> {
    return this.#remoteSecrets(await this.#request("GET", "api/secrets"));
  }

  /**
   * Stores the Secrets settings over the revision this device last had (0:
   * none yet); a change made meanwhile is a SecretsConflictError.
   */
  async putSecrets(secrets: Secrets, baseRevision: number): Promise<RemoteSecrets> {
    const content = await this.#encrypt(SECRETS_AAD, JSON.stringify(secrets));
    try {
      const body = await send(
        this.#fetch,
        new URL("api/secrets", this.#base).toString(),
        "PUT",
        { content, base_revision: baseRevision },
        this.#token,
      );
      return await this.#remoteSecrets(body);
    } catch (error) {
      if (!(error instanceof WireConflict)) throw error;
      throw new SecretsConflictError(error.message, await this.#remoteSecrets(error.current));
    }
  }

  async #remoteSecrets(value: unknown): Promise<RemoteSecrets> {
    const { content, revision, pin_reset_at: pinResetAt } = asRecord(value);
    if (
      typeof revision !== "number" ||
      (content !== null && typeof content !== "string") ||
      (pinResetAt !== null && typeof pinResetAt !== "string")
    ) {
      throw invalid("secrets settings");
    }
    let secrets: Secrets | null = null;
    if (content !== null) {
      const { key, keyId } = this.#requireCipher();
      try {
        secrets = parseSecrets(JSON.parse(await decryptNote(key, keyId, SECRETS_AAD, content)));
      } catch (error) {
        // Settings that cannot be read are none: a device's own replace them.
        console.error("The synced secrets settings cannot be read:", error);
      }
    }
    return { secrets, revision, pinResetAt };
  }

  /**
   * The server's change events (`GET /api/events`, Server-Sent Events) as a
   * byte stream, open until `signal` aborts or the server ends it.
   */
  async events(signal: AbortSignal): Promise<ReadableStream<Uint8Array>> {
    let response: Response;
    try {
      response = await this.#fetch(new URL("api/events", this.#base).toString(), {
        headers: { Authorization: `Bearer ${this.#token}`, Accept: "text/event-stream" },
        signal,
      });
    } catch (error) {
      throw new NetworkError("Could not reach the server", { cause: error });
    }
    if (!response.ok) await failure(response);
    if (!response.body) throw invalid("event stream");
    return response.body;
  }

  async #request(method: string, path: string, body?: unknown): Promise<unknown> {
    try {
      return await send(
        this.#fetch,
        new URL(path, this.#base).toString(),
        method,
        body,
        this.#token,
      );
    } catch (error) {
      if (error instanceof WireConflict) {
        throw new RevisionConflictError(error.message, await this.#remote(error.current));
      }
      throw error;
    }
  }
}

/** What the Secrets settings are sealed for: never a note id, nor a folder's. */
const SECRETS_AAD = "/secrets";

/** What a note's folder name is sealed for: never a note id (they hold no "/"). */
function folderAad(noteId: string): string {
  return `${noteId}/folder`;
}

function sharePath(shareId: string): string {
  return `api/shares/${encodeURIComponent(shareId)}`;
}

function copyPath(shareId: string, noteId: string): string {
  return `${sharePath(shareId)}/notes/${encodeURIComponent(noteId)}`;
}

function parseShares(value: unknown): ShareIndex {
  // Null for anything but a list, which `parseShareIndex` refuses.
  const items = (list: unknown) => (Array.isArray(list) ? (list as unknown[]).map(asRecord) : null);
  const share = (item: Record<string, unknown>) => {
    const copies = items(item.notes);
    return {
      ...item,
      noteId: item.note_id,
      copies: copies?.map((copy) => ({ noteId: copy.note_id, revision: copy.revision })),
    };
  };
  const { revision, mine, received } = asRecord(value);
  try {
    const own = items(mine);
    const offered = items(received);
    return parseShareIndex({
      revision,
      mine: own?.map((item) => ({
        ...share(item),
        people: items(item.people)?.map((person) => ({
          ...person,
          userId: person.user_id,
          accepted: typeof person.accepted_at === "string",
        })),
      })),
      received: offered?.map(share),
    });
  } catch {
    throw invalid("list of shares");
  }
}

function parseKey(value: unknown): KeyRecord {
  try {
    return keyFromJson(value);
  } catch {
    throw invalid("key");
  }
}

/**
 * `GET /api/me`, naming this app's version: the server keeps it, so the
 * account's device list shows the version each app runs now.
 */
const ME = `api/me?client_version=${encodeURIComponent(__KONSPECTER_VERSION__)}`;

/** Sends a JSON request and returns the JSON answer (null for 204), or throws its error. */
async function send(
  fetchFn: Fetch,
  url: string,
  method: string,
  body: unknown,
  token: string | null,
): Promise<unknown> {
  let response: Response;
  try {
    response = await fetchFn(url, {
      method,
      headers: {
        ...(token === null ? {} : { Authorization: `Bearer ${token}` }),
        ...(body === undefined ? {} : { "Content-Type": "application/json" }),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
  } catch (error) {
    throw new NetworkError("Could not reach the server", { cause: error });
  }
  if (response.status === 204) return null;
  if (!response.ok) return failure(response);
  try {
    return (await response.json()) as unknown;
  } catch {
    throw invalid("response");
  }
}

// --- Connecting through the browser (the device flow, RFC 8628) ------------

/** What this app tells the server about itself; its owner sees it on the site. */
export type DeviceDescription = {
  readonly name: string;
  readonly platform: string;
  readonly clientVersion: string;
};

/** The codes of a request to connect: the app polls with one, its owner approves the other. */
export type DeviceAuthorization = {
  readonly deviceCode: string;
  /** Shown to the owner, e.g. "BCDF-GHJK". */
  readonly userCode: string;
  readonly verificationUri: string;
  /** The approval page with the code filled in. */
  readonly verificationUriComplete: string;
  readonly expiresInSeconds: number;
  readonly intervalSeconds: number;
};

/** One poll's answer: the token once approved, else why not yet (or never). */
export type DeviceTokenPoll =
  | { readonly status: "approved"; readonly token: string }
  | { readonly status: "pending" | "slow_down" | "denied" | "expired" };

function apiUrl(serverUrl: string, path: string): string {
  return new URL(path, serverUrl.endsWith("/") ? serverUrl : `${serverUrl}/`).toString();
}

/** Asks the server to connect this app; the owner then approves it in the browser. */
export async function authorizeDevice(
  serverUrl: string,
  device: DeviceDescription,
  fetchFn: Fetch = (input, init) => fetch(input, init),
): Promise<DeviceAuthorization> {
  const body = asRecord(
    await send(
      fetchFn,
      apiUrl(serverUrl, "api/devices/authorize"),
      "POST",
      {
        name: device.name,
        platform: device.platform,
        client_version: device.clientVersion,
      },
      null,
    ),
  );
  const {
    device_code: deviceCode,
    user_code: userCode,
    verification_uri: verificationUri,
    verification_uri_complete: verificationUriComplete,
    expires_in: expiresIn,
    interval,
  } = body;
  if (
    typeof deviceCode !== "string" ||
    typeof userCode !== "string" ||
    typeof verificationUri !== "string" ||
    typeof verificationUriComplete !== "string" ||
    typeof expiresIn !== "number" ||
    typeof interval !== "number"
  ) {
    throw invalid("device authorization");
  }
  return {
    deviceCode,
    userCode,
    verificationUri,
    verificationUriComplete,
    expiresInSeconds: expiresIn,
    intervalSeconds: Math.max(1, interval),
  };
}

const POLL_ERRORS = {
  authorization_pending: "pending",
  slow_down: "slow_down",
  access_denied: "denied",
  expired_token: "expired",
} as const;

/** Polls once with the device code. */
export async function pollDeviceToken(
  serverUrl: string,
  deviceCode: string,
  fetchFn: Fetch = (input, init) => fetch(input, init),
): Promise<DeviceTokenPoll> {
  let body: unknown;
  try {
    body = await send(
      fetchFn,
      apiUrl(serverUrl, "api/devices/token"),
      "POST",
      { device_code: deviceCode },
      null,
    );
  } catch (error) {
    if (error instanceof ApiError && error.status === 400 && error.code in POLL_ERRORS) {
      return { status: POLL_ERRORS[error.code as keyof typeof POLL_ERRORS] };
    }
    throw error;
  }
  const { token } = asRecord(body);
  if (typeof token !== "string") throw invalid("device token");
  return { status: "approved", token };
}

/** The content key a browser sealed for this app (ADR-025): only the link's secret opens it. */
export type HandedKey = { readonly keyId: string; readonly sealedKey: string };

/**
 * Trades a connect code (scanned from the account site's QR code) for this
 * app's token, and the content key sealed with it if there is one: no one
 * has to approve anything. ApiError `invalid_connect_code` when the code is
 * wrong, used or expired.
 */
export async function connectDevice(
  serverUrl: string,
  code: string,
  device: DeviceDescription,
  fetchFn: Fetch = (input, init) => fetch(input, init),
): Promise<{ token: string; key: HandedKey | null }> {
  const body = asRecord(
    await send(
      fetchFn,
      apiUrl(serverUrl, "api/devices/connect"),
      "POST",
      { code, name: device.name, platform: device.platform, client_version: device.clientVersion },
      null,
    ),
  );
  if (typeof body.token !== "string") throw invalid("device token");
  const { key_id: keyId, sealed_key: sealedKey } = asRecord(body.key);
  const key =
    typeof keyId === "string" && typeof sealedKey === "string" ? { keyId, sealedKey } : null;
  return { token: body.token, key };
}

/** Throws the error a failed response describes. */
async function failure(response: Response): Promise<never> {
  let json: unknown = null;
  try {
    json = await response.json();
  } catch {
    // No JSON body: the status says enough.
  }
  const record = asRecord(json);
  const error = asRecord(record.error);
  const code = typeof error.code === "string" ? error.code : "http_error";
  const message =
    typeof error.message === "string" ? error.message : `Server error ${String(response.status)}`;
  if (response.status === 409 && code === "revision_conflict") {
    throw new WireConflict(message, record.current);
  }
  if (response.status === 400 && Array.isArray(record.people)) {
    const people = record.people.filter((person) => typeof person === "string");
    throw new SharePeopleError(code, message, people);
  }
  throw new ApiError(response.status, code, message);
}

function asRecord(value: unknown): Record<string, unknown> {
  return typeof value === "object" && value !== null ? (value as Record<string, unknown>) : {};
}

function invalid(what: string) {
  return new ApiError(0, "invalid_response", `The server sent an invalid ${what}`);
}
