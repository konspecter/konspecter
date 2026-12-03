import { CloseIcon } from "@konspecter/ui/icons";
import type { ReactNode } from "react";
import { t } from "../i18n/i18n";

/**
 * A notice under the top bar: what it says and what to do, then a button that
 * closes it. A quiet one is a single muted line that does not ask for attention.
 */
export function Banner({
  children,
  onClose,
  quiet = false,
}: {
  children: ReactNode;
  onClose: () => void;
  quiet?: boolean;
}) {
  return (
    <div role="status" className={quiet ? "update-banner update-banner-quiet" : "update-banner"}>
      {children}
      <button
        type="button"
        className="icon-button"
        aria-label={t("app.close")}
        title={t("app.close")}
        onClick={onClose}
      >
        <CloseIcon />
      </button>
    </div>
  );
}
