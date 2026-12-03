import {
  byName,
  NO_FOLDER,
  type FolderRoots,
  type RootFolder,
} from "../../application/notes/folder-roots";
import type { TagCount } from "./tag-index";
import type { NoteStore } from "./note-store";

const NONE: readonly RootFolder[] = [];

/**
 * Web and mobile: the tree's roots, from the folders the notes are filed in
 * on the desktop (ADR-031). Each folder name is a root, sorted as on the
 * desktop, and the notes filed in none are under a last root. With fewer
 * than two names there are no roots: one tree, as with one desktop folder.
 */
export class NoteRoots implements FolderRoots {
  readonly #store: NoteStore;
  /** Every note's folder, by note id; "" for none. */
  readonly #folders = new Map<string, string>();
  #snapshot: readonly RootFolder[] = NONE;
  #sole: string | null = null;
  readonly #listeners = new Set<() => void>();

  private constructor(store: NoteStore) {
    this.#store = store;
  }

  static async open(store: NoteStore): Promise<NoteRoots> {
    const roots = new NoteRoots(store);
    store.onChange((change) => {
      void roots.#changed(change.noteId);
    });
    for (const note of await store.list()) roots.#folders.set(note.id, note.folder ?? NO_FOLDER);
    roots.#publish();
    return roots;
  }

  readonly subscribe = (listener: () => void): (() => void) => {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  };

  readonly getSnapshot = (): readonly RootFolder[] => this.#snapshot;

  folderOf(noteId: string): string | null {
    const folder = this.#folders.get(noteId);
    return folder === undefined || folder === NO_FOLDER ? null : folder;
  }

  tags(folder: string): Promise<TagCount[]> {
    return this.#store.folderTags(folder === NO_FOLDER ? null : folder);
  }

  readonly soleFolder = (): string | null => this.#sole;

  readonly disconnect = (folder: string): Promise<number> => this.#store.disconnectFolder(folder);

  async #changed(noteId: string): Promise<void> {
    const note = await this.#store.get(noteId).catch(() => undefined);
    if (note) this.#folders.set(noteId, note.folder ?? NO_FOLDER);
    else this.#folders.delete(noteId);
    this.#publish();
  }

  /** A new snapshot when the roots changed, and the listeners told. */
  #publish(): void {
    const names = new Set(this.#folders.values());
    const unfiled = names.delete(NO_FOLDER);
    this.#sole = names.size === 1 ? ([...names][0] ?? null) : null;
    const roots: RootFolder[] =
      names.size < 2
        ? []
        : [
            ...[...names].sort(byName).map((name) => ({ id: name, name, available: true })),
            ...(unfiled ? [{ id: NO_FOLDER, name: null, available: true }] : []),
          ];
    const same =
      roots.length === this.#snapshot.length &&
      roots.every((root, index) => root.id === this.#snapshot[index]?.id);
    if (same) return;
    this.#snapshot = roots.length === 0 ? NONE : roots;
    for (const listener of this.#listeners) listener();
  }
}
