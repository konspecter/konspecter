import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { Navigate, Route, Routes, useLocation } from "react-router";
import {
  DEFAULT_SETTINGS,
  type EditorMode,
  type Settings,
  type Theme,
} from "../../domain/settings/settings";
import { NoteCatalog } from "../../application/notes/note-catalog";
import { movePinsIntoNotes } from "../../application/notes/note-pins";
import type { NoteRepository } from "../../application/notes/note-repository";
import type { BackButton } from "../../infrastructure/mobile/mobile";
import type { SyncEngine } from "../../infrastructure/sync/sync-engine";
import { Layout } from "../components/Layout";
import { ReformatPrompts } from "../components/ReformatPrompt";
import { touchSecrets } from "../../domain/secret/secrets";
import { pinResetPage, SecretsContext, secretView } from "../components/secrets";
import { SharingProvider } from "../components/SharingProvider";
import { preloadEditor } from "../editors/LazyNoteEditor";
import { preloadReader } from "../markdown/LazyMarkdownView";
import { NotFoundPage } from "../pages/NotFoundPage";
import { NotePage } from "../pages/NotePage";
import { SharedNotePage } from "../pages/SharedNotePage";
import { NotesPage } from "../pages/NotesPage";
import { SettingsPage } from "../pages/SettingsPage";
import { applyLanguage } from "../i18n/setup";
import { Activity } from "./activity";
import { reportError } from "./errors";
import type { FactoryReset } from "./factory-reset";
import type { FolderRoots } from "../../application/notes/folder-roots";
import type { LibraryControls } from "./library";
import type { CheckForRelease, UpdateSource } from "./updates";

type AppProps = {
  store: NoteRepository;
  initialSettings?: Settings;
  /** Persists settings; without it, changes last for the session. */
  saveSettings?: (settings: Settings) => Promise<void>;
  /** Desktop File Mode controls for Settings; absent in the browser. */
  library?: LibraryControls | undefined;
  /** The synced folders, the tree's roots when there are several (ADR-031). */
  roots?: FolderRoots | undefined;
  /** Service worker updates; absent in tests and development. */
  updates?: UpdateSource;
  /** Desktop: Settings → New versions; absent elsewhere. */
  checkForRelease?: CheckForRelease | undefined;
  /** Background sync with a server; absent when not wired up (tests). */
  sync?: SyncEngine | undefined;
  /** Reset to factory settings in Settings; absent in tests. */
  reset?: FactoryReset | undefined;
  /** The device was wiped from the site just before this start: say so. */
  wiped?: boolean;
  /** The desktop app (Tauri), not a browser or the mobile app. */
  desktop?: boolean;
  /** The mobile app: the system's back button, taken over by the app. */
  backButton?: BackButton | undefined;
};

/** The device's storage, or none where reading it is refused (blocked site data). */
function deviceStorage(): Storage | null {
  try {
    return localStorage;
  } catch {
    return null;
  }
}

function noSubscription(): () => void {
  return () => undefined;
}

/** Runs `task` once the browser has nothing more urgent to do. */
function whenIdle(task: () => void): () => void {
  if (typeof requestIdleCallback === "function") {
    const handle = requestIdleCallback(task, { timeout: 2000 });
    return () => {
      cancelIdleCallback(handle);
    };
  }
  const handle = setTimeout(task, 200);
  return () => {
    clearTimeout(handle);
  };
}

export function App({
  store,
  initialSettings = DEFAULT_SETTINGS,
  saveSettings: persistSettings,
  library,
  roots,
  updates,
  checkForRelease,
  sync,
  reset,
  wiped = false,
  desktop = false,
  backButton,
}: AppProps) {
  const [settings, setSettings] = useState(initialSettings);
  const [catalog] = useState(
    () => new NoteCatalog(store, { headings: initialSettings.treeHeadings === "shown" }),
  );
  const [activity] = useState(() => new Activity());

  // Theme and font scale apply to the whole document, outside React's tree.
  useEffect(() => {
    const root = document.documentElement;
    root.dataset.theme = settings.theme;
    root.style.setProperty("--font-scale", String(settings.fontScale));
    root.dataset.editingArea = settings.editingArea;
  }, [settings.theme, settings.fontScale, settings.editingArea]);

  useEffect(() => catalog.start(), [catalog]);
  useEffect(() => {
    catalog.setHeadings(settings.treeHeadings === "shown");
  }, [catalog, settings.treeHeadings]);
  // Pins kept on the device before they were the notes' own move into them, once.
  useEffect(() => {
    movePinsIntoNotes(store, deviceStorage(), new Date()).catch(reportError);
  }, [store]);

  // Nothing waits for these; they only make the first note (rich text or
  // rendered) and the first search immediate.
  useEffect(
    () =>
      whenIdle(() => {
        preloadEditor()
          .then(preloadReader)
          .catch(() => undefined);
        store.search({ words: [], tags: [] }).catch(() => undefined);
      }),
    [store],
  );

  // Changed here, the Secrets settings are stamped and sent to the other
  // devices; changed on another, they arrive already stored (ADR-035).
  const saveSettings = useCallback(
    async (changed: Settings) => {
      const secretsChanged = changed.secrets !== settings.secrets;
      const next = secretsChanged
        ? { ...changed, secrets: touchSecrets(changed.secrets, new Date()) }
        : changed;
      // Before the re-render, so that it is in the new language.
      if (next.language !== settings.language) applyLanguage(next.language);
      setSettings(next);
      await persistSettings?.(next);
      if (secretsChanged) sync?.secretsChanged();
    },
    [persistSettings, settings.language, settings.secrets, sync],
  );
  useEffect(
    () =>
      sync?.onSecrets((secrets) => {
        setSettings((current) => ({ ...current, secrets }));
      }),
    [sync],
  );
  // The top bar's toggles change settings too; a failed save keeps the change
  // for the session (Settings reports such failures).
  const setTheme = useCallback(
    (theme: Theme) => {
      saveSettings({ ...settings, theme }).catch(() => undefined);
    },
    [saveSettings, settings],
  );
  const setMode = useCallback(
    (defaultEditor: EditorMode) => {
      saveSettings({ ...settings, defaultEditor }).catch(() => undefined);
    },
    [saveSettings, settings],
  );

  // A string, so that the app renders again only when it changes, not on every sync.
  const resetPage = useSyncExternalStore(sync?.subscribe ?? noSubscription, () =>
    pinResetPage(sync?.getStatus().serverUrl ?? null),
  );
  const secrets = useMemo(
    () => secretView(settings.secrets, resetPage),
    [settings.secrets, resetPage],
  );

  const notePage = (
    <NotePage
      store={store}
      catalog={catalog}
      mode={settings.defaultEditor}
      activity={activity}
      readingPosition={settings.readingPosition}
      library={library}
      newNoteFolder={settings.newNoteFolder}
    />
  );
  // A new language renders everything again: labels are looked up when
  // rendering, and memoized parts would otherwise keep the old ones.
  const pages = (
    <>
      {library && <ReformatPrompts library={library} />}
      <Routes key={settings.language}>
        <Route
          element={
            <Layout
              store={store}
              catalog={catalog}
              library={library}
              roots={roots}
              activity={activity}
              theme={settings.theme}
              onThemeChange={setTheme}
              mode={settings.defaultEditor}
              onModeChange={setMode}
              tagNames={settings.tagNames}
              treeHeadings={settings.treeHeadings}
              updates={updates}
              wiped={wiped}
              sync={sync}
              desktop={desktop}
              backButton={backButton}
            />
          }
        >
          <Route
            index
            element={
              <NotesPage
                store={store}
                catalog={catalog}
                library={library}
                tagNames={settings.tagNames}
              />
            }
          />
          {/* The same element for both, so a new note keeps its editor once saved. */}
          <Route path="conspects/new" element={notePage} />
          <Route path="conspects/:id" element={notePage} />
          <Route path="notes/*" element={<OldNotePath />} />
          {sync && (
            <Route path="shared/:shareId/:noteId" element={<SharedNotePage sync={sync} />} />
          )}
          <Route
            path="settings"
            element={
              <SettingsPage
                settings={settings}
                onChange={saveSettings}
                sync={sync}
                library={library}
                store={store}
                reset={reset}
                checkForRelease={checkForRelease}
              />
            }
          />
          <Route path="*" element={<NotFoundPage />} />
        </Route>
      </Routes>
    </>
  );
  return (
    <SecretsContext value={secrets}>
      {sync ? (
        <SharingProvider sync={sync} catalog={catalog}>
          {pages}
        </SharingProvider>
      ) : (
        pages
      )}
    </SecretsContext>
  );
}

/** A link from before conspects had their own paths: /notes/… is now /conspects/…. */
function OldNotePath() {
  const { pathname, search, hash } = useLocation();
  return <Navigate to={pathname.replace(/^\/notes\//, "/conspects/") + search + hash} replace />;
}
