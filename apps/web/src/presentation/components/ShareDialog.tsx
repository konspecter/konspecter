import { useId, useState } from "react";
import { CloseIcon, UserIcon } from "@konspecter/ui/icons";
import type { NoteCatalog } from "../../application/notes/note-catalog";
import { inShare, parsePeople, personName, type SharePerson } from "../../domain/share/shares";
import { ApiError, SharePeopleError } from "../../infrastructure/http/api-client";
import { errorMessage, reportError } from "../app/errors";
import { t, tn } from "../i18n/i18n";
import { ConfirmDialog } from "./ConfirmDialog";
import { Dialog } from "./Dialog";
import { useSecrets } from "./secrets";
import type { ShareTarget, Sharing } from "./share-context";

/** The server takes a title of this length at most. */
const MAX_TITLE = 300;

/** Why an invitation did not go out, for the person inviting. */
function refusal(error: unknown): string {
  if (error instanceof SharePeopleError) {
    const people = error.people.join(", ");
    return t(error.code === "unknown_people" ? "share.unknownPeople" : "share.wrongPeople", {
      people,
    });
  }
  if (error instanceof ApiError) {
    if (error.code === "too_many_people") return t("share.tooMany");
    if (error.code === "rate_limited") return t("share.rateLimited");
    if (error.status === 404) return t("share.notSynced");
  }
  reportError(error);
  return errorMessage(error);
}

type ShareDialogProps = {
  sharing: Sharing;
  catalog: NoteCatalog;
  target: ShareTarget;
  onClose: () => void;
};

/**
 * Shares a note or a tag: names the people to invite and, for one shared
 * already, shows whom it is with. Sharing something for the first time asks
 * once more, because it ends its end-to-end encryption (ADR-036).
 */
export function ShareDialog({ sharing, catalog, target, onClose }: ShareDialogProps) {
  const { sync } = sharing;
  const share = sharing.shareOf(target);
  const fieldId = useId();
  const [text, setText] = useState("");
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirming, setConfirming] = useState<readonly string[] | null>(null);

  const invite = async (people: readonly string[]) => {
    setConfirming(null);
    setBusy(true);
    setProblem(null);
    try {
      const title = target.title.slice(0, MAX_TITLE);
      const tag = share ? share.tag : "tag" in target ? target.tag : null;
      const noteId = tag === null ? await noteIdOf() : null;
      if (tag !== null) await sync.share({ tag, title, people });
      else if (noteId !== null) await sync.share({ noteId, title, people });
      else {
        setProblem(t("share.notSynced"));
        setBusy(false);
        return;
      }
      onClose();
    } catch (error) {
      setProblem(refusal(error));
      setBusy(false);
    }
  };
  /** The note's id on the server; a file sync has not taken up yet is synced first. */
  const noteIdOf = async (): Promise<string | null> => {
    if (share) return share.noteId;
    if (!("noteId" in target)) return null;
    const known = sync.serverNoteId(target.noteId);
    if (known !== null) return known;
    await sync.syncNow();
    return sync.serverNoteId(target.noteId);
  };

  const submit = () => {
    if (busy) return;
    const { people, bad } = parsePeople(text);
    if (bad.length > 0) setProblem(t("share.badPeople", { people: bad.join(", ") }));
    else if (people.length === 0) setProblem(t("share.noPeople"));
    else if (share) void invite(people);
    else setConfirming(people);
  };

  const remove = async (person: SharePerson) => {
    if (!share) return;
    setBusy(true);
    setProblem(null);
    try {
      await sync.removeSharePerson(share.id, person.id);
      if (share.people.length === 1) onClose(); // Shared with no one: no longer shared.
    } catch (error) {
      setProblem(refusal(error));
    }
    setBusy(false);
  };

  if (confirming) {
    return (
      <UnencryptedConfirm
        target={target}
        catalog={catalog}
        onConfirm={() => void invite(confirming)}
        onCancel={() => {
          setConfirming(null);
        }}
      />
    );
  }
  return (
    <Dialog
      title={t("share.title", { title: target.title })}
      description={t("share.hint")}
      className="dialog-wide"
      onClose={onClose}
      onSubmit={submit}
      actions={
        <>
          <button type="submit" className="button button-primary" disabled={busy}>
            {t(share ? "share.invite" : "share.next")}
          </button>
          <button type="button" className="button" onClick={onClose}>
            {t(share ? "app.close" : "app.cancel")}
          </button>
        </>
      }
    >
      <label htmlFor={fieldId}>{t("share.people")}</label>
      <input
        id={fieldId}
        type="text"
        inputMode="email"
        autoComplete="off"
        autoCapitalize="none"
        spellCheck={false}
        value={text}
        onChange={(event) => {
          setText(event.target.value);
          setProblem(null);
        }}
      />
      {problem !== null && (
        <p role="alert" className="inline-error">
          {problem}
        </p>
      )}
      {share && (
        <ul className="share-people" aria-label={t("share.with")}>
          {share.people.map((person) => {
            const label = t("share.removePerson", { person: personName(person) });
            return (
              <li key={person.id}>
                <UserIcon />
                <span className="share-person" title={person.email ?? person.userId ?? undefined}>
                  {personName(person)}
                </span>
                <span className="share-state">
                  {t(person.accepted ? "share.accepted" : "share.invited")}
                </span>
                <button
                  type="button"
                  className="icon-button"
                  aria-label={label}
                  title={label}
                  disabled={busy}
                  onClick={() => void remove(person)}
                >
                  <CloseIcon />
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </Dialog>
  );
}

/** What sharing gives up: the server and the people invited can read it from now on. */
function UnencryptedConfirm({
  target,
  catalog,
  onConfirm,
  onCancel,
}: {
  target: ShareTarget;
  catalog: NoteCatalog;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const { secrets } = useSecrets();
  const parts: string[] = [];
  if ("tag" in target) {
    const library = catalog.getSnapshot();
    const notes = library.status === "ready" ? library.notes : [];
    const share = { id: "", noteId: null, tag: target.tag, title: target.title };
    const shared = (secretTags: ReadonlySet<string>) =>
      notes.filter(({ id, tags }) =>
        inShare(share, { id, tags: tags.map((tag) => tag.toLowerCase()) }, secretTags),
      ).length;
    const open = shared(new Set(secrets.tags));
    parts.push(tn("share.confirmTag", open, { tag: target.title }));
    if (open < shared(new Set())) parts.push(t("share.confirmSecret"));
  } else {
    parts.push(t("share.confirmNote", { title: target.title }));
  }
  parts.push(t("share.confirmRest"));
  return (
    <ConfirmDialog
      title={t("share.confirmTitle")}
      message={parts.join("\n\n")}
      confirmLabel={t("share.confirm")}
      onConfirm={onConfirm}
      onCancel={onCancel}
    />
  );
}
