import { useEffect, useId, useState } from "react";
import { DEFAULT_IGNORE, IGNORE_FILE } from "../../domain/note/ignore";
import { folderLabel, type LibraryControls, type LibraryFolder } from "../app/library";
import { useErrorMessage } from "../hooks/use-error-message";
import { t, tn } from "../i18n/i18n";
import { rich } from "../i18n/rich";
import { AliasDialog } from "./AliasDialog";
import { ConfirmDialog } from "./ConfirmDialog";
import type { ContextMenuItem } from "./ContextMenu";
import { Dialog } from "./Dialog";
import { revealFolderLabel } from "./LibraryFolders";
import { ReformatDialog } from "./ReformatPrompt";

/** What a folder's context menu asks for in a dialog. */
export type FolderAction = "alias" | "ignore" | "reformat" | "remove";

/**
 * The context menu of a connected folder's root in the sidebar: everything
 * Settings → Library does for one folder, and adding another. A folder that
 * cannot be opened can still be named or removed.
 */
export function folderMenuItems(
  folder: LibraryFolder,
  library: LibraryControls,
  {
    newNote,
    ask,
    fail,
  }: {
    /** Starts a new conspect in the folder. */
    newNote: () => void;
    ask: (action: FolderAction) => void;
    fail: (error: unknown) => void;
  },
): ContextMenuItem[] {
  const open: ContextMenuItem[] = folder.available
    ? [
        { label: t("folder.newNote"), onSelect: newNote },
        {
          label: revealFolderLabel(),
          onSelect: () => {
            library.reveal(folder.id).catch(fail);
          },
        },
      ]
    : [];
  const tools: ContextMenuItem[] = folder.available
    ? [
        {
          label: t("folder.ignore"),
          onSelect: () => {
            ask("ignore");
          },
        },
        {
          label: t("folder.reformat"),
          onSelect: () => {
            ask("reformat");
          },
        },
      ]
    : [];
  return [
    ...open,
    {
      label: t("settings.library.alias"),
      onSelect: () => {
        ask("alias");
      },
    },
    ...tools,
    {
      label: t("settings.library.add"),
      onSelect: () => {
        library.add().catch(fail);
      },
    },
    {
      label: t("folder.remove"),
      danger: true,
      onSelect: () => {
        ask("remove");
      },
    },
  ];
}

/** The dialog a folder's menu item opens; `onDone` closes it. */
export function FolderActionDialog({
  library,
  folder,
  action,
  onDone,
  onError,
}: {
  library: LibraryControls;
  folder: LibraryFolder;
  action: FolderAction;
  onDone: () => void;
  onError: (error: unknown) => void;
}) {
  switch (action) {
    case "alias":
      return (
        <AliasDialog
          folder={folder}
          onSave={async (alias) => {
            await library.setAlias(folder.id, alias);
            onDone();
          }}
          onCancel={onDone}
        />
      );
    case "remove":
      return (
        <ConfirmDialog
          title={t("settings.library.removeTitle", { folder: folderLabel(folder) })}
          message={t("settings.library.removeMessage", { path: folder.path })}
          confirmLabel={t("settings.library.remove")}
          danger
          onConfirm={() => {
            onDone();
            library.remove(folder.id).catch(onError);
          }}
          onCancel={onDone}
        />
      );
    case "reformat":
      return <ReformatFolder library={library} folder={folder} onDone={onDone} />;
    case "ignore":
      return <IgnoreDialog library={library} folder={folder} onDone={onDone} />;
  }
}

/**
 * Reformats one folder: asks first when files would move, says so when none
 * would, and tells how many moved.
 */
function ReformatFolder({
  library,
  folder,
  onDone,
}: {
  library: LibraryControls;
  folder: LibraryFolder;
  onDone: () => void;
}) {
  const [reformat] = useState(() => library.reformat(folder.id));
  const [state, setState] = useState<
    | { readonly step: "counting" }
    | { readonly step: "asking"; readonly count: number }
    | { readonly step: "told"; readonly message: string }
  >({ step: "counting" });
  const [failure, setFailure] = useState<unknown>(null);
  const failureText = useErrorMessage(failure);

  useEffect(() => {
    let current = true;
    reformat.misplaced().then(
      ({ length: count }) => {
        if (!current) return;
        setState(
          count === 0
            ? { step: "told", message: t("settings.library.nothingToReformat") }
            : { step: "asking", count },
        );
      },
      (error: unknown) => {
        if (current) setFailure(error);
      },
    );
    return () => {
      current = false;
    };
  }, [reformat]);

  if (failureText !== null)
    return <Told title={folderLabel(folder)} message={failureText} onDone={onDone} />;
  if (state.step === "counting") return null;
  if (state.step === "told")
    return <Told title={folderLabel(folder)} message={state.message} onDone={onDone} />;
  return (
    <ReformatDialog
      count={state.count}
      onAnswer={(yes) => {
        if (!yes) {
          onDone();
          return;
        }
        setState({ step: "counting" });
        reformat.apply().then((moved) => {
          setState({ step: "told", message: tn("settings.library.reformatted", moved) });
        }, setFailure);
      }}
    />
  );
}

/** A message with one button that closes it. */
function Told({ title, message, onDone }: { title: string; message: string; onDone: () => void }) {
  return (
    <Dialog
      title={title}
      description={message}
      onClose={onDone}
      actions={
        <button type="button" className="button button-primary" onClick={onDone}>
          {t("app.close")}
        </button>
      }
    />
  );
}

/** One folder's `.konspecterignore`, edited in a dialog: Save writes it, the folder is read again. */
function IgnoreDialog({
  library,
  folder,
  onDone,
}: {
  library: LibraryControls;
  folder: LibraryFolder;
  onDone: () => void;
}) {
  const fieldId = useId();
  const [ignore] = useState(() => library.ignore(folder.id));
  const [draft, setDraft] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [failure, setFailure] = useState<unknown>(null);
  const failureText = useErrorMessage(failure);
  const code = { file: <code>{IGNORE_FILE}</code> };

  useEffect(() => {
    let current = true;
    ignore.read().then(
      (text) => {
        if (current) setDraft(text);
      },
      (error: unknown) => {
        if (current) {
          setDraft("");
          setFailure(error);
        }
      },
    );
    return () => {
      current = false;
    };
  }, [ignore]);

  if (draft === null) return null;
  return (
    <Dialog
      title={t("folder.ignoreTitle", { folder: folderLabel(folder) })}
      className="dialog-wide"
      onClose={onDone}
      onSubmit={() => {
        setSaving(true);
        setFailure(null);
        ignore.save(draft).then(onDone, (error: unknown) => {
          setFailure(error);
          setSaving(false);
        });
      }}
      actions={
        <>
          <button type="submit" className="button button-primary" disabled={saving}>
            {t("ignore.save")}
          </button>
          <button
            type="button"
            className="button"
            disabled={saving || draft === DEFAULT_IGNORE}
            onClick={() => {
              setDraft(DEFAULT_IGNORE);
            }}
          >
            {t("ignore.default")}
          </button>
          <button type="button" className="button" onClick={onDone}>
            {t("app.cancel")}
          </button>
        </>
      }
    >
      <p className="dialog-message">{rich("ignore.folder", code)}</p>
      <label htmlFor={fieldId}>{rich("ignore.label", code)}</label>
      <textarea
        id={fieldId}
        className="ignore-rules"
        rows={7}
        spellCheck={false}
        autoCapitalize="off"
        autoCorrect="off"
        value={draft}
        onChange={(event) => {
          setDraft(event.target.value);
        }}
      />
      {failureText !== null && (
        <p role="alert" className="inline-error">
          {failureText}
        </p>
      )}
    </Dialog>
  );
}
