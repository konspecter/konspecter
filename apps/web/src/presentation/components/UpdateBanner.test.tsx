import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { act } from "react";
import type { ReleaseNotes } from "../../infrastructure/updates/release-notes";
import type { Update, UpdateSource } from "../app/updates";
import { setLocale } from "../i18n/i18n";
import { UpdateBanner } from "./UpdateBanner";

function fakeUpdates(
  whatsNew: () => Promise<ReleaseNotes> = () => Promise.reject(new Error("offline")),
) {
  let listener: ((update: Update) => void) | null = null;
  const source: UpdateSource = {
    subscribe(next) {
      listener = next;
      return () => {
        listener = null;
      };
    },
    apply: vi.fn(),
    whatsNew: vi.fn(whatsNew),
  };
  return {
    source,
    announce: (update: Update = { kind: "reload" }) => {
      act(() => {
        listener?.(update);
      });
    },
  };
}

describe("UpdateBanner", () => {
  it("stays hidden until an update is waiting, then reloads on request", async () => {
    const { source, announce } = fakeUpdates();
    render(<UpdateBanner updates={source} />);
    expect(screen.queryByRole("status")).not.toBeInTheDocument();

    announce();
    expect(screen.getByRole("status")).toHaveTextContent(
      "A new version of Konspecter is available.",
    );

    await userEvent.click(screen.getByRole("button", { name: "Reload" }));
    expect(source.apply).toHaveBeenCalled();
  });

  it("names a newer desktop release and opens its download", async () => {
    const { source, announce } = fakeUpdates();
    render(<UpdateBanner updates={source} />);

    announce({ kind: "download", version: "0.9.0" });
    expect(screen.getByRole("status")).toHaveTextContent("Konspecter 0.9.0 is available.");

    await userEvent.click(screen.getByRole("button", { name: "Download" }));
    expect(source.apply).toHaveBeenCalled();
  });

  it("shows what is new in the app's language, then updates", async () => {
    setLocale("ru");
    try {
      const { source, announce } = fakeUpdates(() =>
        Promise.resolve({
          version: "0.9.0",
          notes: {
            en: "- **Pins:** in the file",
            ru: "- **Закрепление:** в файле, [подробнее](docs/release.md)",
          },
        }),
      );
      render(<UpdateBanner updates={source} />);
      announce();

      await userEvent.click(screen.getByRole("button", { name: "Что нового?" }));
      const dialog = screen.getByRole("dialog", { name: "Что нового в Konspecter 0.9.0" });
      expect(await within(dialog).findByRole("listitem")).toHaveTextContent(
        "Закрепление: в файле, подробнее",
      );
      // A link into the repository leads nowhere from the app.
      expect(within(dialog).queryByRole("link")).not.toBeInTheDocument();

      await userEvent.click(within(dialog).getByRole("button", { name: "Обновить" }));
      expect(source.apply).toHaveBeenCalled();
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    } finally {
      setLocale("en");
    }
  });

  it("offers the download of a release even when its notes are out of reach", async () => {
    const { source, announce } = fakeUpdates();
    render(<UpdateBanner updates={source} />);
    announce({ kind: "download", version: "0.9.0" });

    await userEvent.click(screen.getByRole("button", { name: "What's new?" }));
    const dialog = screen.getByRole("dialog", { name: "What's new in Konspecter 0.9.0" });
    expect(
      await within(dialog).findByText(/The list of changes could not be loaded/),
    ).toBeInTheDocument();
    expect(within(dialog).getByRole("button", { name: "Download" })).toBeInTheDocument();

    await userEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(source.apply).not.toHaveBeenCalled();
    expect(screen.getByRole("status")).toBeInTheDocument();
  });

  it("closes", async () => {
    const { source, announce } = fakeUpdates();
    render(<UpdateBanner updates={source} />);
    announce();

    await userEvent.click(screen.getByRole("button", { name: "Close" }));

    expect(screen.queryByRole("status")).not.toBeInTheDocument();
    expect(source.apply).not.toHaveBeenCalled();
  });
});
