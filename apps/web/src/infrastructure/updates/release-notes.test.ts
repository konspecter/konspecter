import { fetchReleaseNotes, notesIn, parseReleaseNotes, splitReleaseBody } from "./release-notes";

describe("splitReleaseBody", () => {
  it("takes each translation out of its folded block", () => {
    const body = [
      "- **Pins**",
      "",
      "### Updates package 2",
      "",
      "- **Owl**",
      "",
      "<!-- konspecter-notes: ru -->",
      "",
      "<details>",
      "<summary>Русский</summary>",
      "",
      "- **Закрепление**",
      "",
      "</details>",
    ].join("\n");
    expect(splitReleaseBody(body)).toEqual({
      en: "- **Pins**\n\n### Updates package 2\n\n- **Owl**",
      ru: "- **Закрепление**",
    });
  });

  it("reads a release without markers as English", () => {
    expect(splitReleaseBody("- **Pins**\n")).toEqual({ en: "- **Pins**" });
    expect(splitReleaseBody("")).toEqual({});
  });
});

describe("parseReleaseNotes", () => {
  it("keeps the languages that have text", () => {
    expect(parseReleaseNotes({ version: "0.9.0", notes: { en: "- a", ru: " ", de: 1 } })).toEqual({
      version: "0.9.0",
      notes: { en: "- a" },
    });
  });

  it("refuses anything else", () => {
    expect(() => parseReleaseNotes(null)).toThrow("not valid");
    expect(() => parseReleaseNotes({ version: "0.9.0" })).toThrow("not valid");
    expect(() => parseReleaseNotes({ notes: {} })).toThrow("not valid");
  });
});

describe("fetchReleaseNotes", () => {
  it("asks the server past every cache", async () => {
    const fetchFn = vi.fn(() =>
      Promise.resolve(Response.json({ version: "0.9.0", notes: { en: "- a" } })),
    );
    await expect(fetchReleaseNotes(fetchFn)).resolves.toEqual({
      version: "0.9.0",
      notes: { en: "- a" },
    });
    expect(fetchFn).toHaveBeenCalledWith("/release-notes.json", { cache: "no-store" });
  });

  it("fails when the server has none", async () => {
    const fetchFn = () => Promise.resolve(new Response("", { status: 404 }));
    await expect(fetchReleaseNotes(fetchFn)).rejects.toThrow("404");
  });
});

describe("notesIn", () => {
  it("falls back to English", () => {
    const notes = { version: "0.9.0", notes: { en: "- a", ru: "- б" } };
    expect(notesIn(notes, "ru")).toBe("- б");
    expect(notesIn(notes, "de")).toBe("- a");
    expect(notesIn({ version: "0.9.0", notes: {} }, "ru")).toBeUndefined();
  });
});
