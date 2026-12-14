import { useId, useState, type SyntheticEvent } from "react";
import {
  hashPin,
  isPin,
  pinMatches,
  secretTagName,
  type PinHash,
  type Secrets,
} from "../../domain/secret/secrets";
import { useErrorMessage } from "../hooks/use-error-message";
import { t } from "../i18n/i18n";
import { ForgotPin, PinField, usePinCheck } from "./SecretLock";

type SecretSettingsProps = {
  secrets: Secrets;
  onSave: (secrets: Secrets) => Promise<void>;
};

/**
 * Settings → Secrets (ADR-034): the PIN, the secret tags and whether they are
 * hidden in navigation. Once a PIN is set, the rest opens with it, so that
 * whoever sits at the screen cannot simply untick a tag; changing the PIN
 * asks for the current one.
 */
export function SecretSettings({ secrets, onSave }: SecretSettingsProps) {
  // Open after the PIN is typed here (or first set), for this visit to Settings.
  const [open, setOpen] = useState(false);
  const [failure, setFailure] = useState<unknown>(null);
  const failureText = useErrorMessage(failure);
  const save = (next: Secrets): Promise<void> => {
    setFailure(null);
    return onSave(next).catch((error: unknown) => {
      setFailure(error);
      throw error;
    });
  };

  let content;
  if (secrets.pin === null) {
    content = (
      <NewPin
        onSave={async (pin) => {
          await save({ ...secrets, pin });
          setOpen(true);
        }}
      />
    );
  } else if (!open) {
    content = (
      <Unlock
        pin={secrets.pin}
        onUnlock={() => {
          setOpen(true);
        }}
      />
    );
  } else {
    content = (
      <>
        <SecretTags
          tags={secrets.tags}
          onChange={(tags) => {
            save({ ...secrets, tags }).catch(() => undefined);
          }}
        />
        <HideInNavigation
          hidden={secrets.hidden}
          onChange={(hidden) => {
            save({ ...secrets, hidden }).catch(() => undefined);
          }}
        />
        <ChangePin pin={secrets.pin} onSave={(pin) => save({ ...secrets, pin })} />
        <div className="setting setting-row">
          <span className="setting-label">{t("secrets.locked")}</span>
          <div className="setting-control">
            <button
              type="button"
              className="button"
              onClick={() => {
                setOpen(false);
              }}
            >
              {t("secrets.fold")}
            </button>
          </div>
        </div>
      </>
    );
  }
  return (
    <>
      <div className="setting-block">
        <p className="setting-hint">{t("secrets.intro")}</p>
      </div>
      {content}
      {failureText !== null && (
        <div className="setting-block">
          <p role="alert" className="inline-error">
            {t("settings.saveFailed", { error: failureText })}
          </p>
        </div>
      )}
    </>
  );
}

/** The PIN typed here opens the section. */
function Unlock({ pin, onUnlock }: { pin: PinHash; onUnlock: () => void }) {
  const hintId = useId();
  const field = usePinCheck(pin, onUnlock);
  return (
    <div className="setting setting-row">
      <span className="setting-label">{t("secrets.locked")}</span>
      <p id={hintId} className="setting-hint" role={field.wrong ? "alert" : undefined}>
        {field.wrong ? t("secret.wrongPin") : t("secret.enterPin")}
      </p>
      <div className="setting-control">
        <PinField
          label={t("secrets.pin")}
          value={field.value}
          onChange={field.onChange}
          onComplete={field.check}
          invalid={field.wrong}
          describedBy={hintId}
        />
      </div>
      <ForgotPin className="setting-hint" />
    </div>
  );
}

/** A new PIN, typed twice. */
function NewPin({ onSave }: { onSave: (pin: PinHash) => Promise<void> }) {
  const [pin, setPin] = useState("");
  const [repeat, setRepeat] = useState("");
  const [differ, setDiffer] = useState(false);
  const [busy, setBusy] = useState(false);
  const submit = (event: SyntheticEvent) => {
    event.preventDefault();
    if (!isPin(pin)) return;
    if (pin !== repeat) {
      setDiffer(true);
      return;
    }
    setBusy(true);
    void hashPin(pin)
      .then(onSave)
      .catch(() => undefined)
      .finally(() => {
        setBusy(false);
      });
  };
  return (
    <form className="setting setting-row" onSubmit={submit}>
      <span className="setting-label">{t("secrets.pin")}</span>
      <p className="setting-hint" role={differ ? "alert" : undefined}>
        {differ ? t("secrets.pinsDiffer") : t("secrets.pinHint")}
      </p>
      <div className="setting-control pin-fields">
        <PinField
          label={t("secrets.newPin")}
          value={pin}
          onChange={(value) => {
            setPin(value);
            setDiffer(false);
          }}
        />
        <PinField
          label={t("secrets.repeatPin")}
          value={repeat}
          onChange={(value) => {
            setRepeat(value);
            setDiffer(false);
          }}
        />
        <button type="submit" className="button" disabled={busy || !isPin(pin) || !isPin(repeat)}>
          {t("secrets.setPin")}
        </button>
      </div>
    </form>
  );
}

/** A new PIN in place of the current one, which has to be typed first. */
function ChangePin({ pin, onSave }: { pin: PinHash; onSave: (pin: PinHash) => Promise<void> }) {
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [repeat, setRepeat] = useState("");
  const [problem, setProblem] = useState<"wrong" | "differ" | null>(null);
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);
  const submit = (event: SyntheticEvent) => {
    event.preventDefault();
    if (next !== repeat) {
      setProblem("differ");
      return;
    }
    setBusy(true);
    void (async () => {
      try {
        if (!(await pinMatches(current, pin))) {
          setProblem("wrong");
          setCurrent("");
          return;
        }
        await onSave(await hashPin(next));
        setCurrent("");
        setNext("");
        setRepeat("");
        setSaved(true);
      } catch {
        // The section reports a failed save.
      } finally {
        setBusy(false);
      }
    })();
  };
  const typed = (set: (value: string) => void) => (value: string) => {
    set(value);
    setProblem(null);
    setSaved(false);
  };
  const hint =
    problem === "wrong"
      ? t("secrets.wrongPin")
      : problem === "differ"
        ? t("secrets.pinsDiffer")
        : saved
          ? t("secrets.pinSaved")
          : null;
  return (
    <form className="setting setting-row" onSubmit={submit}>
      <span className="setting-label">{t("secrets.changePin")}</span>
      {hint !== null && (
        <p className="setting-hint" role={problem ? "alert" : "status"}>
          {hint}
        </p>
      )}
      <div className="setting-control pin-fields">
        <PinField label={t("secrets.currentPin")} value={current} onChange={typed(setCurrent)} />
        <PinField label={t("secrets.newPin")} value={next} onChange={typed(setNext)} />
        <PinField label={t("secrets.repeatPin")} value={repeat} onChange={typed(setRepeat)} />
        <button
          type="submit"
          className="button"
          disabled={busy || !isPin(current) || !isPin(next) || !isPin(repeat)}
        >
          {t("secrets.changePin")}
        </button>
      </div>
    </form>
  );
}

/** The secret tags, each removable, and a field to add one. */
function SecretTags({
  tags,
  onChange,
}: {
  tags: readonly string[];
  onChange: (tags: readonly string[]) => void;
}) {
  const fieldId = useId();
  const hintId = useId();
  const [draft, setDraft] = useState("");
  const [bad, setBad] = useState(false);
  const add = (event: SyntheticEvent) => {
    event.preventDefault();
    const name = secretTagName(draft);
    if (name === null) {
      setBad(true);
      return;
    }
    if (!tags.includes(name)) onChange([...tags, name]);
    setDraft("");
  };
  return (
    <section className="setting-block" aria-labelledby={`${fieldId}-heading`}>
      <h3 id={`${fieldId}-heading`} className="setting-heading">
        {t("secrets.tags")}
      </h3>
      <p id={hintId} className="setting-hint" role={bad ? "alert" : undefined}>
        {bad ? t("secrets.badTag") : t("secrets.tagsHint")}
      </p>
      {tags.length === 0 ? (
        <p className="setting-hint">{t("secrets.noTags")}</p>
      ) : (
        <ul className="secret-tags" aria-label={t("secrets.tags")}>
          {tags.map((tag) => (
            <li key={tag} className="secret-tag">
              <span>#{tag}</span>
              <button
                type="button"
                className="secret-tag-remove"
                aria-label={t("secrets.removeTag", { tag })}
                onClick={() => {
                  onChange(tags.filter((each) => each !== tag));
                }}
              >
                ×
              </button>
            </li>
          ))}
        </ul>
      )}
      <form className="secret-tag-form" onSubmit={add}>
        <label htmlFor={fieldId} className="visually-hidden">
          {t("secrets.tagLabel")}
        </label>
        <input
          id={fieldId}
          type="text"
          placeholder="#secret"
          autoCapitalize="off"
          autoCorrect="off"
          spellCheck={false}
          enterKeyHint="done"
          aria-invalid={bad}
          aria-describedby={hintId}
          value={draft}
          onChange={(event) => {
            setDraft(event.target.value);
            setBad(false);
          }}
        />
        <button type="submit" className="button" disabled={draft.trim() === ""}>
          {t("secrets.add")}
        </button>
      </form>
    </section>
  );
}

function HideInNavigation({
  hidden,
  onChange,
}: {
  hidden: boolean;
  onChange: (hidden: boolean) => void;
}) {
  const id = useId();
  const hintId = useId();
  return (
    <div className="setting setting-row">
      <label htmlFor={id} className="setting-label">
        {t("secrets.hidden")}
      </label>
      <p id={hintId} className="setting-hint">
        {t("secrets.hiddenHint")}
      </p>
      <div className="setting-control">
        <input
          id={id}
          type="checkbox"
          className="setting-checkbox"
          aria-describedby={hintId}
          checked={hidden}
          onChange={(event) => {
            onChange(event.target.checked);
          }}
        />
      </div>
    </div>
  );
}
