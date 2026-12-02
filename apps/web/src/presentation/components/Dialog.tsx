import { useEffect, useId, useRef, type KeyboardEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { CloseIcon } from "@konspecter/ui/icons";
import { t } from "../i18n/i18n";

const FOCUSABLE = [
  "a[href]",
  "button:not(:disabled)",
  "input:not(:disabled):not([type='hidden'])",
  "select:not(:disabled)",
  "textarea:not(:disabled)",
  "[tabindex]:not([tabindex='-1'])",
].join(",");

const FIELD = "input:not(:disabled):not([type='hidden']), select:not(:disabled), textarea";

type DialogProps = {
  title: ReactNode;
  /** A line under the title that says what the dialog is about (its description). */
  description?: ReactNode;
  /** The rest of the content: fields, lists. */
  children?: ReactNode;
  /** The buttons, the positive one first: it has the focus when there is no field. */
  actions?: ReactNode;
  /** Escape, a click outside, the close button and Android's back button. */
  onClose: () => void;
  /** Makes the dialog a form: Enter in a field or a submit button sends it. */
  onSubmit?: () => void;
  /** `alertdialog` for a question that needs an answer. */
  role?: "dialog" | "alertdialog";
  /** A close button in the title's corner, for a dialog without a Cancel. */
  closeButton?: boolean;
  className?: string;
};

/**
 * The app's own dialog, for every question, warning and tool: a title, the
 * content and the buttons at the right, the positive one first. Not the
 * browser's `alert()`, `confirm()` or `prompt()`, which the desktop and mobile
 * web views do not all show. On a phone it fills the screen (dialog.css).
 *
 * The focus goes to the element marked `data-autofocus`, else the first
 * field, else the positive button, so Enter goes ahead; it stays inside
 * while the dialog is open and goes back where it was when it closes.
 */
export function Dialog({
  title,
  description,
  children,
  actions,
  onClose,
  onSubmit,
  role = "dialog",
  closeButton = false,
  className,
}: DialogProps) {
  const titleId = useId();
  const descriptionId = useId();
  const panel = useRef<HTMLElement | null>(null);
  // A click closes only when it started outside too, not when a selection
  // made in a field ends there. Pressing outside leaves the focus inside.
  const pressedOutside = useRef(false);

  useEffect(() => {
    const previous = document.activeElement;
    const root = panel.current;
    const first =
      root?.querySelector<HTMLElement>("[data-autofocus]") ??
      root?.querySelector<HTMLElement>(FIELD) ??
      root?.querySelector<HTMLElement>(".dialog-actions button:not(:disabled)") ??
      root?.querySelector<HTMLElement>(FOCUSABLE) ??
      root;
    first?.focus();
    return () => {
      if (previous instanceof HTMLElement) previous.focus();
    };
  }, []);

  function handleKeyDown(event: KeyboardEvent<HTMLElement>) {
    if (event.key === "Escape") {
      event.stopPropagation();
      event.preventDefault();
      onClose();
    } else if (event.key === "Tab") {
      // Tab and Shift+Tab go round the dialog, never out of it.
      const items = [...(panel.current?.querySelectorAll<HTMLElement>(FOCUSABLE) ?? [])];
      const first = items[0];
      const last = items[items.length - 1];
      if (!first || !last) {
        event.preventDefault();
        return;
      }
      const active = document.activeElement;
      if (event.shiftKey && (active === first || active === panel.current)) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && active === last) {
        event.preventDefault();
        first.focus();
      }
    }
  }

  const content = (
    <>
      <div className="dialog-header">
        <h2 id={titleId} className="dialog-title">
          {title}
        </h2>
        {closeButton && (
          <button
            type="button"
            className="icon-button"
            aria-label={t("app.close")}
            title={t("app.close")}
            onClick={onClose}
          >
            <CloseIcon />
          </button>
        )}
      </div>
      {(description !== undefined || children !== undefined) && (
        <div className="dialog-body">
          {description !== undefined && (
            <p id={descriptionId} className="dialog-message">
              {description}
            </p>
          )}
          {children}
        </div>
      )}
      {actions !== undefined && <div className="dialog-actions">{actions}</div>}
    </>
  );

  const shared = {
    role,
    "aria-modal": true,
    "aria-labelledby": titleId,
    "aria-describedby": description !== undefined ? descriptionId : undefined,
    tabIndex: -1,
    className: className === undefined ? "dialog" : `dialog ${className}`,
    onKeyDown: handleKeyDown,
  } as const;

  return createPortal(
    <div
      className="dialog-backdrop"
      onMouseDown={(event) => {
        pressedOutside.current = event.target === event.currentTarget;
        if (pressedOutside.current) event.preventDefault();
      }}
      onClick={(event) => {
        if (event.target === event.currentTarget && pressedOutside.current) onClose();
        pressedOutside.current = false;
      }}
    >
      {onSubmit ? (
        <form
          ref={(node) => {
            panel.current = node;
          }}
          {...shared}
          onSubmit={(event) => {
            event.preventDefault();
            onSubmit();
          }}
        >
          {content}
        </form>
      ) : (
        <div
          ref={(node) => {
            panel.current = node;
          }}
          {...shared}
        >
          {content}
        </div>
      )}
    </div>,
    document.body,
  );
}
