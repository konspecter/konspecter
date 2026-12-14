/** Build-time settings (see .env.example). */
interface ImportMetaEnv {
  /** The sync server the connect form suggests, e.g. "https://konspecter.com". */
  readonly VITE_KONSPECTER_SERVER_URL?: string;
  /** Words a selection holds before deleting it asks first; "0" never asks. 4 when unset. */
  readonly VITE_KONSPECTER_CONFIRM_DELETE_WORDS?: string;
}

/** The app's version from package.json, set by vite.config.ts. */
declare const __KONSPECTER_VERSION__: string;
