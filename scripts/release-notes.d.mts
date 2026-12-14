// Types of release-notes.mjs, for the web app's build (apps/web/vite.config.ts).
export declare const CHANGELOGS: readonly {
  readonly language: string;
  readonly file: string;
  readonly name: string;
}[];
export declare function headings(changelog: string): string[];
export declare function releaseNotes(changelog: string, tag: string): string | undefined;
export declare function notesByLanguage(root: URL, tag: string): Record<string, string>;
export declare function releaseBody(notes: Readonly<Record<string, string>>): string;
export declare function translationReminders(notes: Readonly<Record<string, string>>): string[];
