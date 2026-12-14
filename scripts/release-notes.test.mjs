import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import {
  CHANGELOGS,
  headings,
  releaseBody,
  releaseNotes,
  translationReminders,
} from "./release-notes.mjs";

const changelog = `# Changelog

## Unreleased

- **Panes fold**

## Unreleased — updates package 2

- **Owl icon**

## 0.2.0 — 2026-10-08

- **Settings in groups**

### Updates package 1

- **Two panels**

## 0.1.0 — 2026-09-28

- First release
`;

test("a release's notes are its section, without the heading", () => {
  assert.equal(
    releaseNotes(changelog, "v0.2.0"),
    "- **Settings in groups**\n\n### Updates package 1\n\n- **Two panels**",
  );
  assert.equal(releaseNotes(changelog, "0.1.0"), "- First release");
});

test("a version without a section has no notes", () => {
  assert.equal(releaseNotes(changelog, "v0.3.0"), undefined);
  assert.equal(releaseNotes(changelog, "v0.1"), undefined);
});

test("a pre-release takes its release's section", () => {
  assert.equal(releaseNotes(changelog, "v0.1.0-rc.1"), "- First release");
});

test("a pre-release before its section takes the Unreleased ones", () => {
  assert.equal(
    releaseNotes(changelog, "v0.3.0-rc.1"),
    "- **Panes fold**\n\n### updates package 2\n\n- **Owl icon**",
  );
  assert.equal(releaseNotes("# Changelog\n\n## Unreleased\n", "v0.3.0-rc.1"), undefined);
});

test("the release's text is the English notes, then each translation folded", () => {
  assert.equal(
    releaseBody({ en: "- **Pins**", ru: "- **Закрепление**" }),
    [
      "- **Pins**",
      "",
      "<!-- konspecter-notes: ru -->",
      "",
      "<details>",
      "<summary>Русский</summary>",
      "",
      "- **Закрепление**",
      "",
      "</details>",
    ].join("\n"),
  );
  assert.equal(releaseBody({ en: "- **Pins**" }), "- **Pins**");
});

test("a translation that lags behind brings a reminder, not a failure", () => {
  assert.deepEqual(translationReminders({ en: "- a\n- b\n  - nested", ru: "- а\n- б" }), []);
  const [reminder, ...rest] = translationReminders({ en: "- a\n- b", ru: "- а" });
  assert.match(reminder ?? "", /^CHANGELOG\.ru\.md has 1 of the 2 entries translated/);
  assert.equal(rest.length, 0);
  assert.match(translationReminders({ en: "- a" })[0] ?? "", /0 of the 1/);
});

test("a translation has only the sections of CHANGELOG.md, in its order", () => {
  // It may lag behind (a new Unreleased section not translated yet), never run ahead.
  const read = (file) => readFileSync(new URL(`../${file}`, import.meta.url), "utf8");
  const [original, ...translations] = CHANGELOGS;
  const all = headings(read(original.file));
  for (const { file } of translations) {
    let from = 0;
    for (const heading of headings(read(file))) {
      const at = all.indexOf(heading, from);
      assert.notEqual(
        at,
        -1,
        `${file}: "## ${heading}" is not in ${original.file}, or out of order`,
      );
      from = at + 1;
    }
  }
});
