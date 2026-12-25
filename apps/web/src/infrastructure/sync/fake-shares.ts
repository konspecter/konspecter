/**
 * Test double for the server's sharing (ADR-036): the same routes and rules,
 * in memory, between the accounts of several FakeServers. Used only by tests.
 */

type Json = Record<string, unknown>;
type Answer = { readonly status: number; readonly body: unknown };

type StoredShare = {
  readonly id: string;
  readonly owner: string;
  readonly noteId: string | null;
  readonly tag: string | null;
  title: string;
  people: { readonly id: string; readonly email: string; accepted: boolean }[];
  readonly copies: Map<string, { readonly markdown: string; readonly revision: number }>;
};

/** What sharing needs of an account's server. */
type Member = {
  /** The revision of a note of the account; null when there is none. */
  revisionOf(noteId: string): number | null;
  announce(): void;
};

export class FakeShares {
  readonly shares: StoredShare[] = [];
  /** Refuses copies for want of room, as a full account does. */
  full = false;
  readonly #members = new Map<string, Member>();
  readonly #revisions = new Map<string, number>();
  #ids = 0;

  join(email: string, member: Member): void {
    this.#members.set(email, member);
  }

  revisionFor(email: string): number {
    return this.#revisions.get(email) ?? 0;
  }

  /** The texts the server can read, by note id. */
  get readable(): Record<string, string> {
    return Object.fromEntries(
      this.shares.flatMap((share) =>
        [...share.copies].map(([noteId, copy]) => [noteId, copy.markdown]),
      ),
    );
  }

  dropNote(owner: string, noteId: string): void {
    for (const share of this.shares.filter((each) => each.owner === owner)) {
      if (share.noteId === noteId) this.#remove(share);
      else if (share.copies.delete(noteId)) this.#moved(share);
    }
  }

  dropAll(owner: string): void {
    for (const share of this.shares.filter((each) => each.owner === owner)) this.#remove(share);
  }

  handle(email: string, method: string, url: URL, body: Json): Answer {
    const [, , , id, kind, item] = url.pathname.split("/").map(decodeURIComponent);
    if (id === undefined) return method === "GET" ? this.#index(email) : this.#create(email, body);
    const share = this.shares.find((each) => each.id === id);
    const person = share?.people.find((each) => each.email === email);
    if (method === "POST" && share && person) {
      if (kind === "accept") person.accepted = true;
      this.#moved(share);
      if (kind === "decline") this.#removePerson(share, person.id);
      return NO_CONTENT;
    }
    if (method === "GET" && person?.accepted) {
      const copy = share?.copies.get(item ?? "");
      return copy ? { status: 200, body: copy } : NOT_FOUND;
    }
    if (share?.owner !== email) return NOT_FOUND;
    if (method === "DELETE" && kind === undefined) this.#remove(share);
    else if (method === "DELETE" && kind === "people") {
      this.#moved(share);
      this.#removePerson(share, item ?? "");
    } else return this.#copy(share, method, item ?? "", url, body);
    return NO_CONTENT;
  }

  #copy(share: StoredShare, method: string, noteId: string, url: URL, body: Json): Answer {
    const current = this.#members.get(share.owner)?.revisionOf(noteId) ?? null;
    if (current === null || (share.noteId !== null && share.noteId !== noteId)) return NOT_FOUND;
    const revision =
      method === "PUT" ? Number(body.revision) : Number(url.searchParams.get("revision"));
    if (revision !== current) return failure(409, "stale_copy");
    if (method === "PUT") {
      if (this.full) return failure(507, "quota_exceeded");
      const markdown = String(body.markdown);
      if (markdown.includes("\0")) return failure(400, "invalid_content");
      share.copies.set(noteId, { markdown, revision });
    } else share.copies.delete(noteId);
    this.#moved(share);
    return NO_CONTENT;
  }

  #create(owner: string, body: Json): Answer {
    const people = body.people as string[];
    const bad = people.filter((each) => each === owner);
    if (bad.length > 0) return { status: 400, body: { ...error("invalid_people"), people: bad } };
    const unknown = people.filter((each) => !each.includes("@"));
    if (unknown.length > 0) {
      return { status: 400, body: { ...error("unknown_people"), people: unknown } };
    }
    const noteId = typeof body.note_id === "string" ? body.note_id : null;
    const tag = typeof body.tag === "string" ? body.tag : null;
    if (noteId !== null && (this.#members.get(owner)?.revisionOf(noteId) ?? null) === null) {
      return NOT_FOUND;
    }
    let share = this.shares.find(
      (each) => each.owner === owner && each.noteId === noteId && each.tag === tag,
    );
    if (!share) {
      this.#ids += 1;
      const id = `share-${String(this.#ids)}`;
      share = { id, owner, noteId, tag, title: "", people: [], copies: new Map() };
      this.shares.push(share);
    }
    share.title = String(body.title);
    for (const email of people) {
      if (share.people.some((each) => each.email === email)) continue;
      share.people.push({ id: `person-${email}`, email, accepted: false });
    }
    this.#moved(share);
    return { status: 201, body: { id: share.id } };
  }

  #index(email: string): Answer {
    const wire = (share: StoredShare, copies: boolean) => ({
      id: share.id,
      note_id: share.noteId,
      tag: share.tag,
      title: share.title,
      created_at: "2026-12-25T10:00:00Z",
      notes: copies
        ? [...share.copies].map(([noteId, copy]) => ({ note_id: noteId, revision: copy.revision }))
        : [],
    });
    return {
      status: 200,
      body: {
        revision: this.revisionFor(email),
        mine: this.shares
          .filter((share) => share.owner === email)
          .map((share) => ({
            ...wire(share, true),
            people: share.people.map((person) => ({
              id: person.id,
              email: person.email,
              user_id: person.accepted ? `user-${name(person.email)}` : null,
              name: person.accepted ? name(person.email) : "",
              accepted_at: person.accepted ? "2026-12-25T10:00:00Z" : null,
            })),
          })),
        received: this.shares.flatMap((share) => {
          const person = share.people.find((each) => each.email === email);
          if (!person) return [];
          const owner = { id: `user-${name(share.owner)}`, email: share.owner, name: "" };
          return [{ ...wire(share, person.accepted), accepted: person.accepted, owner }];
        }),
      },
    };
  }

  #removePerson(share: StoredShare, id: string): void {
    share.people = share.people.filter((person) => person.id !== id);
    if (share.people.length === 0) this.#remove(share);
  }

  #remove(share: StoredShare): void {
    this.shares.splice(this.shares.indexOf(share), 1);
    this.#moved(share);
  }

  #moved(share: StoredShare): void {
    for (const email of [share.owner, ...share.people.map((person) => person.email)]) {
      this.#revisions.set(email, this.revisionFor(email) + 1);
      this.#members.get(email)?.announce();
    }
  }
}

const NO_CONTENT: Answer = { status: 204, body: null };
const NOT_FOUND: Answer = failure(404, "not_found");

function name(email: string): string {
  return email.split("@")[0] ?? "";
}

function error(code: string): Json {
  return { error: { code, message: code } };
}

function failure(status: number, code: string): Answer {
  return { status, body: error(code) };
}
