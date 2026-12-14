import react from "@vitejs/plugin-react";
import { VitePWA } from "vite-plugin-pwa";
import type { Plugin } from "vite";
import { defineConfig } from "vitest/config";
import { notesByLanguage } from "../../scripts/release-notes.mjs";
import packageJson from "./package.json" with { type: "json" };

/**
 * Content-Security-Policy for the production build (see docs/security.md).
 * Not in development: Vite's dev server injects inline scripts.
 */
const contentSecurityPolicy = [
  "default-src 'self'",
  "script-src 'self'",
  // React (table alignment) and CodeMirror set inline styles.
  "style-src 'self' 'unsafe-inline'",
  // Notes may show remote images; sync may use any server.
  "img-src 'self' https: http: data: blob:",
  "connect-src 'self' https: http:",
  "font-src 'self' data:",
  "worker-src 'self'",
  "manifest-src 'self'",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'self'",
].join("; ");

function csp(): Plugin {
  return {
    name: "konspecter-csp",
    apply: "build",
    transformIndexHtml: () => [
      {
        tag: "meta",
        attrs: { "http-equiv": "Content-Security-Policy", content: contentSecurityPolicy },
        injectTo: "head-prepend",
      },
    ],
  };
}

/**
 * The splash screen (index.html) shows the version and paints before anything has loaded.
 * In the build, the app's stylesheets are preloaded rather than linked, which would hold
 * the first paint back until they arrive; `applyStyles` (presentation/app/splash.ts) applies
 * them before the app renders.
 */
function splash(): Plugin[] {
  return [
    {
      name: "konspecter-splash-version",
      transformIndexHtml: {
        order: "pre",
        handler: (html) => html.replace("%KONSPECTER_VERSION%", packageJson.version),
      },
    },
    {
      name: "konspecter-splash-styles",
      apply: "build",
      transformIndexHtml: {
        order: "post",
        handler: (html) =>
          html.replaceAll('<link rel="stylesheet"', '<link rel="preload" as="style"'),
      },
    },
  ];
}

/**
 * `release-notes.json`: what is new in this version, in every language
 * (CHANGELOG.md and its translations). A web app with a new version waiting
 * reads it from the server for its "What's new?" (infrastructure/updates). It
 * is not precached, so the waiting version's file is the one served.
 */
function releaseNotes(): Plugin {
  return {
    name: "konspecter-release-notes",
    apply: "build",
    generateBundle() {
      const notes = notesByLanguage(new URL("../../", import.meta.url), packageJson.version);
      this.emitFile({
        type: "asset",
        fileName: "release-notes.json",
        source: JSON.stringify({ version: packageJson.version, notes }),
      });
    },
  };
}

export default defineConfig({
  define: {
    // The version the app reports to the sync server (its device list).
    __KONSPECTER_VERSION__: JSON.stringify(packageJson.version),
  },
  plugins: [
    react(),
    csp(),
    splash(),
    releaseNotes(),
    VitePWA({
      // Updates wait for the user: an automatic reload could interrupt an edit.
      registerType: "prompt",
      injectRegister: false,
      includeAssets: ["favicon.svg", "apple-touch-icon.png"],
      manifest: {
        name: "Konspecter",
        short_name: "Konspecter",
        description: "Local-first conspects in Markdown.",
        start_url: "/",
        scope: "/",
        display: "standalone",
        background_color: "#fbfbfa",
        theme_color: "#1f1f1f",
        // The bookmark (scripts/render-icons.mjs): a squircle for "any", full bleed for "maskable".
        icons: [
          { src: "icon-192.png", sizes: "192x192", type: "image/png" },
          { src: "icon-512.png", sizes: "512x512", type: "image/png" },
          {
            src: "icon-maskable-512.png",
            sizes: "512x512",
            type: "image/png",
            purpose: "maskable",
          },
        ],
      },
      workbox: {
        // Precache the whole app, including the lazily loaded reader, editors,
        // code-language chunks and fonts, so every screen works offline.
        globPatterns: ["**/*.{js,css,html,svg,png,webmanifest,woff2}"],
        navigateFallback: "/index.html",
        cleanupOutdatedCaches: true,
        runtimeCaching: [
          {
            // Remote images in notes: show the last copy when offline.
            urlPattern: ({ request }) => request.destination === "image",
            handler: "StaleWhileRevalidate",
            options: {
              cacheName: "note-images",
              expiration: { maxEntries: 300, maxAgeSeconds: 60 * 60 * 24 * 90 },
              cacheableResponse: { statuses: [0, 200] },
            },
          },
        ],
      },
    }),
  ],
  test: {
    environment: "jsdom",
    globals: true,
    restoreMocks: true,
    testTimeout: 20_000,
    setupFiles: ["./src/test-setup.ts"],
    coverage: {
      provider: "v8",
      include: ["src/**/*.{ts,tsx}"],
      exclude: ["src/**/*.test.{ts,tsx}", "src/**/fake-*.ts", "src/**/test-*.ts", "src/main.tsx"],
      reporter: ["text-summary", "html"],
    },
  },
});
