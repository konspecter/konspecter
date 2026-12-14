import { NO_SECRETS, type Secrets } from "./secrets";

/**
 * Synced secrets (ADR-035): the Secrets settings are one record per account
 * on the server, encrypted like a note, so a PIN set on one device is the
 * PIN on every device. The later change wins. The owner can reset a
 * forgotten PIN on the site; the server cannot open the record, so it only
 * marks it, and the devices take it without its PIN.
 */

/** The account's record as the server has it, opened. */
export type RemoteSecrets = {
  /** Null while no device has sent any. */
  readonly secrets: Secrets | null;
  readonly revision: number;
  /** When the owner reset the PIN on the site since the last write (ISO 8601). */
  readonly pinResetAt: string | null;
};

/** The same secrets give the same text: what was last synced is kept as it. */
export function secretsText(secrets: Secrets): string {
  const { tags, hidden, pin, updated } = secrets;
  return JSON.stringify({ tags, hidden, pin, updated });
}

/** The secrets a device takes from the server's record: without the PIN after a reset. */
export function takenSecrets(remote: RemoteSecrets): Secrets {
  const secrets = remote.secrets ?? NO_SECRETS;
  return remote.pinResetAt === null ? secrets : { ...secrets, pin: null };
}

function time(value: string | null): number {
  const parsed = value === null ? Number.NaN : Date.parse(value);
  return Number.isNaN(parsed) ? Number.NEGATIVE_INFINITY : parsed;
}

/**
 * A change here and one on the server since the device last synced: the
 * later wins, a tie going to the server's, which the other devices already
 * have. A PIN reset counts as a change when it was made. A local version
 * that wins over a reset still loses its PIN: the reset was meant for it.
 */
export function settleSecrets(
  local: Secrets,
  remote: RemoteSecrets,
): { readonly take: "remote" } | { readonly push: Secrets } {
  const remoteAt = Math.max(time(remote.secrets?.updated ?? null), time(remote.pinResetAt));
  if (time(local.updated) <= remoteAt) return { take: "remote" };
  return { push: remote.pinResetAt === null ? local : { ...local, pin: null } };
}
