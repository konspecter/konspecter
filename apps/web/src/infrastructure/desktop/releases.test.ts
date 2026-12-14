import {
  downloadUrl,
  installerName,
  isNewer,
  LATEST_RELEASE_URL,
  latestRelease,
  parseRelease,
  type Release,
  watchReleases,
} from "./releases";

const page = "https://github.com/konspecter/konspecter/releases/tag/v0.9.0";

const download = "https://github.com/konspecter/konspecter/releases/download/v0.9.0/";

describe("parseRelease", () => {
  it("reads the version and the page", () => {
    expect(parseRelease({ tag_name: "v0.9.0", html_url: page, draft: false })).toEqual({
      version: "0.9.0",
      url: page,
      files: new Map(),
      notes: {},
    });
  });

  it("reads the files GitHub serves, and only those", () => {
    const release = parseRelease({
      tag_name: "v0.9.0",
      html_url: page,
      assets: [
        { name: "Konspecter-macos-arm64.dmg", browser_download_url: `${download}a.dmg` },
        { name: "elsewhere.dmg", browser_download_url: "https://example.com/a.dmg" },
        { name: 1, browser_download_url: `${download}b.dmg` },
        null,
      ],
    });
    expect(release.files).toEqual(new Map([["Konspecter-macos-arm64.dmg", `${download}a.dmg`]]));
  });

  it("reads what is new, in every language", () => {
    const body = [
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
    ].join("\r\n");
    expect(parseRelease({ tag_name: "v0.9.0", html_url: page, body }).notes).toEqual({
      en: "- **Pins**",
      ru: "- **Закрепление**",
    });
  });

  it("refuses anything else", () => {
    expect(() => parseRelease(null)).toThrow("invalid release");
    expect(() => parseRelease({ tag_name: "nightly", html_url: page })).toThrow("not a version");
    expect(() =>
      parseRelease({ tag_name: "v0.9.0", html_url: "https://example.com/v0.9.0" }),
    ).toThrow("not on GitHub");
  });
});

describe("isNewer", () => {
  it.each([
    ["0.9.0", "0.8.0", true],
    ["0.10.0", "0.9.0", true],
    ["1.0.0", "0.99.99", true],
    ["0.8.1", "0.8.0", true],
    ["0.8.0", "0.8.0", false],
    ["0.7.0", "0.8.0", false],
    ["0.9.0", "0.9.0-rc.1", true],
    ["0.9.0-rc.1", "0.9.0", false],
    ["0.9.0-rc.2", "0.9.0-rc.1", true],
    ["0.8.0", "0.9.0-rc.1", false],
    ["latest", "0.8.0", false],
  ])("%s after %s: %s", (candidate, current, expected) => {
    expect(isNewer(candidate, current)).toBe(expected);
  });
});

describe("downloadUrl", () => {
  it.each([
    ["macos", "aarch64", "Konspecter-macos-arm64.dmg"],
    ["macos", "x86_64", "Konspecter-macos-x64.dmg"],
    ["windows", "x86_64", "Konspecter-windows-x64-setup.exe"],
    ["linux", "x86_64", "Konspecter-linux-x64.AppImage"],
    ["linux", "aarch64", null],
    ["freebsd", "x86_64", null],
  ])("%s on %s: %s", (os, arch, name) => {
    expect(installerName(os, arch)).toBe(name);
  });

  const files = new Map(
    ["Konspecter-macos-arm64.dmg", "Konspecter-windows-x64-setup.exe"].map((name) => [
      name,
      download + name,
    ]),
  );
  const release: Release = { version: "0.9.0", url: page, files, notes: {} };

  it("gives this computer's installer", () => {
    expect(downloadUrl(release, "macos", "aarch64")).toBe(`${download}Konspecter-macos-arm64.dmg`);
    expect(downloadUrl(release, "windows", "x86_64")).toBe(
      `${download}Konspecter-windows-x64-setup.exe`,
    );
  });

  it("falls back to the release's page", () => {
    expect(downloadUrl(release, "linux", "x86_64")).toBe(page);
    expect(downloadUrl(release, "linux", "aarch64")).toBe(page);
  });
});

describe("latestRelease", () => {
  it("asks GitHub for the latest release", async () => {
    const fetchFn = vi.fn(() =>
      Promise.resolve(Response.json({ tag_name: "v0.9.0", html_url: page })),
    );
    expect(await latestRelease(fetchFn)).toEqual({
      version: "0.9.0",
      url: page,
      files: new Map(),
      notes: {},
    });
    expect(fetchFn).toHaveBeenCalledWith(LATEST_RELEASE_URL, expect.anything());
  });

  it("fails on an error answer", async () => {
    const fetchFn = () => Promise.resolve(new Response("rate limited", { status: 403 }));
    await expect(latestRelease(fetchFn)).rejects.toThrow("403");
  });
});

describe("watchReleases", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  const release = (version: string): Release => ({
    version,
    url: page,
    files: new Map(),
    notes: {},
  });

  it("checks after the start, then every so often, telling each newer version once", async () => {
    const answers = ["0.8.0", "offline", "0.9.0", "0.9.0", "0.10.0"];
    const check = vi.fn(() => {
      const answer = answers.shift() ?? "0.10.0";
      return answer === "offline"
        ? Promise.reject(new Error("offline"))
        : Promise.resolve(release(answer));
    });
    const onNewer = vi.fn();
    watchReleases({ current: "0.8.0", onNewer, check, after: 100, every: 1000 });

    await vi.advanceTimersByTimeAsync(99);
    expect(check).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(check).toHaveBeenCalledTimes(1);
    expect(onNewer).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(4000);
    expect(check).toHaveBeenCalledTimes(5);
    expect(onNewer.mock.calls).toEqual([[release("0.9.0")], [release("0.10.0")]]);
  });

  it("asks nothing while turned off, but checks at once when asked to", async () => {
    const answers = ["0.8.0", "offline", "0.9.0", "0.9.0"];
    const check = vi.fn(() => {
      const answer = answers.shift() ?? "0.9.0";
      return answer === "offline"
        ? Promise.reject(new Error("offline"))
        : Promise.resolve(release(answer));
    });
    const onNewer = vi.fn();
    const checkNow = watchReleases({
      current: "0.8.0",
      onNewer,
      enabled: () => false,
      check,
      after: 100,
      every: 1000,
    });

    await vi.advanceTimersByTimeAsync(5000);
    expect(check).not.toHaveBeenCalled();

    expect(await checkNow()).toBeNull();
    await expect(checkNow()).rejects.toThrow("offline");
    expect(await checkNow()).toEqual(release("0.9.0"));
    // Still newer, but already announced.
    expect(await checkNow()).toEqual(release("0.9.0"));
    expect(onNewer.mock.calls).toEqual([[release("0.9.0")]]);
  });
});
