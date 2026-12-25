# User interface

The web app is the UI of every client (browser, desktop, Android); this is how it is built.
The interface speaks English and Russian ([i18n](i18n.md)). The account site shares its look
(see [the account site](#the-account-site) below).

## Layout

```text
┌─ Sidebar ─────────────┬─ Top bar: ≡ [‹ › search ]  (theme) (mode) (inbox)   (antenna) ─┐
│ ☰      ⚙  ⊞  ✎        ├────────────────────────────────────────────────────────────────┤
│ › Tags (tree)         │                                                                │
│ ───────────────────── │   Main content: note list · editor · settings                  │
│ › Share (once shared) │                                                                │
│ ───────────────────── │                                                                │
│ › Recent (last edit)  │                                                                │
│ ───────────────────── │                                                                │
│ › Details (note page) │                                                                │
└───────────────────────┴────────────────────────────────────────────────────────────────┘
```

- Two panels over the whole window (`components/Layout.tsx`): the sidebar is sticky at full
  height and scrolls on its own; the page scrolls under a sticky top bar (so the reading
  position keeps using the window's scroll). No app header, brand or menu.
- **Sidebar** (`Sidebar.tsx`): toggle, Settings, on the desktop Add folder (a folder with a
  plus, ⊞ above: the system folder picker; a refused folder is said in the sidebar), New note;
  the tag tree, always open and
  without a header (a navigation landmark named Tags; tags as folders, notes as documents inside them and untagged ones at the
  root; a tag's name opens `/?q=#tag`, see [tags](tags.md); a note with headings holds its
  outline, see [Headings in the tree](#headings-in-the-tree)). With several desktop folders
  ([ADR-030](decisions/ADR-030-multiple-library-folders.md)), or several synced folder names on
  the web and mobile ([ADR-031](decisions/ADR-031-synced-folders.md), `FolderRoots`, sorted by
  name, the notes in none last), each is a root of the tree
  (`FolderRoot`): its alias or name, folding on a click or ←/→, holding that folder's tags
  and untagged notes; its context menu (`FolderActions.tsx`) has every operation on the
  folder: a new note in it, show it in Finder, Explorer or Files, its alias, its ignore
  rules, reformat it, add a folder, remove it. The
  folded roots are remembered per device (`konspecter.sidebar.roots`). With one folder the
  tree has no root; recent notes, those created or edited in the last 7 days (`recentNotes`; "No activity in 7
  days" when there are none), most recently edited first, with the open
  one marked. Above them the pinned notes, as StarCraft's unit groups: on a note
  `Mod+Alt+1`…`Mod+Alt+0` pins it to that key (the same keys again unpin it), and `Mod+1`…`Mod+0`
  opens it from any page, also in the editors. They are listed by key (1…9, then 0): the key as a small keycap where a
  folder has its chevron (not on the right, where the folders' counts are), then the document
  icon and the title; a key holds one note and a note one key. A touch screen without a keyboard (`hover: none` and `pointer: coarse`) shows no keycaps, only the order. A pin is the note's own
  frontmatter, `pin: 3` ([ADR-027](decisions/ADR-027-pins-in-frontmatter.md)), so it syncs with
  the note and is in its file. Pinning is an edit (the open note's in its editor, the note that
  gives up the key in the store), and of two notes claiming a key the one edited last holds it
  (`application/notes/note-pins.ts`). These and the details are panes, as in VS Code's side bar: each header (a chevron
  and the title, a button with `aria-expanded`) folds or opens its pane (its height animated
  over 160 ms, `useFold`, the content still under the moving edge, so the details keep it at
  the bottom; at once with reduced motion), any number open at once;
  the open panes share the height, each scrolling on its own and taking no more than its content
  needs; the tree above them scrolls the same way but never folds. The tags keep to the top and the details to the bottom; folded, the recent notes slide
  down to the details (and back up as they open). ↑/↓ move through the tree's rows, the headers and the rows of open panes as one list. A row's
  context menu (right click, long press, the menu key) is the app's own (`ContextMenu.tsx`,
  `role="menu"`: ↑/↓ between items, Escape closes and gives the focus back), not the
  browser's: a folder or heading offers Open, a note (`data-note-id` on its link) Open and
  Delete (and, where the device can share, Share…, see [Sharing](#sharing)). Open is a click on the row; Delete asks in `ConfirmDialog` like the details' Delete.
  The open note is left first (for `/`), and deleted once its editor's last save has settled
  (`savesSettled`), so that save does not bring it back. What is folded is
  remembered per device (`localStorage`, `konspecter.sidebar.folded`); at first everything is
  open, except the details on small screens. Hidden or shown per device (`localStorage`); while it is hidden, its toggle and New note sit at the start of the top bar; on small screens it starts hidden
  and covers the whole screen when opened (see [Small screens](#small-screens)). In the desktop
  app (`desktop` on `App`, from `isDesktop()`) the sidebar follows the window: made narrower than
  760px, the window hides it; made wide again, the sidebar is as it was left on the wide window
  (`konspecter.sidebar`), shown again or still hidden. Browsers and the mobile app keep it as it
  is.
- **Details** (`NoteDetails.tsx`, the sidebar's last pane): on the note page only (new or
  existing), the note page renders its details into the sidebar through a portal
  (`details-slot.tsx`: the layout provides the element, `<Details>` renders into it). What the
  document says about itself: created and edited dates, author, length (words, characters, reading
  time; `domain/document/stats.ts`), tags as written (links to their lists; a tag only the frontmatter lists has a × that removes
  it from `tags`, applied through the open editor as an edit: `NoteEditor`'s `edit`), cover, the file
  (File Mode) and any other frontmatter fields (`otherMetadata`). Below, the actions as icon
  buttons with titles: the note's colour (`ColorPicker.tsx`: a round swatch that opens a
  spectrum, hue across and white to black down, over nine slots of the colours picked last, each
  the size of a Details button; kept per device, `konspecter.recentColors`; the pick is written
  to the frontmatter's `color` through `NoteEditor`'s `edit` and saved at once), properties, download or export (open externally and show in
  folder in File Mode), delete. Delete asks first in the app's own dialog
  (`ConfirmDialog.tsx`), since the browser's `confirm()` is not shown by every web view.
  Smaller (12px) and quieter (`--color-faint`, still WCAG AA)
  than the rest of the app.
- **Top bar:** All notes (`/`) right before the search box, always (the list is what the search
  filters); the search box (centre), the theme toggle, the editor mode button and,
  where the device can share, the inbox to its right, a sync hint when sync needs attention, and the antenna at the far right. The
  controls are never hidden. Wider than 760px, the search box starts with ‹ and ›: back and
  forward in the app's history (the desktop app has no browser buttons), each disabled when
  there is nowhere to go. The layout follows the router's pushes, replaces and pops to know
  (`hooks/use-history-steps.ts`, `stepHistory`). Wide windows (over 1024px): the search is centred, up to 30rem,
  both sides at least as wide as the controls on the right (plus the macOS window buttons).
  Medium (761–1024px): the search fills the row between the controls, with the same gap on
  each side. Small (≤760px): the top bar keeps theme, mode, the inbox, sync and the antenna; the list,
  the search and the sidebar's controls are in the island.
- **Desktop (macOS):** the title bar is an overlay; the window buttons sit in the sidebar's
  top bar and both bars are drag regions (`data-tauri-drag-region`). The web inspector is off
  (`devtools: false`).
- **Stable page:** the page scroller keeps the scrollbar's room (`scrollbar-gutter: stable`),
  so content never shifts sideways when a note grows long enough to scroll. The layout
  measures that room (`use-scrollbar-gutter.ts`, `--scrollbar-gutter`) and keeps the same on
  the main column's left, so its margins are equal on both sides at every width.

## Small screens

Phones and windows up to 760px wide (`hooks/use-narrow.ts`: `NARROW`, `useNarrow()`; the same
breakpoint in the CSS), in the browser, the PWA and the Android app alike.

```text
┌──────────────────────── (theme) (mode) (antenna) ─┐
│ Title                                             │
│ Text across the width: 8px room, 4px inside       │
│ ( ⌕ Search     × )  ( B )                         │   the row above: search, tools
│      ( ▯  ☰  (+)  ⌕   ⚙ )                         │   the island
└───────────────────────────────────────────────────┘
```

- **The island** (`Layout.tsx`): a rounded block fixed at the bottom centre with round 44px
  buttons: sidebar, all notes, new note (a slightly raised sand-coloured round button with a plus in the
  middle, a little taller than the island), search and settings. It stays
  above the open sidebar, whose menu it completes; its links close the sidebar. It sits in a
  dock (`.island-dock`, a grid three columns wide, the island in the middle one) with a row
  12px above it. Search opens a panel in that row (`.island-search`, the island's height,
  across the screen; the island keeps its buttons, and the search button, `aria-expanded`,
  closes it again): the search box (the same `SearchBox`, the library or the open note) with a
  close button at its end (`onClose`), which empties the query. The panel also shows while the
  list has a query (a tag chosen in the sidebar), and goes when a note opens while it does not
  have the focus (a result tapped). Opening the full-screen sidebar ends it, as its close button
  does. The text editor's tools are a little island of their own in
  the same row (`.island-editor`, rendered through `IslandSlot`/`InIsland`, only by the text
  editor), at the middle column's end, so over Settings: one button showing the tool a folded
  toolbar would show, every tool in a column above it once pressed. With both there, the row
  goes across the screen: the tools move to the third column's end (the right gutter) and the
  search ends 12px before them. The panel stretches open (`hooks/use-island-stretch.ts`, Web
  Animations): it starts as a circle the tools' size in the middle of the row, which fades in
  over 100 ms, then grows (200 ms, eased in and out) to both sides, its right edge pushing the
  tools from over Settings to the row's end, 12px ahead of it. The search box shows only then,
  fading in over 100 ms. Closing plays it all backwards, as one timeline: the search box fades
  out, the panel shrinks, then the circle fades out (it stays, `inert`, until it has); a press
  mid-way turns it around. Without `Element.animate` or with reduced motion asked for, the panel
  comes and goes at once. The tools' column opens the same way, upwards (`useToolbarUnfold`, the
  same timing): it starts as a circle at its foot, just above the tools' bar, which fades in,
  grows up to its height, and only then do its tools fade in; closing, it shrinks back down and
  fades out (`inert` meanwhile). Over the open sidebar the tools are hidden. The island is
  always on screen, also while a note is edited: both editors scroll the caret into view above
  it and
  the row above it (`coveredBelow` in `editors/place.ts`, as ProseMirror's
  `scrollMargin` and CodeMirror's `scrollMargins`). The viewport meta has
  `interactive-widget=resizes-content`, so the island rides above the soft keyboard. Where the
  keyboard covers the page instead (Safari on iOS), `app/keyboard.ts` lifts the island by
  `--keyboard-inset`; and when Safari moves a page that can scroll no further (a short list) up
  past its end to show the island's field, taking the top bar off the screen, it scrolls the page
  back (the dock's `data-above-keyboard`).
- **Swipes** (`hooks/use-swipe.ts`, on every touch screen, wide ones too): a sideways swipe
  goes through the app's history, past Settings: to the right back (to the list
  when there is nothing further back), to the left forward. One that goes somewhere closes the
  full-screen sidebar, so the page it went to shows. A swipe is one finger moving at
  least 60px sideways, twice as far as up or down, within 600 ms (`swipeDirection`). It
  does not count when it starts in a dialog or in something that scrolls sideways (a code
  block, a table), or while text is selected. On a small screen the page it goes to slides
  in from that side (`slideIn` in `hooks/use-slide.ts`: from 30% aside and transparent to in
  place, 240 ms; not with reduced motion), as does the one Android's back button goes to; the
  main column clips it (`overflow-x: clip`), so nothing scrolls sideways.
- **Android's back button** (the mobile app) closes what is open over the page (a dialog, the
  island's search, the sidebar), else goes back as a swipe to the right does; on the list, with
  nothing further back, the app goes to the background (see `clients.md`).
- **Sidebar:** a full-screen menu that slides in from the left edge and back out
  (`useSlide`, 220 ms; at once with reduced motion; a toggle mid-way turns it round, and
  sliding out it is `inert`), without its own bar (the island holds those buttons), in
  bigger text (16px, the tree 15px, the details 14px) and 36px pane headers. The note's details
  start folded behind their "Details" header.
- **A tag's list, grouped** (`GroupedList` in `NotesPage`, while `useNarrow()` and the query
  is one tag and no words): the sidebar's tree is the same as on a wide screen, so the list
  shows what is below the tag. The tree is read (`store.tags()`, `tagTree`) and `tagGroups`
  finds the tag's folder: the one the router state's `tagChain` leads to (a tree folder's or a
  line's link), else the first depth first. The found notes in the folder itself (and any
  found nowhere below it) come first; then for every folder below, depth first, a line with
  the tag's name in the middle (a link to `/?q=#tag` with its chain) and that folder's found
  notes, 12px further in per level (`--level`). A note in several folders shows in each; a
  folder with no found notes in it or below it shows no line. Arrow keys go through every
  group. A group's `section` holds the groups below it, and its line is `position: sticky`
  under the top bar, 22px lower per level: it stays only while its section is on the screen,
  so the lines of the group being read and of the groups above it stack at the top, and the
  next group's line takes the place of one left behind (scrolling up unstacks them).
- **Editors:** the editor takes nearly the whole screen, with 8px of room around it (top and
  sides, instead of the page's inset), and its text 4px inside it on every side (CodeMirror's own
  line padding is dropped). The Markdown source is 13px, at a line height of 1.45.
- **Top bar:** a thin strip: 12px from the screen's top edge to its 16px icons, 2px below them.
- **Editor tools** (`TextEditor.tsx`, `IslandTools`): there is no toolbar beside the text; the
  text editor renders its tools into the island through a portal (`island-slot.tsx`: the
  layout provides the element, `<InIsland>` renders into it). The island's button shows the
  tool a folded toolbar would show (the one in effect at the caret, else the last one used,
  as on wider screens); pressing it opens every tool in a column above it, a vertical
  island of its own (rounded, round buttons; it scrolls when the window is short), and using
  one, or tapping elsewhere, closes them. The Markdown source has no tools.
- **Undo and Redo** (`HistoryButtons.tsx`): in the Text editor's bar, right above Edit; the
  Markdown editor renders a bar of its own (`.island-editor`) with only them, there only while
  it has history. Only what can be used is shown: neither with an empty history, Undo once
  something changed, then Redo above it once something is undone, so Undo never moves under a
  tapping finger (disabled once everything is undone). The bar is as tall as its buttons
  (`--island-editor-height` follows their number). A tap runs the editor's own `undo`/`redo`
  (ProseMirror's or CodeMirror's history, 100 steps, shared with the keys) without focusing
  it, so no keyboard comes up. On wider screens the Text editor's unfolded toolbar starts with
  Undo and Redo; neither is ever the tool a folded toolbar keeps.
- **Sizes:** text is 16px instead of 17px (times the text size setting); icon buttons 40px,
  toolbar buttons 36px, sidebar rows taller.

## Main content

| Route            | Shows                                                                    |
| ---------------- | ------------------------------------------------------------------------ |
| `/`              | Every note, most recently edited first, no heading; `?q=` filters it     |
| `/conspects/new` | The editor on a new note, focused; stored by its first non-blank save    |
| `/conspects/:id` | The editor on a note; its details and actions in the sidebar's last pane |
| `/settings`      | Settings, including the keyboard shortcuts                               |

- **The list** (`pages/NotesPage.tsx`): two columns where they fit (at least 320px each), one
  on small screens or beside a sidebar on a medium one; the arrow keys move through the grid
  (↑/↓ a row, ←/→ a column). Each item, the same in search results, is the cover beside four
  lines of text, each a quarter of the cover's height: the title, the last-edit date with the
  tags, and two lines of the note's text (in search results, where it matched). A note
  without a displayable cover gets its title's first letter on its colour: the frontmatter's
  `color`, with dark or light ink by contrast, or else a pastel whose hue is hashed from the
  note's id so it stays the same (`--cover-*` tokens per theme; `components/note-color.ts`).
  On a small screen an item is smaller: a 64px cover (`.note-result-preview`) with the
  last-edit date on it as a chip (numbers only, a two-digit year: `NoteDate short`), centred
  3px above its bottom, light text on a translucent dark veil so it reads on any photo or
  colour; beside it two lines, the title and the tags. The note's text and the date beside the
  title are hidden there.
- **Search** (`pages/NotesPage.tsx`, `SearchBox.tsx`): focusing the search box shows the list,
  except over an open note (new or existing): that stays while the field is empty, and
  emptying the field again returns to it (the list's router state remembers it). Typing
  filters the list (words and `#tag` filters, [search](search.md)): words list the best
  matches first, tag filters alone keep the recent-edit order. Matches are marked in titles and snippets like a highlighter pen (`highlight` and
  `snippet` in `domain/search/snippet.ts`, Unicode-aware, so Cyrillic works). The previous
  results stay while the next search runs, so typing never blanks the list. ↓ or Tab moves into
  the results, the arrow keys or Tab move between them (↑ or Shift+Tab on the first returns to the
  box), Enter opens the first. Neither the list nor the results have a visible heading.
- **Search in the note** (`note-find.ts`): on the note page (new or existing) the box searches
  the open note instead, unless it was opened with `Mod+P` or `/` (the library, as above, until
  the box loses the focus). Every match is marked like the list's, the selected one stronger
  (`--color-mark-current`), and the first
  is scrolled to the middle of the page below the top bar. The box ends in `2/5` and ↑/↓;
  the ↓ and ↑ keys (or Enter and Shift+Enter) go to the next and the previous match, around
  the ends; Tab leaves the box as usual. The caret stays where it was. Matching is
  `findMatches` (`domain/search/find.ts`): the whole query as one phrase, anywhere in a word,
  any case, never across blocks. The layout owns the query and the selected match and hands
  them to the note page through a context; the open view marks and counts: the text editor
  with ProseMirror decorations, the Markdown editor with CodeMirror decorations (it scrolls
  itself, since it draws only the lines in view, and searches the source, frontmatter and
  marks included), the rendered view with the CSS Custom Highlight API (without it, matches
  are counted and scrolled to but not marked). The search ends with the note. A note opened
  from the list's search results starts with the same words searched in it (the tag filters are
  left out): the result link carries them as router state (`{ find }`, `listFind`), and once the
  editor is ready the note page hands them to the layout (`onFind`), which scrolls to the first
  match; the reading position is not restored then, as for a heading followed in the tree.
- **Deleting many words** (`editors/delete-confirm.ts`): in both editors, a deletion
  (`isDeletion`: Backspace or Delete with any modifier, or a `beforeinput` delete that is not a
  cut, a drag or a composition) over a selection holding at least `CONFIRM_DELETE_WORDS` words
  (`countWords` in `domain/document/stats.ts`, every range in the Markdown editor) is cancelled
  and asked about first: `confirmingDeletes` (a ProseMirror plugin and a CodeMirror extension,
  each ahead of the editor's own keys) hands the count and an answer to `useDeleteConfirm`,
  which shows a `ConfirmDialog`; the editor deletes the selection on Delete and takes the focus
  back either way. The number is the build's `VITE_KONSPECTER_CONFIRM_DELETE_WORDS` (4 unset,
  `0` never asks). Typing over a selection, cutting and pasting over it do not ask.
- **Tag chips:** the query's tag filters are chips inside the search box, before the text
  (`queryParts`, `takeTags`, `joinQuery` in `domain/search/query.ts`). A typed tag becomes a
  chip when a space follows it (or the field is left), a tag chosen in the sidebar arrives as
  one, and × or Backspace at the start of the field removes one. The URL (`?q=#java hash`)
  stays the truth; the box re-splits it when it changes from elsewhere.
- **Tag suggestions** ([ADR-028](decisions/ADR-028-tag-suggestions.md)): a tag being typed in
  the box, from its bare `#` on, lists the library's tags under it (`TagSuggestionList`;
  above the island on small screens); Enter or a click takes one, which becomes a chip. The
  **#** button at the box's start (a `search-step`, like find's ↑/↓) types the `#`. Searching
  the note, a `#` that begins a tag moves the search to the library, the words typed going
  along. The
  layout hands the suggester (`tagSuggester` over the catalog) down through a context, so the
  editors offer the same tags; the note page leaves its own note's tags out.
- **Settings → Library** (desktop, `LibraryFolders.tsx`): the connected folders as a table
  with Path and Date added, striped like a zebra (every other row in the page's colour on the
  tinted panel), each row's actions on the right: Show in Finder (Explorer, Files), Alias…
  (`AliasDialog`) and Remove (asked first in `ConfirmDialog`, which says nothing is
  deleted). Below it, Add folder… and Reformat the folders…. Narrow, each row becomes a small
  card. On the welcome, a desktop with no folder offers only Add a folder…, and a new note's
  page says a folder is needed first.
- **Editing** ([editors](editors.md)): there is no permanent toolbar. The formatting toolbar
  is a vertical strip beside the text block holding the caret (in the island on small
  screens), shown only while the text has focus, absolutely positioned (no layout space, no shift); flat and pale until pointed at,
  and folded to one tool by default. The editing area is a slightly darker panel with room at
  the sides (setting "Editing area"); that room, the space under the title and the space in
  and between the text's blocks follow the text size setting. Changes save themselves
  ([ADR-010](decisions/ADR-010-autosave-editor-first.md)).

## Shared state

- `application/notes/note-catalog.ts`: summaries of every note (title, date, cover, tags, excerpt),
  loaded once and updated one note at a time from repository change events. The sidebar and
  the list read it with `useSyncExternalStore`, so a save reorders Recent at once without
  re-reading the library.
- `presentation/app/activity.ts`: whether data is moving (a save pending or running, sync
  cycling), with a short linger so brief writes show as one pulse.
- The editor mode is the `defaultEditor` setting; the top bar changes it.

## The splash screen

While the app starts, `index.html` shows the logo in the middle of the page, the version
right under it in light gray. The logo's red bookmark is first an empty outline and fills
with its colour from the bottom up as the start goes on.

- **At the first paint.** The splash's markup and style are inline in `index.html`; nothing
  in `<head>` blocks the paint, since the build preloads the app's stylesheets instead of
  linking them (`vite.config.ts`) and `applyStyles` (`presentation/app/splash.ts`) applies
  them before the app renders. The empty page paints at once (measured: 12–24 ms after the
  page arrives).
- **Only for a slow start.** The logo waits 150 ms, then fades in over 250 ms. An app ready
  sooner never shows it: `hideSplash` sees it still transparent, hides it and fades only the
  empty page over the app.
- **Progress.** A download cannot be measured byte by byte without fetching it twice, so
  while the scripts load, a CSS timer fills the bookmark up to 55 %. Then `main.tsx` reports
  the stages (`showStage`): scripts loaded 60 %, storage open 75 %, library ready 90 %. Two
  filled layers, the timer's and the stages', show the higher. Once the app has rendered,
  `hideSplash` fills the rest (150 ms), fades the splash out over the app (180 ms) and
  removes it. `prefers-reduced-motion` stops the timer, the transitions and the fades; the
  logo still waits 150 ms, then appears at once.
- **A ninth of the screen.** The logo's box takes 1/9 of the screen's area at its own aspect
  ratio, in either orientation. The width √(1/9 · aspect · vw · vh) cannot be multiplied out
  in CSS, so each band of screen aspect ratios uses the straight line through the band's
  ends: under 1 % off in area from 1:3.4 to 3.4:1. On screens wider than about 4.3:1 the
  height caps it (72vh) to keep the version in view; on ones taller than 1:6.2, the width
  (80vw). A soft drop shadow, scaled with the logo, lifts the whole mark off the page.
- **Theme.** The splash follows the system's light or dark scheme: the chosen theme is in
  the library, read later. The version is deliberately quieter than WCAG AA contrast; the
  accessibility audits run once the splash has gone (`tests/e2e/splash.spec.ts` checks its
  size and shape).

## No loading screens

Inside the app, nothing shows "Loading…". Local reads take milliseconds, so the space stays empty for that
moment; the editor chunk is preloaded when the browser is idle after start-up, and so is the
search index. The **antenna** is the only activity indicator, in three states: light gray and
still while idle, darker with animated waves while saving or syncing (the dark theme inverts
the emphasis so it stays visible; `prefers-reduced-motion` stops the animation), and crossed
out with an orange X while sync is set up but there is no connection (notes keep saving on the
device and sync when it is back). That is the only sign of it: the top bar shows text only when
sync fails or holds notes back.

## Errors

The interface shows an error's message only when Konspecter wrote it: the app's own error
classes (invalid document or note, cover image, server answers, "could not reach the
server", folder errors other than `io` and `credentials`). Anything from a library, the
browser or the operating system reads "Oops, something went wrong." (`app.somethingWrong`),
and the real error is logged: `console.error` (the browser console; logcat on Android), and
on the desktop also its log file ([clients](clients.md)). One place decides:
`presentation/app/errors.ts` (`errorMessage`, `reportError`); components use
`useErrorMessage(error)`, which logs in an effect, never during render. Own messages must
not quote a library either: invalid YAML names the frontmatter line, a network failure keeps
the fetch error as its `cause`.

## Keyboard

One registry, `presentation/app/shortcuts.ts`, used by the handlers and by the lists in the
`?` dialog and in Settings. `Mod` is ⌘ on macOS and Ctrl elsewhere, `Ctrl` is Ctrl (⌃) everywhere, `Alt` is ⌥; the physical key is also
matched, so the shortcuts work on Cyrillic layouts.

| Keys             | Action                                      | Where                          |
| ---------------- | ------------------------------------------- | ------------------------------ |
| `Mod+P`          | Search                                      | everywhere, also in editors    |
| `Mod+F`          | Search in the open note                     | the note page, also in editors |
| `Mod+N`          | New note                                    | everywhere, also in editors    |
| `Mod+,`          | Settings                                    | everywhere, also in editors    |
| `Mod+\`          | Show or hide the sidebar                    | everywhere, also in editors    |
| `Mod+/`          | Switch text editor and Markdown             | everywhere, also in editors    |
| `Mod+←`          | Back (the search box's ‹)                   | outside text fields            |
| `Mod+→`          | Forward (the search box's ›)                | outside text fields            |
| `Mod+Alt+←`      | Previous note in Recent                     | everywhere, also in editors    |
| `Mod+Alt+→`      | Next note in Recent                         | everywhere, also in editors    |
| `Ctrl+Tab`       | The note opened before (held: further back) | everywhere, also in editors    |
| `Ctrl+Shift+Tab` | Held: one step back in the loop             | everywhere, also in editors    |
| `Mod+Alt+1…0`    | Pin the note to Recent, unpin               | the note page, also in editors |
| `Mod+1…0`        | Open the note pinned to the key             | everywhere, also in editors    |
| `Mod+S`          | Save now                                    | the editor                     |
| `/` `n`          | Search, new note                            | outside text fields            |
| `?`              | Show the shortcuts                          | outside text fields            |

Modifier shortcuts are caught in the capture phase, before editors and the browser (no print
dialog on `Mod+P`), and go no further (CodeMirror's own `Mod-/` does not comment the line).
`Mod+←`/`Mod+→` are the exception (`outsideText` in the registry): in text they keep moving the
caret (to the line's ends on macOS, by words elsewhere), so they go back and forward only
outside text fields, and only within the app's own history.
`Mod+Alt+←`/`Mod+Alt+→` go round the sidebar's recent notes (the last 7 days, newest first): past the last to
the first and back; from a page that is not a note, → opens the first and ← the last; the
pinned notes come first, as listed.
`Ctrl+Tab` goes from note to note as an editor's tabs do (`application/notes/note-switch.ts`):
it is Ctrl on macOS too, since ⌘Tab is the system's app switcher. The layout remembers the notes
in the order they were opened (the last 50, for the session). Pressed and let go, `Ctrl+Tab`
opens the note opened before, so pressed again it comes back: a toggle between two notes. With
Ctrl held, each further `Tab` opens the next one back, then the notes of Recent not opened yet
(newest edit first), round in a loop, and `Ctrl+Shift+Tab` one step back in the loop (towards the note the
hold started from; at the start of a hold, round to the last); the order stays fixed while Ctrl is down, and only the note
where Ctrl is let go (or the window loses the focus) counts as opened, so the next `Ctrl+Tab`
returns to the note the hold started from. Browsers keep `Ctrl+Tab` for their own tabs, so in a
browser tab the keys never reach the app; the desktop app gets them. `Mod+1…0` and `Mod+Alt+1…0` are matched by the physical key
(`Digit1`, `Numpad1`), so AZERTY's top row and ⌥ (which types `¡` with 1 on macOS) work too.
Keys that are not ours stay the browser's (`Mod+1…0` switch its tabs): `Mod+1…0` with no note
on the key (a handler returns `false` to let the keys go on), and `Mod+Alt+1…0` away from a
note. AltGr with a digit, which Windows reports as Ctrl+Alt and which types `{` and `[` on a
German layout, is not a pin.
`Esc` is not a shortcut: it keeps its usual meaning, never a way back. An open dialog closes,
the search box and other form fields (CodeMirror's go-to-line field) let go of the focus, and
in the editors and elsewhere it does nothing of the app's. CodeMirror has no search panel of its own: `Mod+F` is the top bar's. `Mod+\` that shows the sidebar moves the focus into it, to the open note (else to what is
current there, else to the first row); `Mod+\` from there hides it and gives the focus back to
where it was, so the caret is in the editor again. Hiding it from the editor leaves the caret
where it is, and `Mod+/` puts it in the other editor. In the sidebar `↑`/`↓` go row by row
through the tag tree and the recent notes as one flat list; `→` opens a tag folder (or a note's
outline, or a heading's sub-headings), then goes to its first entry, and `←` closes it, then
goes to the row above it in the tree. On a Russian layout they are the keys that type `ё`/`\` and
`.`: the physical key (`Backslash`, `Slash`) is what counts. Browsers keep `Ctrl+N` for themselves in ordinary tabs; it works in the
desktop app and in the installed PWA, and `n` works everywhere.

## Secrets

Settings → Secrets ([ADR-034](decisions/ADR-034-secrets.md)) reaches every screen through
`SecretsContext` (`components/secrets.ts`), made from `settings.secrets` in `App`. The note page
renders `SecretLock` instead of the note session for a secret note until its PIN is typed
(`NotePage`, per opening). The list masks a secret row's text and cover, `TreeDocument` drops
its outline, and with _hide in navigation_ the sidebar's tree (`withoutSecrets`), Recent and its
keys, and the unfiltered list leave secret notes out; search results keep them.

## Sharing

`SharingProvider` ([ADR-036](decisions/ADR-036-sharing.md)) gives the screens what is shared
(`useSharing`, null unless sync is connected, unlocked and paid where it must be, and the server
shares) and holds the dialogs, so every place opens the same ones:

- **Share…** in the context menu of a note's or a tag's row (`data-tag`; not for a secret tag) and
  as a button in Details, which also has a row "Shared: N people, readable by the server".
  `ShareDialog` takes addresses and account IDs separated by commas, names the ones it cannot take
  and sends nothing then. For something shared already it lists the people, each invited or
  accepted, with a × that stops sharing with them. The first invitation asks once more, **Share
  without encryption?**, with what the server will be able to read; for a tag, how many conspects.
- **The Share pane** (`SidebarShares.tsx`) stands between the tag tree and Recent once something is
  shared, and folds like them. Its roots are people (`FolderRoot` with a user icon): **Me** with
  the account's own shares, whose rows open and have the usual menu and **Unshare**; then each
  person sharing with the account, by name or address. A shared tag is its folder with the tags
  below it (`tagBranch`). Rows under other people lead to `/shared/:share/:note`
  (`TreeLinksContext`); their tags only fold, as the list and the search hold just the account's
  own notes, and their menu has **Remove**.
- **The inbox** (`Inbox.tsx`), right after the mode button: the number of invitations, and a dialog
  with **Accept** and **Decline** for each. A new invitation is asked about once by itself, with
  **Later** as well, but never over another dialog or a menu, or while a field or an editor has the
  focus: it waits for the focus to leave.
- `SharedNotePage` shows the text with the Markdown reader, under a line saying whose it is. The
  owner's edits appear on the open page.

## Headings in the tree

A note in the tag tree lists its headings, levels 1 to 3, as its outline: each heading under
the nearest higher one before it (`domain/document/outline.ts`: `documentHeadings` runs
markdown-it's block rules only, so a `#` in code is no heading and setext headings count;
`outlineTree` nests them). They come with the note's summary (`NoteSummary.headings`), without
the leading heading that is the title (the note's own row shows it) and without empty ones,
and only while the setting below is on: finding them reads every note's whole body, which
slows the start a little (`summarize(note, { headings })`; `NoteCatalog.setHeadings` reads
the notes again when it changes, [performance](../performance.md)). A
note with headings has a chevron, like a folder: folded, except the open note, which opens
whenever it becomes the open one; a heading with sub-headings folds too, open to begin with.
The Recent pane stays flat. Settings → Writing → Headings in the sidebar: hidden (the
default) or shown (`treeHeadings`).

A heading links to `/conspects/<id>#heading-<n>`, `n` its place among the body's h1–h3 from 1
(the title counts). The note page reads the hash, and each navigation to it (a new
`location.key`, so following the same heading again works) scrolls the open view until the
heading is just under the top bar: the text editor finds its `n`-th heading node, the Markdown
editor the heading's line under the frontmatter (CodeMirror scrolls, as it draws only the lines
in view), the rendered view the heading whose `data-line` is that line. A view opened later (a
mode switch, a version from elsewhere) keeps its place instead. A note opened at a heading does
not go back to its reading position; the last location the app reopens keeps no hash.

## Visual rules

- **Font:** Inter (variable, SIL OFL 1.1, `@fontsource-variable/inter`) for UI and text;
  only its Latin and Cyrillic subsets are bundled (`packages/ui/src/fonts.css`) and precached. Code uses
  the system monospace font.
- **Colours** are soft tokens on `:root` with a dark set (`packages/ui/src/tokens.css`): no pure white,
  black, red, green or blue. The dark set is a dark grey with a slight yellow shade, not near
  black.
- **Dialogs** (`Dialog.tsx`, the look in `packages/ui/src/dialog.css`, shared with the site):
  every question, warning and tool asks in the app's own dialog, never the browser's `alert()`,
  `confirm()` or `prompt()`, which not every web view shows. Three blocks: the title (with a
  close button when there is no Cancel), the content, and the buttons at the right with the
  positive one first. The focus goes to the first field, else to the positive button, so Enter
  goes ahead; Tab goes round inside; Escape, a click outside and Android's back button close it,
  and the focus goes back where it was. A small card over a dimmed page; up to 760px wide it
  fills the screen with 16px text and 48px fields and buttons (iOS does not zoom into a field),
  the buttons right after the content so the keyboard does not cover them. `ConfirmDialog`,
  `LinkDialog`, `AliasDialog`, `FolderChooser`, `ShortcutsDialog` and `QrScanDialog` are built
  on it.
- **Focus:** text fields, the search box and the editors show focus by their background or
  caret, never an outline box. Buttons and links keep a focus ring for keyboard users.
- The whole window is used at any size; the note column is at most 720px wide with room on
  its left for the toolbar. WCAG 2.1 AA is checked on every screen in both themes
  (`tests/e2e/accessibility.spec.ts`).

## The account site

`apps/site` ([ADR-014](decisions/ADR-014-account-site.md)) is the public face: the landing
page, sign-in and sign-up, account settings and the page that approves an app. It is built
from the same parts as the app, so the two cannot drift apart:

- **`packages/ui`:** the colour tokens with their dark set (`tokens.css`), Inter
  (`fonts.css`), base styles (`base.css`), buttons, fields and settings blocks
  (`controls.css`), the line icons (`icons.tsx`) and the password field (`password-input.tsx`):
  every password, passphrase and token field has its own show button at the end, always
  there and lighter while the field is empty; the browser's own (Edge's, which comes and goes)
  is hidden. The app imports them too.
- **Pages render on the server** and work without JavaScript: forms post to route actions,
  and the language and theme switches in the top bar are forms too. The theme (system,
  light or dark, in a cookie) is rendered as `data-theme`, so the page never flashes the
  wrong one. The one exception is the Encryption section of the settings, which needs the
  browser's WebCrypto and says so without JavaScript.
- **Layout:** a narrow column for sign-in pages; the settings are one left-aligned column of
  sections split by hairlines (name, connected devices, encryption, delete account), no
  cards. The single emphasised element of a page is the thing to check: the code to compare
  on `/activate`, the recovery key shown once.
- **Pages:** `/` (landing, download buttons from `KONSPECTER_DOWNLOAD_*_URL`), `/download`
  (the same downloads, with installing help and links to the releases, the source and the
  guides), `/markdown` (the cheatsheet), `/tag-chain` (Tag-Chain for people who don't read
  specifications, with links to `TAG-CHAIN-SPEC.md` and the rules on GitHub), `/login`
  (password, email code or a provider), `/register`, `/login/code`, `/forgot`, `/reset`,
  `/complete` (an address for a provider that gave none), `/settings` and `/activate`.
- **Search engines:** the public pages (`/`, `/download`, `/markdown`, `/tag-chain`, `/terms`,
  `/privacy`) are in English at those paths and in Russian under `/ru`, each with a canonical
  link and `hreflang` links, listed in `/sitemap.xml`; every other page is `noindex`
  ([ADR-026](decisions/ADR-026-canonical-domain.md)).

## Sync in the app

Settings → **Sync** ([sync](sync.md#ui)): _Sign in with browser_ shows a code and opens
the site's `/activate` page; then the passphrase unlocks the encryption key. A token from
the command line can still be entered under _Advanced_. The top bar says "Sync locked"
while the passphrase is needed and "Sync stopped" when the device was disconnected.
