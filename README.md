# Konspecter

**A local-first knowledge base for Markdown conspects — with Tag-Chain tags that build the tree for you.**

Every conspect is a plain **Markdown file**. Tags, search indexes and reading positions are derived from your content and can be rebuilt. Open source, works offline, and syncs through an optional self-hosted server with end-to-end encryption.

[Website](https://konspecter.com) · [Documentation](docs/) · [Releases](https://github.com/konspecter/konspecter/releases) · [Issues](https://github.com/konspecter/konspecter/issues)

![Konspecter: a conspect in the text editor, the tag tree and recent conspects in the sidebar](docs/assets/hero.png)

> **Learn. Save. Return.** Write conspects the way you think — the tree comes out on its own.

---

## Why Konspecter?

Information is everywhere. The harder problem is often remembering **what you already learned** and quickly recovering the context you had when you learned it.

A conspect is not just a note. It is a pointer back to your own understanding:

```text
read → understand → write down → forget details
                         ↓
                  encounter a problem
                         ↓
                  find your conspect
                         ↓
               recover your understanding
                         ↓
                      apply it
```

Konspecter is built around this workflow.

**You don't build a folder hierarchy first and then write into it.** You write as you think, and the tag tree is derived from your text. The structure is a description of your notes, not a separate thing you have to maintain.

> You don't have to remember everything.
> You just need to be able to recover your own understanding when you need it.

---

## See it in action

![Writing a conspect and picking its tag from the suggestions, then finding it again with search](docs/assets/demo.gif)

The core workflow:

**Learn → write down → forget → search → return → apply.**

---

## Features

### Tag-Chain: tags that build the tree

Tags live directly in your text, and the hierarchy is written where it is used:

```text
#java
#java#collections
#java#collections#hashmap
```

Each `#` adds a level. Konspecter turns these tags into a tree:

```text
Java
└── Collections
    └── Hashmap
```

Tags are reusable: `#python#collections` puts the same `collections` tag under Python, while a bare `#collections` matches it under any parent. There's no separate taxonomy to keep in sync — the tree is whatever your conspects say.

Start typing a tag — `#` and a letter — in the search box or in either editor and the tags you
already use that start with those letters are offered: choose one with ↑/↓ and press Enter (or click it), or Escape to
close the list. It keeps one spelling for each tag across your library.

In the search box a bare `#` is enough: the tags in most conspects are offered straight away. The
**#** button at the start of the search box types one for you, handy on a phone, where `#` is a
keyboard page away. Searching in an open conspect, a tag you start there (`#` and a letter, or the button) moves the
search to your whole library, with the words you typed, and offers the tags there; `#` and a space
still finds a heading in the Markdown source.

Choose a folder in the tree, say Java › Collections, and a new conspect made from its list
starts with that chain in its frontmatter (`java#collections` under `tags:`), so it lands in the same
folder. A tag chosen elsewhere (a link, the search box) comes alone. A conspect you leave
without writing anything is not kept.

Right-click a row in the sidebar (press and hold it on a touch screen, or press the menu key on
it) for its menu: a folder offers **Open**, a conspect **Open** and **Delete**. Delete asks
first; deleting the conspect you have open takes you back to the list.

See [TAG-CHAIN-SPEC.md](TAG-CHAIN-SPEC.md) for the full specification and examples.

### Markdown-native

Every conspect is ordinary Markdown: frontmatter, GitHub-flavored Markdown, syntax highlighting, sanitized raw HTML, import/export of `.md` files, folders and ZIP archives. Your knowledge stays in a format that doesn't belong to Konspecter.

### A colour for each conspect

In the list, a conspect without a cover shows its first letter on a colour of its own: a pastel
picked for it at random, the same every time. To choose another, click the coloured circle in its
Details (before Properties): pick any colour from the spectrum, or one of the nine you chose last,
kept in the row under it. **Default colour** goes back to the pastel. The colour is written in the
conspect's frontmatter (`color: "#4f8fd6"`), so it syncs and stays in the file.

On a phone the list is more compact: a small cover with the date of the last edit on it
(as 12.11.26), and beside it the title and the tags.

### Local-first

Your library lives on your device and works offline: IndexedDB in the web app, installable PWA, no cloud account required for local use, offline full-text search, remembered reading position, export at any time. The hosted service is optional.

### Two editors

Konspecter provides two ways to work with the same content: a distraction-free, Telegraph-like editor, and a Markdown source editor powered by CodeMirror. Switching between them does not change what your conspect means.

The text editor's toolbar formats text and draws a horizontal line (`---`). Its Link tool (`⌘K`, `Ctrl+K` elsewhere) asks for the address of the selected text in a dialog; on a link, it removes the link. In both editors, paste a web address over selected text and the text becomes a link to it. In the text editor, put the caret in a link and a button under it opens the link; put it in
code, inline or a code block, and the button copies the code.

In both editors, Enter in a list starts the next item: the next number, or an unticked `[ ]` for a
task. In the Markdown editor that holds on any line of an item, also one that wrapped onto the
next line.

In a list, the text editor's toolbar moves the item a level deeper (**Indent item**) or back
up a level (**Outdent item**), the tools to use on a phone, which has no `Tab` key. From the
keyboard, use `Tab` / `⇧Tab`, or `⌘]` / `⌘[` (`Ctrl+]` / `Ctrl+[` elsewhere).

Deleting a large selection asks first, so text you selected without noticing is not lost:
in both editors, `Backspace` or `Delete` (or a phone keyboard's delete) over a selection of four
words or more opens **Delete the selected text?** with the number of words. **Delete** or
`Enter` deletes it; **Cancel** or `Esc` keeps it selected. Fewer words go at once, and cutting
(`⌘X`) never asks. A build can ask from another number of words, or never (see
[Development](#development)).

**Blur** hides a phrase on screen, handy when you stream or share your screen: select it and
press the Blur tool or `⌘⇧H` (`Ctrl+Shift+H` elsewhere). It is saved in the file as
`||phrase||`, so it stays blurred the next time, on every device, in both editors, the reader
and the list of conspects. Click or tap a blurred phrase to see it; in an editor it shows while
the cursor stays in it, and it is blurred again when you click outside the editor or switch to
another window. Moving the cursor in with the keyboard never shows it. Blur works
with the other tools: blur inline code (``||`token`||``) and its Copy button copies the code
without showing it. Blurring only hides the phrase on screen: the file still holds it, and other
apps show it as it is.

**Secrets** hide whole conspects behind a PIN, for when the screen is streamed or shared. In
Settings → Secrets, set a four-digit PIN, then list the secret tags: a conspect with any of them
(`#secret`, `#work#secret`) is secret. Opening one shows red "TOP SECRET" stamps and asks for the
PIN; the right one shows the conspect until you open another, after which it asks again. Lists
show a secret conspect's title, with "Secret" in place of its text, cover and headings. Tick
**Hide in navigation** and the secret tags and their conspects leave the sidebar and the list
of conspects: only a search (`#secret`, or words from the title or text) finds them. Once the
PIN is set, the Secrets settings open with it; inside, **Change PIN** and **Disable Secrets** do
not ask for it again. **Disable Secrets** removes the PIN, so no conspect is secret any more (with
sync, on every device). The secret tags are kept for when you set a PIN
again. Only the app hides secret conspects: the files, sync and exports keep every word.

With sync, the Secrets settings sync too, end-to-end encrypted like your conspects: a PIN and
secret tags set on one device are the same on every device, and the later change wins. Forgot
the PIN? On a device that syncs, every PIN prompt has a **Forgot the PIN?** link to your
account's settings on the site, where **Reset the secrets PIN** takes it off every device; the
secret tags stay, and you set a new PIN in Settings → Secrets on any of them. A device that does
not sync cannot restore a PIN, so keep it in a safe place: Settings reminds you when you save one.

![The same conspect in the text editor and in the Markdown source editor](docs/assets/editors.png)

### Search

Combine tags with full-text search: `hashmap #java`. Search is local and works without an internet connection.

The best matches come first: a word in a conspect's title or tags counts more than one in its
text, a rare word more than a common one, and a word that fills a short conspect more than one
mentioned once in a long one. Search by tags alone and the newest conspects come first.

Open a conspect from the results and the same words are already searched in it: the matches are
marked and the page scrolls to the first one, so you land where the search found it. The arrows
in the search box go on to the next match.

![Search for "leader" within the #distributed-systems tag, with the tag tree open](docs/assets/search.png)

### Desktop files

The desktop application uses a real folder of Markdown files:

```text
~/Konspecter/
├── distributed-systems.md
├── java-collections.md
├── postgres.md
└── ...
```

Folders follow the tags: a conspect lives in the folder of its first tag chain, so
`#Java#Collections` is `java/collections/`. Konspecter names the folders it makes in lower
kebab case (`#My_Notes` is `my-notes/`, `#Коллекции` is `kollektsii/`), so the same folder
works on macOS, Windows and Linux. The sidebar still shows your tags as you wrote them, and a
folder you already have, such as `Java/` or `My Notes/`, is used as it is.

They can be opened alongside the tools you already use — VS Code, Vim, Git, other Markdown tools. Konspecter should fit into your workflow, not lock you into its own database format.

#### Several folders at once

Keep a personal folder, a work folder and a Git repository of notes side by side. Add a
folder with the folder-with-a-plus button next to Settings in the sidebar, or in
**Settings → Library → Add folder…**. With more than one, each folder is a root of the
sidebar's tree, holding its own tags and conspects; fold the ones you don't need.

Right-click a folder's root (press and hold it on a touch screen, or press the menu key on it)
for everything you can do with it:
**New conspect here**, **Show in Finder** (Explorer, Files), **Alias…**, **Ignored files…**
(its `.konspecterignore`), **Reformat…** (move its conspects into their tags' folders),
**Add folder…** and **Disconnect…**, which asks first and leaves the files where they are.

**Settings → Library** lists your folders with the date each was added. From there you can
show a folder in your file manager, give it an alias (shown instead of its name), or
disconnect it. Disconnecting a folder deletes no file: its files and folders stay where they
are. Since your folders are the same on every device, the folder is disconnected on all of
them: your other computers keep its files, and the browser and your phone no longer show its
conspects. Any folder can be disconnected, the default one too, and added again later.

Sync covers every folder, and your folders look the same on every device. A new conspect goes
into the folder of the conspect you have open, or Konspecter asks each time (**Settings → New
conspects**). A conspect from another computer goes into your folder of the same name (its
alias, or its own name); if this computer has none, Konspecter makes one in your home folder,
`Konspecter Work` for a folder named Work, and connects it. Give a folder another alias and its
conspects move to a folder of that name on your other computers too. In the browser and on
your phone, the sidebar shows the same folders as roots, sorted by name. A conspect from before
folders synced is filed in its folder the next time a computer syncs. Press and hold a folder's
root there (or right-click it) for **New conspect here** and **Disconnect…**, which disconnects
the folder on every device: computers keep its files, but if no computer has the folder, its
conspects are gone.

Make the desktop window narrow and the sidebar steps aside; make it wide again and the sidebar
comes back. If you hid the sidebar yourself, it stays hidden at any width.

### Mobile

Konspecter runs on Android through Capacitor. The same knowledge base travels with you while remaining local-first. No Play Store needed — install it from [RuStore](https://www.rustore.ru/catalog/app/app.konspecter.mobile), install the APK from the latest release, or use the PWA.

On a phone the main buttons sit in a rounded bar at the bottom of the screen: the sidebar, the
list, a big round **+** in the middle for a new conspect, search and settings. Search opens
just above the bar, so its buttons stay where they are: a circle fades in in the middle and
grows quickly to both sides, then the search box fades in. The search button closes it again:
the search box fades out, the bar shrinks back and the circle fades away. Opening the sidebar
ends the search too. The settings button toggles Settings: tapped again there, it closes them
and takes you back to where you were, as does the **×** beside the Settings title.
In the text editor, a small round bar of its own sits just above Settings; with search open,
the two share one row across the screen, the bar at its right edge. The bar's one button shows
the formatting you are in (or the last one you used), and tapping it opens every formatting
tool above it: a circle fades in just above the bar and grows up into a column, then the tools
fade in; it closes the same way backwards.
Under it, the pencil (**Edit**) turns typing on and off. Turned off, tapping the text to read,
scroll or follow a link never brings up the keyboard; you can still select text and format it
with every tool. Turned on again, the caret is back where it was, with the keyboard. The phone
remembers your choice; a new conspect always opens with Edit on.
Right above the pencil, the same bar holds **Undo** once you have changed something: one tap
takes back the last change, without bringing up the keyboard. Once you undo, **Redo** appears
above it to bring the change back; Undo stays where it was, so you can keep tapping it. Before
any change neither is there. The Markdown editor has the same Undo and Redo, in a bar of their
own over Settings that is there only with them. On a computer, use `⌘Z` and `⇧⌘Z` (`Ctrl+Z`
and `Ctrl+Shift+Z` or `Ctrl+Y` elsewhere), or Undo and Redo at the top of the text editor's
unfolded toolbar.

The back button (or the back gesture) works inside the app: it closes an open search, the
sidebar or a dialog, then goes back to the page you came from, and from a conspect back to the
list. Only on the list, with nowhere further back, does it leave the app.

On a phone, a dialog (a link's address, a question before deleting) fills the screen, with
larger text, fields and buttons that are easy to tap; the buttons stay right under the content,
above the keyboard.

On a phone, a tag's list (tap a tag's name in the sidebar) comes grouped: first the
conspects of the tag itself, then those of every tag below it, each group under a thin line
with the tag's name; the deeper the tag, the further in its conspects sit. Tap a name in a
line to open that tag's list. While you scroll, the lines of the group you are reading and of
the tags above it stay at the top, one under the other, so you always see where you are.

Swipe right to go back and left to go forward: the page you go to slides in from that side.
The sidebar slides in from the left and back out again. With reduced motion turned on in the
system, pages and the sidebar change at once.

<p align="center">
  <img src="docs/assets/mobile.png" width="720" alt="Konspecter on a phone: the list of conspects, a conspect with the formatting tools unfolded, and a tag's list grouped by the tags below it, with search open above the bar">
</p>

---

## Sync

Konspecter can synchronize your library through a Konspecter Sync Server. Sync is **optional**: your local library does not depend on it.

Conspects are end-to-end encrypted before they leave your device; only what you choose to [share](#sharing) is readable on the server. When the same conspect changes on two devices, the later edit wins, and an edit always beats a deletion, so one conspect stays one conspect. See [Sync](docs/architecture/sync.md) for the details.

Each account has a storage quota on the server (512 MB unless the server sets another; the site's terms state it). Settings → Sync shows how full it is, in percent. When it is full, changes that need more room wait on your device until you delete conspects you no longer need; nothing is lost, and everything else keeps syncing.

Your account's settings on the site list the devices that sync with it. **Disconnect** stops a device syncing; it keeps its conspects. **Disconnect and wipe** is for a device you no longer have, or one that is lost or given away. It asks first. The device stops syncing at once, and the next time it goes online it erases the conspects it holds. On a computer, the Markdown files sync covers are deleted for good, not moved to the trash; other files in the folder stay. Changes it had not synced are lost; your account and your other devices keep every conspect. Until the device has wiped itself, the site lists it as waiting; **Remove from list** drops one that will never come online again (it is then no longer wiped). The next time the app starts, it says it was wiped.

### Sharing

Share one conspect, or every conspect with a tag, with other people who sync with the same
server. Right-click a conspect or a tag in the sidebar (press and hold it on a touch screen) and
choose **Share…**, or use the Share button in a conspect's details. Enter the email addresses or
account IDs of the people to invite, separated by commas; an account's ID is in Settings → Sync.
They read what you share and see your edits as they sync. They cannot change it.

**What you share is not end-to-end encrypted.** Konspecter asks before the first invitation: the
server then keeps a readable copy for the people you invite, until you unshare it. Everything
else stays encrypted. A shared tag also covers the conspects that get it later. Secret conspects
are left out of it.

Once something is shared, the sidebar has a **Share** section above Recent. Under **Me** is
everything you share, with **Unshare** in its menu; to stop sharing with one person, open
**Share…** again. Below is a folder for each person who shares with you.

An invitation appears in the app of the person you invite: **Accept** it, **Decline** it, or
answer **Later** from the inbox next to the Markdown button. No email is sent, so tell them to
look. What others share with you is only in the **Share** section, not in your lists or search,
and **Remove** in its menu takes it off your devices. Unsharing cannot take back what people have
already read or copied.

### Self-hosting

The Sync Server is open source and can be self-hosted, free of charge. Each release publishes images for amd64 and arm64: the API, the account site and the web app, run with Docker Compose behind Caddy, which gets HTTPS certificates by itself.

You need a Linux host with Docker, two DNS names pointing at it (one for the site and the API, one for the web app) and ports 80 and 443 open.

Download `konspecter-deploy-vX.Y.Z.tar.gz` from the [latest release](https://github.com/konspecter/konspecter/releases), then:

```sh
tar -xzf konspecter-deploy-vX.Y.Z.tar.gz && cd konspecter-deploy-vX.Y.Z
cp .env.example .env   # fill in the addresses, a database password and email
docker compose up -d
```

Open your site to create an account. Then, in the app, enter the site's URL under **Settings → Sync** (the field starts with Konspecter's own `https://konspecter.com`; the web app you host fills in your site by itself) and sign in with the browser, or scan the QR code in the site's settings.

See the [self-hosting guide](docs/self-hosting.md) for the settings, a private server, upgrades and backups.

---

## Hosted Sync

Konspecter may also provide a hosted Sync service for people who don't want to operate their own server.

The principle is simple:

> **You don't pay for access to your own knowledge.**
>
> You pay for infrastructure that synchronizes it.

Local use remains independent of the hosted service. If a hosted subscription expires:

- your local library remains available;
- your Markdown files remain yours;
- local decryption continues to work;
- export continues to work;
- only hosted synchronization stops.

Self-hosting remains an option.

[Learn more about Konspecter Sync →](https://konspecter.com)

---

## Platforms

| Platform                | Status    |
| ----------------------- | --------- |
| Web / PWA               | Available |
| macOS                   | Available |
| Windows                 | Available |
| Linux                   | Available |
| Android                 | Available |
| Self-hosted Sync Server | Available |

[Download the latest release →](https://github.com/konspecter/konspecter/releases)

---

## Quick start

### Web

Open the web application and install it from your browser.

**Web app:** https://app.konspecter.com

After the first visit, the application continues to work offline. When a new version is
out, a quiet line under the top bar says so: **What's new?** opens the list of changes, in the
app's language, with **Update** to switch to it and **Cancel** to stay a while longer.

### Desktop

Download the latest release for your platform:

- [macOS](https://github.com/konspecter/konspecter/releases)
- [Windows](https://github.com/konspecter/konspecter/releases)
- [Linux](https://github.com/konspecter/konspecter/releases)

Once a day the app looks for a newer release (Settings → App → New versions). When there is
one, a quiet line under the top bar says so; its **Download** link fetches the installer for
your computer (the macOS one for your Mac's processor), not the release page. **What's new?**
opens what the release changes, in the app's language, with **Download** and **Cancel**.

The macOS app is not notarized by Apple yet, so macOS asks before opening it the first time:

1. Drag Konspecter to Applications and open it; macOS says it could not verify the app.
   Click **Done**.
2. Open **System Settings → Privacy & Security**, find the message about Konspecter and click
   **Open Anyway**, then confirm.

Or, in Terminal: `xattr -dr com.apple.quarantine /Applications/Konspecter.app`. If macOS asks
for your login password to use "Konspecter WebCrypto Master Key", enter it and click **Always
Allow**; once is enough, updates included.

The Windows app is not code-signed yet. Windows SmartScreen may say it protected your PC: click
**More info → Run anyway**. Kaspersky may report the installer and `Konspecter.exe` as
`PDM:Trojan.Win32.Generic`. That is a guess from how the app behaves (it reads and writes your
notes folder and keeps the sync sign-in in Windows Credential Manager), not a virus it has found.
If you downloaded the file from the [releases page](https://github.com/konspecter/konspecter/releases),
compare its SHA-256 (`certutil -hashfile <file> SHA256`) with the one GitHub shows next to it,
then restore it from Kaspersky's quarantine and add it to the exclusions.

Conspects are stored in:

```text
~/Konspecter
```

**Settings → Library → Add folder…** connects more folders, and the same table lets you
remove one, the default too, without touching its files (see
[Several folders at once](#several-folders-at-once)).

### Android

Install it from [RuStore](https://www.rustore.ru/catalog/app/app.konspecter.mobile), which keeps it
up to date, or download the APK from the [latest release](https://github.com/konspecter/konspecter/releases).

An APK from a release up to 0.4.1 was a debug build, signed with another key, so a newer one
does not install over it: sync or export your conspects, uninstall the old app, then install
the new one.

---

## Keyboard shortcuts

Konspecter is designed to be fast to use from the keyboard.

On macOS, use `⌘`; elsewhere, use `Ctrl`.

| Shortcut                   | Action                     |
| -------------------------- | -------------------------- |
| `⌘P` / `Ctrl+P`            | Search                     |
| `⌘N` / `Ctrl+N`            | New conspect               |
| `⌘,` / `Ctrl+,`            | Settings                   |
| `⌘S` / `Ctrl+S`            | Save now                   |
| `⌃Tab` / `Ctrl+Tab`        | The conspect opened before |
| `⌃⇧Tab` / `Ctrl+Shift+Tab` | One step back in that loop |
| `/`                        | Search                     |
| `n`                        | New conspect               |
| `?`                        | Show shortcuts             |

Outside text fields, `/`, `n` and `?` are available as quick shortcuts.

`Ctrl+Tab` (Control on macOS too) works like switching tabs in an editor: press it once to go
to the conspect you had open before, and again to come back. Keep Ctrl held and press Tab again
to go further back through the conspects you opened, then the rest of Recent, round in a loop;
add Shift (`Ctrl+Shift+Tab`) to step back through the loop if you went too far; let go of Ctrl to stay
on the one you reached. Browsers keep `Ctrl+Tab` for their own tabs, so
it works in the desktop app, not in a browser tab.

In the editor, `⌥↑` / `⌥↓` (`Alt+↑` / `Alt+↓` elsewhere) move the line, list item or selected
lines up or down. The rows being moved are highlighted in the colour of the current search match
while you hold Option or Alt, and the highlight fades away when you let go. The page scrolls with
them, so the line you are moving stays in the middle of the screen. Nothing jumps: the moved rows,
the row they pass and the page glide quickly to their new places, so you can follow the move with
your eyes (they simply jump if your system asks for reduced motion).

`⌥⌫` (`Ctrl+Backspace` elsewhere) deletes the word before the cursor the same way in both
editors: any spaces and punctuation right before the cursor go with the word, and the space in
front of the word stays.

`⌘⇧V` (`Ctrl+Shift+V` elsewhere) pastes the clipboard as plain text, without its formatting. In
the macOS desktop app it is **Edit → Paste and Match Style**; in Safari that item is `⌥⇧⌘V`.

When Konspecter asks something (a link's address, a folder's name, whether to delete a
conspect), it opens a small dialog of its own: the question, then the buttons at the right,
the one that goes ahead first. `Enter` goes ahead, `Esc` or a click outside cancels, and `Tab`
moves between the field and the buttons without leaving the dialog.

---

## Development

### Requirements

- Node.js ≥ 22.22
- pnpm 10
- Go 1.27
- Rust via `rustup` for the desktop app
- JDK 21 and Android SDK for Android development

Install dependencies:

```sh
pnpm install
```

Run the web application:

```sh
pnpm dev
```

Build-time settings of the web app, which the desktop and mobile apps bundle, are listed in
`apps/web/.env.example`; copy it to `apps/web/.env.local` or set them in the environment of the
build. `VITE_KONSPECTER_CONFIRM_DELETE_WORDS` is how many words a selection holds before
deleting it asks first: 4 when unset, `0` never asks.

```sh
VITE_KONSPECTER_CONFIRM_DELETE_WORDS=10 pnpm build
```

Run all checks:

```sh
pnpm check
```

Run every check CI runs, on your machine (web, server, desktop, Android, end-to-end, the
Docker images, and a stress run of the unit tests; it needs Docker as well):

```sh
pnpm check:all
```

`pnpm install` also sets up a git `pre-push` hook that runs `pnpm check:all` before each push
and stops the push when a check fails. Push the commit you have checked out, with nothing left
uncommitted, since the checks run on the working tree. To push without the checks, use
`git push --no-verify`.

Run end-to-end tests:

```sh
pnpm e2e
```

Run server tests:

```sh
cd apps/server
go test ./...
```

Run the desktop application:

```sh
pnpm --filter @konspecter/desktop dev
```

Build an Android debug APK:

```sh
pnpm --filter @konspecter/mobile android:debug
```

---

## Android debugging

Connect a device with USB debugging enabled:

```sh
adb devices
```

Build the debug APK:

```sh
pnpm --filter @konspecter/mobile android:debug
```

Install it:

```sh
adb install -r apps/mobile/android/app/build/outputs/apk/debug/app-debug.apk
```

Start the application:

```sh
adb shell am start -n app.konspecter.mobile/.MainActivity
```

For WebView debugging, open `chrome://inspect` in desktop Chrome and inspect the Konspecter WebView.

Debug builds expose the WebView for inspection; release builds do not.

To inspect application logs:

```sh
adb logcat -s Capacitor/Console
```

---

## Documentation

- [Architecture](docs/architecture/overview.md)
- [Architecture decisions](docs/architecture/decisions/)
- [Tag-Chain specification](TAG-CHAIN-SPEC.md)
- [Testing](docs/testing.md)
- [Performance](docs/performance.md)
- [Security](docs/security.md)
- [Self-hosting](docs/self-hosting.md)
- [Releasing](docs/release.md)
- [License policy](docs/license-policy.md)
- [Changelog](CHANGELOG.md)
- [Contributing](AGENTS.md)

---

## Project structure

Konspecter is a monorepo containing the applications, server, and shared packages.

```text
apps/
├── web/
├── site/
├── desktop/
├── mobile/
└── server/

packages/
└── ...
```

The web, desktop, mobile applications and shared packages are MIT licensed.

The Sync Server is licensed under **GNU AGPL v3**.

See the individual `LICENSE` files for the exact terms.

---

## Contributing

Konspecter is open source and contributions are welcome.

Before opening a pull request, please read:

- [Working rules, commands and conventions](AGENTS.md)
- [Architecture](docs/architecture/overview.md)
- [Security policy](docs/security.md)

For security issues, please follow the project's security policy rather than opening a public issue.

---

## License

Different parts of Konspecter use different licenses.

### Applications and shared packages

The web, account site, desktop and mobile applications, together with the shared packages, are licensed under the **MIT License**.

### Sync Server

The Sync Server is licensed under **GNU Affero General Public License v3 (AGPL-3.0-only)**.

See the `LICENSE` file in each component for the applicable terms.

---

## Status

Konspecter is under active development.

The core application is already usable; hosted Sync and the surrounding commercial infrastructure are being developed separately.
