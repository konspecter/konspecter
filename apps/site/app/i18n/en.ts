/**
 * English, the default language and the source of the site's message keys.
 * Other languages must translate every key (`Dictionary` in i18n.ts).
 * `{name}` is a placeholder; objects are plural forms. The site says
 * "conspect" for a note, as the app does.
 */
export const en = {
  "site.title": "Konspecter",
  "site.description":
    "A notebook for everything worth keeping: write, find in a moment, use it offline on your computer, phone and in the browser.",
  "site.skipToContent": "Skip to content",
  "site.home": "Konspecter home",
  "site.language": "Language",
  "site.languageApply": "Change",
  "site.toLight": "Switch to the light theme",
  "site.toDark": "Switch to the dark theme",
  "site.sourceCode": "Konspecter on GitHub",
  "site.footerLinks": "About the site",
  "site.download": "Download",
  "site.markdown": "Markdown cheatsheet",
  "site.tagChain": "Tag-Chain",
  "site.terms": "Terms",
  "site.privacy": "Privacy",
  "site.footer": "Konspecter: a notebook for everything worth keeping.",

  "contacts.label": "Contacts",
  "contacts.telegram": "Telegram",
  "contacts.vk": "VK",
  "contacts.github": "Leave feedback on GitHub",

  "home.title": "A notebook for everything worth keeping",
  "home.lead":
    "Lectures and books, recipes and trips, work and ideas: write them down in Konspecter and find them again in a second. It works without the internet, on your computer, your phone and in the browser, and your notes stay yours.",
  "home.specimenLabel": "A conspect as Konspecter stores it",
  "home.examples": "Examples",
  "home.exampleOf": "{name}, {index} of {count}",
  "home.example.recipe": "Recipe",
  "home.example.devops": "DevOps",
  "home.example.rust": "Rust",
  "home.example.books": "Books",
  "home.download": "Download for {platform}",
  "home.openWeb": "Open in the browser",
  "home.featuresTitle": "Why Konspecter",
  "home.feature.write.title": "Just start writing",
  "home.feature.write.text":
    "A calm page with headings, lists and checklists. Nothing to learn: type, and it looks right.",
  "home.feature.find.title": "Find anything in a moment",
  "home.feature.find.text":
    "Type a word you remember and the conspect appears while you type, among everything you have ever written.",
  "home.feature.tags.title": "Tags instead of folders",
  "home.feature.tags.text":
    "Write #recipes or #work#meetings anywhere in the text and the conspect files itself under that topic. One conspect can sit under several at once. {tagChain}",
  "home.feature.tags.link": "How tags build the tree",
  "home.feature.offline.title": "No internet? No problem",
  "home.feature.offline.text":
    "Everything is kept on your device, so Konspecter opens at once and works on a plane or underground. It catches up when you are back online.",
  "home.feature.devices.title": "On all your devices",
  "home.feature.devices.text":
    "Connect your computer, phone and browser to one account by scanning a QR code, and a conspect written on one shows up on the others. Or sync them your own way, with a cloud drive or a server of your own.",
  "home.feature.devices.textNone":
    "Your computer, phone and browser can share the same conspects: sync them your own way, with a cloud drive, export and import, or a server of your own.",
  "home.feature.private.title": "Private and yours",
  "home.feature.private.text":
    "Conspects are locked with a passphrase only you know before they leave your device: nobody else can read them, not even the server that keeps them, except those you choose to share. And each one is an ordinary text file you can open anywhere.",
  "home.feature.private.textNone":
    "Konspecter sends your conspects nowhere: they are ordinary text files that go only where you put them and open anywhere.",
  "home.markdown.title": "Konspecter speaks Markdown",
  "home.markdown.text":
    "Every conspect is plain Markdown: a few simple marks, like # for a heading or ** for bold. You can write without them, the toolbar formats for you. To get the most out of Konspecter, spend ten minutes on Markdown: it works the same in many other editors and on GitHub.",
  "home.markdown.marks": "Markdown marks",
  "home.markdown.cheatsheet": "Markdown cheatsheet",
  "home.markdown.guide": "Learn Markdown",
  "home.free": "Free, and no account needed.",
  "home.allPlatforms": "All platforms",
  "home.sync.title": "Sync between your devices",
  "home.sync.lead":
    "Konspecter needs no server: each device keeps its conspects itself. To have the same ones everywhere, sync them your own way or through Konspecter sync.",
  "home.sync.leadNone":
    "Konspecter needs no server: each device keeps its conspects itself. To have the same ones everywhere, sync them your own way.",
  "home.sync.free": "Free",
  "home.sync.own.title": "Your own way",
  "home.sync.own.headline": "No account",
  "home.sync.own.folder":
    "On a computer, every conspect is a Markdown file in a folder. Keep that folder in iCloud Drive, Dropbox, Yandex Disk, Syncthing or Git (Settings → Library → Add folder…), and your computers share it.",
  "home.sync.own.transfer":
    "On a phone or in the browser, move conspects over as .md files, a folder or a ZIP archive in Settings → Import & export.",
  "home.sync.own.server":
    "Or run a Konspecter server of your own: it costs nothing and starts from ready-made images.",
  "home.sync.own.guide": "Self-hosting guide",
  "home.sync.service.title": "Konspecter sync",
  "home.sync.service.text":
    "Connect your computer, phone and browser to one account by scanning a QR code, and a conspect written on one shows up on the others. Conspects are locked with a passphrase only you know before they leave your device: not even the server can read them, except those you choose to share.",
  "home.sync.every": "every {period}",
  "home.sync.for": "for {period}",
  "home.sync.cancel": "Cancel any time.",
  "home.sync.trial": "The first {trial} are free.",
  "home.sync.connect": "Connect your devices",
  "home.sync.try": "Try sync for free",
  "home.sync.buy": "Buy sync",
  "home.sync.terms": "Prices and terms",
  "home.downloadsTitle": "Get Konspecter",
  "home.downloadsLead": "The same app on your computer, your phone and in the browser.",
  "home.downloadsMore": "Installing help, every release and more",
  "home.platform.macos": "macOS",
  "home.platform.windows": "Windows",
  "home.platform.linux": "Linux",
  "home.platform.android": "Android",
  "home.platform.web": "Web",
  "home.platformNote.macos": "Apple silicon and Intel",
  "home.platformNote.windows": "Windows 10 and later",
  "home.platformNote.linux": "AppImage and .deb",
  "home.platformNote.android": "Android 7 and later",
  "home.platformNote.web": "Any modern browser, installable as an app",
  "home.macosFirstOpen":
    "The macOS app is not notarized by Apple yet. The first time, open it, then click Open Anyway in System Settings → Privacy & Security.",
  "home.get": "Download",
  "home.open": "Open",
  "home.rustore": "Get it on RuStore",
  "home.rustoreLead": "Get it on",

  "download.title": "Download Konspecter",
  "download.lead":
    "The same app on your computer, your phone and in the browser. Free, and no account needed.",
  "download.none": "The apps are on the {releases}.",
  "download.releasesPage": "releases page on GitHub",
  "download.macos.title": "Opening the Mac app the first time",
  "download.macos.why":
    "The app is not notarized by Apple yet, so macOS asks before opening it the first time:",
  "download.macos.step1":
    "Drag Konspecter to Applications and open it. macOS says it could not verify the app: click Done.",
  "download.macos.step2":
    "Open System Settings → Privacy & Security, find the message about Konspecter, click Open Anyway and confirm.",
  "download.macos.terminal": "Or run this in Terminal once:",
  "download.macos.keychain":
    "If macOS asks for your login password to use “Konspecter WebCrypto Master Key”, enter it and click Always Allow. Once is enough, updates included.",
  "download.android.title": "Installing on Android",
  "download.android.text":
    "The app comes as an APK file. Open it once it has downloaded; if Android asks, allow your browser to install apps, then tap Install.",
  "download.android.rustore": "Or install it from {rustore}, which keeps it up to date.",
  "download.web.title": "In the browser",
  "download.web.text":
    "The web app works in any modern browser and keeps working without the internet after the first visit. To have it as an app of its own, click Install in the address bar of Chrome or Edge, or use Add to Dock or Add to Home Screen in Safari.",
  "download.library.title": "Where your conspects are kept",
  "download.library.text":
    "On a computer, every conspect is a Markdown file in the Konspecter folder in your home folder; Settings → Library → Add folder… adds others, and the app works in all of them at once. On a phone and in the browser they are kept inside the app, and Settings → Import & export moves them in and out.",
  "download.more.title": "More",
  "download.more.releases": "Every release and what changed in it",
  "download.more.source": "Source code on GitHub",
  "download.more.cheatsheet": "Markdown cheatsheet",
  "download.more.guide": "Learn Markdown",
  "download.more.selfHosting": "Run a sync server of your own",

  "cheatsheet.title": "Markdown cheatsheet",
  "cheatsheet.lead":
    "The marks you will use most. Type them in the Markdown editor, or format with the toolbar in the text editor: Konspecter keeps the same Markdown either way.",
  "cheatsheet.what": "What",
  "cheatsheet.type": "You type",
  "cheatsheet.get": "You get",
  "cheatsheet.section.text": "Text",
  "cheatsheet.section.lists": "Lists",
  "cheatsheet.section.blocks": "Blocks",
  "cheatsheet.section.tags": "Tags",
  "cheatsheet.tagsLead":
    "Konspecter's own mark: # right before a word, anywhere in the text. The conspect then shows up under that tag. {link}",
  "cheatsheet.tagChain": "How tags build the tree",
  "cheatsheet.clue.heading": "Headings",
  "cheatsheet.clue.paragraph": "Paragraphs: a blank line between",
  "cheatsheet.clue.bold": "Bold",
  "cheatsheet.clue.italic": "Italic",
  "cheatsheet.clue.strike": "Strikethrough",
  "cheatsheet.clue.code": "Code in a line",
  "cheatsheet.clue.link": "Link",
  "cheatsheet.clue.bullets": "Bulleted list",
  "cheatsheet.clue.numbered": "Numbered list",
  "cheatsheet.clue.tasks": "Checklist",
  "cheatsheet.clue.quote": "Quote",
  "cheatsheet.clue.codeBlock": "Code block",
  "cheatsheet.clue.rule": "Divider",
  "cheatsheet.clue.table": "Table",
  "cheatsheet.clue.tag": "Tag",
  "cheatsheet.clue.chain": "Tag inside a tag",
  "cheatsheet.clue.tags": "Several tags",
  "cheatsheet.more": "That is the short version. {link} explains every mark in detail.",
  "cheatsheet.guide": "The Markdown Guide",

  "tagChain.title": "Tag-Chain: tags that build the tree",
  "tagChain.lead":
    "In Konspecter you don't make folders and then sort conspects into them. You write a tag or two right in the text, and Konspecter builds the tree from them. This is how it works.",
  "tagChain.write": "You write",
  "tagChain.get": "You get",
  "tagChain.tree": "Tree",
  "tagChain.conspects": "Three conspects",
  "tagChain.tag.title": "A tag is a word with # in front",
  "tagChain.tag.text":
    "Put # right before a word, anywhere in a conspect: in a sentence, a heading or a list. The conspect then shows up under that tag. Capital letters don't matter: #Recipes and #recipes are one tag.",
  "tagChain.chain.title": "Each # adds a level",
  "tagChain.chain.text":
    "Write tags one after another, with no spaces, and each goes inside the one before it: three tags in a row make three levels of the tree. With a space between them, they are separate tags instead.",
  "tagChain.shared.title": "One tag, many places",
  "tagChain.shared.text":
    "A tag is just one word, so the same word can sit under different topics. Italy can belong to your travels and your recipes at once and still be one tag. A conspect tagged only #italy shows up wherever Italy does.",
  "tagChain.find.title": "Finding conspects",
  "tagChain.find.text":
    "Search for #italy and you get every conspect with that tag, wherever it sits in the tree. Add a word, like pasta #italy, to narrow it down. Or click a folder in the tree to see the conspects under it.",
  "tagChain.folders.title": "Folders on your computer",
  "tagChain.folders.text":
    "On a computer every conspect is a file, and the tree is also the folders the files are kept in. The first chain of tags picks the folder: change it, and the file moves. Put a file into a folder yourself, and Konspecter writes the folder's tags into it.",
  "tagChain.why.title": "Why it works this way",
  "tagChain.why.short":
    "Short names you can reuse: one Italy, not a separate one under every topic.",
  "tagChain.why.inPlace":
    "No list of categories to keep tidy on the side: the tree is whatever your conspects say.",
  "tagChain.why.plain":
    "Tags are plain text, so they still make sense in any other editor and stay with your conspects wherever they go.",
  "tagChain.spec.title": "The full specification",
  "tagChain.spec.text":
    "Tag-Chain is an open specification. Every rule, with examples, is on GitHub:",
  "tagChain.spec.spec": "The Tag-Chain specification",
  "tagChain.spec.rules": "How Konspecter reads tags",
  "tagChain.spec.folders": "How folders follow tags on a computer",
  "tagChain.spec.credit":
    "Building Tag-Chain into an app of your own? Please name the specification as its source.",

  "site.signIn": "Sign in",
  "site.signOut": "Sign out",
  "site.account": "Account",
  "site.settings": "Account settings",

  "settings.title": "Settings",
  "settings.lead": "You are signed in as {email}.",
  "settings.leadNamed": "Hello, {name}. You are signed in as {email}.",
  "settings.accountId": "Your account ID, for people who want to share conspects with you:",
  "settings.sections": "Settings sections",
  "settings.status.trialing": "Trial until {date}",
  "settings.status.granted": "Free until {date}",
  "settings.status.lifetime": "For life",
  "settings.status.active": "Active",
  "settings.status.past_due": "Payment failed",
  "settings.status.canceled": "Ends {date}",
  "settings.status.expired": "Not active",
  "settings.secrets.title": "Secrets",
  "settings.secrets.lead":
    "In the app, a PIN keeps secret conspects off the screen until it is typed, and every device you sync uses the same one. Forgot it? Reset it here: every device drops it, and you set a new one on any of them in Settings → Secrets. The secret tags stay.",
  "settings.secrets.reset": "Reset the secrets PIN",
  "settings.secrets.done": "The PIN is reset. Each device drops it the next time it syncs.",
  "settings.secrets.wasReset":
    "The PIN was reset on {date}. Set a new one in the app, in Settings → Secrets, on any device.",
  "settings.secrets.none": "No device has synced a PIN yet.",
  "settings.secrets.failed":
    "The secrets settings could not be loaded. Reload the page to try again.",
  "settings.name.title": "Your name",
  "settings.name.label": "Name",
  "settings.name.hint": "Used to greet you on this page. Leave it empty to see your email instead.",
  "settings.name.save": "Save name",
  "settings.name.saved": "Name saved.",
  "settings.connect.title": "Connect an app",
  "settings.connect.lead":
    "Show a QR code and scan it with Konspecter on your phone (Settings → Sync → Scan QR code). It connects the app to this account; no code to type.",
  "settings.connect.inactive":
    "Sync is not active for this account, so no new app can be connected. The ones connected already can be disconnected below.",
  "settings.connect.show": "Show QR code",
  "settings.connect.again": "Show a new code",
  "settings.connect.done": "Done",
  "settings.connect.qrLabel": "QR code that connects an app to this account",
  "settings.connect.scan":
    "Scan it only with your own devices: whoever scans it connects an app to your account. The app still needs your passphrase to open your conspects.",
  "settings.connect.scanWithKey":
    "Scan it only with your own devices: it carries your encryption key too, so whoever scans it connects an app that opens your conspects.",
  "settings.connect.withKey":
    "This browser remembers your encryption key, so the app opens your conspects without the passphrase.",
  "settings.connect.withoutKey": "The app will then ask for your encryption passphrase.",
  "settings.connect.rememberLink": "Connect apps without it",
  "settings.connect.expires": "The code works once, for {minutes} min.",
  "settings.connect.link": "No camera? Paste this link into the app instead",
  "settings.connect.connected": "{name} is connected. Unlock sync in the app with your passphrase.",
  "settings.connect.connectedWithKey": "{name} is connected and syncing.",
  "settings.connect.expired": "The code has expired. Show a new one to connect an app.",
  "settings.devices.title": "Connected devices",
  "settings.devices.lead":
    "Apps that sync with this account. A disconnected device stops syncing and keeps its conspects. One disconnected and wiped erases them.",
  "settings.devices.empty":
    "No devices yet. Connect one with a QR code above, or in the app open Settings, then Sync, and choose Sign in with browser.",
  "settings.devices.failed": "The devices could not be loaded. Reload the page to try again.",
  "settings.devices.platformVersion": "{platform}, version {version}",
  "settings.devices.lastSynced": "Last synced {when}",
  "settings.devices.lastActive": "Last active {when}",
  "settings.devices.connected": "Connected {when}",
  "settings.devices.disconnect": "Disconnect",
  "settings.devices.disconnectNamed": "Disconnect {name}",
  "settings.devices.disconnected":
    "{name} is disconnected. It keeps its conspects and stops syncing.",
  "settings.devices.wipe": "Disconnect and wipe…",
  "settings.devices.wipeNamed": "Disconnect and wipe {name}",
  "settings.devices.wipeTitle": "Disconnect and wipe {name}?",
  "settings.devices.wipeText":
    "{name} stops syncing at once. The next time it goes online, it erases the conspects it holds and signs out. On a computer, the Markdown files sync covers are deleted for good, not moved to the trash; other files in the folder stay. Changes it has not synced are lost. Your account and your other devices keep every conspect.",
  "settings.devices.wipeCancel": "Cancel",
  "settings.devices.wipeConfirm": "Disconnect and wipe",
  "settings.devices.wiped":
    "{name} is disconnected. It erases its conspects the next time it goes online.",
  "settings.devices.waitingToWipe":
    "Disconnected {when}. It erases its conspects the next time it goes online.",
  "settings.devices.forget": "Remove from list",
  "settings.devices.forgetNamed": "Remove {name} from the list",
  "settings.devices.forgotten":
    "{name} is removed from the list. If it goes online again, it is not wiped: it only stops syncing.",
  "settings.delete.title": "Delete account",
  "settings.delete.lead":
    "This deletes the account and every conspect it keeps on the server, and disconnects all devices. Your devices keep their own conspects. It cannot be undone.",
  "settings.delete.label": "Type {email} to confirm",
  "settings.delete.submit": "Delete account",
  "settings.delete.signInAgain":
    "To delete the account, sign in again first. This makes sure it is you and not a browser left signed in.",
  "settings.delete.signInAgainButton": "Sign in again",

  "encryption.title": "Encryption",
  "encryption.lead":
    "Conspects are encrypted on your devices before they are synced, with a key only your passphrase opens. The server stores ciphertext it cannot read. The exception is what you share: the server keeps a readable copy of it until you unshare it.",
  "encryption.loading": "Checking encryption…",
  "encryption.needsScript": "Encryption settings run in your browser and need JavaScript.",
  "encryption.offLead":
    "Encryption is not set up yet, so nothing syncs. Choose a passphrase: you will enter it once on each device. It is not your sign-in password, and we cannot reset it for you.",
  "encryption.newPassphrase": "New passphrase",
  "encryption.repeatPassphrase": "Repeat the passphrase",
  "encryption.passphraseHint": "At least {count} characters. A few unrelated words work well.",
  "encryption.setUp": "Set up encryption",
  "encryption.recoveryLead":
    "This is your recovery key. If you forget the passphrase, it is the only way to set a new one. Write it down or keep it in a password manager: it is shown only now.",
  "encryption.recoveryKey": "Recovery key",
  "encryption.copy": "Copy",
  "encryption.copied": "Copied",
  "encryption.finishSetUp": "Finish setting up",
  "encryption.setUpDone":
    "Encryption is set up. Apps you connect with a QR code from this browser need no passphrase; others ask for it once.",
  "encryption.onLead": "Encryption is on, since {date}.",
  "encryption.remembered":
    "This browser remembers the key: apps you connect with its QR codes open your conspects without the passphrase.",
  "encryption.forget": "Forget on this browser",
  "encryption.forgotten":
    "This browser no longer remembers the key. Apps you connect will ask for the passphrase.",
  "encryption.remember": "Connect apps without the passphrase",
  "encryption.rememberLead":
    "Enter the passphrase once, and this browser remembers the key. The QR codes it shows then hand the key to the app, so the app needs no passphrase. Do this only on a computer of your own; signing out forgets it.",
  "encryption.passphrase": "Passphrase",
  "encryption.rememberSubmit": "Remember on this browser",
  "encryption.rememberedNow":
    "This browser remembers the key now. Apps you connect with its QR codes need no passphrase.",
  "encryption.change": "Change the passphrase",
  "encryption.currentPassphrase": "Current passphrase",
  "encryption.changeSubmit": "Change passphrase",
  "encryption.changed":
    "The passphrase is changed. Devices already unlocked keep syncing; new ones need the new passphrase.",
  "encryption.recover": "Forgot the passphrase?",
  "encryption.recoverLead": "Set a new passphrase with your recovery key.",
  "encryption.recoverSubmit": "Set new passphrase",
  "encryption.reset": "Reset encryption",
  "encryption.resetLead":
    "If you lost both the passphrase and the recovery key: this deletes the key and every conspect stored on the server. Your devices keep their conspects and upload them again after you set up encryption anew and unlock them.",
  "encryption.resetConfirm": "I understand that the conspects on the server are deleted.",
  "encryption.resetSubmit": "Delete server copies and reset",
  "encryption.resetDone":
    "Encryption is reset and the server's conspects are deleted. Set it up again to sync.",
  "encryption.error.short": "Use a longer passphrase.",
  "encryption.error.mismatch": "The two passphrases are different.",
  "encryption.error.wrongCurrent": "The current passphrase is wrong.",
  "encryption.error.wrongPassphrase": "That passphrase does not open this account's key.",
  "encryption.error.wrongRecovery": "That recovery key does not open this account's key.",
  "encryption.error.conflict":
    "Encryption was changed in another window or device. Reload the page and try again.",
  "encryption.error.gone": "Encryption was reset meanwhile. Reload the page.",
  "encryption.error.signedOut": "You were signed out. Sign in again and retry.",
  "encryption.error.network": "The server could not be reached. Check the connection and retry.",
  "encryption.error.failed": "Something went wrong on the server. Try again in a moment.",

  "device.platform.web": "Web browser",
  "device.platform.macos": "macOS",
  "device.platform.windows": "Windows",
  "device.platform.linux": "Linux",
  "device.platform.android": "Android",
  "device.platform.ios": "iOS",
  "device.platform.other": "Other",

  "activate.title": "Connect a device",
  "activate.lead":
    "An app asks to sync with {email}. Check that this code is the one the app shows.",
  "activate.codeLabelled": "Code {code}",
  "activate.warning":
    "Approve only if you started this yourself, on your own device. An approved app can read and change every conspect you sync.",
  "activate.inactive": "Sync is not active for this account, so this app cannot be connected yet.",
  "activate.toSubscription": "Start sync in the settings",
  "activate.approve": "Approve",
  "activate.deny": "Deny",
  "activate.enterLead": "Enter the code the app shows you.",
  "activate.codeLabel": "Code from the app",
  "activate.continue": "Continue",
  "activate.approvedTitle": "Device connected",
  "activate.approved":
    "{name} can now sync with your account. Go back to the app: it carries on by itself.",
  "activate.toSettings": "See your connected devices",
  "activate.deniedTitle": "Request denied",
  "activate.denied":
    "Nothing was connected. If you did not start this, you can ignore it: the code expires soon.",

  "connect.title": "Open this in the app",
  "connect.lead":
    "This QR code connects the Konspecter app to an account. Open Konspecter on this device, go to Settings → Sync and choose Scan QR code, then scan the code again.",
  "connect.noApp": "No Konspecter on this device yet?",
  "connect.get": "Get the app",

  "auth.email": "Email",
  "auth.password": "Password",
  "auth.newPassword": "New password",
  "auth.showPassword": "Show password",
  "auth.passwordHint": "At least 8 characters.",
  "auth.working": "One moment…",

  "providers.label": "Sign in with another service",
  "providers.or": "or with your email",
  "providers.orShort": "or",
  "provider.google": "Continue with Google",
  "provider.github": "Continue with GitHub",
  "provider.linkedin": "Continue with LinkedIn",
  "provider.x": "Continue with X",
  "provider.yandex": "Continue with Yandex ID",
  "provider.vk": "Continue with VK ID",
  "providerName.google": "Google",
  "providerName.github": "GitHub",
  "providerName.linkedin": "LinkedIn",
  "providerName.x": "X",
  "providerName.yandex": "Yandex ID",
  "providerName.vk": "VK ID",

  "login.title": "Sign in",
  "login.lead":
    "We will email you a one-time code to sign in. It also creates your account if you have none yet.",
  "login.submit": "Sign in",
  "login.sendCode": "Email me a code",
  "login.usePassword": "Use password",
  "login.withoutPassword": "Without password",
  "login.forgot": "Forgot your password?",
  "login.noAccount": "No account yet?",
  "login.register": "Create one",

  "register.title": "Create an account",
  "register.lead": "We will email you a code to confirm the address.",
  "register.submit": "Create account",
  "register.haveAccount": "Already have an account?",
  "register.signIn": "Sign in",
  "register.noPassword": "Rather not keep a password? {link}: it creates the account too.",
  "register.codeLink": "Sign in with an email code",

  "code.title": "Check your email",
  "code.lead": "We sent a 6-digit code to {email}. Enter it here; it works for a limited time.",
  "code.leadRegister":
    "We sent a 6-digit code to {email}. Enter it here to create your account; it works for a limited time.",
  "code.leadComplete":
    "We sent a 6-digit code to {email}. Enter it to confirm the address and finish signing in; it works for a limited time.",
  "code.label": "Code",
  "code.submit": "Continue",
  "code.resend": "Send a new code",
  "code.resent": "A new code is on its way.",
  "code.otherEmail": "Use a different email",
  "code.startOver": "Start over",
  "code.signedInTitle": "You are signed in",
  "code.signedIn": "One moment, taking you on…",

  "complete.title": "Confirm your email",
  "complete.lead":
    "{provider} did not give us a confirmed email address. Enter yours and we will send a code to check it. If you already have an account with this address, {provider} is added to it.",
  "complete.submit": "Email me a code",
  "complete.cancel": "Sign in another way",

  "forgot.title": "Forgot your password?",
  "forgot.lead": "Enter your email and we will send a link to set a new password.",
  "forgot.submit": "Send link",
  "forgot.sent":
    "We sent instructions to {email}. Open the link in the email to set a new password.",
  "forgot.back": "Back to sign in",

  "reset.title": "Set a new password",
  "reset.lead": "After this, you will be signed out of the site everywhere else.",
  "reset.submit": "Save password",
  "reset.missing": "This link is incomplete. Ask for a new one.",
  "reset.requestNew": "Ask for a new link",

  "authError.invalid_credentials": "The email or password is wrong.",
  "authError.invalid_email": "Enter a valid email address.",
  "authError.weak_password": "Use at least 8 characters.",
  "authError.password_required": "Enter your password, or ask for a code instead.",
  "authError.invalid_code":
    "This code is wrong or has expired. Check the latest email, or ask for a new code.",
  "authError.registration_closed": "This server does not take new accounts.",
  "authError.invalid_token": "This link is wrong, already used or expired. Ask for a new one.",
  "authError.rate_limited": "Too many attempts. Try again in {minutes} min.",
  "authError.mail": "The email could not be sent. Try again later.",
  "authError.not_configured": "Sign-in is not set up on this server.",
  "authError.oauth_failed":
    "Signing in with that service did not work. Try again, or use your email.",
  "authError.oauth_cancelled": "Sign-in was cancelled. Try again, or use your email.",
  "authError.provider_unavailable": "That way of signing in is not set up on this server.",
  "authError.identity_expired": "The sign-in took too long. Start it again.",
  "authError.invalid_name": "A name has at most 100 characters and no line breaks.",
  "authError.email_mismatch": "That is not this account's email. Type it exactly to confirm.",
  "authError.reauthentication_required": "Sign in again before deleting the account.",
  "authError.invalid_user_code":
    "No device is waiting for this code. Check it, or start again in the app.",
  "authError.consent_required": "Accept the terms and the automatic renewal to subscribe.",
  "authError.already_subscribed": "The account already has a subscription. Reload the page.",
  "authError.gateway_failed": "The payment service did not answer. Try again in a moment.",
  "authError.unknown_price": "That price is no longer on sale. Reload the page and choose again.",
  "authError.unknown_gateway": "That way of paying is not set up on this server.",
  "authError.not_subscribed": "There is no renewing subscription to cancel. Reload the page.",
  "authError.not_resumable": "This subscription cannot be resumed. Subscribe again instead.",
  "authError.billing_off": "Sync is free on this server.",
  "authError.subscription_required":
    "Sync is not active for this account, so no new app can be connected. Start it in the settings first.",
  "authError.sync_unavailable": "This server does not offer sync in your language.",
  "authError.billing_unavailable": "Sync cannot be started right now. Try again in a minute.",
  "authError.unknown": "Something went wrong on the server. Try again in a moment.",

  "error.title": "Page not found",
  "error.notFound": "There is no page at this address.",
  "error.failed": "The page could not be shown. Try again in a moment.",
  "error.home": "Go to the home page",

  "subscription.title": "Subscription",
  "subscription.state.trialing":
    "Sync is free during the trial, until {date}. Subscribe to keep it after that.",
  "subscription.state.granted":
    "Sync is free for you until {date}. Subscribe to keep it after that.",
  "subscription.state.lifetime": "Sync is yours for life: there is nothing to pay.",
  "subscription.state.active":
    "Subscribed: {price} every {period}, through {gateway}. The next payment is on {date}.",
  "subscription.state.paidUntil": "Sync is paid until {date}.",
  "subscription.state.canceled":
    "The subscription is cancelled and will not renew. Sync works until {date}.",
  "subscription.state.paidOnce":
    "Sync is paid for {period}, until {date}. It does not renew by itself: buy the next period whenever you like.",
  "subscription.state.past_due":
    "The last payment did not go through; it is tried again. Sync works until {date}.",
  "subscription.state.paused":
    "Sync is paused. Your conspects are safe, on your devices and on the server; subscribe and sync carries on where it stopped.",
  "subscription.state.unpaid": "Sync on this server takes a subscription.",
  "subscription.unavailable": "This server does not offer sync in English.",
  "subscription.state.unpaidTrial":
    "Sync on this server takes a subscription. The first {trial} are free: start the trial here, or connect an app.",
  "subscription.try": "Try sync for free",
  "subscription.pending": "A payment was started but not finished. Choose again to start over.",
  "subscription.resumeLead": "Resume it to renew automatically again, with the same card.",
  "subscription.resume": "Resume subscription",
  "subscription.choose": "Choose a period",
  "subscription.option": "{price} every {period}",
  "subscription.optionOnce": "{price} for {period}",
  "subscription.autoRenew": "Auto renew",
  "subscription.via": " via {gateway}",
  "subscription.consent":
    "I accept the {terms} and the {privacy}. The subscription renews automatically every period until I cancel it.",
  "subscription.consentOnce": "I accept the {terms} and the {privacy}.",
  "subscription.consentTerms": "terms",
  "subscription.consentPrivacy": "privacy policy",
  "subscription.payHint": "You pay on {gateway}'s page; your card details never reach this site.",
  "subscription.payHintSeveral":
    "You pay on the payment service's page; your card details never reach this site.",
  "subscription.steps": "Sync takes two steps:",
  "subscription.stepPay": "Pay for it here.",
  "subscription.stepSetUp":
    "Set it up below: choose an encryption passphrase, then connect your devices.",
  "subscription.stepsWhy":
    "Conspects are encrypted end to end: only your devices hold the key, so the second step is yours, and nothing syncs until it is done.",
  "subscription.buyMore": "Buy more time",
  "subscription.setup.encryption":
    "Step 1 is done: sync is paid. One step is left: set it up. Conspects are encrypted end to end, so choose an encryption passphrase, then connect your devices. Nothing syncs until then.",
  "subscription.setup.encryptionGo": "Set up encryption",
  "subscription.setup.connect":
    "Step 1 is done: sync is paid, and encryption is on. One step is left: connect your devices, and they start syncing.",
  "subscription.setup.connectGo": "Connect an app",
  "subscription.subscribe": "Subscribe",
  "subscription.pay": "Pay",
  "subscription.continue": "Continue to payment",
  "subscription.cancel": "Cancel subscription",
  "subscription.cancelLead":
    "Nothing more is charged. Sync keeps working until {date}, then pauses; your conspects stay on your devices and on the server.",
  "subscription.cancelLeadNoTime":
    "Nothing more is charged and sync pauses; your conspects stay on your devices and on the server.",
  "subscription.cancelConfirm": "Yes, cancel",
  "subscription.done.cancel":
    "The subscription is cancelled. A confirmation is on its way to your email.",
  "subscription.done.resume": "The subscription renews again.",
  "subscription.payments": "Payments",
  "subscription.payment.succeeded": "Paid",
  "subscription.payment.failed": "Declined",
  "subscription.payment.refunded": "Refunded",
  "subscription.payment.partially_refunded": "Partly refunded",
  "subscription.unit.day": "day",
  "subscription.unit.week": "week",
  "subscription.unit.month": "month",
  "subscription.unit.quarter": "quarter",
  "subscription.unit.year": "year",
  "subscription.units.day": { one: "{count} day", other: "{count} days" },
  "subscription.units.week": { one: "{count} week", other: "{count} weeks" },
  "subscription.units.month": { one: "{count} month", other: "{count} months" },
  "subscription.units.quarter": { one: "{count} quarter", other: "{count} quarters" },
  "subscription.units.year": { one: "{count} year", other: "{count} years" },

  "checkout.paidTitle": "Thank you",
  "checkout.paid": "The subscription is paid. Sync works until {date} and renews by itself.",
  "checkout.paidNoDate": "The subscription is paid.",
  "checkout.paidOnce": "Sync is paid until {date}. It does not renew by itself.",
  "checkout.waitingTitle": "Waiting for the payment",
  "checkout.waiting":
    "The payment service has not confirmed the payment yet. This page looks again by itself every few seconds. You can close it: the subscription in the settings shows how the payment went.",
  "checkout.close": "Close",
  "checkout.failedTitle": "Not paid",
  "checkout.failed": "The payment did not go through. Nothing was charged.",
  "checkout.unknown": "There is no such payment. Check the subscription in the settings.",
  "checkout.toSettings": "Back to the subscription",

  "legal.updated": "Updated {date}",

  "cookies.label": "Cookies",
  "cookies.notice":
    "This site sets only the cookies it needs to work: to keep you signed in and to remember your language and theme. Nothing tracks you.",
  "cookies.more": "About cookies",
  "cookies.ok": "OK",
  "cookies.name": "Cookie",
  "cookies.purpose": "What it is for",
  "cookies.lifetime": "How long",
  "cookies.purpose.session": "Keeps you signed in",
  "cookies.purpose.pending": "Remembers your address while you enter a sign-in code",
  "cookies.purpose.oauth": "Protects signing in with another service",
  "cookies.purpose.link": "Links another service to your account while you confirm it",
  "cookies.purpose.lang": "Your language",
  "cookies.purpose.theme": "Your theme",
  "cookies.purpose.notice": "That you have seen the cookie notice",
  "cookies.lifetime.session": "Until you sign out, or 30 days unused",
  "cookies.lifetime.minutes": "A few minutes",
  "cookies.lifetime.year": "A year",
};
