import { useEffect, useId, useRef, useState } from "react";
import { folderLabel, type LibraryFolder } from "../app/library";
import { useErrorMessage } from "../hooks/use-error-message";
import { t } from "../i18n/i18n";
import { Dialog } from "./Dialog";

/** Matches the native side's limit. */
const MAX_ALIAS = 100;

/**
 * Names a connected folder in the app. An empty field goes back to the
 * folder's own name. Escape and a click outside cancel; Enter saves.
 */
export function AliasDialog({
  folder,
  onSave,
  onCancel,
}: {
  folder: LibraryFolder;
  onSave: (alias: string | null) => Promise<void>;
  onCancel: () => void;
}) {
  const fieldId = useId();
  const hintId = useId();
  const field = useRef<HTMLInputElement>(null);
  const [alias, setAlias] = useState(folder.alias ?? "");
  const [saving, setSaving] = useState(false);
  const [failure, setFailure] = useState<unknown>(null);
  const failureText = useErrorMessage(failure);

  // The dialog has focused the field by now: the name is selected to type over.
  useEffect(() => {
    field.current?.select();
  }, []);

  return (
    <Dialog
      title={t("settings.library.aliasTitle", { folder: folderLabel(folder) })}
      onClose={onCancel}
      onSubmit={() => {
        setSaving(true);
        setFailure(null);
        onSave(alias.trim() === "" ? null : alias.trim()).catch((error: unknown) => {
          setFailure(error);
          setSaving(false);
        });
      }}
      actions={
        <>
          <button type="submit" className="button button-primary" disabled={saving}>
            {t("settings.library.aliasSave")}
          </button>
          <button type="button" className="button" onClick={onCancel}>
            {t("app.cancel")}
          </button>
        </>
      }
    >
      <label htmlFor={fieldId}>{t("settings.library.aliasLabel")}</label>
      <input
        ref={field}
        id={fieldId}
        type="text"
        enterKeyHint="done"
        maxLength={MAX_ALIAS}
        placeholder={folderLabel({ ...folder, alias: null })}
        aria-describedby={hintId}
        value={alias}
        onChange={(event) => {
          setAlias(event.target.value);
        }}
      />
      <p id={hintId} className="dialog-message">
        {t("settings.library.aliasHint")}
      </p>
      {failureText !== null && (
        <p role="alert" className="inline-error">
          {failureText}
        </p>
      )}
    </Dialog>
  );
}
