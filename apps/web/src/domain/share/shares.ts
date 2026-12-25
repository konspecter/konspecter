/**
 * Sharing with other people (ADR-036). An account shares one note, or every
 * note under a tag, with people it names by email address or account id; they
 * accept an invitation and read. Notes stay end-to-end encrypted; of a shared
 * one the owner's app also uploads a plain copy, which the server hands out.
 */

/** What is shared: a note (by its server id) or a tag (its name). One of them is set. */
export type Share = {
  readonly id: string;
  readonly noteId: string | null;
  readonly tag: string | null;
  /** What the invitation calls it. */
  readonly title: string;
};

/** A plain copy on the server, and the note's revision it was made from. */
export type SharedCopy = { readonly noteId: string; readonly revision: number };

/** Someone a share is with. Until they accept, only what the owner typed is known. */
export type SharePerson = {
  readonly id: string;
  readonly email: string | null;
  readonly userId: string | null;
  readonly name: string;
  readonly accepted: boolean;
};

export type ShareOwner = { readonly id: string; readonly email: string; readonly name: string };

/** Something this account shares. */
export type OwnShare = Share & {
  readonly people: readonly SharePerson[];
  readonly copies: readonly SharedCopy[];
};

/** Something shared with this account; an invitation until it is accepted. */
export type ReceivedShare = Share & {
  readonly owner: ShareOwner;
  readonly accepted: boolean;
  readonly copies: readonly SharedCopy[];
};

/** Everything the account shares and is offered, without the notes' texts. */
export type ShareIndex = {
  readonly revision: number;
  readonly mine: readonly OwnShare[];
  readonly received: readonly ReceivedShare[];
};

export const NO_SHARES: ShareIndex = { revision: 0, mine: [], received: [] };

/** The text of a note shared with this account, as kept on the device. */
export type SharedNote = {
  readonly shareId: string;
  readonly noteId: string;
  readonly markdown: string;
  readonly revision: number;
};

/** What a person is called: their name, else the address or id the owner knows. */
export function personName(person: {
  readonly name: string;
  readonly email: string | null;
  readonly userId?: string | null;
}): string {
  return person.name.trim() || (person.email ?? person.userId ?? "");
}

// --- Naming people -----------------------------------------------------------

const EMAIL = /^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/;
const ACCOUNT_ID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;

/**
 * The people typed into the share dialog: email addresses or account ids,
 * separated by commas (spaces, semicolons and lines do too), each once.
 * `bad` are the entries that are neither, as typed.
 */
export function parsePeople(text: string): { people: string[]; bad: string[] } {
  const people = new Set<string>();
  const bad = new Set<string>();
  for (const entry of text.split(/[\s,;]+/)) {
    if (entry === "") continue;
    const name = entry.toLowerCase();
    if (EMAIL.test(name) || ACCOUNT_ID.test(name)) people.add(name);
    else bad.add(entry);
  }
  return { people: [...people], bad: [...bad] };
}

// --- Publishing copies ---------------------------------------------------------

/** A note as the server has it: nothing on this device waits to be sent. */
export type SettledNote = {
  readonly id: string;
  readonly revision: number;
  /** Its tags' names, lowercase. */
  readonly tags: readonly string[];
};

/**
 * Whether the note belongs to the share: the shared note itself, or one with
 * the shared tag and no secret tag. Secret notes (ADR-034) are only ever
 * shared one by one, on purpose; a tag counts as secret even while no PIN is
 * set (one forgotten and reset), so that never publishes them.
 */
export function inShare(
  share: Share,
  note: Pick<SettledNote, "id" | "tags">,
  secretTags: ReadonlySet<string>,
): boolean {
  if (share.noteId !== null) return share.noteId === note.id;
  return (
    share.tag !== null &&
    note.tags.includes(share.tag) &&
    !note.tags.some((tag) => secretTags.has(tag))
  );
}

export type CopyChange = { readonly shareId: string } & SharedCopy;

/**
 * What it takes to bring the copies on the server in step with the notes:
 * those missing or of an older revision go up, those that no longer belong to
 * their share are withdrawn. A note not among `notes` is left alone: it waits
 * to be sent, or is not on this device (a folder not mounted); the server
 * itself withdraws a deleted one. So is a copy newer than the note here.
 */
export function planPublishing(
  shares: readonly OwnShare[],
  notes: readonly SettledNote[],
  secretTags: ReadonlySet<string>,
): { upload: CopyChange[]; withdraw: CopyChange[] } {
  const upload: CopyChange[] = [];
  const withdraw: CopyChange[] = [];
  for (const share of shares) {
    const published = new Map(share.copies.map((copy) => [copy.noteId, copy.revision]));
    for (const note of notes) {
      const copy = published.get(note.id);
      const change = { shareId: share.id, noteId: note.id, revision: note.revision };
      if (inShare(share, note, secretTags)) {
        if (copy === undefined || copy < note.revision) upload.push(change);
      } else if (copy !== undefined && copy <= note.revision) {
        withdraw.push(change);
      }
    }
  }
  return { upload, withdraw };
}

/** The index once the copy is on the server (or, `uploaded` false, withdrawn). */
export function withCopy(index: ShareIndex, change: CopyChange, uploaded: boolean): ShareIndex {
  const { shareId, noteId, revision } = change;
  return {
    ...index,
    mine: index.mine.map((share) =>
      share.id !== shareId
        ? share
        : {
            ...share,
            copies: [
              ...share.copies.filter((copy) => copy.noteId !== noteId),
              ...(uploaded ? [{ noteId, revision }] : []),
            ],
          },
    ),
  };
}

// --- Validation -----------------------------------------------------------------

type Fields = Record<string, unknown>;

function fields(value: unknown): Fields {
  if (typeof value !== "object" || value === null) throw new Error("Not an object");
  return value as Fields;
}

function text(value: unknown): string {
  if (typeof value !== "string") throw new Error("Not a text");
  return value;
}

function textOrNull(value: unknown): string | null {
  return value === null || value === undefined ? null : text(value);
}

function count(value: unknown): number {
  if (typeof value !== "number" || !Number.isInteger(value) || value < 0) {
    throw new Error("Not a revision");
  }
  return value;
}

function list<T>(value: unknown, parse: (item: unknown) => T): T[] {
  if (!Array.isArray(value)) throw new Error("Not a list");
  return value.map(parse);
}

function parseShare(value: Fields): Share {
  const share = {
    id: text(value.id),
    noteId: textOrNull(value.noteId),
    tag: textOrNull(value.tag),
    title: text(value.title),
  };
  if ((share.noteId === null) === (share.tag === null)) throw new Error("Not a note or a tag");
  return share;
}

function parseCopy(value: unknown): SharedCopy {
  const copy = fields(value);
  return { noteId: text(copy.noteId), revision: count(copy.revision) };
}

/** Validates an index, stored or received. Throws when it is not one. */
export function parseShareIndex(value: unknown): ShareIndex {
  const index = fields(value);
  return {
    revision: count(index.revision),
    mine: list(index.mine, (item) => {
      const share = fields(item);
      return {
        ...parseShare(share),
        copies: list(share.copies, parseCopy),
        people: list(share.people, (each) => {
          const person = fields(each);
          return {
            id: text(person.id),
            email: textOrNull(person.email),
            userId: textOrNull(person.userId),
            name: text(person.name),
            accepted: person.accepted === true,
          };
        }),
      };
    }),
    received: list(index.received, (item) => {
      const share = fields(item);
      const owner = fields(share.owner);
      return {
        ...parseShare(share),
        copies: list(share.copies, parseCopy),
        accepted: share.accepted === true,
        owner: { id: text(owner.id), email: text(owner.email), name: text(owner.name) },
      };
    }),
  };
}

/** Validates a stored shared note; null when it is not one. */
export function parseSharedNote(value: unknown): SharedNote | null {
  try {
    const note = fields(value);
    return {
      shareId: text(note.shareId),
      noteId: text(note.noteId),
      markdown: text(note.markdown),
      revision: count(note.revision),
    };
  } catch {
    return null;
  }
}
