import { t } from "../i18n/i18n";
import { Dialog } from "./Dialog";

type ConfirmDialogProps = {
  title: string;
  message: string;
  /** The button that goes ahead, e.g. "Delete". */
  confirmLabel: string;
  /** The button that does not go ahead; "Cancel" by default. */
  cancelLabel?: string;
  /** Styles the confirming button as destructive. */
  danger?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
};

/**
 * Asks before going ahead, in the app's own `Dialog`. The confirming button
 * comes first and has the focus, so Enter goes ahead; Escape and a click
 * outside cancel.
 */
export function ConfirmDialog({
  title,
  message,
  confirmLabel,
  cancelLabel = t("app.cancel"),
  danger = false,
  onConfirm,
  onCancel,
}: ConfirmDialogProps) {
  return (
    <Dialog
      role="alertdialog"
      title={title}
      description={message}
      onClose={onCancel}
      actions={
        <>
          <button
            type="button"
            className={danger ? "button button-danger" : "button button-primary"}
            onClick={onConfirm}
          >
            {confirmLabel}
          </button>
          <button type="button" className="button" onClick={onCancel}>
            {cancelLabel}
          </button>
        </>
      }
    />
  );
}
