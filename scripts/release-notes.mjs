// A release's notes: its section of the changelog, without the heading, in
// every language the app speaks: CHANGELOG.md (English) and a translation of
// it per language (CHANGELOG.ru.md), written by hand, with the same headings.
// `node scripts/release-notes.mjs v0.2.0 > release-notes.md` writes the GitHub
// and GitLab release's text: the English notes, then each translation folded
// under a marker the desktop app reads (apps/web: infrastructure/updates).
// A pre-release (`v0.2.0-rc.1`) takes its release's section if there is one,
// else the Unreleased sections. Fails when CHANGELOG.md has nothing, so no
// release goes out bare. A translation that lags behind only brings a
// reminder; for a release it has no section for, the app shows English.
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

/** The changelog of each language, English (the original) first. */
export const CHANGELOGS = [
  { language: "en", file: "CHANGELOG.md", name: "English" },
  { language: "ru", file: "CHANGELOG.ru.md", name: "Русский" },
];

// The `## ` sections of a changelog: each heading and the text under it.
function sections(changelog) {
  const result = [];
  for (const line of changelog.split("\n")) {
    if (line.startsWith("## ")) result.push({ heading: line.slice(3).trim(), lines: [] });
    else result.at(-1)?.lines.push(line);
  }
  return result.map(({ heading, lines }) => ({ heading, body: lines.join("\n").trim() }));
}

/** The `## ` headings of a changelog, the version or "Unreleased" of each. */
export function headings(changelog) {
  return sections(changelog).map(({ heading }) => heading.split(" ")[0]);
}

export function releaseNotes(changelog, tag) {
  const version = tag.replace(/^v/, "");
  const release = version.replace(/-.*$/, "");
  const all = sections(changelog);
  const own = all.find(({ heading }) => heading.split(" ")[0] === release);
  if (own?.body) return own.body;
  if (version === release) return undefined;
  // A pre-release before its version's heading is written: what is unreleased.
  // The named Unreleased sections ("Unreleased — updates package 2") keep their names.
  const unreleased = all.filter(({ heading, body }) => heading.startsWith("Unreleased") && body);
  if (unreleased.length === 0) return undefined;
  return unreleased
    .map(({ heading, body }, index) => {
      const name = heading.replace(/^Unreleased\s*(?:—\s*)?/, "");
      return index > 0 && name ? `### ${name}\n\n${body}` : body;
    })
    .join("\n\n");
}

/**
 * The notes of `tag` in each language that has them, read from the
 * changelogs in `root` (a file URL ending in `/`): `{ en: "…", ru: "…" }`.
 */
export function notesByLanguage(root, tag) {
  const notes = {};
  for (const { language, file } of CHANGELOGS) {
    const text = releaseNotes(readFileSync(new URL(file, root), "utf8"), tag);
    if (text !== undefined) notes[language] = text;
  }
  return notes;
}

/**
 * The release's text: the English notes, then every translation in a folded
 * block after a `<!-- konspecter-notes: ru -->` marker, the line the app
 * splits the text at.
 */
export function releaseBody(notes) {
  return CHANGELOGS.filter(({ language }) => notes[language] !== undefined)
    .map(({ language, name }) =>
      language === "en"
        ? notes.en
        : [
            `<!-- konspecter-notes: ${language} -->`,
            "",
            "<details>",
            `<summary>${name}</summary>`,
            "",
            notes[language],
            "",
            "</details>",
          ].join("\n"),
    )
    .join("\n\n");
}

// The entries of a release's notes: its top-level `- ` items.
const entryCount = (notes) => (notes?.match(/^- /gm) ?? []).length;

/**
 * A reminder for each translation with fewer entries than the English notes:
 * it is translated by hand, and the release does not wait for it.
 */
export function translationReminders(notes) {
  const total = entryCount(notes.en);
  return CHANGELOGS.slice(1)
    .filter(({ language }) => entryCount(notes[language]) < total)
    .map(
      ({ file, language }) =>
        `${file} has ${String(entryCount(notes[language]))} of the ${String(total)} entries ` +
        "translated: a developer translates the rest by hand; the release does not wait.",
    );
}

function main() {
  const tag = process.argv[2];
  if (tag === undefined) {
    console.error("Usage: node scripts/release-notes.mjs <tag>");
    process.exit(1);
  }
  const notes = notesByLanguage(new URL("../", import.meta.url), tag);
  if (notes.en === undefined) {
    console.error(
      `CHANGELOG.md has no section for ${tag}: add "## ${tag.replace(/^v/, "")} — date"`,
    );
    process.exit(1);
  }
  for (const reminder of translationReminders(notes)) console.error(`Reminder: ${reminder}`);
  console.log(releaseBody(notes));
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main();
