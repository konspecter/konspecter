import { useCallback, useEffect, useMemo, useState, type ReactNode, type RefObject } from "react";
import { UserIcon } from "@konspecter/ui/icons";
import { notesInFolder, summarize, type NoteSummary } from "../../application/notes/note-catalog";
import type { NoteRepository } from "../../application/notes/note-repository";
import type { Note } from "../../domain/note/note";
import { personName, type ReceivedShare } from "../../domain/share/shares";
import type { TagNames } from "../../domain/settings/settings";
import { tagBranch } from "../../domain/tag/tags";
import { countTags, tagEntry, type TagCount } from "../../infrastructure/storage/tag-index";
import { t } from "../i18n/i18n";
import { navigableTree, useSecrets } from "./secrets";
import { shareTitle, type Sharing } from "./share-context";
import { FolderRoot, MissingDocument, TagFolder, TreeDocument } from "./TagTreeView";
import { SHARED_LINKS, TreeLinksContext } from "./tree-links";

type SidebarSharesProps = {
  sharing: Sharing;
  store: NoteRepository;
  /** Changes whenever a note changes: the tags are read again then. */
  library: unknown;
  /** Every note, and those navigation shows (the secret ones may be hidden, ADR-034). */
  allNotes: readonly NoteSummary[];
  notes: readonly NoteSummary[];
  secretNotes: ReadonlySet<string>;
  currentNoteId: string | null;
  /** The shared note open in the main area: `<share id>/<note id>`. */
  currentSharedId: string | null;
  tagNames: TagNames;
};

/** Whether the Share pane has anything to show. */
export function hasShares({ index }: Sharing): boolean {
  return index.mine.length > 0 || index.received.some((share) => share.accepted);
}

/**
 * The Share pane (ADR-036): what this account shares under **Me**, then a
 * root for each person sharing with it, holding what was accepted.
 */
export function SidebarShares(props: SidebarSharesProps) {
  const { mine, received } = props.sharing.index;
  const people = new Map<string, ReceivedShare[]>();
  for (const share of received) {
    if (!share.accepted) continue;
    people.set(share.owner.id, [...(people.get(share.owner.id) ?? []), share]);
  }
  return (
    <ul className="tree">
      {mine.length > 0 && (
        <PersonRoot label={t("share.me")}>
          {(parent) => <OwnShares {...props} parent={parent} />}
        </PersonRoot>
      )}
      {[...people].map(([id, shares]) => {
        const owner = shares[0]?.owner;
        return (
          owner && (
            <PersonRoot key={id} label={personName(owner)} title={owner.email}>
              {(parent) => <ReceivedShares {...props} shares={shares} parent={parent} />}
            </PersonRoot>
          )
        );
      })}
    </ul>
  );
}

function PersonRoot({
  label,
  title,
  children,
}: {
  label: string;
  title?: string;
  children: (parent: RefObject<HTMLElement | null>) => ReactNode;
}) {
  const [expanded, setExpanded] = useState(true);
  return (
    <FolderRoot
      label={label}
      title={title}
      icon={<UserIcon />}
      available
      expanded={expanded}
      onExpandedChange={setExpanded}
    >
      {children}
    </FolderRoot>
  );
}

type Under = { parent: RefObject<HTMLElement | null> };

/** What this account shares, as rows of its own tree: the notes and tags open as anywhere. */
function OwnShares({
  sharing,
  store,
  library,
  allNotes,
  notes,
  secretNotes,
  currentNoteId,
  tagNames,
  parent,
}: SidebarSharesProps & Under) {
  const secrets = useSecrets();
  const { mine } = sharing.index;
  const withTags = mine.some((share) => share.tag !== null);
  const [tags, setTags] = useState<readonly TagCount[] | null>(null);
  useEffect(() => {
    if (!withTags) return;
    let current = true;
    store.tags().then(
      (next) => {
        if (current) setTags(next);
      },
      () => undefined, // As the tree: a convenience; the note list shows errors.
    );
    return () => {
      current = false;
    };
  }, [store, library, withTags]);
  const loadNotes = useCallback(
    (noteIds: readonly string[]) => notesInFolder(store, noteIds),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- library marks the change
    [store, library],
  );
  return (
    <ul className="tree">
      {mine.map((share) => {
        if (share.tag !== null) {
          if (tags === null || (secrets.hidden && secrets.tags.has(share.tag))) return null;
          const branch = tagBranch(tags, share.tag, { capitalize: tagNames === "capitalized" });
          const [node = { ...branch, count: 0, noteIds: [], children: [] }] = navigableTree(
            secrets,
            [branch],
            secretNotes,
          );
          return (
            <TagFolder
              key={share.id}
              node={node}
              chain={node.tag.name}
              depth={1}
              parent={parent}
              activeTag={null}
              currentNoteId={currentNoteId}
              headings={false}
              loadNotes={loadNotes}
              shareId={share.id}
            />
          );
        }
        const localId = sharing.sync.localNoteId(share.noteId ?? "");
        const note = notes.find((each) => each.id === localId);
        if (note) {
          return (
            <TreeDocument
              key={share.id}
              note={note}
              depth={1}
              current={note.id === currentNoteId}
              shareId={share.id}
            />
          );
        }
        // Hidden with the other secrets: it is shared all the same, and found by a search.
        if (allNotes.some((each) => each.id === localId)) return null;
        const title = share.title || t("note.untitled");
        return (
          <MissingDocument
            key={share.id}
            title={title}
            hint={t("share.notHere", { title })}
            depth={1}
            shareId={share.id}
            onOpen={() => {
              sharing.share({ share, title });
            }}
          />
        );
      })}
    </ul>
  );
}

/** The texts one person shares, read from the device again whenever a share changes. */
function useSharedNotes({ sync, index }: Sharing): ReadonlyMap<string, Note[]> | null {
  const [notes, setNotes] = useState<ReadonlyMap<string, Note[]> | null>(null);
  useEffect(() => {
    let current = true;
    sync.sharedNotes().then(
      (shared) => {
        if (!current) return;
        const byShare = new Map<string, Note[]>();
        for (const { shareId, noteId, markdown } of shared) {
          const id = `${encodeURIComponent(shareId)}/${encodeURIComponent(noteId)}`;
          byShare.set(shareId, [...(byShare.get(shareId) ?? []), { id, markdown }]);
        }
        setNotes(byShare);
      },
      () => undefined,
    );
    return () => {
      current = false;
    };
  }, [sync, index]);
  return notes;
}

/** What one person shares with this account: read only, so its rows lead to `/shared/…`. */
function ReceivedShares({
  sharing,
  shares,
  currentSharedId,
  tagNames,
  parent,
}: SidebarSharesProps & Under & { shares: readonly ReceivedShare[] }) {
  const texts = useSharedNotes(sharing);
  const summaries = useMemo(
    () => new Map([...(texts?.values() ?? [])].flat().map((note) => [note.id, summarize(note)])),
    [texts],
  );
  const loadNotes = useCallback(
    (noteIds: readonly string[]) =>
      Promise.resolve(
        noteIds
          .flatMap((id) => summaries.get(id) ?? [])
          .sort((a, b) => a.title.localeCompare(b.title)),
      ),
    [summaries],
  );
  if (texts === null) return null;
  return (
    <TreeLinksContext value={SHARED_LINKS}>
      <ul className="tree">
        {shares.map((share) => {
          const notes = texts.get(share.id) ?? [];
          if (share.tag !== null) {
            const node = tagBranch(countTags(notes.map(tagEntry)), share.tag, {
              capitalize: tagNames === "capitalized",
            });
            return (
              <TagFolder
                key={share.id}
                node={node}
                chain={node.tag.name}
                depth={1}
                parent={parent}
                activeTag={null}
                currentNoteId={currentSharedId}
                headings={false}
                loadNotes={loadNotes}
                shareId={share.id}
              />
            );
          }
          const note = notes[0] && summaries.get(notes[0].id);
          const title = shareTitle(share) || t("note.untitled");
          return note ? (
            <TreeDocument
              key={share.id}
              note={note}
              depth={1}
              current={note.id === currentSharedId}
              shareId={share.id}
            />
          ) : (
            <MissingDocument
              key={share.id}
              title={title}
              hint={t("share.notHere", { title })}
              depth={1}
              shareId={share.id}
            />
          );
        })}
      </ul>
    </TreeLinksContext>
  );
}
