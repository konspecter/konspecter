import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createRoutesStub, RouterContextProvider } from "react-router";
import { accountContext } from "../account.server";
import App from "../root";
import Activate, {
  action as activateAction,
  displayCode,
  loader as activateLoader,
} from "./activate";
import Settings, { action as settingsAction, loader as settingsLoader } from "./settings";

/** The API's replies, by method and path; each call is recorded. */
function stubApi(replies: Record<string, () => Response>) {
  const calls: { call: string; body: unknown }[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn((url: string, init: RequestInit) => {
      const parsed = new URL(url);
      const call = `${init.method ?? "GET"} ${parsed.pathname}${parsed.search}`;
      const body = typeof init.body === "string" ? (JSON.parse(init.body) as unknown) : null;
      calls.push({ call, body });
      const reply = replies[call];
      return reply ? Promise.resolve(reply()) : Promise.reject(new Error(`unexpected ${call}`));
    }),
  );
  return calls;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

function args(request: Request, signedIn = true) {
  const context = new RouterContextProvider();
  context.set(accountContext, {
    user: signedIn ? { id: "u1", email: "ann@example.com", name: "" } : null,
    enabled: true,
  });
  return { request, params: {}, context } as never;
}

function post(path: string, fields: Record<string, string>) {
  return new Request(`http://site.test${path}`, {
    method: "POST",
    headers: { Origin: "http://site.test", Cookie: "ksp_session=kss_1" },
    body: new URLSearchParams(fields),
  });
}

const device = {
  id: "d1",
  name: "Firefox on Linux",
  platform: "linux",
  client_version: "0.2.0",
  created_at: "2026-10-01T10:00:00Z",
  last_used_at: "2026-10-05T11:00:00Z",
  last_sync_at: "2026-10-05T11:55:00Z",
};

describe("settings", () => {
  it("sends a signed-out visitor to sign in and back", async () => {
    stubApi({});
    await expect(
      settingsLoader(args(new Request("http://site.test/settings"), false)),
    ).rejects.toSatisfy(
      (response: Response) => response.headers.get("Location") === "/login?next=%2Fsettings",
    );
  });

  it("loads the account and its devices", async () => {
    stubApi({
      "GET /api/account": () =>
        Response.json({ email: "ann@example.com", name: "Ann", recent_sign_in: true }),
      "GET /api/devices": () => Response.json({ devices: [device] }),
    });
    const loaded = await settingsLoader(args(new Request("http://site.test/settings")));
    expect(loaded.account).toEqual({
      id: "u1",
      email: "ann@example.com",
      name: "Ann",
      recentSignIn: true,
    });
    expect(loaded.devices.map((d) => d.name)).toEqual(["Firefox on Linux"]);
    expect(loaded.devicesFailed).toBe(false);
  });

  it("renames, disconnects and deletes through the API", async () => {
    const cleared = "ksp_session=; Path=/; Max-Age=0";
    const calls = stubApi({
      "PATCH /api/account": () => Response.json({ name: "Ann Lee" }),
      "DELETE /api/devices/d1": () => new Response(null, { status: 204 }),
      "DELETE /api/account": () =>
        new Response(null, { status: 204, headers: { "Set-Cookie": cleared } }),
    });
    expect(
      await settingsAction(args(post("/settings", { intent: "rename", name: "Ann Lee" }))),
    ).toEqual({
      intent: "rename",
      error: null,
    });
    expect(
      await settingsAction(
        args(post("/settings", { intent: "disconnect", id: "d1", name: "Firefox on Linux" })),
      ),
    ).toEqual({ intent: "disconnect", error: null, disconnected: "Firefox on Linux" });
    const response = (await settingsAction(
      args(post("/settings", { intent: "delete", email: " ann@example.com " })),
    )) as Response;
    expect(response.headers.get("Location")).toBe("/");
    expect(response.headers.getSetCookie()).toEqual([cleared]);
    expect(calls.map((c) => c.body)).toEqual([
      { name: "Ann Lee" },
      null,
      { email: "ann@example.com" },
    ]);
  });

  it("disconnects and wipes a device through the API", async () => {
    const calls = stubApi({
      "DELETE /api/devices/d1?wipe=true": () => new Response(null, { status: 204 }),
      "DELETE /api/devices/d2?wipe=true": () =>
        Response.json(
          { error: { code: "not_found", message: "device not found" } },
          { status: 404 },
        ),
    });
    expect(
      await settingsAction(
        args(post("/settings", { intent: "wipe", id: "d1", name: "Firefox on Linux" })),
      ),
    ).toEqual({ intent: "wipe", error: null, wiped: "Firefox on Linux" });
    // Gone already, it may have been disconnected without the wipe: not "done".
    const gone = (await settingsAction(
      args(post("/settings", { intent: "wipe", id: "d2", name: "Old phone" })),
    )) as { data: { intent: string; error: unknown } };
    expect(gone.data.intent).toBe("wipe");
    expect(gone.data.error).not.toBeNull();
    expect(calls.map((c) => c.call)).toEqual([
      "DELETE /api/devices/d1?wipe=true",
      "DELETE /api/devices/d2?wipe=true",
    ]);
  });

  it("removes a device waiting to be wiped from the list through the API", async () => {
    const calls = stubApi({
      "DELETE /api/devices/d2/wipe": () => new Response(null, { status: 204 }),
      "DELETE /api/devices/d3/wipe": () =>
        Response.json({ error: { code: "not_found", message: "gone" } }, { status: 404 }),
    });
    expect(
      await settingsAction(
        args(post("/settings", { intent: "forget", id: "d2", name: "Old phone" })),
      ),
    ).toEqual({ intent: "forget", error: null, forgotten: "Old phone" });
    // It said it is wiped meanwhile: as good as done.
    expect(
      await settingsAction(args(post("/settings", { intent: "forget", id: "d3", name: "Tablet" }))),
    ).toEqual({ intent: "forget", error: null, forgotten: "Tablet" });
    expect(calls.map((c) => c.call)).toEqual([
      "DELETE /api/devices/d2/wipe",
      "DELETE /api/devices/d3/wipe",
    ]);
  });

  it("loads whether a device synced secrets, and resets their PIN through the API", async () => {
    stubApi({
      "GET /api/account": () => Response.json({ email: "ann@example.com", name: "" }),
      "GET /api/devices": () => Response.json({ devices: [] }),
      "GET /api/secrets": () =>
        Response.json({ content: "ksp1.k.x", revision: 2, pin_reset_at: null, updated_at: null }),
    });
    const loaded = await settingsLoader(args(new Request("http://site.test/settings")));
    expect(loaded.secrets).toEqual({ synced: true, pinResetAt: null });

    const calls = stubApi({
      "POST /api/secrets/reset-pin": () =>
        Response.json({ revision: 3, pin_reset_at: "2026-10-05T12:00:00Z" }),
    });
    expect(await settingsAction(args(post("/settings", { intent: "reset-pin" })))).toEqual({
      intent: "reset-pin",
      error: null,
    });
    expect(calls.map((c) => c.call)).toEqual(["POST /api/secrets/reset-pin"]);
  });

  it("returns the API's refusal to delete to the form", async () => {
    stubApi({
      "DELETE /api/account": () =>
        Response.json(
          { error: { code: "reauthentication_required", message: "" } },
          { status: 403 },
        ),
    });
    const result = (await settingsAction(
      args(post("/settings", { intent: "delete", email: "ann@example.com" })),
    )) as { data: unknown; init: { status: number } };
    expect(result.data).toEqual({ intent: "delete", error: { code: "reauthentication_required" } });
    expect(result.init.status).toBe(403);
  });

  it("asks the API for a code to connect an app", async () => {
    const calls = stubApi({
      "POST /api/devices/connect-codes": () =>
        Response.json({ code: "ksc_x", url: "https://site.test/connect#ksc_x", expires_in: 300 }),
    });
    const result = await settingsAction(args(post("/settings", { intent: "connect" })));
    expect(result).toEqual({
      intent: "connect",
      error: null,
      connect: { url: "https://site.test/connect#ksc_x", expiresIn: 300 },
    });
    expect(calls).toEqual([{ call: "POST /api/devices/connect-codes", body: null }]);
  });

  it("passes on the key the browser sealed for the app", async () => {
    const calls = stubApi({
      "POST /api/devices/connect-codes": () =>
        Response.json({ code: "ksc_x", url: "https://site.test/connect#ksc_x", expires_in: 300 }),
    });
    await settingsAction(
      args(post("/settings", { intent: "connect", key_id: "k1", sealed_key: "sealed" })),
    );
    expect(calls).toEqual([
      { call: "POST /api/devices/connect-codes", body: { key_id: "k1", sealed_key: "sealed" } },
    ]);
  });

  function renderSettings(
    account: { name: string; recentSignIn: boolean },
    devices: unknown[],
    billing: unknown = null,
    syncing: boolean | null = true,
    // What a reload after the action answers, if not the same.
    reloaded?: { devicesFailed?: boolean; syncing?: boolean | null; secrets?: unknown },
    secrets: unknown = { synced: true, pinResetAt: null },
  ) {
    let reloads = 0;
    const Stub = createRoutesStub([
      {
        id: "root",
        path: "/",
        Component: App as never,
        loader: () => ({ locale: "en", theme: "system", email: "ann@example.com", accounts: true }),
        children: [
          {
            path: "settings",
            Component: Settings as never,
            loader: () => ({
              account: { id: "u1", email: "ann@example.com", ...account },
              devices,
              devicesFailed: false,
              syncing,
              secrets,
              ...(reloads++ > 0 ? reloaded : {}),
              billing,
              gateways: [],
              now: Date.parse("2026-10-05T12:00:00Z"),
            }),
            action: async ({ request }: { request: Request }) => {
              const intent = (await request.formData()).get("intent");
              return intent === "reset-pin"
                ? { intent, error: null }
                : intent === "wipe"
                  ? { intent, error: null, wiped: "Firefox on Linux" }
                  : intent === "forget"
                    ? { intent, error: null, forgotten: "Old phone" }
                    : { intent: "disconnect", error: null, disconnected: "Firefox on Linux" };
            },
          },
        ],
      },
    ]);
    render(<Stub initialEntries={["/settings"]} />);
  }

  it("lists the devices with their last activity, and disconnects one", async () => {
    renderSettings({ name: "Ann", recentSignIn: true }, [
      {
        id: "d1",
        name: "Firefox on Linux",
        platform: "linux",
        clientVersion: "0.2.0",
        createdAt: "2026-10-01T10:00:00Z",
        lastUsedAt: "2026-10-05T11:00:00Z",
        lastSyncAt: "2026-10-05T11:55:00Z",
        wipeRequestedAt: null,
      },
    ]);
    const list = await screen.findByRole("list", { name: "Connected devices" });
    const row = within(list).getByRole("listitem");
    expect(row).toHaveTextContent("Firefox on Linux");
    expect(row).toHaveTextContent("Linux, version 0.2.0");
    expect(row).toHaveTextContent("Last synced 5 minutes ago");
    expect(screen.getByText(/Hello, Ann/)).toBeInTheDocument();

    await userEvent
      .setup()
      .click(screen.getByRole("button", { name: "Disconnect Firefox on Linux" }));
    expect(await screen.findByRole("status")).toHaveTextContent(
      "Firefox on Linux is disconnected.",
    );
    expect(screen.getByRole("textbox", { name: "Type ann@example.com to confirm" })).toBeRequired();
  });

  it("lists the sections to jump to, with the trial's end and the device count", async () => {
    renderSettings({ name: "Ann", recentSignIn: true }, [], {
      paid: true,
      access: { state: "trialing", until: "2026-10-15T00:00:00Z" },
      trial: "14d",
      grace: "",
      paidUntil: null,
      subscription: null,
      checkout: null,
      payments: [],
      autoRenewChoice: true,
    });
    const nav = await screen.findByRole("navigation", { name: "Settings sections" });
    const links = within(nav).getAllByRole("link");
    expect(links.map((link) => link.getAttribute("href"))).toEqual([
      "#subscription",
      "#encryption",
      "#connect",
      "#devices",
      "#secrets",
      "#name",
      "#delete",
    ]);
    expect(links[0]).toHaveTextContent("SubscriptionTrial until Oct 15");
    expect(links[3]).toHaveTextContent("Connected devices0");
    for (const link of links) {
      expect(document.querySelector(link.getAttribute("href") ?? "")).not.toBeNull();
    }
  });

  const linux = {
    id: "d1",
    name: "Firefox on Linux",
    platform: "linux",
    clientVersion: "0.2.0",
    createdAt: "2026-10-01T10:00:00Z",
    lastUsedAt: "2026-10-05T11:00:00Z",
    lastSyncAt: "2026-10-05T11:55:00Z",
    wipeRequestedAt: null,
  };

  it("resets the secrets PIN, then says a device sets a new one", async () => {
    renderSettings({ name: "Ann", recentSignIn: true }, [], null, true, {
      secrets: { synced: true, pinResetAt: "2026-10-05T12:00:00Z" },
    });
    const section = await screen.findByRole("region", { name: "Secrets" });

    await userEvent
      .setup()
      .click(within(section).getByRole("button", { name: "Reset the secrets PIN" }));

    expect(await within(section).findByRole("status")).toHaveTextContent("The PIN is reset.");
    expect(section).toHaveTextContent("The PIN was reset on October 5, 2026.");
    expect(within(section).queryByRole("button")).not.toBeInTheDocument();
  });

  it("offers no PIN reset while no device synced one", async () => {
    renderSettings({ name: "Ann", recentSignIn: true }, [], null, true, undefined, {
      synced: false,
      pinResetAt: null,
    });
    const section = await screen.findByRole("region", { name: "Secrets" });
    expect(section).toHaveTextContent("No device has synced a PIN yet.");
    expect(within(section).queryByRole("button")).not.toBeInTheDocument();
  });

  it("asks in a dialog before disconnecting and wiping a device", async () => {
    renderSettings({ name: "Ann", recentSignIn: true }, [linux]);
    const user = userEvent.setup();

    await user.click(
      await screen.findByRole("link", { name: "Disconnect and wipe Firefox on Linux" }),
    );
    const dialog = await screen.findByRole("dialog", {
      name: "Disconnect and wipe Firefox on Linux?",
    });
    expect(dialog).toHaveTextContent("Changes it has not synced are lost.");
    await user.click(within(dialog).getByRole("link", { name: "Cancel" }));
    // Cancel is a link: the dialog closes once the navigation has settled.
    await waitFor(() => {
      expect(screen.queryByRole("dialog")).toBeNull();
    });

    await user.click(screen.getByRole("link", { name: "Disconnect and wipe Firefox on Linux" }));
    await user.click(
      within(await screen.findByRole("dialog")).getByRole("button", {
        name: "Disconnect and wipe",
      }),
    );
    expect(await screen.findByRole("status")).toHaveTextContent(
      "Firefox on Linux is disconnected. It erases its conspects the next time it goes online.",
    );
  });

  it("lists a device waiting to wipe itself, not counted, which can only be removed", async () => {
    renderSettings({ name: "Ann", recentSignIn: true }, [
      linux,
      { ...linux, id: "d2", name: "Old phone", wipeRequestedAt: "2026-10-05T09:00:00Z" },
    ]);
    const list = await screen.findByRole("list", { name: "Connected devices" });
    const [, waiting] = within(list).getAllByRole("listitem");
    if (!waiting) throw new Error("the waiting device is not listed");
    expect(waiting).toHaveTextContent(
      "Disconnected 3 hours ago. It erases its conspects the next time it goes online.",
    );
    expect(within(waiting).queryByRole("link")).toBeNull();
    const nav = screen.getByRole("navigation", { name: "Settings sections" });
    expect(within(nav).getByRole("link", { name: /Connected devices/ })).toHaveTextContent(
      "Connected devices1",
    );
    await userEvent
      .setup()
      .click(within(waiting).getByRole("button", { name: "Remove Old phone from the list" }));
    expect(await screen.findByRole("status")).toHaveTextContent(
      "Old phone is removed from the list. If it goes online again, it is not wiped",
    );
  });

  it("connects no new app while the account does not sync, but disconnects", async () => {
    renderSettings({ name: "Ann", recentSignIn: true }, [linux], null, false);
    expect(await screen.findByText(/no new app can be connected/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Show QR code" })).toBeDisabled();
    const list = screen.getByRole("list", { name: "Connected devices" });
    expect(within(list).getByRole("listitem")).toHaveTextContent("Firefox on Linux");
    expect(screen.getByRole("button", { name: "Disconnect Firefox on Linux" })).toBeEnabled();
  });

  it("asks for no device while the account does not sync", async () => {
    renderSettings({ name: "Ann", recentSignIn: true }, [], null, false);
    expect(await screen.findByText(/no new app can be connected/)).toBeInTheDocument();
    expect(screen.queryByText(/No devices yet/)).toBeNull();
  });

  it("keeps what it showed when a reload cannot say", async () => {
    renderSettings({ name: "Ann", recentSignIn: true }, [linux], null, true, {
      devicesFailed: true,
      syncing: null,
    });
    await userEvent
      .setup()
      .click(await screen.findByRole("button", { name: "Disconnect Firefox on Linux" }));
    expect(await screen.findByRole("status")).toHaveTextContent("is disconnected");
    // The reload failed: no error, no change of state.
    expect(screen.queryByText(/could not be loaded/)).toBeNull();
    expect(screen.queryByText(/Sync is not active/)).toBeNull();
    expect(screen.getByRole("button", { name: "Show QR code" })).toBeEnabled();
  });

  it("gives the account's ID, for people who share conspects with it", async () => {
    const user = userEvent.setup();
    renderSettings({ name: "Ann", recentSignIn: true }, []);
    expect(await screen.findByText("u1")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Copy" }));
    expect(await screen.findByRole("button", { name: "Copied" })).toBeInTheDocument();
    expect(await navigator.clipboard.readText()).toBe("u1");
  });

  it("asks to sign in again before deleting after an old sign-in", async () => {
    renderSettings({ name: "", recentSignIn: false }, []);
    expect(await screen.findByText(/No devices yet/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Delete account" })).toBeNull();
    const again = screen.getByRole("button", { name: "Sign in again" });
    expect(again.closest("form")).toHaveAttribute("action", "/logout");
  });
});

describe("activate", () => {
  it("writes codes as the app shows them", () => {
    expect(displayCode("bcdf ghjk")).toBe("BCDF-GHJK");
    expect(displayCode("BCDF-GHJK")).toBe("BCDF-GHJK");
    expect(displayCode("abc")).toBe("ABC");
  });

  it("sends a signed-out visitor to sign in with the code kept", async () => {
    stubApi({});
    await expect(
      activateLoader(args(new Request("http://site.test/activate?code=BCDF-GHJK"), false)),
    ).rejects.toSatisfy(
      (response: Response) =>
        response.headers.get("Location") === "/login?next=%2Factivate%3Fcode%3DBCDF-GHJK",
    );
  });

  it("finds the waiting app, or says the code is wrong", async () => {
    stubApi({
      "GET /api/devices/pending?user_code=BCDF-GHJK": () =>
        Response.json({ device: { name: "Firefox on Linux", platform: "linux" } }),
      "GET /api/devices/pending?user_code=XXXX-XXXX": () =>
        Response.json({ error: { code: "invalid_user_code", message: "" } }, { status: 404 }),
      "GET /api/subscription?locale=en": () =>
        Response.json({ paid: false, access: { state: "free", until: null } }),
    });
    const found = await activateLoader(
      args(new Request("http://site.test/activate?code=bcdfghjk")),
    );
    expect(found).toMatchObject({
      code: "BCDF-GHJK",
      device: { name: "Firefox on Linux" },
      syncing: true,
    });
    const wrong = await activateLoader(
      args(new Request("http://site.test/activate?code=XXXX-XXXX")),
    );
    expect(wrong).toMatchObject({ device: null, error: { code: "invalid_user_code" } });
    expect(await activateLoader(args(new Request("http://site.test/activate")))).toMatchObject({
      code: "",
      device: null,
    });
  });

  it("knows when the account does not sync", async () => {
    stubApi({
      "GET /api/devices/pending?user_code=BCDF-GHJK": () =>
        Response.json({ device: { name: "Firefox on Linux", platform: "linux" } }),
      "GET /api/subscription?locale=en": () =>
        Response.json({ paid: true, access: { state: "expired", until: null } }),
    });
    expect(
      await activateLoader(args(new Request("http://site.test/activate?code=BCDF-GHJK"))),
    ).toMatchObject({ device: { name: "Firefox on Linux" }, syncing: false });
  });

  it("approves or denies the app", async () => {
    const calls = stubApi({
      "POST /api/devices/approve": () =>
        Response.json({ device: { name: "Phone", platform: "android" } }),
      "POST /api/devices/deny": () =>
        Response.json({ device: { name: "Phone", platform: "android" } }),
    });
    expect(
      await activateAction(args(post("/activate", { intent: "approve", code: "BCDF-GHJK" }))),
    ).toMatchObject({ decision: "approved", device: { name: "Phone" } });
    expect(
      await activateAction(args(post("/activate", { intent: "deny", code: "BCDF-GHJK" }))),
    ).toMatchObject({ decision: "denied" });
    expect(calls.map((c) => c.body)).toEqual([
      { user_code: "BCDF-GHJK" },
      { user_code: "BCDF-GHJK" },
    ]);
  });

  function renderActivate(syncing: boolean) {
    const Stub = createRoutesStub([
      {
        id: "root",
        path: "/",
        Component: App as never,
        loader: () => ({ locale: "en", theme: "system", email: "ann@example.com", accounts: true }),
        children: [
          {
            path: "activate",
            Component: Activate as never,
            loader: () => ({
              email: "ann@example.com",
              code: "BCDF-GHJK",
              device: { name: "Firefox on Linux", platform: "linux", clientVersion: "0.2.0" },
              error: null,
              syncing,
            }),
            action: () => ({
              decision: "approved",
              device: { name: "Firefox on Linux", platform: "linux", clientVersion: "0.2.0" },
              error: null,
            }),
          },
        ],
      },
    ]);
    render(<Stub initialEntries={["/activate?code=BCDF-GHJK"]} />);
  }

  it("shows the code to compare, then the outcome", async () => {
    renderActivate(true);
    expect(await screen.findByLabelText("Code BCDF-GHJK")).toHaveTextContent("BCDF-GHJK");
    expect(screen.getByText("Linux, version 0.2.0")).toBeInTheDocument();
    await userEvent.setup().click(screen.getByRole("button", { name: "Approve" }));
    expect(await screen.findByRole("heading", { name: "Device connected" })).toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent("Firefox on Linux can now sync");
  });

  it("approves no app while the account does not sync, and says where to start it", async () => {
    renderActivate(false);
    expect(await screen.findByText(/this app cannot be connected yet/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Approve" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Deny" })).toBeEnabled();
    expect(screen.getByRole("link", { name: "Start sync in the settings" })).toHaveAttribute(
      "href",
      "/settings#subscription",
    );
  });
});
