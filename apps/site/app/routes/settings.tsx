import { richText } from "@konspecter/i18n/rich";
import { useEffect, useId, useRef, useState } from "react";
import {
  data,
  Form,
  Link,
  redirect,
  useActionData,
  useLoaderData,
  useLocation,
  useNavigate,
  useNavigation,
  useSearchParams,
} from "react-router";
import { requireUser, signInPath } from "../account.server";
import { callApi, withCookies, type ApiResult } from "../api.server";
import { Field, FormMessage, formError, Submit, textField, type FormError } from "../auth-form";
import { startCheckout, startTrial } from "../checkout.server";
import { ConnectApp, parseConnectCode, type ConnectCode } from "../connect-app";
import { connectedDevices, parseDevices, timeAgo, type Device } from "../devices";
import { Encryption } from "../encryption";
import { useLocale, useT } from "../i18n/i18n";
import { homePath, readPreferences } from "../preferences.server";
import { forgetKey, forgetKeyThenSubmit } from "../remembered-key";
import { parseSecrets, SecretsSection } from "../secrets-section";
import {
  encryptedOf,
  parseBilling,
  parsePlans,
  setupStep,
  syncWorks,
  type Billing,
} from "../subscription";
import { SubscriptionSection } from "../subscription-section";
import type { Route } from "./+types/settings";

/**
 * The account's settings: its name, the subscription (where sync is paid),
 * connecting an app by QR code, the connected devices (each can be
 * disconnected: it stops syncing and keeps its conspects; or disconnected
 * and wiped, after a dialog, so it erases them the next time it goes online;
 * no new one is connected while the account does not sync), encryption,
 * resetting the secrets PIN, and deleting the account. Plain forms, so the page works without JavaScript,
 * except the encryption, which runs in the browser (encryption.tsx).
 */

interface AccountData {
  readonly email: string;
  readonly name: string;
  readonly recentSignIn: boolean;
}

function parseAccount(value: unknown): AccountData | null {
  if (typeof value !== "object" || value === null) return null;
  const { email, name, recent_sign_in: recent } = value as Record<string, unknown>;
  if (typeof email !== "string") return null;
  return { email, name: typeof name === "string" ? name : "", recentSignIn: recent === true };
}

/** A signed-out visitor (or an expired session) goes to sign in and comes back. */
function signInAgainOn401(request: Request, result: ApiResult<unknown>): void {
  if (result.status === 401) throw redirect(signInPath(request));
}

export async function loader({ request, context }: Route.LoaderArgs) {
  const { id } = requireUser(request, context);
  const { locale } = readPreferences(request);
  const [account, devices, billing, plans, keys, secrets] = await Promise.all([
    callApi(request, "/api/account"),
    callApi(request, "/api/devices"),
    callApi(request, `/api/subscription?locale=${locale}`),
    callApi(request, `/api/billing/plans?locale=${locale}`),
    callApi(request, "/api/keys"),
    callApi(request, "/api/secrets"),
  ]);
  signInAgainOn401(request, account);
  const parsed = parseAccount(account.data);
  if (!parsed) throw data("The account could not be loaded", { status: 503 });
  const subscription = parseBilling(billing.data);
  const parsedDevices = parseDevices(devices.data);
  const now = Date.now();
  return {
    account: { id, ...parsed },
    devices: parsedDevices,
    devicesFailed: devices.error !== null,
    // Whether a device synced its Secrets settings, to reset their PIN.
    secrets: parseSecrets(secrets.data),
    // No app is connected while the account does not sync; null when not known.
    syncing: syncWorks(billing.data, now),
    // What is left to set up before sync runs, said once it is paid.
    setup: setupStep(
      encryptedOf(keys),
      devices.error ? null : connectedDevices(parsedDevices).length,
    ),
    // Shown only where sync is paid.
    billing: subscription?.paid ? subscription : null,
    gateways: parsePlans(plans.data).gateways,
    // The plan chosen on the home page before signing in.
    plan: new URL(request.url).searchParams.get("plan") ?? "",
    // A period paid once, renewed from its email: Auto renew starts unticked.
    autoRenew: new URL(request.url).searchParams.get("renew") !== "once",
    // The trial asked for on the home page before signing in.
    trial: new URL(request.url).searchParams.get("trial") === "1",
    now,
  };
}

type Intent =
  | "rename"
  | "connect"
  | "disconnect"
  | "wipe"
  | "forget"
  | "delete"
  | "reset-pin"
  | "subscribe"
  | "trial"
  | "cancel"
  | "resume";

interface ActionResult {
  readonly intent: Intent;
  readonly error: FormError | null;
  /** The disconnected device's name, for the notice. */
  readonly disconnected?: string;
  /** The name of the device disconnected to be wiped, for the notice. */
  readonly wiped?: string;
  /** The name of the device waiting to be wiped that was removed from the list. */
  readonly forgotten?: string;
  /** The code to connect an app with. */
  readonly connect?: ConnectCode;
  /** Where to pay for the subscription just started. */
  readonly redirectUrl?: string;
}

function failed(intent: Intent, result: ApiResult<unknown>) {
  const error = result.error ?? { code: "internal" };
  return data<ActionResult>(
    { intent, error: formError(error.code, result.retryAfter) },
    result.status,
  );
}

export async function action({ request }: Route.ActionArgs) {
  const form = await request.formData();
  const intent = textField(form, "intent");

  if (intent === "rename") {
    const result = await callApi(request, "/api/account", {
      method: "PATCH",
      body: { name: textField(form, "name") },
    });
    signInAgainOn401(request, result);
    if (result.error) return failed("rename", result);
    return { intent: "rename", error: null } satisfies ActionResult;
  }

  if (intent === "connect") {
    // The content key, sealed in the browser for the app, when it remembers the key.
    const keyId = textField(form, "key_id");
    const sealedKey = textField(form, "sealed_key");
    const result = await callApi(request, "/api/devices/connect-codes", {
      method: "POST",
      ...(keyId && sealedKey ? { body: { key_id: keyId, sealed_key: sealedKey } } : {}),
    });
    signInAgainOn401(request, result);
    const code = parseConnectCode(result.data);
    if (result.error || !code) return failed("connect", result);
    return { intent: "connect", error: null, connect: code } satisfies ActionResult;
  }

  if (intent === "reset-pin") {
    const result = await callApi(request, "/api/secrets/reset-pin", { method: "POST" });
    signInAgainOn401(request, result);
    if (result.error) return failed("reset-pin", result);
    return { intent: "reset-pin", error: null } satisfies ActionResult;
  }

  if (intent === "disconnect") {
    const id = textField(form, "id");
    const result = await callApi(request, `/api/devices/${encodeURIComponent(id)}`, {
      method: "DELETE",
    });
    signInAgainOn401(request, result);
    // Already gone (another tab) is as good as done.
    if (result.error && result.status !== 404) return failed("disconnect", result);
    return {
      intent: "disconnect",
      error: null,
      disconnected: textField(form, "name"),
    } satisfies ActionResult;
  }

  if (intent === "wipe") {
    const id = textField(form, "id");
    const result = await callApi(request, `/api/devices/${encodeURIComponent(id)}?wipe=true`, {
      method: "DELETE",
    });
    signInAgainOn401(request, result);
    // Not "already gone": a device disconnected without the wipe would keep its conspects.
    if (result.error) return failed("wipe", result);
    return { intent: "wipe", error: null, wiped: textField(form, "name") } satisfies ActionResult;
  }

  if (intent === "forget") {
    const id = textField(form, "id");
    const result = await callApi(request, `/api/devices/${encodeURIComponent(id)}/wipe`, {
      method: "DELETE",
    });
    signInAgainOn401(request, result);
    // Already gone (it said it is wiped, or another tab) is as good as done.
    if (result.error && result.status !== 404) return failed("forget", result);
    return {
      intent: "forget",
      error: null,
      forgotten: textField(form, "name"),
    } satisfies ActionResult;
  }

  if (intent === "subscribe") {
    const { url, result } = await startCheckout(request, form);
    signInAgainOn401(request, result);
    if (!url) return failed("subscribe", result);
    return { intent: "subscribe", error: null, redirectUrl: url } satisfies ActionResult;
  }

  if (intent === "trial") {
    const result = await startTrial(request);
    signInAgainOn401(request, result);
    if (result.error) return failed("trial", result);
    // Off the link that asked for it, so a reload starts nothing.
    return redirect("/settings#subscription");
  }

  if (intent === "cancel" || intent === "resume") {
    const result = await callApi(request, `/api/subscription/${intent}`, { method: "POST" });
    signInAgainOn401(request, result);
    if (result.error) return failed(intent, result);
    return { intent, error: null } satisfies ActionResult;
  }

  if (intent === "delete") {
    const result = await callApi(request, "/api/account", {
      method: "DELETE",
      body: { email: textField(form, "email").trim() },
    });
    signInAgainOn401(request, result);
    if (result.error) return failed("delete", result);
    return redirect(homePath(request), { headers: withCookies(result.cookies) });
  }

  return data<ActionResult>({ intent: "rename", error: { code: "invalid_request" } }, 400);
}

export default function Settings() {
  const { t } = useT();
  const {
    account,
    devices,
    devicesFailed,
    secrets,
    syncing,
    setup,
    billing,
    gateways,
    plan,
    autoRenew,
    trial,
    now,
  } = useLoaderData<typeof loader>();
  const result = useActionData<ActionResult>();
  // Checking for a connected app reloads all this every few seconds: an answer
  // that fails then keeps what the page showed, not to blink an error or a state.
  const shownDevices = useLastKnown(devicesFailed ? null : devices);
  const connected = shownDevices ? connectedDevices(shownDevices) : null;
  // The device whose wipe the dialog asks about (a link, so it works without JavaScript).
  const [searchParams] = useSearchParams();
  const wipeAsked = searchParams.get("wipe");
  const syncs = useLastKnown(syncing) ?? true;
  const errorOf = (intent: Intent) => (result?.intent === intent ? result.error : null);
  const billingIntent =
    result?.intent === "subscribe" ||
    result?.intent === "trial" ||
    result?.intent === "cancel" ||
    result?.intent === "resume";

  return (
    <section className="settings-page site-frame" aria-labelledby="settings-title">
      <title>{`${t("settings.title")} · Konspecter`}</title>
      <header className="settings-head">
        <h1 id="settings-title">{t("settings.title")}</h1>
        <p className="settings-lead">
          {richText(t(account.name ? "settings.leadNamed" : "settings.lead"), {
            name: account.name,
            email: <strong className="auth-email">{account.email}</strong>,
          })}
        </p>
        <AccountId id={account.id} />
      </header>
      <SectionNav billing={billing} devices={connected ? connected.length : null} />
      <div className="settings-body">
        {billing && (
          <SubscriptionSection
            billing={billing}
            gateways={gateways}
            plan={plan}
            autoRenew={autoRenew}
            startTrial={trial}
            setup={setup}
            now={now}
            error={billingIntent ? result.error : null}
            notice={
              result?.error
                ? null
                : result?.intent === "cancel"
                  ? t("subscription.done.cancel")
                  : result?.intent === "resume"
                    ? t("subscription.done.resume")
                    : null
            }
            redirectUrl={result?.redirectUrl ?? null}
          />
        )}

        <section className="settings-section" id="encryption" aria-labelledby="encryption-heading">
          <h2 id="encryption-heading">{t("encryption.title")}</h2>
          <p className="settings-text">{t("encryption.lead")}</p>
          <Encryption account={account.email} />
        </section>

        <section className="settings-section" id="connect" aria-labelledby="connect-heading">
          <h2 id="connect-heading">{t("settings.connect.title")}</h2>
          <p className="settings-text">{t("settings.connect.lead")}</p>
          {!syncs && <p className="settings-empty">{t("settings.connect.inactive")}</p>}
          <ConnectApp
            account={account.email}
            code={result?.connect ?? null}
            error={errorOf("connect")}
            devices={connected ?? connectedDevices(devices)}
            disabled={!syncs}
          />
        </section>

        <section className="settings-section" id="devices" aria-labelledby="devices-heading">
          <h2 id="devices-heading">{t("settings.devices.title")}</h2>
          <p className="settings-text">{t("settings.devices.lead")}</p>
          <FormMessage
            error={errorOf("disconnect") ?? errorOf("wipe") ?? errorOf("forget")}
            notice={
              result?.disconnected !== undefined
                ? t("settings.devices.disconnected", { name: result.disconnected })
                : result?.wiped !== undefined
                  ? t("settings.devices.wiped", { name: result.wiped })
                  : result?.forgotten !== undefined
                    ? t("settings.devices.forgotten", { name: result.forgotten })
                    : null
            }
          />
          {!shownDevices ? (
            <p className="inline-error">{t("settings.devices.failed")}</p>
          ) : shownDevices.length === 0 ? (
            syncs && <p className="settings-empty">{t("settings.devices.empty")}</p>
          ) : (
            <ul className="device-list" aria-labelledby="devices-heading">
              {shownDevices.map((device) => (
                <DeviceRow
                  key={device.id}
                  device={device}
                  now={now}
                  confirmWipe={wipeAsked === device.id}
                />
              ))}
            </ul>
          )}
        </section>

        <SecretsSection
          secrets={secrets}
          error={errorOf("reset-pin")}
          reset={result?.intent === "reset-pin" && !result.error}
        />

        <section className="settings-section" id="name" aria-labelledby="name-heading">
          <h2 id="name-heading">{t("settings.name.title")}</h2>
          <Form method="post" className="settings-form">
            <Field
              label={t("settings.name.label")}
              hint={t("settings.name.hint")}
              name="name"
              autoComplete="name"
              maxLength={100}
              defaultValue={account.name}
            />
            <FormMessage
              error={errorOf("rename")}
              notice={
                result?.intent === "rename" && !result.error ? t("settings.name.saved") : null
              }
            />
            <div className="actions">
              <Submit intent="rename" primary={false}>
                {t("settings.name.save")}
              </Submit>
            </div>
          </Form>
        </section>

        <section
          className="settings-section settings-danger"
          id="delete"
          aria-labelledby="delete-heading"
        >
          <h2 id="delete-heading">{t("settings.delete.title")}</h2>
          <p className="settings-text">{t("settings.delete.lead")}</p>
          {account.recentSignIn ? (
            <Form
              method="post"
              className="settings-form"
              onSubmit={() => {
                void forgetKey();
              }}
            >
              <Field
                label={t("settings.delete.label", { email: account.email })}
                name="email"
                type="email"
                autoComplete="off"
                required
              />
              <FormMessage error={errorOf("delete")} />
              <div className="actions">
                <DangerSubmit>{t("settings.delete.submit")}</DangerSubmit>
              </div>
            </Form>
          ) : (
            // Signing in again starts a fresh session, which may delete the account.
            <form
              method="post"
              action="/logout"
              className="settings-form"
              onSubmit={forgetKeyThenSubmit}
            >
              <input type="hidden" name="next" value="/login?next=%2Fsettings%23delete" />
              <p className="settings-text">{t("settings.delete.signInAgain")}</p>
              <div className="actions">
                <button type="submit" className="button">
                  {t("settings.delete.signInAgainButton")}
                </button>
              </div>
            </form>
          )}
        </section>
      </div>
    </section>
  );
}

/**
 * The sections, to jump to, beside them on a wide screen: each with how it
 * stands where that says something (the sync's state, how many devices).
 */
function SectionNav({ billing, devices }: { billing: Billing | null; devices: number | null }) {
  const { t } = useT();
  const locale = useLocale();
  const access = billing?.access;
  const until = access?.until ? shortDay(access.until, locale) : "";
  const subscription =
    access && access.state !== "free"
      ? access.state === "trialing" || access.state === "granted" || access.state === "canceled"
        ? t(`settings.status.${access.state}`, { date: until })
        : t(`settings.status.${access.state}`)
      : null;
  const items: { id: string; label: string; status?: string | null; tone?: string }[] = [
    ...(billing
      ? [
          {
            id: "subscription",
            label: t("subscription.title"),
            status: subscription,
            tone: access?.state === "past_due" || access?.state === "expired" ? "warn" : "ok",
          },
        ]
      : []),
    { id: "encryption", label: t("encryption.title") },
    { id: "connect", label: t("settings.connect.title") },
    {
      id: "devices",
      label: t("settings.devices.title"),
      status: devices === null ? null : String(devices),
    },
    { id: "secrets", label: t("settings.secrets.title") },
    { id: "name", label: t("settings.name.title") },
    { id: "delete", label: t("settings.delete.title"), tone: "danger" },
  ];
  return (
    <nav className="settings-nav" aria-label={t("settings.sections")}>
      <ul>
        {items.map((item) => (
          <li key={item.id}>
            <a href={`#${item.id}`} className={item.tone === "danger" ? "is-danger" : undefined}>
              <span>{item.label}</span>
              {item.status && (
                <span className={`settings-nav-status is-${item.tone ?? "plain"}`}>
                  {item.status}
                </span>
              )}
            </a>
          </li>
        ))}
      </ul>
    </nav>
  );
}

/** The value, or while it is null, the last one that was not. */
function useLastKnown<T>(value: T | null): T | null {
  const [known, setKnown] = useState(value);
  if (value !== null && value !== known) setKnown(value);
  return value ?? known;
}

/** A date as "Oct 15", in UTC as the server renders it. */
function shortDay(value: string, locale: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat(locale, {
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  }).format(date);
}

/**
 * A device: Disconnect at once, or Disconnect and wipe, which asks first in a
 * dialog. One waiting to wipe itself can only be removed from the list (for
 * one that never comes online again), which withdraws the wipe.
 */
function DeviceRow({
  device,
  now,
  confirmWipe,
}: {
  device: Device;
  now: number;
  confirmWipe: boolean;
}) {
  const { t } = useT();
  const locale = useLocale();
  const navigation = useNavigation();
  const { pathname } = useLocation();
  const busyWith = (intent: Intent) =>
    navigation.state === "submitting" &&
    navigation.formData?.get("intent") === intent &&
    navigation.formData.get("id") === device.id;
  const platform = t(`device.platform.${device.platform}`);
  const activity = device.wipeRequestedAt
    ? t("settings.devices.waitingToWipe", { when: timeAgo(device.wipeRequestedAt, now, locale) })
    : device.lastSyncAt
      ? t("settings.devices.lastSynced", { when: timeAgo(device.lastSyncAt, now, locale) })
      : device.lastUsedAt
        ? t("settings.devices.lastActive", { when: timeAgo(device.lastUsedAt, now, locale) })
        : t("settings.devices.connected", { when: timeAgo(device.createdAt, now, locale) });
  return (
    <li className="device">
      <div className="device-about">
        <p className="device-name">{device.name}</p>
        <p className="device-meta">
          {device.clientVersion
            ? t("settings.devices.platformVersion", { platform, version: device.clientVersion })
            : platform}
        </p>
        <p className="device-meta">{activity}</p>
      </div>
      {device.wipeRequestedAt ? (
        <div className="device-actions">
          <Form method="post">
            <input type="hidden" name="id" value={device.id} />
            <input type="hidden" name="name" value={device.name} />
            <button
              type="submit"
              name="intent"
              value="forget"
              className="button"
              disabled={navigation.state === "submitting"}
              aria-label={t("settings.devices.forgetNamed", { name: device.name })}
            >
              {busyWith("forget") ? t("auth.working") : t("settings.devices.forget")}
            </button>
          </Form>
        </div>
      ) : (
        <div className="device-actions">
          <Form method="post">
            <input type="hidden" name="id" value={device.id} />
            <input type="hidden" name="name" value={device.name} />
            <button
              type="submit"
              name="intent"
              value="disconnect"
              className="button"
              disabled={navigation.state === "submitting"}
              aria-label={t("settings.devices.disconnectNamed", { name: device.name })}
            >
              {busyWith("disconnect") ? t("auth.working") : t("settings.devices.disconnect")}
            </button>
          </Form>
          <Link
            to={{ pathname, search: `?wipe=${encodeURIComponent(device.id)}`, hash: "#devices" }}
            preventScrollReset
            className="button button-danger"
            aria-label={t("settings.devices.wipeNamed", { name: device.name })}
          >
            {t("settings.devices.wipe")}
          </Link>
          {confirmWipe && <WipeDialog device={device} />}
        </div>
      )}
    </li>
  );
}

/**
 * Asks before a device is disconnected and wiped, naming it and saying what
 * goes. Rendered open by the server, a plain box without JavaScript; with it,
 * a modal dialog in the app's look (dialog.css): Wipe first, with the focus,
 * then Cancel; Escape goes back to the list.
 */
function WipeDialog({ device }: { device: Device }) {
  const { t } = useT();
  const navigation = useNavigation();
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const textId = useId();
  const back = { pathname, hash: "#devices" };
  const busy = navigation.state === "submitting" && navigation.formData?.get("intent") === "wipe";

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog || typeof dialog.showModal !== "function") return;
    dialog.close();
    dialog.showModal();
  }, []);

  return (
    <dialog
      ref={ref}
      open
      className="dialog wipe-dialog"
      aria-labelledby={titleId}
      aria-describedby={textId}
      onCancel={(event) => {
        event.preventDefault();
        void navigate(back, { replace: true, preventScrollReset: true });
      }}
    >
      <div className="dialog-header">
        <h3 id={titleId} className="dialog-title">
          {t("settings.devices.wipeTitle", { name: device.name })}
        </h3>
      </div>
      <div className="dialog-body">
        <p id={textId} className="dialog-message">
          {t("settings.devices.wipeText", { name: device.name })}
        </p>
      </div>
      <Form method="post" action={pathname} className="dialog-actions">
        <input type="hidden" name="id" value={device.id} />
        <input type="hidden" name="name" value={device.name} />
        <button
          type="submit"
          name="intent"
          value="wipe"
          className="button button-danger"
          disabled={navigation.state === "submitting"}
          autoFocus
        >
          {busy ? t("auth.working") : t("settings.devices.wipeConfirm")}
        </button>
        <Link to={back} replace preventScrollReset className="button">
          {t("settings.devices.wipeCancel")}
        </Link>
      </Form>
    </dialog>
  );
}

function DangerSubmit({ children }: { children: string }) {
  const { t } = useT();
  const navigation = useNavigation();
  const busy = navigation.state === "submitting" && navigation.formData?.get("intent") === "delete";
  return (
    <button
      type="submit"
      name="intent"
      value="delete"
      className="button button-danger"
      disabled={navigation.state === "submitting"}
    >
      {busy ? t("auth.working") : children}
    </button>
  );
}

/** The account's id, which others can share conspects with (ADR-036), and a button to copy it. */
function AccountId({ id }: { id: string }) {
  const { t } = useT();
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(id);
      setCopied(true);
    } catch {
      // No clipboard (a site without HTTPS): the id is there to select.
    }
  };
  return (
    <p className="settings-account-id">
      {t("settings.accountId")} <code>{id}</code>{" "}
      <button type="button" className="button" onClick={() => void copy()}>
        {copied ? t("encryption.copied") : t("encryption.copy")}
      </button>
    </p>
  );
}
