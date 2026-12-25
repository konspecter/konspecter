import { createContext, use } from "react";
import type { OwnShare, ReceivedShare, ShareIndex } from "../../domain/share/shares";
import type { SyncEngine } from "../../infrastructure/sync/sync-engine";

/** What to share: a note, by the app's id, or a tag, by its name; or a share as it is. */
export type ShareTarget = (
  { readonly noteId: string } | { readonly tag: string } | { readonly share: OwnShare }
) & {
  /** What the dialogs and the invitation call it. */
  readonly title: string;
};

/** Sharing (ADR-036), as the screens use it. */
export type Sharing = {
  readonly sync: SyncEngine;
  readonly index: ShareIndex;
  /** The invitations answered with "Later" on this device. */
  readonly postponed: readonly string[];
  /** The share of a note or a tag of this account's own; null when it is not shared. */
  readonly shareOf: (target: ShareTarget) => OwnShare | null;
  /** Opens the share dialog: whom to invite, and whom it is shared with. */
  readonly share: (target: ShareTarget) => void;
  /** Asks, then stops sharing. */
  readonly unshare: (share: OwnShare, title: string) => void;
  /** Asks, then removes something shared by someone else. */
  readonly leave: (share: ReceivedShare, title: string) => void;
};

/** From `SharingProvider` to the screens; null while the device cannot share. */
export const SharingContext = createContext<Sharing | null>(null);

export function useSharing(): Sharing | null {
  return use(SharingContext);
}

/** What something shared with the account is called: the tag, or the note's title. */
export function shareTitle(share: { readonly tag: string | null; readonly title: string }): string {
  return share.tag === null ? share.title : `#${share.tag}`;
}
