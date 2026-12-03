import type { TagCount } from "../../infrastructure/storage/tag-index";

/**
 * A root of the sidebar's tree: a library folder, the same on every device
 * that syncs (ADR-031). On the desktop a connected folder; elsewhere a
 * folder name the notes carry.
 */
export type RootFolder = {
  /** What notes are matched with (`FolderRoots.folderOf`); `NO_FOLDER` for the notes in none. */
  readonly id: string;
  /** Its name: the folder's alias or its own; null for the notes in no folder. */
  readonly name: string | null;
  /** False while the folder cannot be opened: it has nothing under it. */
  readonly available: boolean;
};

/** The root of the notes that carry no folder (web and mobile). */
export const NO_FOLDER = "";

/** The tree's roots, kept current; two or more make the tree one root per folder. */
export type FolderRoots = {
  readonly subscribe: (listener: () => void) => () => void;
  /** The roots in the order shown (a new array whenever they change). */
  readonly getSnapshot: () => readonly RootFolder[];
  /** The root a note is under, by the note's id; null for none (`NO_FOLDER`'s notes too). */
  folderOf(noteId: string): string | null;
  /** One root's tags. */
  tags(folder: string): Promise<TagCount[]>;
  /**
   * Web and mobile: disconnects a synced folder from every device (ADR-032).
   * Its notes leave this device and sync; computers keep their files.
   * Returns how many notes went. (The desktop disconnects a connected folder
   * through its library controls.)
   */
  readonly disconnect?: (folder: string) => Promise<number>;
  /**
   * Web and mobile: the only folder the notes are filed in, null for none or
   * several. A new note with no folder chosen goes there, so it is in the same
   * folder on every device (ADR-032).
   */
  readonly soleFolder?: () => string | null;
};

/** Folder names in the order people read them, case and accents aside; then exactly. */
export function byName(a: string, b: string): number {
  return (
    a.localeCompare(b, undefined, { sensitivity: "base", numeric: true }) ||
    (a < b ? -1 : a > b ? 1 : 0)
  );
}
