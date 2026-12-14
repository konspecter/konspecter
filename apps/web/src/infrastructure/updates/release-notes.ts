/**
 * What is new in a version: its section of CHANGELOG.md and of each
 * translation (CHANGELOG.ru.md), as Markdown, by language code. The release
 * script writes them (scripts/release-notes.mjs): into a GitHub release's text
 * for the desktop app, and into the web build's `release-notes.json`.
 */
export type ReleaseNotes = {
  readonly version: string;
  /** Markdown by language code ("en", "ru"); a language may be missing. */
  readonly notes: Readonly<Partial<Record<string, string>>>;
};

/** The marker before each translation in a release's text. */
const MARKER = /^<!-- konspecter-notes: ([a-z]{2,3}) -->$/m;

/**
 * Splits a release's text into its languages: English up to the first
 * marker, then each translation, out of the folded block it sits in. A text
 * without markers (an older release) is English.
 */
export function splitReleaseBody(body: string): Partial<Record<string, string>> {
  const [english = "", ...rest] = body.replaceAll("\r\n", "\n").split(MARKER);
  const notes: Partial<Record<string, string>> = {};
  if (english.trim()) notes.en = english.trim();
  for (let i = 0; i + 1 < rest.length; i += 2) {
    const text = (rest[i + 1] ?? "")
      .trim()
      .replace(/^<details>\s*(?:<summary>[^<]*<\/summary>)?/, "")
      .replace(/<\/details>$/, "")
      .trim();
    if (text) notes[rest[i] ?? ""] = text;
  }
  return notes;
}

/** Reads `release-notes.json`; throws on anything else. */
export function parseReleaseNotes(value: unknown): ReleaseNotes {
  const { version, notes } = (typeof value === "object" && value !== null ? value : {}) as Record<
    string,
    unknown
  >;
  if (typeof version !== "string" || typeof notes !== "object" || notes === null) {
    throw new Error("release-notes.json is not valid");
  }
  const texts: Partial<Record<string, string>> = {};
  for (const [language, text] of Object.entries(notes)) {
    if (typeof text === "string" && text.trim()) texts[language] = text;
  }
  return { version, notes: texts };
}

type Fetch = (input: string, init?: RequestInit) => Promise<Response>;

/**
 * The notes of the web app's version on the server: the one waiting to take
 * over. Asked past every cache; the service worker does not precache them.
 */
export async function fetchReleaseNotes(
  fetchFn: Fetch = (input, init) => fetch(input, init),
): Promise<ReleaseNotes> {
  const response = await fetchFn("/release-notes.json", { cache: "no-store" });
  if (!response.ok) throw new Error(`The server answered ${String(response.status)}`);
  return parseReleaseNotes(await response.json());
}

/** The notes in `language`, else in English; undefined when there are none. */
export function notesIn(notes: ReleaseNotes, language: string): string | undefined {
  return notes.notes[language] ?? notes.notes.en;
}
