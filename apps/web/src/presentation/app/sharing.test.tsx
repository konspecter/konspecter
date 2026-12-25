import { act, cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { DEFAULT_SETTINGS } from "../../domain/settings/settings";
import { createNote } from "../../domain/note/note";
import { openNoteStore, type NoteStore } from "../../infrastructure/storage/note-store";
import { FakeServer, TEST_PASSPHRASE } from "../../infrastructure/sync/fake-server";
import { FakeShares } from "../../infrastructure/sync/fake-shares";
import { SyncEngine } from "../../infrastructure/sync/sync-engine";
import { App } from "./App";

const BOB = "bob@example.com";
const now = new Date("2026-12-25T10:00:00Z");
let databaseCount = 0;

type Device = { store: NoteStore; sync: SyncEngine };

async function device(server: FakeServer, token: string): Promise<Device> {
  databaseCount += 1;
  const store = await openNoteStore(`sharing-ui-test-${String(databaseCount)}`);
  const sync = new SyncEngine(store, {
    fetch: server.fetch,
    scheduler: { set: () => null, clear: () => undefined },
    isOnline: () => true,
  });
  await sync.connect({ serverUrl: "https://sync.example.com", token });
  await sync.unlock(TEST_PASSPHRASE);
  return { store, sync };
}

async function adaAndBob() {
  const shares = new FakeShares();
  const ada = await device(new FakeServer({ shares }), "ksp_ada");
  const bob = await device(new FakeServer({ shares, email: BOB }), "ksp_bob");
  return { shares, ada, bob };
}

async function add({ store, sync }: Device, id: string, markdown: string) {
  await store.put(createNote(markdown, now, id));
  await sync.syncNow();
}

function show({ store, sync }: Device, path = "/", settings = DEFAULT_SETTINGS) {
  render(
    <MemoryRouter initialEntries={[path]}>
      <App store={store} sync={sync} initialSettings={settings} />
    </MemoryRouter>,
  );
}

const sharePane = () => screen.findByRole("navigation", { name: "Share" });
const rightClick = (target: Element) => userEvent.pointer({ keys: "[MouseRight]", target });
const choose = async (name: string) => {
  await userEvent.click(await screen.findByRole("menuitem", { name }));
};
const press = async (dialog: HTMLElement, name: string) => {
  await userEvent.click(within(dialog).getByRole("button", { name }));
};
const sync = (d: Device) => act(() => d.sync.syncNow());

beforeEach(() => {
  localStorage.clear();
});

describe("sharing", () => {
  it("shares a note from its row, after a word about encryption, and unshares it", async () => {
    const { shares, ada } = await adaAndBob();
    await add(ada, "maps", "# Maps\n\nHash maps");
    show(ada);
    const recent = await screen.findByRole("navigation", { name: "Recent" });
    expect(screen.queryByRole("navigation", { name: "Share" })).not.toBeInTheDocument();

    await rightClick(await within(recent).findByRole("link", { name: "Maps" }));
    await choose("Share…");
    const dialog = await screen.findByRole("dialog", { name: "Share Maps" });
    await userEvent.type(within(dialog).getByRole("textbox"), "bob, x@y");
    await press(dialog, "Share…");
    expect(within(dialog).getByRole("alert")).toHaveTextContent("bob, x@y");
    await userEvent.clear(within(dialog).getByRole("textbox"));
    await userEvent.type(within(dialog).getByRole("textbox"), BOB);
    await press(dialog, "Share…");

    const confirm = await screen.findByRole("alertdialog", { name: "Share without encryption?" });
    expect(confirm).toHaveTextContent("“Maps” is end-to-end encrypted now.");
    expect(shares.readable).toEqual({}); // Nothing is sent before the answer.
    await press(confirm, "Share without encryption");

    const pane = await sharePane();
    expect(within(pane).getByRole("button", { name: "Me" })).toBeInTheDocument();
    await waitFor(() => {
      expect(shares.readable.maps).toContain("Hash maps");
    });
    // Right before Recent.
    expect(pane.compareDocumentPosition(recent)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);

    await rightClick(within(pane).getByRole("link", { name: "Maps" }));
    expect(screen.getAllByRole("menuitem").map((item) => item.textContent)).toEqual([
      "Open",
      "Share…",
      "Unshare",
      "Delete",
    ]);
    await choose("Unshare");
    await press(await screen.findByRole("alertdialog"), "Unshare");
    await waitFor(() => {
      expect(screen.queryByRole("navigation", { name: "Share" })).not.toBeInTheDocument();
    });
    expect(shares.readable).toEqual({});
  });

  it("goes back to the people when sharing without encryption is refused", async () => {
    const { shares, ada } = await adaAndBob();
    await add(ada, "maps", "# Maps");
    show(ada, "/conspects/maps");
    await userEvent.click(await screen.findByRole("button", { name: "Share…" }));
    const dialog = await screen.findByRole("dialog", { name: "Share Maps" });
    await userEvent.type(within(dialog).getByRole("textbox"), `${BOB}{Enter}`);
    await press(await screen.findByRole("alertdialog"), "Cancel");
    expect(await screen.findByRole("textbox", { name: /Emails or account IDs/ })).toHaveValue(BOB);
    expect(shares.shares).toEqual([]);
  });

  it("counts a tag's conspects without the secret ones, and shows a refusal of the server", async () => {
    const { shares, ada } = await adaAndBob();
    await add(ada, "a", "# One\n\n#java");
    await add(ada, "b", "# Two\n\n#java#streams");
    await add(ada, "c", "# Three\n\n#java #diary");
    const settings = {
      ...DEFAULT_SETTINGS,
      secrets: { ...DEFAULT_SETTINGS.secrets, tags: ["diary"] },
    };
    show(ada, "/", settings);
    await rightClick(await screen.findByRole("link", { name: "Java" }));
    await choose("Share…");
    const dialog = await screen.findByRole("dialog", { name: "Share #java" });
    const unknown = "00000000-0000-4000-8000-000000000000";
    await userEvent.type(within(dialog).getByRole("textbox"), `${unknown}{Enter}`);
    const confirm = await screen.findByRole("alertdialog");
    expect(confirm).toHaveTextContent("2 conspects with #java");
    expect(confirm).toHaveTextContent("Secret conspects are left out.");
    await press(confirm, "Share without encryption");
    expect(await screen.findByRole("alert")).toHaveTextContent(
      `No account has this ID: ${unknown}`,
    );
    expect(shares.shares).toEqual([]);

    // A secret tag itself has nothing to share.
    await userEvent.keyboard("{Escape}");
    await rightClick(screen.getByRole("link", { name: "Diary" }));
    expect(screen.getAllByRole("menuitem").map((item) => item.textContent)).toEqual(["Open"]);
  });

  it("shows whom a note is shared with, in Details and the dialog, and removes a person", async () => {
    const { shares, ada, bob } = await adaAndBob();
    await add(ada, "maps", "# Maps");
    await ada.sync.share({ noteId: "maps", title: "Maps", people: [BOB, "eve@example.com"] });
    await bob.sync.syncNow();
    await bob.sync.answerShare("share-1", true);
    await ada.sync.syncNow();
    show(ada, "/conspects/maps");
    expect(await screen.findByText("2 people, readable by the server")).toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: "Share…" }));
    const people = await screen.findByRole("list", { name: "Shared with" });
    expect(
      within(people)
        .getAllByRole("listitem")
        .map((item) => item.textContent),
    ).toEqual(["bobAccepted", "eve@example.comInvited"]);
    await userEvent.click(
      within(people).getByRole("button", { name: "Stop sharing with eve@example.com" }),
    );
    await waitFor(() => {
      expect(within(people).getAllByRole("listitem")).toHaveLength(1);
    });
    await userEvent.click(within(people).getByRole("button", { name: "Stop sharing with bob" }));
    await waitFor(() => {
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    });
    expect(shares.shares).toEqual([]);
  });

  it("asks about an invitation, keeps it for later, and reads what was accepted", async () => {
    const { ada, bob } = await adaAndBob();
    await add(ada, "maps", "# Maps\n\nHash maps #java#maps");
    await ada.sync.share({ tag: "java", title: "#java", people: [BOB] });
    show(bob);
    await screen.findByRole("button", { name: "Invitations" });
    await sync(bob);

    const asked = await screen.findByRole("alertdialog", { name: "An invitation" });
    expect(asked).toHaveTextContent("ada@example.com shares #java with you");
    await press(asked, "Later");
    await waitFor(() => {
      expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
    });
    await sync(bob);
    expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: "Invitations: 1 new" }));
    const inbox = await screen.findByRole("dialog", { name: "Invitations" });
    await press(inbox, "Accept");
    expect(await within(inbox).findByText("No invitations.")).toBeInTheDocument();
    await press(inbox, "Close");

    const pane = await sharePane();
    expect(within(pane).getByRole("button", { name: "ada@example.com" })).toBeInTheDocument();
    await userEvent.click(await within(pane).findByRole("button", { name: "Java" }));
    await userEvent.click(within(pane).getByRole("button", { name: "Maps" }));
    await userEvent.click(await within(pane).findByRole("link", { name: "Maps" }));
    const page = await screen.findByRole("article", { name: "Maps" });
    expect(await within(page).findByText(/Hash maps/)).toBeInTheDocument();
    expect(within(page).getByRole("note")).toHaveTextContent("Shared by ada@example.com.");
    expect(within(page).queryByRole("textbox")).not.toBeInTheDocument();
    expect(within(pane).getByRole("link", { name: "Maps" })).toHaveAttribute(
      "aria-current",
      "page",
    );

    // The owner's edit reaches the open page; then the reader lets go of it.
    await ada.store.put({ id: "maps", markdown: "# Maps\n\nTree maps #java#maps" });
    await ada.sync.syncNow();
    await sync(bob);
    expect(await within(page).findByText(/Tree maps/)).toBeInTheDocument();

    await rightClick(within(pane).getByRole("button", { name: "Java" }));
    await choose("Remove");
    await press(await screen.findByRole("alertdialog", { name: "Remove #java?" }), "Remove");
    expect(await screen.findByRole("heading", { name: "No longer shared" })).toBeInTheDocument();
    expect(screen.queryByRole("navigation", { name: "Share" })).not.toBeInTheDocument();
  });

  it("does not ask about an invitation while someone types", async () => {
    const { ada, bob } = await adaAndBob();
    await add(ada, "maps", "# Maps");
    await ada.sync.share({ noteId: "maps", title: "Maps", people: [BOB] });
    show(bob);
    const search = await screen.findByRole("searchbox");
    await userEvent.click(search);
    await sync(bob);
    expect(await screen.findByRole("button", { name: "Invitations: 1 new" })).toBeInTheDocument();
    expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
    act(() => {
      search.blur();
    });
    await press(await screen.findByRole("alertdialog", { name: "An invitation" }), "Decline");
    expect(await screen.findByRole("button", { name: "Invitations" })).toBeInTheDocument();
    await ada.sync.syncNow();
    expect(ada.sync.getShares().index.mine).toEqual([]);
  });

  it("offers nothing to share without sync, or on a server that cannot", async () => {
    const { store } = await device(new FakeServer(), "ksp_ada");
    await store.put(createNote("# Maps", now, "maps"));
    const off = new SyncEngine(store, { scheduler: { set: () => null, clear: () => undefined } });
    show({ store, sync: off }, "/conspects/maps");
    expect(await screen.findByRole("button", { name: "Delete" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Share…" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Invitations" })).not.toBeInTheDocument();
    cleanup();

    const old = await device(new FakeServer(), "ksp_ada");
    await add(old, "maps", "# Maps");
    show(old, "/conspects/maps");
    expect(await screen.findByRole("button", { name: "Delete" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Share…" })).not.toBeInTheDocument();
  });

  it("gives the account's ID to be shared with", async () => {
    const { ada } = await adaAndBob();
    const user = userEvent.setup(); // With a clipboard.
    show(ada, "/settings");
    const id = ada.sync.getStatus().account?.id ?? "";
    expect(await screen.findByText(id)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Copy the account ID" }));
    expect(await navigator.clipboard.readText()).toBe(id);
  });
});
