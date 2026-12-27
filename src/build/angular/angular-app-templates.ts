import type { DocsSnapshotV1 } from "../../snapshot/records";
import type { AngularDocsCustomization } from "./angular-build-host";
import { escapeHtml } from "./angular-build-utils";

/**
 * @description Source of the generated Angular application's `src/main.ts` entrypoint.
 * @summary Imports `zone.js`, bootstraps {@link DocsRootComponent} with the generated
 * `appConfig`, removes any boot skeleton or static page markup present in the host DOM, and
 * reports bootstrap failures through the `@decaf-ts/logging` logger.
 * @const MAIN_SOURCE
 * @category Build
 * @memberOf module:docaf.build
 */
export const MAIN_SOURCE = `import "zone.js";
import { bootstrapApplication } from "@angular/platform-browser";
import { Logging } from "@decaf-ts/logging";
import { DocsRootComponent } from "./app/docs-root.component";
import { appConfig } from "./app/app.config";

const root = document.querySelector("docs-root");
root
  ?.querySelectorAll(".docs-boot-skeleton, [data-docs-static-page]")
  .forEach((node) => node.remove());

bootstrapApplication(DocsRootComponent, appConfig).catch((error) => {
  Logging.for("decaf docs app").fatal(error);
});
`;

/**
 * @description Source of the generated standalone root component (`docs-root.component.ts`).
 * @summary Declares a standalone `DocsRootComponent` whose selector matches the `docs-root`
 * host element in the generated `index.html` and whose template renders only the router outlet.
 * @const ROOT_COMPONENT_SOURCE
 * @category Build
 * @memberOf module:docaf.build
 */
export const ROOT_COMPONENT_SOURCE = `import { Component } from "@angular/core";
import { RouterOutlet } from "@angular/router";

@Component({
  selector: "docs-root",
  standalone: true,
  imports: [RouterOutlet],
  template: '<router-outlet></router-outlet>',
})
export class DocsRootComponent {}
`;

/**
 * @description Source of the generated Angular application config (`app.config.ts`).
 * @summary Configures Ionic, zone change detection, hash-location routing with in-memory anchor
 * scrolling, the Decaf i18n provider reading the `__DOCAF_DOCS_I18N__` data script, the preview
 * and plugin injection tokens, and the `DocsAngularRuntime` factory exposed on
 * `globalThis.__DOCAF_DOCS_RUNTIME__`.
 * @const APP_CONFIG_SOURCE
 * @category Build
 * @memberOf module:docaf.build
 */
export const APP_CONFIG_SOURCE = `import { ApplicationConfig, provideZoneChangeDetection } from "@angular/core";
import {
  RouteReuseStrategy,
  provideRouter,
  withHashLocation,
  withInMemoryScrolling,
} from "@angular/router";
import { TranslateLoader } from "@ngx-translate/core";
import { of } from "rxjs";
import { provideIonicAngular, IonicRouteStrategy } from "@ionic/angular";
import { provideDecafI18nConfig } from "@decaf-ts/for-angular";
import {
  DOCS_ANGULAR_PLUGINS as DOCS_ANGULAR_PLUGINS_TOKEN,
  DOCS_ANGULAR_PREVIEWS,
  DocsAngularRuntime,
} from "@decaf-ts/docaf/for-angular";
import { DOCS_ANGULAR_PLUGINS } from "./plugin-registry";
import { routes } from "./app.routes";
import { DOCS_PREVIEWS } from "./preview-registry";

function translations(): Record<string, any> {
  return ((globalThis as any).__DOCAF_DOCS_I18N__ ?? {}) as Record<string, any>;
}

export const appConfig: ApplicationConfig = {
  providers: [
    provideIonicAngular({ mode: "md" }),
    provideZoneChangeDetection({ eventCoalescing: true }),
    { provide: RouteReuseStrategy, useClass: IonicRouteStrategy },
    provideRouter(
      routes,
      withHashLocation(),
      withInMemoryScrolling({ anchorScrolling: "enabled" })
    ),
    provideDecafI18nConfig({ fallbackLang: "en", lang: "en" }, [], false, false),
    {
      provide: TranslateLoader,
      useFactory: () => ({
        getTranslation: (lang: string) =>
          of((translations()[lang] ?? translations()["en"] ?? {}) as object),
      }),
    },
    { provide: DOCS_ANGULAR_PREVIEWS, useValue: DOCS_PREVIEWS },
    {
      provide: DOCS_ANGULAR_PLUGINS_TOKEN,
      useValue: DOCS_ANGULAR_PLUGINS,
    },
    {
      provide: DocsAngularRuntime,
      useFactory: () => {
        const runtime = new DocsAngularRuntime(DOCS_PREVIEWS as any);
        (globalThis as any).__DOCAF_DOCS_RUNTIME__ = runtime;
        return runtime;
      },
    },
  ],
};
`;

/**
 * @description Source of the generated Angular router configuration (`app.routes.ts`).
 * @summary Derives one `PageContribution`-driven route per plugin page from the generated
 * `DOCS_ANGULAR_PLUGINS` registry (resolving each page's component by `<pluginId>:<name>` or
 * plain `<name>`), then falls back to the catch-all {@link DocsPageHostComponent} route that
 * serves every documentation page from the hydrated snapshot.
 * @const APP_ROUTES_SOURCE
 * @category Build
 * @memberOf module:docaf.build
 */
export const APP_ROUTES_SOURCE = `// @ts-nocheck
import { Routes } from "@angular/router";
import { DocsPageHostComponent } from "@decaf-ts/docaf/for-angular";
import { DOCS_ANGULAR_PLUGINS } from "./plugin-registry";

function docsPagePath(value: string): string {
  return String(value ?? "").replace(/^\\/+/, "").replace(/\\/+$/, "");
}

const pluginRoutes = (DOCS_ANGULAR_PLUGINS.pages ?? [])
  .map((page) => {
    const name = page.component ?? page.id;
    const component =
      (page.pluginId
        ? DOCS_ANGULAR_PLUGINS.components[page.pluginId + ":" + name]
        : undefined) ?? DOCS_ANGULAR_PLUGINS.components[name];
    return component
      ? { path: docsPagePath(page.path), component }
      : undefined;
  })
  .filter((route) => Boolean(route));

export const routes: Routes = [
  ...pluginRoutes,
  { path: "**", component: DocsPageHostComponent },
];
`;

/**
 * @description Source of the fallback `plugin-registry.ts` module used when no plugins were
 * staged.
 * @summary Exports an empty `DOCS_ANGULAR_PLUGINS` registry (`panels`, `pages`, `theme`,
 * `locales`, and `components`) so the generated app always has a resolvable registry module.
 * @const EMPTY_PLUGIN_REGISTRY_SOURCE
 * @category Build
 * @memberOf module:docaf.build
 */
export const EMPTY_PLUGIN_REGISTRY_SOURCE =
  "// @ts-nocheck\nexport const DOCS_ANGULAR_PLUGINS = { panels: [], pages: [], theme: [], locales: [], components: {} };\n";

/**
 * @description Inputs used to render the generated Angular application's `index.html`.
 * @summary Carries the resolved site title, output base href, project customization, allowed
 * Storybook origins, the docs snapshot metadata (version, build id, source revision), and the
 * normalized repository URL embedded into the runtime config script.
 * @interface IndexHtmlOptions
 * @category Build
 * @memberOf module:docaf.build
 */
export interface IndexHtmlOptions {
  /** Site title shown in the document title, meta description, and runtime config. */
  siteTitle: string;
  /** Base href applied to the document `<base>` tag and relative asset paths. */
  baseHref: string;
  /** Project customization (logo, nav links, tracking code, slogan, CSS bundles). */
  customization: AngularDocsCustomization;
  /** Allowed Storybook origins embedded into the runtime config for cross-origin previews. */
  storybookOrigins: string[];
  /** Docs snapshot whose project/build metadata is embedded into the page. */
  snapshot: DocsSnapshotV1;
  /** Normalized repository URL, when the documented project declares one. */
  repositoryUrl: string | undefined;
}

/**
 * @description Renders the generated Angular application's root `index.html` document.
 * @summary Escapes the site title, base href, and configured CSS links for HTML, embeds the
 * `__DOCAF_DOCS_CONFIG__` runtime config (logo, title, nav links, slogan, Storybook origins,
 * version, build id, source revision, repository URL), restores the persisted `docs-theme`
 * attribute before first paint, injects any configured tracking code, and includes the styled
 * boot skeleton inside the `docs-root` host element that the app removes once it bootstraps.
 * @param {IndexHtmlOptions} options - The values to render into the document.
 * @returns {string} The complete HTML document source.
 * @function buildIndexHtml
 * @category Build
 * @memberOf module:docaf.build
 */
export function buildIndexHtml(options: IndexHtmlOptions): string {
  const {
    siteTitle,
    baseHref,
    customization,
    storybookOrigins,
    snapshot,
    repositoryUrl,
  } = options;
  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <title>${escapeHtml(siteTitle)}</title>
    <base href="${escapeHtml(baseHref)}" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <link rel="icon" type="image/png" href="favicon.png" />
    <meta name="description" content="${escapeHtml(siteTitle)} documentation" />
    <script>
      globalThis.process = globalThis.process || {
        env: { NODE_ENV: "production" },
      };
      globalThis.__DOCAF_DOCS_CONFIG__ = ${JSON.stringify({
        logo: customization.logo ?? null,
        title: siteTitle,
        navLinks: customization.navLinks,
        ...(customization.slogan ? { slogan: customization.slogan } : {}),
        ...(storybookOrigins.length ? { storybookOrigins } : {}),
        version: snapshot.project.version,
        buildId: snapshot.build.id,
        sourceRevision: snapshot.build.sourceRevision,
        ...(repositoryUrl ? { repositoryUrl } : {}),
      }).replace(/</g, "\\u003c")};
    </script>
    <script>
      (function () {
        try {
          var stored = globalThis.localStorage.getItem("docs-theme");
          if (stored && /^[a-z0-9-]+$/i.test(stored)) {
            document.documentElement.setAttribute("data-theme", stored);
          }
        } catch (error) {
          // Storage can be unavailable on file:// and in private contexts.
        }
      })();
    </script>
    ${customization.trackingCode ?? ""}
    <style>
      .docs-boot-skeleton { position: fixed; inset: 0; z-index: 300; display: grid; grid-template-rows: auto 1fr; background: var(--docs-bg, #fff); color: var(--docs-text, #1b232d); font-family: system-ui, sans-serif; }
      .docs-boot-skeleton[hidden] { display: none; }
      .docs-boot-bar { display: flex; align-items: center; gap: .75rem; min-height: 3.5rem; padding: .35rem 1.5rem; border-bottom: 1px solid #e3e6eb; }
      .docs-boot-logo { width: 1.9rem; height: 1.9rem; border-radius: 6px; background: #1f5fbf; color: #fff; display: grid; place-items: center; font-weight: 700; font-size: .8rem; }
      .docs-boot-line { height: .7rem; border-radius: 999px; background: #eef1f5; }
      .docs-boot-body { display: grid; grid-template-columns: 15rem minmax(0,1fr) 13rem; gap: 2rem; padding: 1.5rem; max-width: 96rem; width: 100%; margin: 0 auto; box-sizing: border-box; }
      .docs-boot-side, .docs-boot-main, .docs-boot-aside { display: grid; align-content: start; gap: .65rem; }
      .docs-boot-main { max-width: 72ch; }
      .docs-boot-main .docs-boot-line:nth-child(1) { height: 2.2rem; width: 70%; }
      .docs-boot-main .docs-boot-line:nth-child(2) { width: 45%; }
      .docs-boot-main .docs-boot-line:nth-child(n+3) { height: 1rem; }
      .docs-boot-aside { opacity: .6; }
      @media (max-width: 900px) { .docs-boot-body { grid-template-columns: minmax(0,1fr); } .docs-boot-side, .docs-boot-aside { display: none; } }
      @media (prefers-reduced-motion: no-preference) { .docs-boot-line { animation: docs-boot-pulse 1.4s ease-in-out infinite; } @keyframes docs-boot-pulse { 0%,100% { opacity: 1 } 50% { opacity: .55 } } }
    </style>
  </head>
  <body>
    <docs-root>
      <div class="docs-boot-skeleton" role="status" aria-live="polite" aria-label="Loading documentation">
        <div class="docs-boot-bar">
          <span class="docs-boot-logo" aria-hidden="true">D</span>
          <span class="docs-boot-line" style="width: 9rem"></span>
          <span style="flex: 1"></span>
          <span class="docs-boot-line" style="width: 5rem"></span>
        </div>
        <div class="docs-boot-body">
          <div class="docs-boot-side">
            <span class="docs-boot-line" style="width: 70%"></span>
            <span class="docs-boot-line" style="width: 90%"></span>
            <span class="docs-boot-line" style="width: 80%"></span>
            <span class="docs-boot-line" style="width: 85%"></span>
            <span class="docs-boot-line" style="width: 60%"></span>
          </div>
          <div class="docs-boot-main">
            <span class="docs-boot-line"></span>
            <span class="docs-boot-line"></span>
            <span class="docs-boot-line"></span>
            <span class="docs-boot-line" style="width: 93%"></span>
            <span class="docs-boot-line" style="width: 88%"></span>
            <span class="docs-boot-line" style="width: 70%"></span>
          </div>
          <div class="docs-boot-aside">
            <span class="docs-boot-line" style="width: 80%"></span>
            <span class="docs-boot-line" style="width: 60%"></span>
            <span class="docs-boot-line" style="width: 70%"></span>
          </div>
        </div>
      </div>
    </docs-root>
  </body>
</html>
`;
}
