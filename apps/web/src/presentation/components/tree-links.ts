import { createContext } from "react";
import type { Tag } from "../../domain/tag/tags";

/** Where the rows of a tag tree lead. */
export type TreeLinks = {
  readonly note: (id: string) => string;
  /** The tag's filtered note list; null when a tag's name only folds its folder. */
  readonly tag: ((tag: Tag) => string) | null;
};

/** The library's own notes and tags. */
export const LIBRARY_LINKS: TreeLinks = {
  note: (id) => `/conspects/${encodeURIComponent(id)}`,
  tag: (tag) => `/?q=${encodeURIComponent(`#${tag.name}`)}`,
};

/** Notes shared with the account: they are not in the library its lists and search show. */
export const SHARED_LINKS: TreeLinks = { note: (id) => `/shared/${id}`, tag: null };

export const TreeLinksContext = createContext(LIBRARY_LINKS);
