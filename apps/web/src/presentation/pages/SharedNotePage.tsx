import { useEffect, useState, useSyncExternalStore } from "react";
import { Link, useParams } from "react-router";
import { readNote } from "../../domain/note/note";
import { personName, type SharedNote } from "../../domain/share/shares";
import type { SyncEngine } from "../../infrastructure/sync/sync-engine";
import { CoverImage } from "../components/CoverImage";
import { EmptyState } from "../components/EmptyState";
import { ErrorState } from "../components/ErrorState";
import { displayTitle } from "../components/note-title";
import { t } from "../i18n/i18n";
import { rich } from "../i18n/rich";
import { LazyMarkdownView } from "../markdown/LazyMarkdownView";

type Loaded = {
  /** The share and the note it was read for. */
  readonly key: string;
  readonly note: SharedNote | null;
  readonly error: unknown;
};

/** A conspect someone shares with this account (ADR-036): to read, not to change. */
export function SharedNotePage({ sync }: { sync: SyncEngine }) {
  const { shareId = "", noteId = "" } = useParams();
  const { index } = useSyncExternalStore(sync.subscribeShares, sync.getShares);
  const share = index.received.find(({ id, accepted }) => accepted && id === shareId);
  // The copy's revision: the text is read again when the owner's edit arrives.
  const revision = share?.copies.find((copy) => copy.noteId === noteId)?.revision;
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [attempt, setAttempt] = useState(0);
  const key = `${shareId}/${noteId}`;
  useEffect(() => {
    let current = true;
    sync.sharedNote(shareId, noteId).then(
      (note) => {
        if (current) setLoaded({ key, note, error: null });
      },
      (error: unknown) => {
        if (current) setLoaded({ key, note: null, error });
      },
    );
    return () => {
      current = false;
    };
  }, [sync, shareId, noteId, key, revision, attempt]);

  if (loaded?.key !== key) return null; // Read from the device in a moment.
  if (loaded.error !== null) {
    return (
      <ErrorState
        title={t("note.loadFailed")}
        error={loaded.error}
        onRetry={() => {
          setAttempt(attempt + 1);
        }}
      />
    );
  }
  const shared = loaded.note;
  if (!shared || !share) {
    return (
      <>
        <title>{t("app.title", { title: t("share.gone") })}</title>
        <EmptyState title={t("share.gone")}>
          <p>{t("share.goneText")}</p>
          <p>
            <Link to="/">{t("note.backToNotes")}</Link>
          </p>
        </EmptyState>
      </>
    );
  }
  const read = readNote({ id: shared.noteId, markdown: shared.markdown });
  const title = displayTitle(read);
  const metadata = read.valid ? read.document.metadata : null;
  return (
    <article className="note-page shared-note" aria-label={title}>
      <title>{t("app.title", { title })}</title>
      <p role="note" className="shared-by">
        {rich("share.readOnly", {
          person: <strong title={share.owner.email}>{personName(share.owner)}</strong>,
        })}
      </p>
      <h1 className="shared-title">{title}</h1>
      {metadata?.cover && <CoverImage src={metadata.cover} />}
      <LazyMarkdownView
        markdown={read.valid ? read.document.body : shared.markdown}
        title={title}
        titleDerived={read.valid && !metadata?.title?.trim()}
      />
    </article>
  );
}
