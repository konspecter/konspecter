import { useId, useState } from "react";
import { t } from "../i18n/i18n";
import { Dialog } from "./Dialog";

/**
 * Asks for the address of a new link, in the app's own `Dialog`. The field
 * has the focus; Enter adds the link, Escape and a click outside cancel.
 */
export function LinkDialog({
  onAdd,
  onCancel,
}: {
  onAdd: (href: string) => void;
  onCancel: () => void;
}) {
  const fieldId = useId();
  const [href, setHref] = useState("");

  return (
    <Dialog
      title={t("editor.linkTitle")}
      onClose={onCancel}
      onSubmit={() => {
        if (href.trim() !== "") onAdd(href.trim());
      }}
      actions={
        <>
          <button type="submit" className="button button-primary" disabled={href.trim() === ""}>
            {t("editor.linkAdd")}
          </button>
          <button type="button" className="button" onClick={onCancel}>
            {t("app.cancel")}
          </button>
        </>
      }
    >
      <label htmlFor={fieldId}>{t("editor.linkAddress")}</label>
      <input
        id={fieldId}
        type="text"
        inputMode="url"
        enterKeyHint="done"
        autoCapitalize="off"
        autoCorrect="off"
        spellCheck={false}
        placeholder="https://"
        value={href}
        onChange={(event) => {
          setHref(event.target.value);
        }}
      />
    </Dialog>
  );
}
