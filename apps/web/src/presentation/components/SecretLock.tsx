import { useId, useMemo, useState, type CSSProperties, type Ref } from "react";
import { PIN_LENGTH, pinMatches, type PinHash } from "../../domain/secret/secrets";
import { openInBrowser } from "../../infrastructure/desktop/desktop";
import { t } from "../i18n/i18n";
import { useSecrets } from "./secrets";

const XML_ESCAPES: Record<string, string> = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "'": "&apos;",
};

/** A stamp is 150 × 32; the tile leaves a gap of 40 between stamps in a row, 28 between rows. */
const TILE_WIDTH = 190;
const ROW_HEIGHT = 60;

/** One flat stamp with `text`, centred on (x, y). */
function stamp(text: string, x: number, y: number): string {
  return (
    `<g transform="translate(${String(x)} ${String(y)})">` +
    `<rect x="-75" y="-16" width="150" height="32" rx="3" stroke-width="2"/>` +
    `<rect x="-71" y="-12" width="142" height="24" rx="2" stroke-width="0.75"/>` +
    `<text y="4.5" text-anchor="middle" stroke="none" fill="#d1242f">${text}</text></g>`
  );
}

/**
 * One tile of the backdrop: pale red stamps with `label`, laid flat like
 * bricks, every other row half a stamp along, so they spread evenly. The
 * second row's stamp straddles the tile's sides, drawn at both, so the tiles
 * join without seams. The cover turns the repeated tile so the stamps rise
 * from the bottom-left corner to the top-right one (`.secret-cover::before`).
 */
export function stampTile(label: string): string {
  const text = label.replace(/[&<>"']/g, (char) => XML_ESCAPES[char] ?? char);
  const half = ROW_HEIGHT / 2;
  const stamps = [
    stamp(text, TILE_WIDTH / 2, half),
    stamp(text, 0, ROW_HEIGHT + half),
    stamp(text, TILE_WIDTH, ROW_HEIGHT + half),
  ];
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" width="${String(TILE_WIDTH)}" height="${String(ROW_HEIGHT * 2)}">` +
    `<g fill="none" stroke="#d1242f" opacity="0.28" font-family="system-ui, sans-serif" ` +
    `font-size="13" font-weight="800" letter-spacing="1.5">${stamps.join("")}</g></svg>`;
  return `url("data:image/svg+xml,${encodeURIComponent(svg)}")`;
}

type PinFieldProps = {
  value: string;
  onChange: (value: string) => void;
  label: string;
  /** Called once all four digits are in. */
  onComplete?: (pin: string) => void;
  autoFocus?: boolean;
  invalid?: boolean;
  describedBy?: string | undefined;
  inputRef?: Ref<HTMLInputElement>;
};

/** Four digits, typed hidden; anything but a digit is dropped. */
export function PinField({
  value,
  onChange,
  label,
  onComplete,
  autoFocus = false,
  invalid = false,
  describedBy,
  inputRef,
}: PinFieldProps) {
  const id = useId();
  return (
    <span className="pin-field">
      <label htmlFor={id} className="pin-label">
        {label}
      </label>
      <input
        ref={inputRef}
        id={id}
        className="pin-input"
        type="password"
        inputMode="numeric"
        autoComplete="off"
        autoFocus={autoFocus}
        maxLength={PIN_LENGTH}
        aria-invalid={invalid}
        aria-describedby={describedBy}
        value={value}
        onChange={(event) => {
          const digits = event.target.value.replace(/\D/g, "").slice(0, PIN_LENGTH);
          onChange(digits);
          if (digits.length === PIN_LENGTH) onComplete?.(digits);
        }}
      />
    </span>
  );
}

/**
 * Asks for the PIN, checked as soon as the fourth digit is typed. A wrong one
 * is cleared with a message; the right one calls `onUnlock`.
 */
export function usePinCheck(pin: PinHash, onUnlock: () => void) {
  const [value, setValue] = useState("");
  const [wrong, setWrong] = useState(false);
  const [checking, setChecking] = useState(false);
  const check = (typed: string) => {
    setChecking(true);
    void pinMatches(typed, pin).then((matches) => {
      setChecking(false);
      if (matches) {
        onUnlock();
      } else {
        setWrong(true);
        setValue("");
      }
    });
  };
  return {
    value,
    wrong,
    checking,
    check,
    onChange: (next: string) => {
      setValue(next);
      if (next !== "") setWrong(false);
    },
  };
}

/**
 * "Forgot the PIN?", on a device that syncs: the PIN comes from the account,
 * so the link opens the account's settings on the site, where it is reset for
 * every device (ADR-035). A device that does not sync has nowhere to reset it,
 * so it shows nothing; Settings warned when the PIN was saved.
 */
export function ForgotPin({ className }: { className: string }) {
  const { resetPage } = useSecrets();
  if (resetPage === null) return null;
  return (
    <p className={className}>
      <button
        type="button"
        className="link-button secret-forgot-link"
        onClick={() => void openInBrowser(resetPage).catch(() => undefined)}
      >
        {t("secret.forgot")}
      </button>
    </p>
  );
}

type SecretLockProps = {
  /** The note's title, which stays visible. */
  title: string;
  pin: PinHash;
  onUnlock: () => void;
};

/**
 * A secret note before its PIN (ADR-034): instead of the note, red stamps
 * over the page and a popup that asks for the PIN. The note itself is not
 * rendered, so nothing of it is on screen or in the page to see.
 */
export function SecretLock({ title, pin, onUnlock }: SecretLockProps) {
  const headingId = useId();
  const messageId = useId();
  const field = usePinCheck(pin, onUnlock);
  const stamp = useMemo(() => stampTile(t("secret.stamp")), []);
  return (
    <article className="note-page secret-page" aria-label={title}>
      <title>{t("app.title", { title })}</title>
      <h1 className="visually-hidden">{title}</h1>
      <div className="secret-cover" style={{ "--secret-stamp": stamp } as CSSProperties}>
        <form
          className="secret-popup"
          aria-labelledby={headingId}
          onSubmit={(event) => {
            event.preventDefault();
            if (field.value.length === PIN_LENGTH) field.check(field.value);
          }}
        >
          <h2 id={headingId} className="secret-popup-title">
            {t("secret.locked")}
          </h2>
          <p id={messageId} className="secret-popup-hint" role={field.wrong ? "alert" : undefined}>
            {field.wrong ? t("secret.wrongPin") : t("secret.enterPin")}
          </p>
          <PinField
            label={t("secret.pin")}
            value={field.value}
            onChange={field.onChange}
            onComplete={field.check}
            invalid={field.wrong}
            describedBy={messageId}
            autoFocus
          />
          <button
            type="submit"
            className="button button-primary"
            disabled={field.checking || field.value.length < PIN_LENGTH}
          >
            {t("secret.show")}
          </button>
          <ForgotPin className="secret-forgot" />
        </form>
      </div>
    </article>
  );
}
