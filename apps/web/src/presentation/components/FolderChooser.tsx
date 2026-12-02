import { type KeyboardEvent } from "react";
import { FolderIcon } from "@konspecter/ui/icons";
import { folderLabel, type LibraryFolder } from "../app/library";
import { t } from "../i18n/i18n";
import { Dialog } from "./Dialog";

/**
 * Asks which folder a new conspect goes into (the "ask each time" setting,
 * with several folders). The open conspect's folder, if any, has the focus,
 * so Enter keeps to it; ↑ and ↓ move between the folders; Escape and a click
 * outside cancel.
 */
export function FolderChooser({
  folders,
  suggested,
  onChoose,
  onCancel,
}: {
  folders: readonly LibraryFolder[];
  suggested: string | null;
  onChoose: (folder: string) => void;
  onCancel: () => void;
}) {
  const focused = folders.some((folder) => folder.id === suggested) ? suggested : folders[0]?.id;

  function handleKeyDown(event: KeyboardEvent<HTMLUListElement>) {
    if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
    const buttons = [...event.currentTarget.querySelectorAll<HTMLButtonElement>("button")];
    const at = buttons.indexOf(document.activeElement as HTMLButtonElement);
    const step = event.key === "ArrowUp" ? -1 : 1;
    event.preventDefault();
    buttons[(at + step + buttons.length) % buttons.length]?.focus();
  }

  return (
    <Dialog
      title={t("newNote.chooseTitle")}
      onClose={onCancel}
      actions={
        <button type="button" className="button" onClick={onCancel}>
          {t("app.cancel")}
        </button>
      }
    >
      <ul className="folder-choices" onKeyDown={handleKeyDown}>
        {folders.map((folder) => (
          <li key={folder.id}>
            <button
              type="button"
              className="folder-choice"
              data-folder={folder.id}
              data-autofocus={folder.id === focused ? "" : undefined}
              onClick={() => {
                onChoose(folder.id);
              }}
            >
              <FolderIcon />
              <span className="folder-choice-name">{folderLabel(folder)}</span>
              <span className="folder-choice-path">{folder.path}</span>
            </button>
          </li>
        ))}
      </ul>
    </Dialog>
  );
}
