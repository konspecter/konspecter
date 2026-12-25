import AxeBuilder from "@axe-core/playwright";
import { createKey, keyToJson } from "@konspecter/crypto";
import { expect, test, type APIRequestContext, type Browser, type Page } from "@playwright/test";

/**
 * Sharing between two accounts (ADR-036), in real browsers against a real
 * server: a tag is shared, accepted, edited and unshared. Needs what
 * sync.spec.ts needs, and KONSPECTER_E2E_FRIEND_TOKEN: a token of the account
 * friend@example.com on the same server.
 */
const serverUrl = process.env.KONSPECTER_E2E_URL ?? "";
const token = process.env.KONSPECTER_E2E_TOKEN ?? "";
const friendToken = process.env.KONSPECTER_E2E_FRIEND_TOKEN ?? "";
const passphrase = process.env.KONSPECTER_E2E_PASSPHRASE ?? "konspecter e2e passphrase";
const FRIEND = "friend@example.com";
const PHONE = { viewport: { width: 360, height: 740 }, isMobile: true, hasTouch: true };

test.skip(
  serverUrl === "" || token === "" || friendToken === "",
  "KONSPECTER_E2E_URL, KONSPECTER_E2E_TOKEN and KONSPECTER_E2E_FRIEND_TOKEN are not set",
);

const bearer = (of: string) => ({ Authorization: `Bearer ${of}` });

async function ensureKey(request: APIRequestContext, of: string): Promise<void> {
  if ((await request.get(`${serverUrl}/api/keys`, { headers: bearer(of) })).ok()) return;
  const { record } = await createKey(passphrase);
  const data = keyToJson(record);
  await request.put(`${serverUrl}/api/keys`, { headers: bearer(of), data });
  // Another test may have set it up meanwhile.
  expect((await request.get(`${serverUrl}/api/keys`, { headers: bearer(of) })).ok()).toBe(true);
}

async function device(browser: Browser, of: string, options = {}): Promise<Page> {
  const page = await (await browser.newContext(options)).newPage();
  await page.goto("/settings");
  await page.getByLabel("Server URL").fill(serverUrl);
  await page.getByText("Advanced: connect with an access token").click();
  await page.getByLabel("Access token").fill(of);
  await page.getByRole("button", { name: "Connect" }).click();
  await page.getByLabel("Encryption passphrase").fill(passphrase);
  await page.getByRole("button", { name: "Unlock" }).click();
  await expect(page.getByText(/Up to date/)).toBeVisible();
  return page;
}

async function violations(page: Page, name: string): Promise<string[]> {
  // A dialog fading in has less contrast than it ends with.
  await page.waitForFunction(() =>
    document.getAnimations().every((animation) => animation.playState !== "running"),
  );
  // Screenshots to look at, when a folder for them is named.
  const shots = process.env.KONSPECTER_E2E_SCREENSHOTS;
  if (shots) await page.screenshot({ path: `${shots}/${name}.png` });
  const results = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
    .analyze();
  return results.violations.map((v) => `${v.id}: ${v.nodes[0]?.target.join(" ") ?? ""}`);
}

async function overflows(page: Page): Promise<boolean> {
  return page.evaluate(
    () => document.documentElement.scrollWidth > document.documentElement.clientWidth,
  );
}

const sidebar = (page: Page) => page.getByRole("complementary", { name: "Sidebar" });
const sharePane = (page: Page) => sidebar(page).getByRole("navigation", { name: "Share" });
const label = (tag: string) => tag.charAt(0).toUpperCase() + tag.slice(1);

/** Ends what an earlier run, cut short, left shared: its invitation would be asked about first. */
async function unshareAll(request: APIRequestContext): Promise<void> {
  const response = await request.get(`${serverUrl}/api/shares`, { headers: bearer(token) });
  const { mine } = (await response.json()) as { mine: { id: string }[] };
  for (const { id } of mine) {
    await request.delete(`${serverUrl}/api/shares/${id}`, { headers: bearer(token) });
  }
}

/** The texts the server can read of what an account shares under `tag`. */
async function readable(request: APIRequestContext, tag: string): Promise<number> {
  const response = await request.get(`${serverUrl}/api/shares`, { headers: bearer(token) });
  const { mine } = (await response.json()) as { mine: { tag: string; notes: unknown[] }[] };
  return mine.find((share) => share.tag === tag)?.notes.length ?? 0;
}

test("a tag shared with another account is read there until it is unshared", async ({
  browser,
  request,
}) => {
  test.slow();
  const stamp = String(Date.now());
  const tag = `shared${stamp}`;
  const title = `Lecture ${stamp}`;
  await Promise.all([ensureKey(request, token), ensureKey(request, friendToken)]);
  await unshareAll(request);
  const [owner, friend] = await Promise.all([
    device(browser, token),
    device(browser, friendToken, PHONE),
  ]);

  await sidebar(owner).getByRole("link", { name: "New conspect" }).click();
  const editor = owner.getByRole("textbox", { name: "Conspect text" });
  await editor.click();
  await owner.keyboard.type(`# ${title}`);
  await owner.keyboard.press("Enter");
  await owner.keyboard.type(`about graphs #${tag} `);
  await expect(owner).toHaveURL(/\/conspects\/(?!new$)[^/]+$/, { timeout: 10_000 });

  // Share the tag from its row, after the word about encryption.
  await sidebar(owner)
    .getByRole("link", { name: label(tag) })
    .first()
    .click({ button: "right" });
  await owner.getByRole("menuitem", { name: "Share…" }).click();
  const dialog = owner.getByRole("dialog", { name: `Share #${tag}` });
  await dialog.getByRole("textbox").fill(FRIEND);
  expect(await violations(owner, "share dialog"), "share dialog").toEqual([]);
  await dialog.getByRole("button", { name: "Share…" }).click();
  const confirm = owner.getByRole("alertdialog", { name: "Share without encryption?" });
  await expect(confirm).toContainText(`1 conspect with #${tag}`);
  expect(await violations(owner, "encryption confirmation"), "encryption confirmation").toEqual([]);
  await confirm.getByRole("button", { name: "Share without encryption" }).click();
  await expect(sharePane(owner).getByRole("button", { name: "Me", exact: true })).toBeVisible();
  expect(await violations(owner, "owner's sidebar"), "owner's sidebar").toEqual([]);
  await expect.poll(() => readable(request, tag), { timeout: 15_000 }).toBe(1);

  // The friend is asked, on a phone, and reads it.
  const asked = friend.getByRole("alertdialog", { name: "An invitation" });
  await expect(asked).toContainText(`e2e@example.com shares #${tag} with you`, { timeout: 15_000 });
  expect(await violations(friend, "invitation"), "invitation").toEqual([]);
  expect(await overflows(friend), "invitation").toBe(false);
  await asked.getByRole("button", { name: "Later" }).click();
  await friend.getByRole("button", { name: /^Invitations: \d+ new$/ }).click();
  const inbox = friend.getByRole("dialog", { name: "Invitations" });
  await expect(inbox).toContainText(`#${tag}`);
  expect(await violations(friend, "inbox"), "inbox").toEqual([]);
  await inbox
    .getByRole("listitem")
    .filter({ hasText: `#${tag}` })
    .getByRole("button", { name: "Accept" })
    .click();
  await expect(inbox.getByRole("listitem").filter({ hasText: `#${tag}` })).toHaveCount(0);
  await inbox.getByRole("button", { name: "Close" }).click();
  await friend.getByRole("button", { name: "Show sidebar" }).click();
  await sharePane(friend)
    .getByRole("button", { name: label(tag), exact: true })
    .click();
  await expect(sharePane(friend).getByRole("link", { name: title })).toBeVisible();
  expect(await violations(friend, "friend's sidebar"), "friend's sidebar").toEqual([]);
  await sharePane(friend).getByRole("link", { name: title }).click();
  const article = friend.getByRole("article", { name: title });
  await expect(article).toContainText("about graphs");
  await expect(sidebar(friend)).toBeHidden();
  await expect(article).toContainText("Shared by e2e@example.com.");
  expect(await violations(friend, "shared conspect"), "shared conspect").toEqual([]);
  expect(await overflows(friend), "shared conspect").toBe(false);

  // An edit arrives on the open page; unsharing takes it away, from the server too.
  await editor.click();
  await owner.keyboard.press("ControlOrMeta+End");
  await owner.keyboard.type("and trees");
  await expect(article).toContainText("and trees", { timeout: 20_000 });
  await sharePane(owner)
    .getByRole("link", { name: label(tag) })
    .click({ button: "right" });
  await owner.getByRole("menuitem", { name: "Unshare" }).click();
  await owner.getByRole("alertdialog").getByRole("button", { name: "Unshare" }).click();
  await expect(friend.getByRole("heading", { name: "No longer shared" })).toBeVisible({
    timeout: 15_000,
  });
  expect(await readable(request, tag)).toBe(0);
});
