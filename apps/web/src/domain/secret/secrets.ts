import { noteTags, readNote, type Note } from "../note/note";
import { parseTagChain, type TagNode } from "../tag/tags";

/**
 * Secrets (ADR-034): tags that make a note secret on this screen. A secret
 * note's text shows only after the PIN; with `hidden`, its tags and the note
 * leave the navigation (a search still finds it). Only the app's screen: the
 * files, the notes' sync and exports are untouched. The settings themselves
 * sync, so every device has the same PIN and tags (ADR-035).
 */

/** A PIN, kept as a salted SHA-256 hash (hex), never as typed. */
export type PinHash = { readonly salt: string; readonly hash: string };

export type Secrets = {
  /** The secret tags' names, lowercase, each once. */
  readonly tags: readonly string[];
  /** Whether the secret tags and notes are left out of the tree, Recent and the list. */
  readonly hidden: boolean;
  /** Null until a PIN is set; secret tags do nothing without one. */
  readonly pin: PinHash | null;
  /**
   * When the owner last changed them (ISO 8601), on whichever device; null
   * for none since before they synced. The later change wins (ADR-035).
   */
  readonly updated: string | null;
};

export const NO_SECRETS: Secrets = { tags: [], hidden: false, pin: null, updated: null };

/** A PIN is four digits. */
export const PIN_LENGTH = 4;

const HEX = /^[0-9a-f]+$/;

function parsePin(value: unknown): PinHash | null {
  if (typeof value !== "object" || value === null) return null;
  const { salt, hash } = value as Record<string, unknown>;
  return typeof salt === "string" && HEX.test(salt) && typeof hash === "string" && HEX.test(hash)
    ? { salt, hash }
    : null;
}

/** Validates stored secrets; anything unreadable falls back to none. */
export function parseSecrets(value: unknown): Secrets {
  if (typeof value !== "object" || value === null) return NO_SECRETS;
  const record = value as Record<string, unknown>;
  const tags = Array.isArray(record.tags)
    ? record.tags.flatMap((tag) => (typeof tag === "string" ? [secretTagName(tag)] : []))
    : [];
  return {
    tags: [...new Set(tags.filter((tag): tag is string => tag !== null))],
    hidden: record.hidden === true,
    pin: parsePin(record.pin),
    updated:
      typeof record.updated === "string" && !Number.isNaN(Date.parse(record.updated))
        ? record.updated
        : null,
  };
}

/** The secrets as the owner changed them at `now`. */
export function touchSecrets(secrets: Secrets, now: Date): Secrets {
  return { ...secrets, updated: now.toISOString() };
}

/**
 * The tag a secret is typed as (`#Secret`, `secret`), lowercase; null when it
 * is not one tag (a chain, spaces, nothing).
 */
export function secretTagName(written: string): string | null {
  const chain = parseTagChain(written);
  const [tag] = chain?.tags ?? [];
  return chain?.tags.length === 1 && tag ? tag.name : null;
}

/** The secret tags in effect: none until a PIN is set. */
export function activeSecretTags(secrets: Secrets): ReadonlySet<string> {
  return new Set(secrets.pin === null ? [] : secrets.tags);
}

/** Whether a note with these tags (as written, any case) is secret. */
export function hasSecretTag(tags: readonly string[], secretTags: ReadonlySet<string>): boolean {
  return secretTags.size > 0 && tags.some((tag) => secretTags.has(tag.toLowerCase()));
}

/** Whether a stored note is secret: one of its tags is. */
export function isSecretNote(note: Note, secretTags: ReadonlySet<string>): boolean {
  return secretTags.size > 0 && noteTags(readNote(note)).some((tag) => secretTags.has(tag.name));
}

/**
 * The tag tree without the secrets, for navigation that hides them: the
 * secret tags' folders go with everything under them, the secret notes leave
 * every other folder, counts are counted again, and folders left with no
 * note in them or below them go too.
 */
export function withoutSecrets(
  nodes: readonly TagNode[],
  secretTags: ReadonlySet<string>,
  secretNotes: ReadonlySet<string>,
): TagNode[] {
  if (secretTags.size === 0) return [...nodes];
  const keep = (node: TagNode): { node: TagNode; below: ReadonlySet<string> } | null => {
    if (secretTags.has(node.tag.name)) return null;
    const noteIds = node.noteIds.filter((id) => !secretNotes.has(id));
    const children = node.children.flatMap((child) => keep(child) ?? []);
    const below = new Set([...noteIds, ...children.flatMap((child) => [...child.below])]);
    if (below.size === 0) return null;
    return {
      node: { ...node, noteIds, count: below.size, children: children.map((each) => each.node) },
      below,
    };
  };
  return nodes.flatMap((node) => keep(node)?.node ?? []);
}

function toHex(bytes: Uint8Array): string {
  return [...bytes].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

async function digest(salt: string, pin: string): Promise<string> {
  const data = new TextEncoder().encode(`${salt}:${pin}`);
  return toHex(new Uint8Array(await crypto.subtle.digest("SHA-256", data)));
}

/** Whether `pin` is a PIN: exactly four digits. */
export function isPin(pin: string): boolean {
  return pin.length === PIN_LENGTH && /^[0-9]+$/.test(pin);
}

/** A new PIN's hash, with a fresh salt. */
export async function hashPin(pin: string): Promise<PinHash> {
  const salt = toHex(crypto.getRandomValues(new Uint8Array(16)));
  return { salt, hash: await digest(salt, pin) };
}

/** Whether `pin` is the one `saved` was made from. */
export async function pinMatches(pin: string, saved: PinHash): Promise<boolean> {
  return isPin(pin) && (await digest(saved.salt, pin)) === saved.hash;
}
