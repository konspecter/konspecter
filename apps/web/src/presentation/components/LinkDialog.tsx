import { useEffect, useId, useRef, useState, type KeyboardEvent } from "react";
import { createPortal } from "react-dom";
import { t } from "../i18n/i18n";

/**
 * Asks for the address of a new link. The app's own dialog, not the browser's
 * `prompt()`, which the desktop and mobile web views do not all show. Escape
 * and a click outside cancel; Enter adds the link.
 */
export function LinkDialog({
  onAdd,
  onCancel,
}: {
  onAdd: (href: string) => void;
  onCancel: () => void;
}) {
  const titleId = useId();
  const fieldId = useId();
  const field = useRef<HTMLInputElement>(null);
  const [href, setHref] = useState("");

  useEffect(() => {
    const previous = document.activeElement;
    field.current?.focus();
    return () => {
      if (previous instanceof HTMLElement) previous.focus();
    };
  }, []);

  function handleKeyDown(event: KeyboardEvent<HTMLFormElement>) {
    if (event.key === "Escape") {
      event.stopPropagation();
      onCancel();
    }
  }

  return createPortal(
    <div className="dialog-backdrop" onClick={onCancel}>
      <form
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className="dialog connect-form"
        onKeyDown={handleKeyDown}
        onClick={(event) => {
          event.stopPropagation();
        }}
        onSubmit={(event) => {
          event.preventDefault();
          if (href.trim() !== "") onAdd(href.trim());
        }}
      >
        <h2 id={titleId}>{t("editor.linkTitle")}</h2>
        <label htmlFor={fieldId}>{t("editor.linkAddress")}</label>
        <input
          ref={field}
          id={fieldId}
          type="text"
          inputMode="url"
          autoCapitalize="off"
          autoCorrect="off"
          spellCheck={false}
          placeholder="https://"
          value={href}
          onChange={(event) => {
            setHref(event.target.value);
          }}
        />
        <div className="actions dialog-actions">
          <button type="button" className="button" onClick={onCancel}>
            {t("app.cancel")}
          </button>
          <button type="submit" className="button button-primary" disabled={href.trim() === ""}>
            {t("editor.linkAdd")}
          </button>
        </div>
      </form>
    </div>,
    document.body,
  );
}
