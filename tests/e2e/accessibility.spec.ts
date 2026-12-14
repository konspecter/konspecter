import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

/**
 * WCAG 2.1 AA checks (axe-core) on every screen, in both themes. The start's splash screen,
 * gone a moment after the app renders, is left out: its version is light gray on purpose.
 */
async function audit(page: Page) {
  await expect(page.locator("#splash")).toHaveCount(0);
  const results = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
    .analyze();
  return results.violations.map(
    (v) => `${v.id} (${String(v.nodes.length)}): ${v.nodes[0]?.target.join(" ") ?? ""}`,
  );
}

async function seed(page: Page) {
  await page.goto("/conspects/new");
  await page.getByRole("textbox", { name: "Conspect text" }).click();
  await page.keyboard.type("# Accessible note");
  await page.keyboard.press("Enter");
  await page.keyboard.type("Some text with #tag and a list:");
  await expect(page).toHaveURL(/\/conspects\/(?!new$)[^/]+$/, { timeout: 10_000 });
  await expect(
    page.getByRole("img", { name: "Everything is stored on this device" }),
  ).toBeVisible();
}

for (const scheme of ["light", "dark"] as const) {
  test(`every screen passes WCAG AA checks (${scheme})`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: scheme });
    await page.goto("/");
    expect(await audit(page), "empty list").toEqual([]);
    await seed(page);
    const note = page.url();
    expect(await audit(page), "note").toEqual([]);

    for (const path of ["/", "/?q=note", "/?q=%23tag", "/settings", "/conspects/new", "/nowhere"]) {
      await page.goto(path);
      await page.waitForLoadState("networkidle");
      expect(await audit(page), path).toEqual([]);
    }
    await page.goto(note);
    const editor = page.getByRole("textbox", { name: "Conspect text" });
    await editor.click();
    await expect(page.getByRole("toolbar", { name: "Formatting" })).toBeVisible();
    expect(await audit(page), "text editor with its toolbar").toEqual([]);
    await page.getByRole("banner").getByRole("button", { name: "Markdown" }).click();
    expect(await audit(page), "markdown editor").toEqual([]);
    await page.getByRole("banner").getByRole("button", { name: "Dark theme" }).click();
    expect(await audit(page), "after toggling the theme").toEqual([]);
  });
}

test("no screen overflows sideways on a phone", async ({ browser }) => {
  const context = await browser.newContext({
    viewport: { width: 360, height: 740 },
    isMobile: true,
    hasTouch: true,
  });
  const page = await context.newPage();
  await seed(page);
  const note = page.url();
  const overflow = () =>
    page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);

  for (const path of ["/", "/?q=note", "/settings", "/conspects/new", note]) {
    await page.goto(path);
    await page.waitForLoadState("networkidle");
    expect(await overflow(), path).toBeLessThanOrEqual(0);
  }
  // The sidebar starts closed on a phone and covers the screen when opened from the island.
  const sidebar = page.getByRole("complementary", { name: "Sidebar" });
  const island = page.getByRole("navigation", { name: "Main actions" });
  await expect(sidebar).toBeHidden();
  await island.getByRole("button", { name: "Show sidebar" }).click();
  await expect(sidebar).toBeVisible();
  expect((await sidebar.boundingBox())?.width).toBeCloseTo(360, 0);
  await expect(island).toBeVisible();
  expect(await overflow(), "open sidebar").toBeLessThanOrEqual(0);
  // The note's details wait behind their button.
  const details = sidebar.getByRole("button", { name: "Details" });
  await expect(sidebar.getByText("Created")).toBeHidden();
  await details.click();
  await expect(sidebar.getByText("Created")).toBeVisible();
  expect(await audit(page), "open sidebar with details").toEqual([]);
  // The search opens above the island, which keeps its buttons; it ends in a close button.
  await island.getByRole("button", { name: "Hide sidebar" }).click();
  await island.getByRole("button", { name: "Search in this conspect" }).click();
  const search = page.getByRole("search");
  await expect(search.getByRole("searchbox")).toBeFocused();
  // It stretches open from a circle in the middle; measured once it has.
  await expect(page.locator(".island-search[data-stretching]")).toHaveCount(0);
  await expect(island.getByRole("link", { name: "New conspect" })).toBeVisible();
  const searchBox = await search.boundingBox();
  const islandBox = await island.boundingBox();
  expect(searchBox && islandBox && searchBox.y + searchBox.height).toBeLessThan(islandBox?.y ?? 0);
  // The editor's tools are a bar of their own, in one row with the search across the screen:
  // the search from the left gutter, the tools' bar (its button) at the right one.
  const formatting = page.getByRole("button", { name: "Formatting" });
  const bar = page.locator(".island-editor");
  const row = await page.locator(".island-search").boundingBox();
  const barBox = await bar.boundingBox();
  if (!row || !barBox) throw new Error("no search panel or tools' bar");
  expect(row.x).toBeCloseTo(16, 0);
  expect(barBox.x + barBox.width).toBeCloseTo(360 - 16, 0);
  expect(row.x + row.width).toBeLessThan(barBox.x);
  // The bar stands taller than the search (Edit under the tool), their bottoms in line.
  expect(barBox.y + barBox.height).toBeCloseTo(row.y + row.height, 0);
  expect(barBox.y + barBox.height).toBeLessThan(islandBox?.y ?? 0);
  expect(await overflow(), "island search").toBeLessThanOrEqual(0);
  expect(await audit(page), "island search").toEqual([]);
  await search.getByRole("button", { name: "Close search" }).click();
  // It shrinks back, then goes.
  await expect(page.locator(".island-search")).toHaveCount(0);
  await expect(page.getByRole("searchbox")).toBeHidden();
  // Without the search, the tools' bar is over Settings.
  const toolsBox = await formatting.boundingBox();
  const settingsBox = await island.getByRole("link", { name: "Settings" }).boundingBox();
  if (!toolsBox || !settingsBox) throw new Error("no tools or settings button");
  expect(toolsBox.x + toolsBox.width / 2).toBeCloseTo(settingsBox.x + settingsBox.width / 2, 0);
  expect(toolsBox.y + toolsBox.height).toBeLessThan(settingsBox.y);
  // The island and the editor's tools stay while the text is edited.
  await page.getByRole("textbox", { name: "Conspect text" }).click();
  await expect(island).toBeVisible();
  const toolbar = page.getByRole("toolbar", { name: "Formatting" });
  await expect(toolbar).toBeHidden();
  await formatting.click();
  await expect(toolbar).toBeVisible();
  expect(await overflow(), "island tools").toBeLessThanOrEqual(0);
  expect(await audit(page), "island tools").toEqual([]);
  await toolbar.getByRole("button", { name: "Bold" }).click();
  await expect(toolbar).toBeHidden();
  await context.close();
});

test("a long server address and account stay inside the sync settings on a phone", async ({
  page,
}) => {
  // Addresses without a hyphen or a dot to break at for a long way.
  const server = "https://syncserverwithanaddressfartoolongforaphone1234567890.example.com";
  await page.route(`${server}/**`, (route) =>
    new URL(route.request().url()).pathname === "/api/me"
      ? route.fulfill({
          json: { id: "u1", email: "anaccountnamefartoolongforaphonescreen@example.com" },
        })
      : route.fulfill({ status: 500 }),
  );
  await page.setViewportSize({ width: 360, height: 740 });
  await page.goto("/settings");
  await page.getByRole("textbox", { name: "Server URL" }).fill(server);
  await page.getByText("Advanced: connect with an access token").click();
  await page.getByRole("textbox", { name: "Access token" }).fill("ksp_test");
  await page.getByRole("button", { name: "Connect", exact: true }).click();
  await expect(page.getByText(/^Connected to/)).toBeVisible();
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth),
  ).toBeLessThanOrEqual(0);
});

test("the layout fills the window at any size", async ({ page }) => {
  for (const [width, height] of [
    [1400, 900],
    [900, 600],
    [700, 500],
  ] as const) {
    await page.setViewportSize({ width, height });
    await page.goto("/");
    const main = await page.locator(".main").boundingBox();
    expect(main?.height, `${String(width)}×${String(height)}`).toBeGreaterThanOrEqual(height);
    // Up to the scrollbar's room, which is kept even when nothing scrolls (stable layout).
    const clientWidth = await page.evaluate(() => document.body.clientWidth);
    expect((main?.x ?? 0) + (main?.width ?? 0)).toBeCloseTo(clientWidth, 0);
    const sidebar = page.getByRole("complementary", { name: "Sidebar" });
    if (await sidebar.isVisible()) {
      expect((await sidebar.boundingBox())?.height).toBeCloseTo(height, 0);
    }
  }
});

test("the top bars move the desktop window from edge to edge", async ({ page }) => {
  await page.setViewportSize({ width: 1300, height: 800 });
  await page.goto("/conspects/new");
  // The bars are probed point by point, which does not wait: let them render first.
  await expect(page.getByRole("button", { name: "Hide sidebar" })).toBeVisible();
  await expect(page.locator("#splash")).toHaveCount(0);
  /** The points along the top bars that are neither a drag region nor a control. */
  const dead = () =>
    page.evaluate(() => {
      // The room a permanent scrollbar takes (a mouse on macOS), which the main column mirrors.
      document.documentElement.style.setProperty("--scrollbar-gutter", "15px");
      const points: string[] = [];
      for (let x = 0; x < window.innerWidth; x += 1) {
        const element = document.elementFromPoint(x, 20);
        if (!element || element.hasAttribute("data-tauri-drag-region")) continue;
        if (element.closest("button, a, input, svg, .search-box, .antenna")) continue;
        points.push(`${String(x)}: ${element.tagName}.${element.className}`);
      }
      return points;
    });
  expect(await dead(), "sidebar open").toEqual([]);
  await page.getByRole("button", { name: "Hide sidebar" }).click();
  expect(await dead(), "sidebar closed").toEqual([]);
});

test("the sidebar's panes stay inside it, whatever the titles", async ({ page }) => {
  await page.goto("/conspects/new");
  await page.getByRole("textbox", { name: "Conspect text" }).click();
  await page.keyboard.type("# A conspect title far too long to fit in the sidebar's width at all");
  await page.keyboard.press("Enter");
  await page.keyboard.type("Text #tag");
  const sidebar = page.getByRole("complementary", { name: "Sidebar" });
  const recent = sidebar.getByRole("navigation", { name: "Recent" });
  await expect(recent.getByRole("link", { name: /far too long/ })).toBeVisible();
  const right =
    ((await sidebar.boundingBox())?.x ?? 0) + ((await sidebar.boundingBox())?.width ?? 0);
  for (const name of ["Recent", "Details"]) {
    const header = await sidebar.getByRole("button", { name, exact: true }).boundingBox();
    expect((header?.x ?? 0) + (header?.width ?? 0), name).toBeLessThanOrEqual(right);
  }
});

test("the shortcuts dialog is accessible", async ({ page }) => {
  await page.goto("/");
  // Wait for the app to render (and its shortcut listener to exist).
  await expect(page.getByRole("region", { name: "Welcome to Konspecter" })).toBeVisible();
  await page.keyboard.press("?");
  await expect(page.getByRole("dialog", { name: "Keyboard shortcuts" })).toBeVisible();
  expect(await audit(page)).toEqual([]);
});
