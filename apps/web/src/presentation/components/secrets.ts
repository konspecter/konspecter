import { createContext, use } from "react";
import {
  activeSecretTags,
  hasSecretTag,
  NO_SECRETS,
  withoutSecrets,
  type Secrets,
} from "../../domain/secret/secrets";
import type { TagNode } from "../../domain/tag/tags";

/** Settings → Secrets, as the screens use them (ADR-034). */
export type SecretView = {
  readonly secrets: Secrets;
  /** The secret tags in effect: none until a PIN is set. */
  readonly tags: ReadonlySet<string>;
  /** Whether the secret tags and notes are left out of the tree, Recent and the list. */
  readonly hidden: boolean;
  /**
   * The site's page where a forgotten PIN is reset on every device (ADR-035);
   * null while the device does not sync.
   */
  readonly resetPage: string | null;
};

export function secretView(secrets: Secrets, resetPage: string | null = null): SecretView {
  const tags = activeSecretTags(secrets);
  return { secrets, tags, hidden: secrets.hidden && tags.size > 0, resetPage };
}

/** Where a forgotten PIN is reset: the account's settings on the site the device syncs with. */
export function pinResetPage(serverUrl: string | null): string | null {
  return serverUrl === null ? null : `${serverUrl.replace(/\/+$/, "")}/settings#secrets`;
}

/** From the app to every screen; none outside it (tests of one part). */
export const SecretsContext = createContext<SecretView>(secretView(NO_SECRETS));

export function useSecrets(): SecretView {
  return use(SecretsContext);
}

/** Whether a note with these tags (`NoteSummary.tags`) is secret. */
export function isSecret(view: SecretView, tags: readonly string[]): boolean {
  return hasSecretTag(tags, view.tags);
}

/**
 * The notes navigation shows: all of them, or, when the secrets are hidden,
 * those without a secret tag.
 */
export function navigable<T extends { readonly tags: readonly string[] }>(
  view: SecretView,
  notes: readonly T[],
): readonly T[] {
  return view.hidden ? notes.filter((note) => !isSecret(view, note.tags)) : notes;
}

/** The ids of the secret notes among `notes`. */
export function secretIds(
  view: SecretView,
  notes: readonly { readonly id: string; readonly tags: readonly string[] }[],
): ReadonlySet<string> {
  if (view.tags.size === 0) return new Set();
  return new Set(notes.filter((note) => isSecret(view, note.tags)).map((note) => note.id));
}

/** The tag tree navigation shows: without the secrets when they are hidden. */
export function navigableTree(
  view: SecretView,
  tree: readonly TagNode[],
  secretNotes: ReadonlySet<string>,
): readonly TagNode[] {
  return view.hidden ? withoutSecrets(tree, view.tags, secretNotes) : tree;
}
