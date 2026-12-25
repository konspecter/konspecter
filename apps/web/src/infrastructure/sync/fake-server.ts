import {
  createKey,
  decryptNote,
  encryptNote,
  envelopeKeyId,
  sealKeyForTransfer,
  unlock,
  type KeyRecord,
} from "@konspecter/crypto";
import type { FakeShares } from "./fake-shares";

/**
 * Test double for the Go server: the same routes, revision rules, per-user
 * change sequence, tombstones, change events and encryption rules, in
 * memory, behind a `fetch` function. Used only by tests.
 *
 * Like the real server it takes only envelopes of the account's current
 * key. Unlike it, it knows the key (it made it, see `setUpKey`), so it
 * keeps each note's text beside the envelope for tests to look at.
 */

/** The passphrase of the key FakeServer sets up. */
export const TEST_PASSPHRASE = "correct horse battery";

type StoredNote = {
  id: string;
  /** The envelope, as the server stores it. */
  content: string;
  /** The text inside, for tests (the real server cannot read it). */
  markdown: string;
  /** The folder's envelope, if the note has one. */
  folderContent: string | null;
  /** The folder's name inside, for tests. */
  folderName: string | null;
  revision: number;
  deletedAt: string | null;
  seq: number;
};

type Json = Record<string, unknown>;

/** The account's Secrets settings (ADR-035), as the server keeps them. */
type StoredSecrets = {
  content: string;
  /** What is inside, for tests (the real server cannot read it). */
  text: string;
  revision: number;
  pinResetAt: string | null;
};

export class FakeServer {
  readonly notes = new Map<string, StoredNote>();
  /** False: a server from before synced folders, which refuses a note's `folder`. */
  acceptsFolders = true;
  /** False: a server from before synced secrets, which has no `/api/secrets`. */
  syncsSecrets = true;
  /** The account's Secrets settings; null while no device has sent any. */
  secrets: StoredSecrets | null = null;
  /** The account's key: the wrapped record, and the content key the server should not have. */
  #key: { record: KeyRecord; contentKey: CryptoKey; raw: Uint8Array<ArrayBuffer> } | null = null;
  #ready: Promise<unknown>;
  #seq = 0;
  readonly tokens = new Map<string, { id: string; email: string }>([
    ["ksp_ada", { id: "user-ada", email: "ada@example.com" }],
  ]);
  /** Tokens of devices disconnected on the site: 401 device_revoked. */
  readonly revoked = new Set<string>();
  /** Tokens of devices disconnected and asked to wipe themselves: 401 device_wiped. */
  readonly wiped = new Set<string>();
  /** Requests to connect through the browser, by device code. */
  readonly authorizations = new Map<
    string,
    { userCode: string; device: Json; status: "pending" | "approved" | "denied"; token: string }
  >();
  #codes = 0;
  /** Makes the server fail requests: a status code, or "network" to refuse connections. */
  failWith: number | "network" | null = null;
  /** Runs before each request is answered (to simulate concurrent activity). */
  beforeRespond: ((method: string, path: string) => Promise<void> | void) | null = null;
  readonly requests: string[] = [];
  /** The app version each `GET /api/me` named (`client_version` in its query). */
  readonly clientVersions: (string | null)[] = [];
  /** Tests use a tiny limit to exercise rejected notes; the real server allows 5 MB. */
  maxMarkdownLength = 1000;
  /** How many bytes of envelopes the account may store; as the real server, 507 past it. */
  quota = 1 << 30;
  /** Serves `GET /api/events`; off by default, like an older server (404). */
  eventStreams = false;
  /**
   * Paid sync: the account's state as `GET /api/me` reports it. Expired or
   * unavailable, the sync routes answer 402.
   */
  access: { state: string; until: string | null } = { state: "free", until: null };
  readonly #streams = new Set<ReadableStreamDefaultController<Uint8Array>>();

  /** Sharing between accounts; null: a server from before it. */
  readonly #shares: FakeShares | null;
  readonly #email: string;
  /** The body of every request that had one, to see what reached the server. */
  readonly bodies: string[] = [];

  /**
   * `encrypted: false` starts without a key: encryption not set up yet. One
   * FakeServer is one account; `shares`, given to several, lets them share.
   */
  constructor({
    encrypted = true,
    shares = null,
    email = "ada@example.com",
  }: { encrypted?: boolean; shares?: FakeShares | null; email?: string } = {}) {
    this.#email = email;
    this.#shares = shares;
    if (email !== "ada@example.com") {
      this.tokens.clear();
      const name = email.split("@")[0] ?? "";
      this.tokens.set(`ksp_${name}`, { id: `user-${name}`, email });
    }
    shares?.join(email, {
      revisionOf: (noteId) => {
        const note = this.notes.get(noteId);
        return note && note.deletedAt === null ? note.revision : null;
      },
      announce: () => {
        this.#announce();
      },
    });
    this.#ready = encrypted ? this.setUpKey() : Promise.resolve();
  }

  /** Sets up a new key (as its owner does on the site); returns its recovery key. */
  async setUpKey(passphrase = TEST_PASSPHRASE): Promise<string> {
    // Light stretching keeps tests fast; the record says how much was used.
    const { record, recoveryKey, raw } = await createKey(passphrase, 1_000);
    this.#key = { record, contentKey: await unlock(record, passphrase), raw };
    this.#announce();
    return recoveryKey;
  }

  /** Resets encryption, as on the site: the key and every note go. */
  resetKey(): void {
    this.#key = null;
    this.notes.clear();
    this.secrets = null;
    this.#shares?.dropAll(this.#email);
    this.#announce();
  }

  get keyId(): string | null {
    return this.#key?.record.keyId ?? null;
  }

  fetch = async (input: string, init?: RequestInit): Promise<Response> => {
    const url = new URL(input);
    const method = init?.method ?? "GET";
    this.requests.push(`${method} ${url.pathname}`);
    if (typeof init?.body === "string") this.bodies.push(init.body);
    if (this.failWith === "network") throw new TypeError("Failed to fetch");
    if (typeof this.failWith === "number") return json(this.failWith, error("boom", "failure"));
    await this.#ready;
    await this.beforeRespond?.(method, url.pathname);

    const body = typeof init?.body === "string" ? (JSON.parse(init.body) as Json) : {};
    if (method === "POST" && url.pathname === "/api/devices/authorize")
      return this.#authorize(body);
    if (method === "POST" && url.pathname === "/api/devices/token") return this.#deviceToken(body);
    if (method === "POST" && url.pathname === "/api/devices/connect") return this.#connect(body);

    const token = (new Headers(init?.headers).get("Authorization") ?? "").replace(/^Bearer /, "");
    if (this.wiped.has(token)) {
      // Signing out tells the server the device has wiped itself.
      if (method === "DELETE" && url.pathname === "/api/tokens/current") {
        this.wiped.delete(token);
        return new Response(null, { status: 204 });
      }
      return json(
        401,
        error("device_wiped", "this device was disconnected and must erase its notes"),
      );
    }
    if (this.revoked.has(token)) {
      return json(401, error("device_revoked", "this device was disconnected from its account"));
    }
    const user = this.tokens.get(token);
    if (!user) return json(401, error("unauthorized", "a valid bearer token is required"));
    if (method === "DELETE" && url.pathname === "/api/tokens/current") {
      this.tokens.delete(token);
      return new Response(null, { status: 204 });
    }

    const noteId = /^\/api\/notes\/([^/]+)$/.exec(url.pathname)?.[1];

    if (method === "GET" && url.pathname === "/api/me") {
      this.clientVersions.push(url.searchParams.get("client_version"));
      return json(200, {
        ...user,
        sync: this.access,
        storage: { used: this.used, quota: this.quota },
      });
    }
    const paidRoute =
      (url.pathname === "/api/secrets" && method === "PUT") ||
      url.pathname === "/api/sync" ||
      url.pathname === "/api/events" ||
      url.pathname.startsWith("/api/shares") ||
      url.pathname.startsWith("/api/notes");
    if (paidRoute && this.access.state === "expired") {
      return json(402, error("subscription_required", "sync needs a subscription"));
    }
    if (paidRoute && this.access.state === "unavailable") {
      return json(402, error("sync_unavailable", "sync is not offered to this account"));
    }
    if (method === "GET" && url.pathname === "/api/events" && this.eventStreams) {
      return this.#events(init?.signal ?? null);
    }
    if (method === "GET" && url.pathname === "/api/keys") {
      return this.#key
        ? json(200, keyWire(this.#key.record))
        : json(404, error("no_key", "encryption is not set up"));
    }
    if (method === "GET" && url.pathname === "/api/sync") return this.#changes(url);
    if (this.syncsSecrets && method === "GET" && url.pathname === "/api/secrets") {
      return json(200, secretsWire(this.secrets));
    }
    if (this.syncsSecrets && method === "PUT" && url.pathname === "/api/secrets") {
      return this.#putSecrets(body);
    }
    if (this.#shares && url.pathname.startsWith("/api/shares")) {
      const answer = this.#shares.handle(this.#email, method, url, body);
      return answer.status === 204
        ? new Response(null, { status: 204 })
        : json(answer.status, answer.body);
    }
    if (method === "POST" && url.pathname === "/api/notes") return this.#create(body);
    if (method === "GET" && noteId) {
      const note = this.notes.get(decodeURIComponent(noteId));
      return note && note.deletedAt === null
        ? json(200, wire(note))
        : json(404, error("not_found", "note not found"));
    }
    if (method === "PUT" && noteId) return this.#update(decodeURIComponent(noteId), body);
    if (method === "DELETE" && noteId) {
      return this.#delete(
        decodeURIComponent(noteId),
        Number(url.searchParams.get("base_revision")),
        body,
      );
    }
    return json(404, error("not_found", "no such endpoint"));
  };

  /** Disconnects the device holding `token`, as its owner does on the site. */
  disconnectDevice(token: string): void {
    this.tokens.delete(token);
    this.revoked.add(token);
  }

  /** Disconnects the device holding `token` and asks it to wipe itself, as on the site. */
  wipeDevice(token: string): void {
    this.tokens.delete(token);
    this.wiped.add(token);
  }

  /** The owner approves (or denies) the request with this user code on the site. */
  decide(userCode: string, approve: boolean, token = "ksp_ada"): void {
    for (const request of this.authorizations.values()) {
      if (request.userCode === userCode) {
        request.status = approve ? "approved" : "denied";
        request.token = token;
      }
    }
  }

  /** Connect codes the site handed out, and the token each one gives. */
  readonly connectCodes = new Map<string, string>();
  /** The content key sealed for the app that redeems a code, by code. */
  readonly connectKeys = new Map<string, { key_id: string; sealed_key: string }>();

  /**
   * Hands out a connect code with the content key sealed for the app, as a
   * browser that holds the key does; returns the secret for the link.
   */
  async connectCodeWithKey(code: string, token = "ksp_ada"): Promise<string> {
    await this.#ready;
    if (!this.#key) throw new Error("No key to hand over");
    const { secret, sealedKey } = await sealKeyForTransfer(this.#key.raw, this.#key.record.keyId);
    this.connectCodes.set(code, token);
    this.connectKeys.set(code, { key_id: this.#key.record.keyId, sealed_key: sealedKey });
    return secret;
  }

  #connect(body: Json): Response {
    const code = String(body.code);
    const token = this.connectCodes.get(code);
    const key = this.connectKeys.get(code) ?? null;
    this.connectCodes.delete(code);
    this.connectKeys.delete(code);
    if (!token) return json(400, error("invalid_connect_code", "wrong, used or expired"));
    this.connected.push(body);
    return json(200, { token, device: { id: "d1" }, user: {}, key });
  }

  /** What each app that connected by code said about itself. */
  readonly connected: Json[] = [];

  #authorize(body: Json): Response {
    this.#codes += 1;
    const deviceCode = `ksd_${String(this.#codes)}`;
    const userCode = `BCDF-GHJ${"KLMNPQRSTV"[this.#codes % 10] ?? "K"}`;
    this.authorizations.set(deviceCode, { userCode, device: body, status: "pending", token: "" });
    return json(200, {
      device_code: deviceCode,
      user_code: userCode,
      verification_uri: "https://sync.example.com/activate",
      verification_uri_complete: `https://sync.example.com/activate?code=${userCode}`,
      expires_in: 600,
      interval: 5,
    });
  }

  #deviceToken(body: Json): Response {
    const deviceCode = String(body.device_code);
    const request = this.authorizations.get(deviceCode);
    if (!request) return json(400, error("expired_token", "the code has expired"));
    if (request.status === "pending") {
      return json(400, error("authorization_pending", "waiting for approval"));
    }
    this.authorizations.delete(deviceCode);
    if (request.status === "denied") return json(400, error("access_denied", "denied"));
    return json(200, { token: request.token, device: { id: "d1" }, user: {} });
  }

  /**
   * A deletion made by another device, directly on the server; with
   * `leftFolder`, it disconnected the note's folder (ADR-032).
   */
  async remove(id: string, leftFolder?: string): Promise<void> {
    await this.#ready;
    const note = this.notes.get(id);
    const key = this.#key;
    if (!note) return;
    this.#shares?.dropNote(this.#email, id);
    Object.assign(note, {
      content: "",
      folderName: leftFolder ?? null,
      folderContent:
        leftFolder === undefined || !key
          ? null
          : await encryptNote(key.contentKey, key.record.keyId, `${id}/folder`, leftFolder),
      revision: note.revision + 1,
      deletedAt: "2026-09-28T10:00:00Z",
      seq: this.#nextSeq(),
    });
  }

  /** Every deletion pushed, in order, and the folder each left with. */
  readonly deletions: { readonly id: string; readonly leftFolder: string | null }[] = [];

  /** Secrets settings sent by another device, directly on the server. */
  async writeSecrets(secrets: Json): Promise<void> {
    await this.#ready;
    const key = this.#key;
    if (!key) throw new Error("No key to write with");
    const text = JSON.stringify(secrets);
    this.secrets = {
      content: await encryptNote(key.contentKey, key.record.keyId, "/secrets", text),
      text,
      revision: (this.secrets?.revision ?? 0) + 1,
      pinResetAt: null,
    };
    this.#announce();
  }

  /** The owner resets the secrets PIN on the site. */
  resetSecretPin(at = "2026-12-14T12:00:00Z"): void {
    if (!this.secrets) return;
    this.secrets = { ...this.secrets, revision: this.secrets.revision + 1, pinResetAt: at };
    this.#announce();
  }

  /** The Secrets settings inside the record, for tests. */
  get secretsInside(): Json | null {
    return this.secrets && (JSON.parse(this.secrets.text) as Json);
  }

  async #putSecrets(body: Json): Promise<Response> {
    const text = await this.#open("/secrets", body.content);
    if (text instanceof Response) return text;
    const current = this.secrets;
    if (body.base_revision !== (current?.revision ?? 0)) {
      return json(409, {
        error: { code: "revision_conflict", message: "the secrets settings changed" },
        current: secretsWire(current),
      });
    }
    this.secrets = {
      content: String(body.content),
      text,
      revision: (current?.revision ?? 0) + 1,
      pinResetAt: null,
    };
    this.#announce();
    return json(200, secretsWire(this.secrets));
  }

  /** Ends every open event stream, as a dropped connection would. */
  dropStreams(): void {
    for (const stream of this.#streams) stream.close();
    this.#streams.clear();
  }

  get openStreams(): number {
    return this.#streams.size;
  }

  #nextSeq(): number {
    this.#seq += 1;
    this.#announce();
    return this.#seq;
  }

  /** Tells the open streams that something changed (after it is stored). */
  #announce(): void {
    queueMicrotask(() => {
      for (const stream of this.#streams) send(stream);
    });
  }

  /**
   * Checks an envelope like the real server (shape, current key) and opens
   * it with the key the server knows here; a Response when it is refused.
   */
  async #open(id: string, content: unknown): Promise<string | Response> {
    const keyId = typeof content === "string" ? envelopeKeyId(content) : null;
    if (typeof content !== "string" || keyId === null) {
      return json(400, error("invalid_content", "note is not encrypted"));
    }
    if (!this.#key) return json(409, error("encryption_required", "set up encryption"));
    if (keyId !== this.#key.record.keyId) {
      return json(409, error("key_mismatch", "the note is encrypted with another key"));
    }
    const markdown = await decryptNote(this.#key.contentKey, keyId, id, content);
    if (markdown.length > this.maxMarkdownLength) {
      return json(400, error("invalid_content", "note is too large"));
    }
    return markdown;
  }

  #events(signal: AbortSignal | null): Response {
    let controller: ReadableStreamDefaultController<Uint8Array> | null = null;
    const body = new ReadableStream<Uint8Array>({
      start: (c) => {
        controller = c;
        this.#streams.add(c);
        send(c); // One on connect: the client catches up.
      },
      cancel: () => {
        if (controller) this.#streams.delete(controller);
      },
    });
    signal?.addEventListener("abort", () => {
      if (!controller || !this.#streams.delete(controller)) return;
      controller.error(new DOMException("The request was aborted", "AbortError"));
    });
    return new Response(body, { status: 200, headers: { "Content-Type": "text/event-stream" } });
  }

  /** The bytes of every stored envelope (a deleted note's is cleared). */
  get used(): number {
    return [...this.notes.values()].reduce((sum, note) => sum + note.content.length, 0);
  }

  /** Whether a note of `before` bytes may become `content`, as the real server checks. */
  #fits(before: number, content: unknown): boolean {
    const after = String(content).length;
    return after <= before || this.used - before + after <= this.quota;
  }

  /** A change made by another device, directly on the server; without a folder it keeps its own. */
  async write(id: string, markdown: string, folder?: string): Promise<void> {
    await this.#ready;
    const key = this.#key;
    if (!key) throw new Error("No key to write with");
    const content = await encryptNote(key.contentKey, key.record.keyId, id, markdown);
    const existing = this.notes.get(id);
    const name = folder ?? existing?.folderName ?? null;
    this.notes.set(id, {
      id,
      content,
      markdown,
      folderName: name,
      folderContent:
        name === null
          ? null
          : await encryptNote(key.contentKey, key.record.keyId, `${id}/folder`, name),
      revision: (existing?.revision ?? 0) + 1,
      deletedAt: null,
      seq: this.#nextSeq(),
    });
  }

  /**
   * The folder a write names: its name, null for none, undefined when the
   * write sends none; a Response when it is refused.
   */
  async #folder(id: string, body: Json): Promise<string | null | undefined | Response> {
    if (!("folder" in body)) return undefined;
    if (!this.acceptsFolders) return json(400, error("invalid_json", "unknown field folder"));
    if (body.folder === "" || body.folder === null) return null;
    const opened = await this.#open(`${id}/folder`, body.folder);
    return opened instanceof Response
      ? json(400, error("invalid_folder", "the folder is not encrypted"))
      : opened;
  }

  async #create(body: Json): Promise<Response> {
    const id = String(body.id);
    const folder = await this.#folder(id, body);
    if (folder instanceof Response) return folder;
    const markdown = await this.#open(id, body.content);
    if (markdown instanceof Response) return markdown;
    const existing = this.notes.get(id);
    if (!this.#fits(existing?.content.length ?? 0, body.content)) return full();
    if (existing) return conflict(existing);
    const note = {
      id,
      content: String(body.content),
      markdown,
      folderName: folder ?? null,
      folderContent: typeof folder === "string" ? String(body.folder) : null,
      revision: 1,
      deletedAt: null,
      seq: this.#nextSeq(),
    };
    this.notes.set(id, note);
    return json(201, wire(note));
  }

  async #update(id: string, body: Json): Promise<Response> {
    const folder = await this.#folder(id, body);
    if (folder instanceof Response) return folder;
    const markdown = await this.#open(id, body.content);
    if (markdown instanceof Response) return markdown;
    const note = this.notes.get(id);
    if (!this.#fits(note?.content.length ?? 0, body.content)) return full();
    if (!note) return json(404, error("not_found", "note not found"));
    if (note.revision !== body.base_revision) return conflict(note);
    // At a deleted note's own revision, an update brings it back.
    Object.assign(note, {
      content: String(body.content),
      markdown,
      // Sent none: the note keeps its own.
      ...(folder === undefined
        ? {}
        : { folderName: folder, folderContent: folder === null ? null : String(body.folder) }),
      revision: note.revision + 1,
      deletedAt: null,
      seq: this.#nextSeq(),
    });
    return json(200, wire(note));
  }

  /** A deletion; one that sends a folder keeps it: the note left with its folder (ADR-032). */
  async #delete(id: string, base: number, body: Json): Promise<Response> {
    const note = this.notes.get(id);
    if (!note || note.deletedAt !== null) return json(404, error("not_found", "note not found"));
    if (note.revision !== base) return conflict(note);
    const left = await this.#folder(id, body);
    if (left instanceof Response) return left;
    this.deletions.push({ id, leftFolder: left ?? null });
    this.#shares?.dropNote(this.#email, id);
    Object.assign(note, {
      content: "",
      folderName: left ?? null,
      folderContent: typeof left === "string" ? String(body.folder) : null,
      revision: note.revision + 1,
      deletedAt: "2026-09-28T10:00:00Z",
      seq: this.#nextSeq(),
    });
    return new Response(null, { status: 204 });
  }

  #changes(url: URL): Response {
    const since = Number(url.searchParams.get("since") ?? 0);
    const limit = Number(url.searchParams.get("limit") ?? 100);
    const changed = [...this.notes.values()]
      .filter((note) => note.seq > since)
      .sort((a, b) => a.seq - b.seq)
      .slice(0, limit);
    return json(200, {
      notes: changed.map(wire),
      cursor: changed.at(-1)?.seq ?? since,
      more: changed.length === limit,
      key_id: this.#key?.record.keyId ?? null,
      ...(this.syncsSecrets ? { secrets_revision: this.secrets?.revision ?? 0 } : {}),
      ...(this.#shares ? { shares_revision: this.#shares.revisionFor(this.#email) } : {}),
    });
  }
}

function secretsWire(secrets: StoredSecrets | null): Json {
  return {
    content: secrets?.content ?? null,
    revision: secrets?.revision ?? 0,
    pin_reset_at: secrets?.pinResetAt ?? null,
    updated_at: null,
  };
}

function full(): Response {
  return json(
    507,
    error("quota_exceeded", "the account's storage is full: delete notes to make room"),
  );
}

function wire(note: StoredNote): Json {
  return {
    id: note.id,
    content: note.content,
    ...(note.folderContent === null ? {} : { folder: note.folderContent }),
    revision: note.revision,
    created_at: "2026-09-28T10:00:00Z",
    updated_at: "2026-09-28T10:00:00Z",
    ...(note.deletedAt ? { deleted_at: note.deletedAt } : {}),
  };
}

function keyWire(record: KeyRecord): Json {
  return {
    key_id: record.keyId,
    kdf: record.kdf,
    kdf_params: record.kdfParams,
    salt: record.salt,
    wrapped_key: record.wrappedKey,
    recovery_wrapped_key: record.recoveryWrappedKey,
    created_at: "2026-09-28T10:00:00Z",
    updated_at: "2026-09-28T10:00:00Z",
  };
}

function send(stream: ReadableStreamDefaultController<Uint8Array>): void {
  stream.enqueue(new TextEncoder().encode("event: changes\ndata: {}\n\n"));
}

function conflict(note: StoredNote): Response {
  return json(409, { ...error("revision_conflict", "note changed"), current: wire(note) });
}

function error(code: string, message: string): Json {
  return { error: { code, message } };
}

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}
