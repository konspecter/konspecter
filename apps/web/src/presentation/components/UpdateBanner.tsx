import { useEffect, useState } from "react";
import type { Update, UpdateSource } from "../app/updates";
import { t } from "../i18n/i18n";
import { Banner } from "./Banner";
import { WhatsNewDialog } from "./WhatsNewDialog";

export function UpdateBanner({ updates }: { updates: UpdateSource }) {
  const [update, setUpdate] = useState<Update | null>(null);
  const [showingNotes, setShowingNotes] = useState(false);

  useEffect(() => updates.subscribe(setUpdate), [updates]);

  if (!update) return null;
  return (
    <Banner
      quiet
      onClose={() => {
        setUpdate(null);
      }}
    >
      <span className="update-banner-text">
        {update.kind === "download"
          ? t("app.releaseAvailable", { version: update.version })
          : t("app.updateAvailable")}
      </span>
      <button
        type="button"
        className="link-button"
        aria-haspopup="dialog"
        onClick={() => {
          setShowingNotes(true);
        }}
      >
        {t("app.whatsNew")}
      </button>
      <button type="button" className="link-button" onClick={updates.apply}>
        {update.kind === "download" ? t("app.download") : t("app.reload")}
      </button>
      {showingNotes && (
        <WhatsNewDialog
          update={update}
          whatsNew={updates.whatsNew}
          onApply={() => {
            setShowingNotes(false);
            updates.apply();
          }}
          onCancel={() => {
            setShowingNotes(false);
          }}
        />
      )}
    </Banner>
  );
}
