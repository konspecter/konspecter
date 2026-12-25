import { useEffect, useState } from "react";
import { InboxIcon } from "@konspecter/ui/icons";
import { personName, type ReceivedShare } from "../../domain/share/shares";
import { useErrorMessage } from "../hooks/use-error-message";
import { t, tn } from "../i18n/i18n";
import { rich } from "../i18n/rich";
import { Dialog } from "./Dialog";
import { shareTitle, useSharing, type Sharing } from "./share-context";

/**
 * The invitations to read what other people share (ADR-036): a button with
 * their number, the list it opens, and a new one asked about by itself, once.
 */
export function Inbox() {
  const sharing = useSharing();
  const [open, setOpen] = useState(false);
  if (!sharing) return null;
  const invitations = sharing.index.received.filter((share) => !share.accepted);
  const count = invitations.length;
  const label = count === 0 ? t("inbox.title") : tn("inbox.count", count);
  return (
    <>
      <button
        type="button"
        className="icon-button inbox-button"
        aria-label={label}
        aria-haspopup="dialog"
        title={label}
        onClick={() => {
          setOpen(true);
        }}
      >
        <InboxIcon />
        {count > 0 && (
          <span className="inbox-count" aria-hidden="true">
            {count}
          </span>
        )}
      </button>
      {open ? (
        <Dialog
          title={t("inbox.title")}
          className="dialog-wide"
          closeButton
          onClose={() => {
            setOpen(false);
          }}
        >
          {count === 0 && <p className="dialog-message">{t("inbox.empty")}</p>}
          {count > 0 && (
            <ul className="inbox-list">
              {invitations.map((share) => (
                <InboxItem key={share.id} sharing={sharing} share={share} />
              ))}
            </ul>
          )}
        </Dialog>
      ) : (
        <NewInvitation sharing={sharing} invitations={invitations} />
      )}
    </>
  );
}

function Offer({ share }: { share: ReceivedShare }) {
  return rich("inbox.offer", {
    person: <strong title={share.owner.email}>{personName(share.owner)}</strong>,
    title: <strong>{shareTitle(share) || t("note.untitled")}</strong>,
  });
}

/** Answers an invitation; `failure` says why it did not go through. */
function useAnswer(sharing: Sharing, share: ReceivedShare | undefined) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const failure = useErrorMessage(error);
  const answer = (accept: boolean) => {
    if (!share) return;
    setBusy(true);
    setError(null);
    sharing.sync
      .answerShare(share.id, accept)
      .catch(setError)
      .finally(() => {
        setBusy(false);
      });
  };
  return { busy, failure, answer };
}

function InboxItem({ sharing, share }: { sharing: Sharing; share: ReceivedShare }) {
  const { busy, failure, answer } = useAnswer(sharing, share);
  return (
    <li>
      <p>
        <Offer share={share} />
      </p>
      {share.owner.name.trim() !== "" && <p className="inbox-from">{share.owner.email}</p>}
      {failure !== null && (
        <p role="alert" className="inline-error">
          {failure}
        </p>
      )}
      <div className="inbox-actions">
        <button
          type="button"
          className="button button-primary"
          disabled={busy}
          onClick={() => {
            answer(true);
          }}
        >
          {t("inbox.accept")}
        </button>
        <button
          type="button"
          className="button"
          disabled={busy}
          onClick={() => {
            answer(false);
          }}
        >
          {t("inbox.decline")}
        </button>
      </div>
    </li>
  );
}

/** Whether a dialog now would get in the way: over another one, a menu, or someone typing. */
function occupied(): boolean {
  if (document.querySelector("[aria-modal='true'], [role='menu']")) return true;
  const active = document.activeElement;
  return (
    active instanceof HTMLElement &&
    active.closest("[contenteditable='true'], input, textarea, select") !== null
  );
}

/**
 * Asks about a new invitation, one at a time, when nobody is typing and no
 * other dialog is open. "Later" (and Escape) leaves it in the inbox, and this
 * device does not ask about it again.
 */
function NewInvitation({
  sharing,
  invitations,
}: {
  sharing: Sharing;
  invitations: readonly ReceivedShare[];
}) {
  const next = invitations.find((share) => !sharing.postponed.includes(share.id));
  const [asked, setAsked] = useState<string | null>(null);
  const nextId = next?.id ?? null;
  useEffect(() => {
    if (nextId === null || nextId === asked) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    // After the event: a dialog closing gives the focus back first.
    const look = () => {
      clearTimeout(timer);
      timer = setTimeout(() => {
        if (!occupied()) setAsked(nextId);
      });
    };
    look();
    document.addEventListener("focusin", look);
    document.addEventListener("focusout", look);
    return () => {
      clearTimeout(timer);
      document.removeEventListener("focusin", look);
      document.removeEventListener("focusout", look);
    };
  }, [nextId, asked]);
  const { busy, failure, answer } = useAnswer(sharing, next);
  if (!next || asked !== next.id) return null;
  const later = () => {
    void sharing.sync.postponeShare(next.id);
  };
  return (
    <Dialog
      role="alertdialog"
      className="invitation"
      title={t("inbox.new")}
      description={<Offer share={next} />}
      onClose={later}
      actions={
        <>
          <button
            type="button"
            className="button button-primary"
            disabled={busy}
            onClick={() => {
              answer(true);
            }}
          >
            {t("inbox.accept")}
          </button>
          <button type="button" className="button" disabled={busy} onClick={later}>
            {t("inbox.later")}
          </button>
          <button
            type="button"
            className="button"
            disabled={busy}
            onClick={() => {
              answer(false);
            }}
          >
            {t("inbox.decline")}
          </button>
        </>
      }
    >
      <p className="dialog-message">
        {next.owner.name.trim() !== "" && `${next.owner.email}\n`}
        {t("inbox.hint")}
      </p>
      {failure !== null && (
        <p role="alert" className="inline-error">
          {failure}
        </p>
      )}
    </Dialog>
  );
}
