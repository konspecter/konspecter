import { frontmatterTags, setFrontmatterTags } from "../document/document";
import { parseTagChain } from "../tag/tags";
import { kebabFor } from "./file-name";
import { noteWrittenTags, readNote, type ReadNote } from "./note";

/**
 * File Mode keeps the folder tree and the tag tree the same: a note's folder
 * is its first tag chain, `java/collections/maps.md` ⇄ `#java#collections`
 * (ADR-013). Folders the app makes are named in lower kebab case
 * (`#My_Notes` → `my-notes/`); the tags keep their spelling. These are the
 * rules, without any file access.
 */

/**
 * The name of the folder a tag is kept in: the tag in lower kebab case, as
 * file names are (`My_Notes` → `my-notes`, `Коллекции` → `kollektsii`), or
 * the tag as written when that leaves nothing.
 */
export function tagFolderName(tag: string): string {
  return kebabFor(tag) || tag;
}

/**
 * Whether a folder named `folder` is the one for `tag`: their kebab forms
 * are the same, so `java/`, `Java/` and `My Notes/` (for `#my_notes`) all
 * count, and a disk that ignores case never gets a second one.
 */
function holdsTag(folder: string, tag: string): boolean {
  return tagFolderName(folder) === tagFolderName(tag);
}

/** The tags of a chain as written, in order: `#Java#util` → `Java`, `util`; none for "". */
function chainSpellings(chain: string): string[] {
  const trimmed = chain.trim().replace(/^#/, "");
  return trimmed === "" ? [] : trimmed.split("#");
}

/** Whether the folders of `path` are those of `chain`, one tag per level. */
function inFolderOf(path: string, chain: string): boolean {
  const folders = path.split("/").slice(0, -1);
  const tags = chainSpellings(chain);
  return (
    folders.length === tags.length &&
    folders.every((folder, index) => holdsTag(folder, tags[index] ?? ""))
  );
}

/**
 * A folder's name as a tag name: everything a tag cannot hold becomes `_`
 * ("My Notes" → "My_Notes", which the tag tree shows as "My Notes"). Null
 * when nothing is left.
 */
export function folderTagName(folder: string): string | null {
  const name = folder.replace(/[^\p{L}\p{N}_-]+/gu, "_").replace(/^_+|_+$/g, "");
  return name === "" ? null : name;
}

/**
 * The tag chain a file's folders stand for, as written:
 * `java/collections/maps.md` → `java#collections`, and "" at the top level.
 * Null when they stand for none: a folder whose name gives no tag, or a
 * first folder whose name is only digits (`2024/`), which is no tag.
 */
export function pathChain(path: string): string | null {
  const folders = path.split("/").slice(0, -1);
  if (folders.length === 0) return "";
  const names = folders.map(folderTagName);
  if (names.some((name) => name === null)) return null;
  const chain = names.join("#");
  return parseTagChain(chain) ? chain : null;
}

/** The chain that places a note: its first (frontmatter, then body), as written; "" without tags. */
export function placingChain(read: ReadNote): string {
  return noteWrittenTags(read)[0] ?? "";
}

/** Whether two chains (as written, "" for none) are the same tags in the same order. */
export function sameChain(a: string, b: string): boolean {
  if (a === "" || b === "") return a === b;
  const first = parseTagChain(a);
  return first !== null && first.name === parseTagChain(b)?.name;
}

/** Whether the file at `path` is in the folder its note's first chain names. */
export function inChainFolder(path: string, read: ReadNote): boolean {
  return inFolderOf(path, placingChain(read));
}

/** Every folder that holds one of the files, at every level (`a/b/c.md` → `a`, `a/b`). */
export function foldersOf(paths: Iterable<string>): Set<string> {
  const folders = new Set<string>();
  for (const path of paths) {
    const parts = path.split("/").slice(0, -1);
    parts.forEach((_, index) => folders.add(parts.slice(0, index + 1).join("/")));
  }
  return folders;
}

/**
 * The folder for a chain, ending in "/" ("" for none): at each level an
 * existing folder for that tag (`holdsTag`: `Java/` for `#java`) is used,
 * and a new one is named in lower kebab case (`tagFolderName`).
 */
export function chainFolder(chain: string, folders: Iterable<string>): string {
  if (!parseTagChain(chain)) return "";
  const known = [...folders];
  let folder = "";
  for (const tag of chainSpellings(chain)) {
    const existing = known.find((candidate) => {
      const slash = candidate.lastIndexOf("/") + 1;
      return candidate.slice(0, slash) === folder && holdsTag(candidate.slice(slash), tag);
    });
    folder = `${existing ?? folder + tagFolderName(tag)}/`;
  }
  return folder;
}

/**
 * `markdown` with `chain` first in its frontmatter's `tags`, in place of
 * `replaced` when the field lists that one (a file that moved folders). An
 * empty `chain` only takes `replaced` out. Everything else stays as written;
 * returns `markdown` itself when nothing changes. Throws InvalidDocumentError
 * for invalid frontmatter.
 */
export function withFolderChain(markdown: string, chain: string, replaced = ""): string {
  const listed = frontmatterTags(markdown);
  const rest = listed.filter(
    (entry) => !sameChain(entry, chain) && (replaced === "" || !sameChain(entry, replaced)),
  );
  const tags = chain === "" ? rest : [chain, ...rest];
  const unchanged = tags.length === listed.length && tags.every((tag, i) => tag === listed[i]);
  return unchanged ? markdown : setFrontmatterTags(markdown, tags);
}

/**
 * What a file found on disk should say so that its folders and its tags
 * agree, or null when it says so already (or cannot be changed: invalid
 * frontmatter, folders that make no tag):
 *
 * - a file without tags in folders gets its folders' chain;
 * - a file that moved here from `movedFrom` (another program renamed it)
 *   while its first chain was the old folders' gets the new folders' chain
 *   instead (at the top level: none).
 *
 * A file with tags of its own is otherwise left as it is.
 */
export function withFolderTags(path: string, markdown: string, movedFrom?: string): string | null {
  const read = readNote({ id: path, markdown });
  const chain = pathChain(path);
  if (!read.valid || chain === null) return null;
  const current = placingChain(read);
  let next = markdown;
  try {
    if (movedFrom !== undefined) {
      if (inFolderOf(movedFrom, current) && !inFolderOf(path, current)) {
        next = withFolderChain(markdown, chain, current);
      }
    } else if (current === "" && chain !== "") {
      next = withFolderChain(markdown, chain);
    }
  } catch {
    return null;
  }
  return next === markdown ? null : next;
}
