import { useMemo, useState, useSyncExternalStore, type ReactNode } from "react";
import type { NoteCatalog } from "../../application/notes/note-catalog";
import { personName, type OwnShare, type ReceivedShare } from "../../domain/share/shares";
import type { SyncEngine } from "../../infrastructure/sync/sync-engine";
import { useErrorMessage } from "../hooks/use-error-message";
import { t } from "../i18n/i18n";
import { ConfirmDialog } from "./ConfirmDialog";
import { Dialog } from "./Dialog";
import { ShareDialog } from "./ShareDialog";
import { SharingContext, type ShareTarget, type Sharing } from "./share-context";

/** Whether the device can share now: connected, unlocked, and the server shares notes. */
function canShare(sync: SyncEngine): boolean {
  const { state } = sync.getStatus();
  return (
    sync.getShares().available &&
    state !== "disabled" &&
    state !== "disconnected" &&
    state !== "locked" &&
    state !== "unpaid" &&
    state !== "wiping"
  );
}

/** What is being asked about, over the page. */
type Asking =
  | { readonly kind: "share"; readonly target: ShareTarget }
  | { readonly kind: "unshare"; readonly share: OwnShare; readonly title: string }
  | { readonly kind: "leave"; readonly share: ReceivedShare; readonly title: string };

/** Gives the screens what is shared and the dialogs to share, unshare and remove (ADR-036). */
export function SharingProvider({
  sync,
  catalog,
  children,
}: {
  sync: SyncEngine;
  catalog: NoteCatalog;
  children: ReactNode;
}) {
  const shares = useSyncExternalStore(sync.subscribeShares, sync.getShares);
  // A boolean, so that the screens render again only when it changes, not on every sync.
  const able = useSyncExternalStore(sync.subscribe, () => canShare(sync));
  const [asking, setAsking] = useState<Asking | null>(null);
  const [failure, setFailure] = useState<unknown>(null);
  const failureText = useErrorMessage(failure);

  const sharing = useMemo<Sharing | null>(() => {
    if (!able || !shares.available) return null;
    const { index, postponed } = shares;
    return {
      sync,
      index,
      postponed,
      shareOf: (target) => {
        if ("share" in target) return index.mine.find(({ id }) => id === target.share.id) ?? null;
        if ("tag" in target) return index.mine.find(({ tag }) => tag === target.tag) ?? null;
        const noteId = sync.serverNoteId(target.noteId);
        return index.mine.find((share) => noteId !== null && share.noteId === noteId) ?? null;
      },
      share: (target) => {
        setAsking({ kind: "share", target });
      },
      unshare: (share, title) => {
        setAsking({ kind: "unshare", share, title });
      },
      leave: (share, title) => {
        setAsking({ kind: "leave", share, title });
      },
    };
  }, [sync, shares, able]);

  const close = () => {
    setAsking(null);
  };
  const run = (action: Promise<void>) => {
    close();
    action.catch(setFailure);
  };

  return (
    <SharingContext value={sharing}>
      {children}
      {sharing && asking?.kind === "share" && (
        <ShareDialog sharing={sharing} catalog={catalog} target={asking.target} onClose={close} />
      )}
      {asking?.kind === "unshare" && (
        <ConfirmDialog
          title={t("share.unshareTitle", { title: asking.title })}
          message={t("share.unshareMessage")}
          confirmLabel={t("share.unshare")}
          danger
          onConfirm={() => {
            run(sync.unshare(asking.share.id));
          }}
          onCancel={close}
        />
      )}
      {asking?.kind === "leave" && (
        <ConfirmDialog
          title={t("share.leaveTitle", { title: asking.title })}
          message={t("share.leaveMessage", { person: personName(asking.share.owner) })}
          confirmLabel={t("share.leave")}
          danger
          onConfirm={() => {
            run(sync.answerShare(asking.share.id, false));
          }}
          onCancel={close}
        />
      )}
      {failureText !== null && (
        <Dialog
          role="alertdialog"
          title={t("sidebar.share")}
          description={failureText}
          onClose={() => {
            setFailure(null);
          }}
          actions={
            <button
              type="button"
              className="button button-primary"
              onClick={() => {
                setFailure(null);
              }}
            >
              {t("app.close")}
            </button>
          }
        />
      )}
    </SharingContext>
  );
}
