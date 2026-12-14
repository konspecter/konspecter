import { Form } from "react-router";
import { FormMessage, Submit, type FormError } from "./auth-form";
import { useLocale, useT } from "./i18n/i18n";

/**
 * The account's Secrets settings as the site sees them (ADR-035): whether a
 * device has synced any, and whether the PIN was reset since. The site
 * cannot read them: they are encrypted like the conspects.
 */
export interface AccountSecrets {
  readonly synced: boolean;
  /** When the PIN was reset, until a device sets a new one. */
  readonly pinResetAt: string | null;
}

/** `GET /api/secrets`; null when the answer says nothing (an error, an older server). */
export function parseSecrets(value: unknown): AccountSecrets | null {
  if (typeof value !== "object" || value === null) return null;
  const { revision, pin_reset_at: pinResetAt } = value as Record<string, unknown>;
  if (typeof revision !== "number") return null;
  return {
    synced: revision > 0,
    pinResetAt: typeof pinResetAt === "string" ? pinResetAt : null,
  };
}

/**
 * Settings → Secrets: resetting a forgotten PIN for secret conspects. Being
 * signed in here proves the account is the owner's, so no PIN is asked:
 * every device drops it, and a new one is set on any of them. A plain form.
 */
export function SecretsSection({
  secrets,
  error,
  reset,
}: {
  secrets: AccountSecrets | null;
  error: FormError | null;
  /** The PIN was reset just now. */
  reset: boolean;
}) {
  const { t } = useT();
  const locale = useLocale();
  let content;
  if (!secrets) {
    content = <p className="inline-error">{t("settings.secrets.failed")}</p>;
  } else if (!secrets.synced) {
    content = <p className="settings-empty">{t("settings.secrets.none")}</p>;
  } else if (secrets.pinResetAt !== null) {
    content = (
      <>
        <FormMessage notice={reset ? t("settings.secrets.done") : null} />
        <p className="settings-text">
          {t("settings.secrets.wasReset", { date: longDay(secrets.pinResetAt, locale) })}
        </p>
      </>
    );
  } else {
    content = (
      <Form method="post" className="settings-form">
        <FormMessage error={error} />
        <div className="actions">
          <Submit intent="reset-pin" primary={false}>
            {t("settings.secrets.reset")}
          </Submit>
        </div>
      </Form>
    );
  }
  return (
    <section className="settings-section" id="secrets" aria-labelledby="secrets-heading">
      <h2 id="secrets-heading">{t("settings.secrets.title")}</h2>
      <p className="settings-text">{t("settings.secrets.lead")}</p>
      {content}
    </section>
  );
}

/** A date as "October 15, 2026", in UTC as the server renders it. */
function longDay(value: string, locale: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat(locale, { dateStyle: "long", timeZone: "UTC" }).format(date);
}
