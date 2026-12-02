import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { ConfirmDialog } from "./ConfirmDialog";
import { Dialog } from "./Dialog";
import { LinkDialog } from "./LinkDialog";

function confirm() {
  const onConfirm = vi.fn();
  const onCancel = vi.fn();
  render(
    <>
      <button type="button">Before</button>
      <ConfirmDialog
        title="Delete this conspect?"
        message="It goes to the trash."
        confirmLabel="Delete"
        danger
        onConfirm={onConfirm}
        onCancel={onCancel}
      />
    </>,
  );
  return { onConfirm, onCancel };
}

describe("Dialog", () => {
  it("puts the positive button first and gives it the focus, so Enter goes ahead", async () => {
    const { onConfirm, onCancel } = confirm();

    const dialog = screen.getByRole("alertdialog", { name: "Delete this conspect?" });
    expect(dialog).toHaveAccessibleDescription("It goes to the trash.");
    const buttons = within(dialog).getAllByRole("button");
    expect(buttons.map((b) => b.textContent)).toEqual(["Delete", "Cancel"]);
    expect(screen.getByRole("button", { name: "Delete" })).toHaveFocus();

    await userEvent.keyboard("{Enter}");
    expect(onConfirm).toHaveBeenCalledOnce();
    expect(onCancel).not.toHaveBeenCalled();
  });

  it("keeps Tab inside", async () => {
    confirm();

    await userEvent.tab();
    expect(screen.getByRole("button", { name: "Cancel" })).toHaveFocus();
    await userEvent.tab();
    expect(screen.getByRole("button", { name: "Delete" })).toHaveFocus();
    await userEvent.tab({ shift: true });
    expect(screen.getByRole("button", { name: "Cancel" })).toHaveFocus();
  });

  it("closes on Escape and on a click outside, not on one inside", async () => {
    const { onCancel } = confirm();

    await userEvent.click(screen.getByText("It goes to the trash."));
    expect(onCancel).not.toHaveBeenCalled();

    const backdrop = screen.getByRole("alertdialog").parentElement;
    if (!backdrop) throw new Error("no backdrop");
    await userEvent.click(backdrop);
    expect(onCancel).toHaveBeenCalledOnce();

    await userEvent.keyboard("{Escape}");
    expect(onCancel).toHaveBeenCalledTimes(2);
  });

  it("gives the focus back where it was when it closes", () => {
    function Host() {
      return <button type="button">Open</button>;
    }
    const { rerender } = render(<Host />);
    const open = screen.getByRole("button", { name: "Open" });
    open.focus();

    rerender(
      <>
        <Host />
        <Dialog title="Shortcuts" onClose={() => {}} closeButton />
      </>,
    );
    expect(screen.getByRole("button", { name: "Close" })).toHaveFocus();

    rerender(<Host />);
    expect(open).toHaveFocus();
  });

  it("focuses the field first and sends the form with Enter", async () => {
    const onAdd = vi.fn();
    render(<LinkDialog onAdd={onAdd} onCancel={() => {}} />);

    const field = screen.getByRole("textbox", { name: "Link address" });
    expect(field).toHaveFocus();
    expect(screen.getByRole("button", { name: "Add link" })).toBeDisabled();

    await userEvent.type(field, "https://example.com{Enter}");
    expect(onAdd).toHaveBeenCalledWith("https://example.com");
  });
});
