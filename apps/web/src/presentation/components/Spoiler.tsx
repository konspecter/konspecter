import { useState, type ReactNode } from "react";
import { t } from "../i18n/i18n";

/**
 * A spoiler (`||text||`, ADR-033) where text is read rather than edited: the
 * reader and the list. Blurred (`app.css`) until it is clicked or tapped, or
 * pressed with Enter or Space; again, and it is blurred again.
 */
export function Spoiler({ children }: { children: ReactNode }) {
  const [shown, setShown] = useState(false);
  const toggle = () => {
    setShown(!shown);
  };
  return (
    <span
      className="spoiler"
      role="button"
      tabIndex={0}
      aria-pressed={shown}
      title={shown ? t("spoiler.hide") : t("spoiler.show")}
      {...(shown ? { "data-revealed": "" } : {})}
      onClick={(event) => {
        // Not the row's link around it, in the list.
        event.preventDefault();
        event.stopPropagation();
        toggle();
      }}
      onKeyDown={(event) => {
        if (event.key !== "Enter" && event.key !== " ") return;
        event.preventDefault();
        toggle();
      }}
    >
      {children}
    </span>
  );
}
