import { DEFAULT_IGNORE } from "../note/ignore";
import type { ReadingPositionMode } from "../reading/reading";
import { NO_SECRETS, parseSecrets, type Secrets } from "../secret/secrets";

export type Theme = "system" | "light" | "dark";
export type EditorMode = "text" | "markdown";
/** How tags are named in the sidebar tree. */
export type TagNames = "capitalized" | "as-written";
/** Whether notes in the sidebar tree list their headings (h1–h3) under them. */
export type TreeHeadings = "shown" | "hidden";
/** Whether the editing area has its own surface (a slightly darker panel). */
export type EditingArea = "highlighted" | "plain";
/**
 * File Mode: whether a file is renamed when its note's title changes ("title":
 * "test.md" titled "Hello мир!" becomes "hello-mir.md") or keeps its name.
 * New files are named after their titles either way.
 */
export type FileNames = "kept" | "title";
/**
 * Desktop, with several folders: where a new note goes, the open note's
 * folder (the first folder with none open) or the one chosen each time.
 */
export type NewNoteFolder = "open-note" | "ask";
/** Desktop: whether the app asks GitHub once a day for a newer release. */
export type UpdateCheck = "daily" | "off";
/** The interface language: the system's (the default) or a chosen one. */
export type Language = "system" | "en" | "ru";

export type Settings = {
  readonly theme: Theme;
  readonly defaultEditor: EditorMode;
  /** Multiplier for reading and editing text. */
  readonly fontScale: number;
  readonly readingPosition: ReadingPositionMode;
  readonly tagNames: TagNames;
  readonly treeHeadings: TreeHeadings;
  readonly editingArea: EditingArea;
  readonly language: Language;
  readonly fileNames: FileNames;
  readonly newNoteFolder: NewNoteFolder;
  readonly updateCheck: UpdateCheck;
  /**
   * The app library's `.konspecterignore`: what a folder import skips, written
   * like `.gitignore`. A Markdown folder (File Mode) keeps its own file instead.
   */
  readonly ignore: string;
  /** Tags whose notes show their text only after the PIN (ADR-034). */
  readonly secrets: Secrets;
};

export const FONT_SCALES = [0.9, 1, 1.15, 1.3] as const;

export const DEFAULT_SETTINGS: Settings = {
  theme: "system",
  defaultEditor: "text",
  fontScale: 1,
  readingPosition: "restore",
  tagNames: "capitalized",
  // Finding every note's headings slows the start a little: an opt-in.
  treeHeadings: "hidden",
  editingArea: "highlighted",
  language: "system",
  fileNames: "kept",
  newNoteFolder: "open-note",
  updateCheck: "daily",
  ignore: DEFAULT_IGNORE,
  secrets: NO_SECRETS,
};

/** Longer rules are not kept (the same limit as a folder's file). */
export const MAX_IGNORE_LENGTH = 64 * 1024;

function oneOf<T extends string | number>(value: unknown, options: readonly T[], fallback: T): T {
  return options.includes(value as T) ? (value as T) : fallback;
}

/**
 * Validates stored settings field by field: an unknown or invalid value falls
 * back to its default without discarding the other settings.
 */
export function parseSettings(value: unknown): Settings {
  const record =
    typeof value === "object" && value !== null ? (value as Record<string, unknown>) : {};
  return {
    theme: oneOf(record.theme, ["system", "light", "dark"], DEFAULT_SETTINGS.theme),
    defaultEditor: oneOf(
      record.defaultEditor,
      ["text", "markdown"],
      DEFAULT_SETTINGS.defaultEditor,
    ),
    fontScale: oneOf(record.fontScale, FONT_SCALES, DEFAULT_SETTINGS.fontScale),
    readingPosition: oneOf(
      record.readingPosition,
      ["restore", "ask", "off"],
      DEFAULT_SETTINGS.readingPosition,
    ),
    tagNames: oneOf(record.tagNames, ["capitalized", "as-written"], DEFAULT_SETTINGS.tagNames),
    treeHeadings: oneOf(record.treeHeadings, ["shown", "hidden"], DEFAULT_SETTINGS.treeHeadings),
    editingArea: oneOf(record.editingArea, ["highlighted", "plain"], DEFAULT_SETTINGS.editingArea),
    language: oneOf(record.language, ["system", "en", "ru"], DEFAULT_SETTINGS.language),
    fileNames: oneOf(record.fileNames, ["kept", "title"], DEFAULT_SETTINGS.fileNames),
    newNoteFolder: oneOf(
      record.newNoteFolder,
      ["open-note", "ask"],
      DEFAULT_SETTINGS.newNoteFolder,
    ),
    updateCheck: oneOf(record.updateCheck, ["daily", "off"], DEFAULT_SETTINGS.updateCheck),
    ignore:
      typeof record.ignore === "string" && record.ignore.length <= MAX_IGNORE_LENGTH
        ? record.ignore
        : DEFAULT_SETTINGS.ignore,
    secrets: parseSecrets(record.secrets),
  };
}
