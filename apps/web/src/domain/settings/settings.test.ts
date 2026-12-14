import { DEFAULT_IGNORE } from "../note/ignore";
import { DEFAULT_SETTINGS, MAX_IGNORE_LENGTH, parseSettings } from "./settings";

describe("parseSettings", () => {
  it("accepts valid settings", () => {
    const settings = {
      theme: "dark",
      defaultEditor: "markdown",
      fontScale: 1.3,
      readingPosition: "ask",
      tagNames: "as-written",
      treeHeadings: "hidden",
      editingArea: "plain",
      language: "ru",
      fileNames: "title",
      newNoteFolder: "ask",
      updateCheck: "off",
      ignore: "drafts/\n",
      secrets: {
        tags: ["secret"],
        hidden: true,
        pin: { salt: "ab", hash: "cd" },
        updated: "2026-12-14T10:00:00.000Z",
      },
    };
    expect(parseSettings(settings)).toEqual(settings);
  });

  it("names tags with a capital letter and highlights the editing area by default", () => {
    expect(DEFAULT_SETTINGS).toMatchObject({ tagNames: "capitalized", editingArea: "highlighted" });
  });

  it("leaves the notes' headings out of the tree by default", () => {
    expect(DEFAULT_SETTINGS.treeHeadings).toBe("hidden");
    expect(parseSettings({ treeHeadings: "maybe" }).treeHeadings).toBe("hidden");
  });

  it("keeps file names when titles change by default", () => {
    expect(DEFAULT_SETTINGS.fileNames).toBe("kept");
    expect(parseSettings({ fileNames: "slug" }).fileNames).toBe("kept");
  });

  it("makes new conspects in the open conspect's folder by default", () => {
    expect(DEFAULT_SETTINGS.newNoteFolder).toBe("open-note");
    expect(parseSettings({ newNoteFolder: "ask" }).newNoteFolder).toBe("ask");
    expect(parseSettings({ newNoteFolder: "last" }).newNoteFolder).toBe("open-note");
  });

  it("has no secrets by default", () => {
    expect(DEFAULT_SETTINGS.secrets).toEqual({ tags: [], hidden: false, pin: null, updated: null });
    expect(parseSettings({ secrets: "all" }).secrets).toEqual(DEFAULT_SETTINGS.secrets);
  });

  it("checks for new versions daily by default", () => {
    expect(DEFAULT_SETTINGS.updateCheck).toBe("daily");
    expect(parseSettings({ updateCheck: "weekly" }).updateCheck).toBe("daily");
  });

  it("skips the default folders on import until the rules are changed, even to none", () => {
    expect(DEFAULT_SETTINGS.ignore).toBe(DEFAULT_IGNORE);
    expect(parseSettings({ ignore: "" }).ignore).toBe("");
    expect(parseSettings({ ignore: 7 }).ignore).toBe(DEFAULT_IGNORE);
    expect(parseSettings({ ignore: "x".repeat(MAX_IGNORE_LENGTH + 1) }).ignore).toBe(
      DEFAULT_IGNORE,
    );
  });

  it("follows the system's language by default, and ignores languages it does not speak", () => {
    expect(DEFAULT_SETTINGS.language).toBe("system");
    expect(parseSettings({ language: "de" }).language).toBe("system");
  });

  it("uses defaults for missing data", () => {
    expect(parseSettings(undefined)).toEqual(DEFAULT_SETTINGS);
    expect(parseSettings("garbage")).toEqual(DEFAULT_SETTINGS);
  });

  it("replaces only the invalid fields", () => {
    expect(parseSettings({ theme: "purple", defaultEditor: "markdown", fontScale: 7 })).toEqual({
      ...DEFAULT_SETTINGS,
      defaultEditor: "markdown",
    });
  });
});
