import type { NoteChange } from "../../application/notes/note-repository";
import type { Note } from "../../domain/note/note";
import type { SharedNote } from "../../domain/share/shares";
import type { Resolution } from "../../domain/sync/conflicts";
import {
  isPending,
  isSettled,
  parseSyncBlock,
  type RemoteNote,
  type SyncBlock,
  type SyncEntry,
} from "../../domain/sync/sync-state";
import { FolderError } from "../desktop/desktop";
import type { NoteStore, RemoteApplyResult, StoreChange } from "../storage/note-store";
import type { SyncStore } from "../sync/sync-engine";
import type { FolderLibrary } from "./folder-library";

/** One file's tie to a synced note, stored in IndexedDB (`links`) under the note's id. */
export type FolderLink = {
  readonly noteId: string;
  /**
   * The file, as its note id in the library (`<folder id>/<path>`); null once
   * it was deleted (the deletion is queued).
   */
  readonly path: string | null;
  /** The server revision the file is based on; null if it never reached the server. */
  readonly baseRevision: number | null;
  /** SHA-256 of the text last pushed or pulled; null when the file must be pushed anyway. */
  readonly syncedHash: string | null;
  /**
   * The name of the folder the server files the note in, as last pushed or
   * pulled (ADR-031); null when it names none (notes from before, or new).
   */
  readonly folder: string | null;
  /**
   * On a queued deletion: the name of the folder the note leaves with, its
   * folder having been disconnected (ADR-032).
   */
  readonly leftFolder?: string;
  readonly blocked: SyncBlock | null;
};

/** Which folders the links belong to, and whether one is still being matched with the server. */
const STATE_KEY = "folderSync";

type State = { readonly folders: readonly string[]; readonly adopting: boolean };
/** Before several folders: the one folder's path, and link paths without a folder id. */
type OneFolderState = { readonly folder: string; readonly adopting: boolean };

/**
 * Desktop: sync for a folder of Markdown files (ADR-024). The files stay as
 * they are; the app keeps one link per file in its database, keyed by the
 * server's note id. A file whose text no longer hashes to what was last
 * synced is dirty, whoever changed it, and a linked file that is gone is a
 * deletion.
 *
 * A folder new to sync (one connected, or a new account or key) is
 * **adopted**: everything is pulled again, and until that pull is complete,
 * files that never reached the server wait, and a note pulled with the same
 * text as such a file is linked to it instead of written again. So a copy of
 * a folder duplicates nothing.
 *
 * Every connected folder syncs (ADR-030), and so does the folder each note
 * is in, by its name (ADR-031): a pushed note names its file's folder, and a
 * pulled one goes into the folder of that name, made if this device has none
 * (a note without one goes into the first folder, and is then named for it).
 *
 * A folder **disconnected** here or on another device leaves sync on every
 * device (ADR-032): its notes are deleted on the server with a deletion that
 * names the folder, and a device that receives one disconnects its folder of
 * that name. No file is touched; connected again, the folder is new to sync.
 * The links of a folder that cannot be opened (a disk not mounted) are
 * **dormant**: they push nothing, deletions included, and take nothing in,
 * so the folder's notes stay as they are on the server and on other devices
 * until it opens again.
 */
export class FolderSync implements SyncStore {
  readonly #files: FolderLibrary;
  /** Links, the sync cursor and the connection. */
  readonly #db: NoteStore;
  /** The open folders, by id: links into any other folder are dormant. */
  #active = new Set<string>();
  /**
   * Set when this start moved the links of a version with one folder to that
   * folder's id: note ids that were paths are now `<id>/<path>`.
   */
  upgradedTo: string | null = null;
  readonly #links = new Map<string, FolderLink>();
  /** File path → note id. */
  readonly #byPath = new Map<string, string>();
  readonly #hashes = new Map<string, { readonly markdown: string; readonly hash: string }>();
  readonly #listeners = new Set<(change: StoreChange) => void>();
  #adopting = false;
  #queue: Promise<unknown> = Promise.resolve();

  private constructor(files: FolderLibrary, db: NoteStore) {
    this.#files = files;
    this.#db = db;
  }

  /**
   * Loads the links and squares them with the open folders' files: a file
   * renamed while the app was closed keeps its link (found by its unchanged
   * text), a file that is gone queues its deletion, and a new file gets a
   * link. Then follows the folders' changes.
   */
  static async open(files: FolderLibrary, db: NoteStore): Promise<FolderSync> {
    const sync = new FolderSync(files, db);
    await sync.#load();
    files.onChange((change) => {
      void sync.#serial(() => sync.#onFileChange(change));
    });
    files.subscribeFolders(() => {
      void sync.#serial(() => sync.#onFoldersChange());
    });
    return sync;
  }

  /**
   * The folders changed: one made for a synced folder's name joins sync
   * (nothing in it to adopt), and a new alias moves its folder's notes on
   * the other devices, so sync hears of it.
   */
  async #onFoldersChange(): Promise<void> {
    const added = this.#files.openFolders().filter((folder) => !this.#active.has(folder));
    if (added.length > 0) {
      this.#active = new Set([...this.#active, ...added]);
      await this.#saveState();
    }
    const moved = [...this.#links.values()].find((link) => this.#folderDirty(link));
    if (moved) this.#emit({ noteId: moved.noteId, source: "local" });
  }

  async #load(): Promise<void> {
    for (const link of (await this.#db.folderLinks()).flatMap(parseLink)) this.#index(link);
    const state = parseState(await this.#db.loadMeta(STATE_KEY));
    this.#adopting = state?.adopting ?? false;
    const known = state && "folder" in state ? await this.#upgrade(state.folder) : state?.folders;
    // Listed first: a folder whose files cannot be read now is left out of
    // the open ones, so its links wait (dormant) instead of queuing deletions.
    const files = await this.#files.list();
    const open = this.#files.openFolders();
    this.#active = new Set(open);
    const present = new Set(files.map((file) => file.id));
    let adopt = false;
    for (const folder of open) {
      // A folder without any of its linked files is not one whose notes were
      // all deleted: it is another folder (or one not there yet). Nothing is
      // deleted; it is adopted again.
      const linked = [...this.#links.values()].filter(
        (link) => link.path !== null && this.#folderOf(link.path) === folder,
      );
      const emptied = linked.length > 0 && linked.every((link) => !present.has(link.path ?? ""));
      if (emptied)
        await this.#save(
          [],
          linked.map((link) => link.noteId),
        );
      // A folder connected since the last start is new to sync.
      if (emptied || (known !== undefined && !known.includes(folder))) adopt = true;
    }
    if (adopt) await this.#adopt();
    await this.#square(files);
    const unlinked = files.filter((file) => !this.#byPath.has(file.id));
    await this.#save(unlinked.map((file) => newLink(file.id)));
    await this.#saveState();
  }

  /**
   * The links of a version with one folder: their paths gain the folder's
   * id, and so do the files' reading positions, whether or not the folder
   * opens now (a disk not mounted: its links then wait, dormant). Links of a
   * folder no longer connected are forgotten, and everything is adopted
   * again. The new state is saved at once, and every step skips what it has
   * done already, so an upgrade cut short is finished at the next start, not
   * done twice. Returns the folders synced so far.
   */
  async #upgrade(path: string): Promise<string[]> {
    const folder = this.#files
      .folders()
      .find((candidate) => plainPath(candidate.path) === plainPath(path));
    if (!folder) {
      await this.#forgetLinks();
      await this.#db.saveMeta(STATE_KEY, { folders: [], adopting: true } satisfies State);
      return [];
    }
    const prefix = `${folder.id}/`;
    const links = [...this.#links.values()].filter(
      (link) => link.path !== null && !link.path.startsWith(prefix),
    );
    await this.#save(links.map((link) => ({ ...link, path: `${prefix}${link.path ?? ""}` })));
    await this.#db.renameReadingKeys("file:", `file:${prefix}`);
    await this.#db.saveMeta(STATE_KEY, {
      folders: [folder.id],
      adopting: this.#adopting,
    } satisfies State);
    this.upgradedTo = folder.id;
    return [folder.id];
  }

  /** The folder a link's file is in. */
  #folderOf(path: string): string {
    return this.#files.folderOf(path) ?? "";
  }

  /** A link into a folder that is not open: it neither pushes nor takes anything in. */
  #dormant(link: FolderLink): boolean {
    return link.path !== null && !this.#active.has(this.#folderOf(link.path));
  }

  /** Links whose files are gone: renamed (same text elsewhere) or deleted. */
  async #square(files: readonly Note[]): Promise<void> {
    const present = new Set(files.map((file) => file.id));
    const missing = [...this.#links.values()].filter(
      (link) => link.path !== null && !this.#dormant(link) && !present.has(link.path),
    );
    if (missing.length === 0) return;
    // Unlinked files by the hash of their text; one rename takes each.
    const unlinked = new Map<string, string[]>();
    for (const file of files) {
      if (this.#byPath.has(file.id)) continue;
      const hash = await this.#hashOf(file);
      unlinked.set(hash, [...(unlinked.get(hash) ?? []), file.id]);
    }
    const changed: FolderLink[] = [];
    const removed: string[] = [];
    for (const link of missing) {
      const renamed = link.syncedHash === null ? undefined : unlinked.get(link.syncedHash)?.shift();
      if (renamed !== undefined) {
        changed.push({ ...link, path: renamed });
      } else if (link.baseRevision === null) {
        removed.push(link.noteId);
      } else {
        changed.push({ ...link, path: null });
      }
    }
    await this.#save(changed, removed);
  }

  /** The folder is new to sync: every file is matched with the server again. */
  async #forgetLinks(): Promise<void> {
    this.#links.clear();
    this.#byPath.clear();
    await this.#db.clearFolderLinks();
    await this.#adopt();
  }

  /** A folder is new to sync: everything is pulled again and matched with the files. */
  async #adopt(): Promise<void> {
    await this.#db.setSyncCursor(0);
    this.#adopting = true;
  }

  /**
   * The device was wiped from the site: deletes every file sync covers in
   * the connected folders, for good, and forgets the links. Other files in
   * the folders stay, and so do disconnected folders. Every file is tried;
   * the first failure is thrown at the end. Returns how many went.
   */
  wipeFiles(): Promise<number> {
    return this.#serial(async () => {
      let deleted = 0;
      let failure: Error | null = null;
      for (const link of this.#links.values()) {
        if (link.path === null || this.#dormant(link)) continue;
        try {
          await this.#files.erase(link.path);
          deleted += 1;
        } catch (error) {
          if (!(error instanceof FolderError && error.code === "not_found")) {
            failure ??= error instanceof Error ? error : new Error(String(error));
          }
        }
      }
      // The deletions are not news to sync: nothing is left to tell.
      this.#links.clear();
      this.#byPath.clear();
      await this.#db.clearFolderLinks();
      if (failure !== null) throw failure;
      return deleted;
    });
  }

  /**
   * Moves the app library's notes into the folder (once, on the desktop):
   * each becomes a file, or links to a file with the same text, keeping its
   * id and sync state, so nothing is uploaded again. Reading positions move
   * along, and queued deletions stay queued. The notes then leave the library
   * without their deletion being queued. Returns how many moved.
   */
  moveLibrary(): Promise<number> {
    return this.#serial(async () => {
      const notes = await this.#db.list();
      const entries = await this.#db.syncEntries();
      if (notes.length === 0 && entries.length === 0) return 0;
      const entryOf = new Map(entries.map((entry) => [entry.noteId, entry]));
      for (const note of notes) {
        const entry = entryOf.get(note.id);
        const path = this.#links.get(note.id)?.path ?? (await this.#placeFromLibrary(note));
        const syncedHash = entry && !entry.dirty ? await this.#hash(note.markdown) : null;
        await this.#save([
          {
            noteId: note.id,
            path,
            baseRevision: entry?.baseRevision ?? null,
            syncedHash,
            folder: null,
            blocked: null,
          },
        ]);
        await this.#moveReadingState(note.id, path);
      }
      const deletions = entries.filter((entry) => entry.deleted && entry.baseRevision !== null);
      await this.#save(
        deletions.map((entry) => ({
          noteId: entry.noteId,
          path: null,
          baseRevision: entry.baseRevision,
          syncedHash: null,
          folder: null,
          blocked: null,
        })),
      );
      await this.#db.forgetNotes([...notes.map((note) => note.id), ...entryOf.keys()]);
      return notes.length;
    });
  }

  /** A library note's file: one never synced with the same text, or a new one. */
  async #placeFromLibrary(note: Note): Promise<string> {
    const twin = await this.#unsyncedTwin(note.markdown);
    if (twin) {
      await this.#save([], [twin.noteId]);
      return twin.path;
    }
    return (await this.#files.receive(null, note.markdown)).id;
  }

  async #moveReadingState(noteId: string, path: string): Promise<void> {
    const state = await this.#db.readingState(noteId);
    if (!state) return;
    await this.#files.saveReadingPosition(path, state.position);
    if (state.selection) await this.#files.saveEditorSelection(path, state.selection);
  }

  /**
   * Disconnects a folder from every device (ADR-032). Each synced note of it
   * leaves sync with a deletion that names the folder, so the other devices
   * disconnect theirs instead of deleting their copies; a file that never
   * reached the server is forgotten. The files stay where they are.
   */
  disconnect(folder: string): Promise<void> {
    return this.#serial(() => this.#disconnect(folder));
  }

  /** `gone`: a note the server deleted already, whose link is simply dropped. */
  async #disconnect(folder: string, gone?: string): Promise<void> {
    const name = this.#files.labelOf(folder);
    const links = [...this.#links.values()].filter(
      (link) => link.path !== null && this.#folderOf(link.path) === folder,
    );
    const leaving = links.filter((link) => link.baseRevision !== null && link.noteId !== gone);
    await this.#save(
      leaving.map((link) => ({
        ...link,
        path: null,
        syncedHash: null,
        blocked: null,
        ...(name === null ? {} : { leftFolder: name }),
      })),
      links.filter((link) => !leaving.includes(link)).map((link) => link.noteId),
    );
    this.#active = new Set([...this.#active].filter((id) => id !== folder));
    await this.#saveState();
    await this.#files.disconnect(folder);
    const first = leaving[0];
    if (first) this.#emit({ noteId: first.noteId, source: "local" });
  }

  /**
   * A note left sync with its folder, disconnected on another device: the
   * folder it is in here goes too, unless it is now in a folder of another
   * name (moved meanwhile): then it stays, as a new note of that folder.
   */
  async #leave(link: FolderLink & { readonly path: string }, name: string): Promise<void> {
    const folder = this.#folderOf(link.path);
    if (this.#files.labelOf(folder) === name) {
      await this.#disconnect(folder, link.noteId);
      return;
    }
    const kept = newLink(link.path);
    await this.#save([kept], [link.noteId]);
    this.#emit({ noteId: kept.noteId, source: "local" });
  }

  // --- Following the folder ------------------------------------------------

  /**
   * A file changed (in the app, in another program, or by sync): its link
   * follows a rename, a new file gets one, and a file that is gone queues its
   * deletion. Sync hears of it when the file now differs from the server.
   */
  async #onFileChange(change: NoteChange): Promise<void> {
    if (change.previousId !== undefined) {
      const id = this.#byPath.get(change.previousId);
      const link = id === undefined ? undefined : this.#links.get(id);
      if (link) await this.#save([{ ...link, path: change.noteId }]);
    }
    const file = await this.#files.get(change.noteId);
    const id = this.#byPath.get(change.noteId);
    const link = id === undefined ? undefined : this.#links.get(id);
    if (file && !link) {
      await this.#save([newLink(file.id)]);
    } else if (file && link) {
      if (!this.#folderDirty(link) && !(await this.#isDirty(link))) return;
    } else if (link) {
      if (link.baseRevision === null) await this.#save([], [link.noteId]);
      else await this.#save([{ ...link, path: null }]);
    } else {
      return;
    }
    this.#emit({ noteId: id ?? change.noteId, source: "local" });
  }

  // --- SyncStore -----------------------------------------------------------

  /** The note as sync pushes it: the file's text, filed in its folder's name. */
  async get(noteId: string): Promise<Note | undefined> {
    const path = this.#links.get(noteId)?.path;
    const file = path ? await this.#files.get(path) : undefined;
    if (!file || !path) return undefined;
    const folder = this.#files.labelOf(this.#folderOf(path));
    return folder === null
      ? { id: noteId, markdown: file.markdown }
      : { id: noteId, markdown: file.markdown, folder };
  }

  /** The file as the server has the note, with its revision; null while a change of it waits. */
  syncedNote(noteId: string): Promise<{ markdown: string; revision: number } | null> {
    return this.#serial(async () => {
      const link = this.#links.get(noteId);
      if (!link || link.path === null || this.#dormant(link)) return null;
      const file = await this.#files.get(link.path);
      const entry = await this.#entry(link);
      if (!file || !isSettled(entry) || (await this.#hashOf(file)) !== link.syncedHash) return null;
      return { markdown: file.markdown, revision: entry.baseRevision };
    });
  }

  /** The file of a synced note, as its id in the library; null when it is not here. */
  localId(noteId: string): string | null {
    return this.#links.get(noteId)?.path ?? null;
  }

  /** The synced note a file of the library is; null for a file not linked yet. */
  serverId(localId: string): string | null {
    return this.#byPath.get(localId) ?? null;
  }

  // Notes shared with the account are never files: they are kept in the database.

  sharedNotes(): Promise<SharedNote[]> {
    return this.#db.sharedNotes();
  }

  sharedNote(shareId: string, noteId: string): Promise<SharedNote | null> {
    return this.#db.sharedNote(shareId, noteId);
  }

  saveSharedNote(note: SharedNote): Promise<void> {
    return this.#db.saveSharedNote(note);
  }

  dropSharedNotes(keep?: (note: SharedNote) => boolean): Promise<void> {
    return this.#db.dropSharedNotes(keep);
  }

  onChange(listener: (change: StoreChange) => void): () => void {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  }

  #emit(change: StoreChange): void {
    for (const listener of this.#listeners) listener(change);
  }

  syncEntries(): Promise<SyncEntry[]> {
    return this.#serial(() =>
      Promise.all(
        [...this.#links.values()]
          .filter((link) => !this.#dormant(link))
          .map((link) => this.#entry(link)),
      ),
    );
  }

  /** While a folder is adopted, files that never reached the server wait for the pull. */
  async pendingSync(): Promise<SyncEntry[]> {
    const entries = await this.syncEntries();
    return entries.filter(
      (entry) =>
        isPending(entry) && !(this.#adopting && entry.baseRevision === null && !entry.deleted),
    );
  }

  markPushed(
    noteId: string,
    result: { revision: number; markdown: string; folder?: string } | "deleted",
  ) {
    return this.#serial(async () => {
      const link = this.#links.get(noteId);
      if (!link) return;
      if (result === "deleted") {
        await this.#save([], [noteId]);
        return;
      }
      // Edited again meanwhile: the file's text differs, so it stays dirty.
      const syncedHash = await this.#hash(result.markdown);
      const folder = result.folder ?? link.folder;
      await this.#save([{ ...link, baseRevision: result.revision, syncedHash, folder }]);
    });
  }

  blockSync(noteId: string, blocked: SyncBlock): Promise<void> {
    return this.#serial(async () => {
      const link = this.#links.get(noteId);
      if (link) await this.#save([{ ...link, blocked }]);
    });
  }

  applyRemote(remote: RemoteNote): Promise<RemoteApplyResult> {
    return this.#serial(async () => {
      const link = this.#links.get(remote.id);
      if (!link) {
        if (remote.deleted) return "unchanged";
        const twin = await this.#unsyncedTwin(remote.markdown);
        if (twin) await this.#save([], [twin.noteId]);
        const path = twin
          ? await this.#place(twin.path, remote.folder)
          : (await this.#files.receive(null, remote.markdown, await this.#target(remote.folder)))
              .id;
        await this.#linkSynced(remote, path);
        return "applied";
      }
      // A note of a folder that cannot be opened waits as it is, for the folder.
      if (this.#dormant(link)) return "unchanged";
      // Its folder was disconnected elsewhere: so it is here, files kept.
      if (remote.deleted && remote.folder !== undefined && link.path !== null) {
        await this.#leave({ ...link, path: link.path }, remote.folder);
        return "applied";
      }
      const entry = await this.#entry(link);
      if (entry.baseRevision === remote.revision && !entry.dirty) return "unchanged";
      if (entry.dirty && entry.deleted && remote.deleted) {
        await this.#save([], [remote.id]);
        return "applied";
      }
      if (entry.dirty) {
        const alreadyKnown = entry.baseRevision !== null && entry.baseRevision >= remote.revision;
        if (!alreadyKnown) await this.#save([{ ...link, blocked: { reason: "conflict", remote } }]);
        return alreadyKnown ? "unchanged" : "conflict";
      }
      await this.#takeRemote(link, remote);
      return "applied";
    });
  }

  applyResolution(noteId: string, resolution: Resolution): Promise<void> {
    return this.#serial(async () => {
      const link = this.#links.get(noteId);
      if (!link || this.#dormant(link)) return;
      const { remote } = resolution;
      if (resolution.kind === "keep-local") {
        const baseRevision = remote.revision > 0 ? remote.revision : null;
        await this.#save([{ ...link, baseRevision, syncedHash: null, blocked: null }]);
        return;
      }
      await this.#takeRemote(link, remote);
    });
  }

  /** The server's version replaces the file (or trashes it). */
  async #takeRemote(link: FolderLink, remote: RemoteNote): Promise<void> {
    if (remote.deleted) {
      if (link.path !== null) await this.#files.remove(link.path).catch(() => undefined);
      await this.#save([], [link.noteId]);
      return;
    }
    const written = await this.#files.receive(link.path, remote.markdown);
    await this.#linkSynced(remote, await this.#place(written.id, remote.folder));
  }

  async #linkSynced(remote: RemoteNote, path: string): Promise<void> {
    const syncedHash = await this.#hash(remote.markdown);
    await this.#save([
      {
        noteId: remote.id,
        path,
        baseRevision: remote.revision,
        syncedHash,
        folder: remote.folder ?? null,
        blocked: null,
      },
    ]);
  }

  /**
   * The open folder a synced folder's name stands for, made if there is none
   * (ADR-031); undefined (the first folder) without a name, or when none can
   * be made: the note is not lost for it.
   */
  async #target(name: string | undefined): Promise<string | undefined> {
    if (name === undefined) return undefined;
    try {
      return (await this.#files.folderFor(name)) ?? undefined;
    } catch (error) {
      console.error(`No folder for "${name}"; the note goes into the first one`, error);
      return undefined;
    }
  }

  /** Moves a file into the folder of its synced folder's name, unless it is there; its new path. */
  async #place(path: string, name: string | undefined): Promise<string> {
    const target = await this.#target(name);
    if (target === undefined || target === this.#folderOf(path)) return path;
    const moved = await this.#files.moveTo(path, target);
    return moved.id;
  }

  /** Another account, or a new key: every file is matched with the server again. */
  resetSync(): Promise<void> {
    return this.#serial(async () => {
      const links = [...this.#links.values()];
      await this.#save(
        links
          .filter((link) => link.path !== null)
          .map((link) => ({ ...link, baseRevision: null, syncedHash: null, blocked: null })),
        links.filter((link) => link.path === null).map((link) => link.noteId),
      );
      await this.#db.setSyncCursor(0);
      this.#adopting = true;
      await this.#saveState();
    });
  }

  pulled(): Promise<boolean> {
    return this.#serial(async () => {
      if (!this.#adopting) return false;
      this.#adopting = false;
      await this.#saveState();
      return true;
    });
  }

  syncCursor(): Promise<number> {
    return this.#db.syncCursor();
  }

  setSyncCursor(cursor: number): Promise<void> {
    return this.#db.setSyncCursor(cursor);
  }

  loadMeta(key: string): Promise<unknown> {
    return this.#db.loadMeta(key);
  }

  saveMeta(key: string, value: unknown): Promise<void> {
    return this.#db.saveMeta(key, value);
  }

  // --- Links -----------------------------------------------------------------

  async #entry(link: FolderLink): Promise<SyncEntry> {
    const deleted = link.path === null;
    return {
      noteId: link.noteId,
      baseRevision: link.baseRevision,
      dirty: deleted || this.#folderDirty(link) || (await this.#isDirty(link)),
      deleted,
      ...(deleted && link.leftFolder !== undefined ? { leftFolder: link.leftFolder } : {}),
      blocked: link.blocked,
    };
  }

  async #isDirty(link: FolderLink): Promise<boolean> {
    if (link.path === null || link.syncedHash === null) return true;
    const file = await this.#files.get(link.path);
    return file !== undefined && (await this.#hashOf(file)) !== link.syncedHash;
  }

  /**
   * Whether the note's folder must reach the server: its file is in a folder
   * of another name than the server's (a new alias, a note moved), or the
   * server files it nowhere. Every note is named for its folder, the first
   * one's too, so no device shows notes in no folder (ADR-032).
   */
  #folderDirty(link: FolderLink): boolean {
    if (link.path === null || this.#dormant(link)) return false;
    const name = this.#files.labelOf(this.#folderOf(link.path));
    return name !== null && name !== link.folder;
  }

  /** A file that never reached the server with exactly this text, if any. */
  async #unsyncedTwin(markdown: string): Promise<{ noteId: string; path: string } | null> {
    const twins = await this.#twinIndex();
    const id = twins.get(markdown);
    const link = id === undefined ? undefined : this.#links.get(id);
    if (!link || link.baseRevision !== null || link.path === null) return null;
    if ((await this.#files.get(link.path))?.markdown !== markdown) return null; // Edited since.
    twins.delete(markdown);
    return { noteId: link.noteId, path: link.path };
  }

  /**
   * Text → id of the files that never reached the server, so matching a whole
   * pull takes one pass. Built once, then extended with the links saved since;
   * entries gone stale are checked on use.
   */
  #twins: Map<string, string> | null = null;
  #newTwins = new Set<string>();

  async #twinIndex(): Promise<Map<string, string>> {
    const ids = this.#twins === null ? [...this.#links.keys()] : [...this.#newTwins];
    this.#twins ??= new Map();
    this.#newTwins.clear();
    for (const id of ids) {
      const link = this.#links.get(id);
      if (!link || link.baseRevision !== null || link.path === null) continue;
      const file = await this.#files.get(link.path);
      if (file && !this.#twins.has(file.markdown)) this.#twins.set(file.markdown, id);
    }
    return this.#twins;
  }

  async #save(links: readonly FolderLink[], removed: readonly string[] = []): Promise<void> {
    if (links.length === 0 && removed.length === 0) return;
    for (const id of removed) this.#unindex(id);
    for (const link of links) {
      this.#index(link);
      if (link.baseRevision === null) this.#newTwins.add(link.noteId);
    }
    await this.#db.saveFolderLinks(links, removed);
  }

  #index(link: FolderLink): void {
    this.#unindex(link.noteId);
    this.#links.set(link.noteId, link);
    if (link.path !== null) this.#byPath.set(link.path, link.noteId);
  }

  #unindex(noteId: string): void {
    const path = this.#links.get(noteId)?.path;
    if (path != null && this.#byPath.get(path) === noteId) this.#byPath.delete(path);
    this.#links.delete(noteId);
  }

  #saveState(): Promise<void> {
    return this.#db.saveMeta(STATE_KEY, {
      folders: [...this.#active],
      adopting: this.#adopting,
    } satisfies State);
  }

  async #hashOf(file: Note): Promise<string> {
    const known = this.#hashes.get(file.id);
    if (known?.markdown === file.markdown) return known.hash;
    const hash = await this.#hash(file.markdown);
    this.#hashes.set(file.id, { markdown: file.markdown, hash });
    return hash;
  }

  async #hash(markdown: string): Promise<string> {
    const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(markdown));
    return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
  }

  /** One thing at a time: file changes and sync never interleave their link updates. */
  #serial<T>(task: () => Promise<T>): Promise<T> {
    const run = this.#queue.then(task, task);
    this.#queue = run.catch(() => undefined);
    return run;
  }
}

function newLink(path: string): FolderLink {
  return {
    noteId: crypto.randomUUID(),
    path,
    baseRevision: null,
    syncedHash: null,
    folder: null,
    blocked: null,
  };
}

/** A stored link; anything malformed is dropped (its file is linked anew). */
function parseLink(value: unknown): FolderLink[] {
  if (typeof value !== "object" || value === null) return [];
  const { noteId, path, baseRevision, syncedHash, folder, leftFolder, blocked } = value as Record<
    string,
    unknown
  >;
  if (typeof noteId !== "string" || noteId === "") return [];
  if (path !== null && typeof path !== "string") return [];
  if (
    baseRevision !== null &&
    !(typeof baseRevision === "number" && Number.isInteger(baseRevision))
  )
    return [];
  if (syncedHash !== null && typeof syncedHash !== "string") return [];
  try {
    return [
      {
        noteId,
        path,
        baseRevision,
        syncedHash,
        // Links from before folders synced have none: the server names none either.
        folder: typeof folder === "string" ? folder : null,
        ...(path === null && typeof leftFolder === "string" && leftFolder !== ""
          ? { leftFolder }
          : {}),
        blocked: parseSyncBlock(blocked),
      },
    ];
  } catch {
    return [];
  }
}

function parseState(value: unknown): State | OneFolderState | null {
  if (typeof value !== "object" || value === null) return null;
  const { folder, folders, adopting } = value as Record<string, unknown>;
  if (Array.isArray(folders) && folders.every((id) => typeof id === "string")) {
    return { folders, adopting: adopting === true };
  }
  return typeof folder === "string" ? { folder, adopting: adopting === true } : null;
}

/**
 * A Windows path without the verbatim prefix (`\\?\C:\…` reads `C:\…`): the
 * desktop app once reported its folder that way, and it is the same folder.
 */
export function plainPath(path: string): string {
  if (path.startsWith("\\\\?\\UNC\\")) return `\\\\${path.slice(8)}`;
  if (path.startsWith("\\\\?\\")) return path.slice(4);
  return path;
}
