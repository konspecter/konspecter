import { describe, expect, it } from "vitest";
import { NO_SECRETS, type Secrets } from "./secrets";
import { secretsText, settleSecrets, takenSecrets, type RemoteSecrets } from "./synced";

const PIN = { salt: "0a", hash: "ff" };

function secrets(updated: string | null, changes: Partial<Secrets> = {}): Secrets {
  return { tags: ["secret"], hidden: false, pin: PIN, updated, ...changes };
}

function remote(value: Secrets | null, pinResetAt: string | null = null): RemoteSecrets {
  return { secrets: value, revision: 3, pinResetAt };
}

describe("secretsText", () => {
  it("is the same for the same secrets, whatever their keys' order", () => {
    const a = secrets("2026-12-14T10:00:00.000Z");
    const b: Secrets = { updated: a.updated, pin: a.pin, hidden: a.hidden, tags: a.tags };
    expect(secretsText(a)).toBe(secretsText(b));
    expect(secretsText(a)).not.toBe(secretsText({ ...a, hidden: true }));
  });
});

describe("takenSecrets", () => {
  it("takes the server's secrets, or none", () => {
    expect(takenSecrets(remote(secrets("2026-12-14T10:00:00.000Z")))).toEqual(
      secrets("2026-12-14T10:00:00.000Z"),
    );
    expect(takenSecrets(remote(null))).toEqual(NO_SECRETS);
  });

  it("drops the PIN after a reset on the site, and keeps the tags", () => {
    const taken = takenSecrets(remote(secrets(null), "2026-12-14T11:00:00Z"));
    expect(taken.pin).toBeNull();
    expect(taken.tags).toEqual(["secret"]);
  });
});

describe("settleSecrets", () => {
  it("lets the later change win", () => {
    const local = secrets("2026-12-14T12:00:00.000Z", { hidden: true });
    expect(settleSecrets(local, remote(secrets("2026-12-14T11:00:00.000Z")))).toEqual({
      push: local,
    });
    expect(
      settleSecrets(secrets("2026-12-14T10:00:00.000Z"), remote(secrets("2026-12-14T11:00:00Z"))),
    ).toEqual({ take: "remote" });
  });

  it("gives a tie, and secrets from before they synced, to the server", () => {
    const at = "2026-12-14T11:00:00.000Z";
    expect(settleSecrets(secrets(at), remote(secrets(at)))).toEqual({ take: "remote" });
    expect(settleSecrets(secrets(null), remote(secrets(null)))).toEqual({ take: "remote" });
    expect(settleSecrets(secrets(null), remote(secrets(at)))).toEqual({ take: "remote" });
  });

  it("counts a PIN reset as a change, and never keeps the PIN against it", () => {
    const reset = remote(secrets("2026-12-14T09:00:00.000Z"), "2026-12-14T11:00:00.000Z");
    expect(settleSecrets(secrets("2026-12-14T10:00:00.000Z"), reset)).toEqual({ take: "remote" });
    const later = secrets("2026-12-14T12:00:00.000Z", { hidden: true });
    expect(settleSecrets(later, reset)).toEqual({ push: { ...later, pin: null } });
  });
});
