import { splitReleaseBody } from "../updates/release-notes";

/**
 * The desktop app has no service worker, so it asks GitHub for the latest
 * release instead. Drafts and pre-releases are never the latest.
 */
export const LATEST_RELEASE_URL =
  "https://api.github.com/repos/konspecter/konspecter/releases/latest";

/**
 * A published release: its version (no "v"), its page on GitHub, its files
 * (name → download address) and what is new in it, by language.
 */
export type Release = {
  readonly version: string;
  readonly url: string;
  readonly files: ReadonlyMap<string, string>;
  readonly notes: Readonly<Partial<Record<string, string>>>;
};

type Fetch = (input: string, init?: RequestInit) => Promise<Response>;

const VERSION = /^(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?$/;

const GITHUB = "https://github.com/";

/** Reads GitHub's answer for a release; throws on anything else. */
export function parseRelease(value: unknown): Release {
  const {
    tag_name: tag,
    html_url: url,
    assets,
    body,
  } = (typeof value === "object" && value !== null ? value : {}) as Record<string, unknown>;
  if (typeof tag !== "string" || typeof url !== "string") {
    throw new Error("GitHub returned an invalid release");
  }
  const version = tag.replace(/^v/, "");
  if (!VERSION.test(version)) throw new Error(`The release tag ${tag} is not a version`);
  if (!url.startsWith(GITHUB)) {
    throw new Error(`The release page ${url} is not on GitHub`);
  }
  const files = new Map<string, string>();
  for (const asset of Array.isArray(assets) ? (assets as unknown[]) : []) {
    const { name, browser_download_url: download } = (
      typeof asset === "object" && asset !== null ? asset : {}
    ) as Record<string, unknown>;
    // A file that is not GitHub's own download is left out: the page stays.
    if (typeof name === "string" && typeof download === "string" && download.startsWith(GITHUB)) {
      files.set(name, download);
    }
  }
  return { version, url, files, notes: typeof body === "string" ? splitReleaseBody(body) : {} };
}

/**
 * The installer for this computer, under the name without a version that every
 * release carries (release.yml, publish), by Rust's names for the system and
 * the processor. Null when there is none.
 */
export function installerName(os: string, arch: string): string | null {
  if (os === "macos" && arch === "aarch64") return "Konspecter-macos-arm64.dmg";
  if (os === "macos" && arch === "x86_64") return "Konspecter-macos-x64.dmg";
  if (os === "windows" && arch === "x86_64") return "Konspecter-windows-x64-setup.exe";
  if (os === "linux" && arch === "x86_64") return "Konspecter-linux-x64.AppImage";
  return null;
}

/**
 * Where to download `release` on this computer: its installer, or the
 * release's page when the release has none for it.
 */
export function downloadUrl(release: Release, os: string, arch: string): string {
  const name = installerName(os, arch);
  return (name && release.files.get(name)) ?? release.url;
}

/**
 * Whether `candidate` comes after `current` by semantic versioning: a release
 * is newer than its own pre-release (0.9.0 > 0.9.0-rc.1). Pre-releases of one
 * version compare as text.
 */
export function isNewer(candidate: string, current: string): boolean {
  const a = VERSION.exec(candidate);
  const b = VERSION.exec(current);
  if (!a || !b) return false;
  for (let part = 1; part <= 3; part++) {
    const difference = Number(a[part]) - Number(b[part]);
    if (difference !== 0) return difference > 0;
  }
  const [preA, preB] = [a[4], b[4]];
  if (preA === undefined) return preB !== undefined;
  return preB !== undefined && preA > preB;
}

/** The latest published release. */
export async function latestRelease(
  fetchFn: Fetch = (input, init) => fetch(input, init),
): Promise<Release> {
  const response = await fetchFn(LATEST_RELEASE_URL, {
    headers: { Accept: "application/vnd.github+json" },
  });
  if (!response.ok) {
    throw new Error(`GitHub answered ${String(response.status)} for the latest release`);
  }
  return parseRelease(await response.json());
}

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Checks for a release newer than `current` `after` start, then `every` so
 * often, and calls `onNewer` once for each newer version. A failed check
 * (offline, rate limit) waits for the next one; while `enabled` says no,
 * nothing is asked.
 *
 * Returns a check to run at once, whatever `enabled` says: the newer release,
 * or null when `current` is the latest. It rejects when the check fails.
 */
export function watchReleases({
  current,
  onNewer,
  enabled = () => true,
  check = latestRelease,
  after = 10_000,
  every = DAY_MS,
}: {
  current: string;
  onNewer: (release: Release) => void;
  enabled?: () => boolean;
  check?: () => Promise<Release>;
  after?: number;
  every?: number;
}): () => Promise<Release | null> {
  let announced = current;
  const checkNow = async () => {
    const release = await check();
    if (!isNewer(release.version, current)) return null;
    if (isNewer(release.version, announced)) {
      announced = release.version;
      onNewer(release);
    }
    return release;
  };
  const run = async () => {
    if (!enabled()) return;
    try {
      await checkNow();
    } catch {
      // Offline or refused: the next check tries again.
    }
  };
  setTimeout(() => {
    void run();
    setInterval(() => void run(), every);
  }, after);
  return checkNow;
}
