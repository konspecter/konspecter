import { useEffect, useState } from "react";
import { notesIn, type ReleaseNotes } from "../../infrastructure/updates/release-notes";
import type { Update } from "../app/updates";
import { moduleLoader, useModule } from "../hooks/use-module";
import { currentLocale, t } from "../i18n/i18n";
import { Dialog } from "./Dialog";

// The Markdown renderer is loaded for the dialog alone.
const view = moduleLoader(() => import("../markdown/ReleaseNotesView"));

type Notes =
  | { readonly status: "loading" }
  | { readonly status: "failed" }
  | { readonly status: "loaded"; readonly notes: ReleaseNotes };

/**
 * What is new in the waiting version, in the app's language (else English),
 * with the button that updates to it (reloads or downloads) and Cancel.
 */
export function WhatsNewDialog({
  update,
  whatsNew,
  onApply,
  onCancel,
}: {
  update: Update;
  whatsNew: () => Promise<ReleaseNotes>;
  onApply: () => void;
  onCancel: () => void;
}) {
  const [notes, setNotes] = useState<Notes>({ status: "loading" });
  useEffect(() => {
    let active = true;
    whatsNew().then(
      (loaded) => {
        if (active) setNotes({ status: "loaded", notes: loaded });
      },
      () => {
        if (active) setNotes({ status: "failed" });
      },
    );
    return () => {
      active = false;
    };
  }, [whatsNew]);

  const version =
    notes.status === "loaded"
      ? notes.notes.version
      : update.kind === "download"
        ? update.version
        : undefined;
  const markdown = notes.status === "loaded" ? notesIn(notes.notes, currentLocale()) : undefined;
  return (
    <Dialog
      className="whats-new-dialog"
      title={
        version === undefined ? t("app.whatsNew.title") : t("app.whatsNew.version", { version })
      }
      onClose={onCancel}
      actions={
        <>
          <button type="button" className="button button-primary" onClick={onApply}>
            {update.kind === "download" ? t("app.download") : t("app.update")}
          </button>
          <button type="button" className="button" onClick={onCancel}>
            {t("app.cancel")}
          </button>
        </>
      }
    >
      {notes.status === "loading" ? (
        <p className="dialog-message">{t("app.whatsNew.loading")}</p>
      ) : markdown === undefined ? (
        <p className="dialog-message">{t("app.whatsNew.unavailable")}</p>
      ) : (
        <Notes markdown={markdown} />
      )}
    </Dialog>
  );
}

function Notes({ markdown }: { markdown: string }) {
  const loaded = useModule(view);
  if (loaded.status === "error") {
    return <p className="dialog-message">{t("app.whatsNew.unavailable")}</p>;
  }
  if (loaded.status === "loading") return null;
  const { ReleaseNotesView } = loaded.module;
  return <ReleaseNotesView markdown={markdown} />;
}
