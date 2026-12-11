import { applicationConfig, type Preview } from "@storybook/angular";
import {
  provideRouter,
  withDisabledInitialNavigation,
} from "@angular/router";
import { TranslateLoader } from "@ngx-translate/core";
import { of } from "rxjs";
import { provideDecafI18nConfig } from "@decaf-ts/for-angular";
import {
  registerAngularDocsElements,
  registerAngularDocsLayouts,
} from "../src/for-angular/rendering/AngularDocsRendererAdapter";
import {
  DOCS_ANGULAR_PREVIEWS,
  DocsAngularRuntime,
} from "../src/for-angular/runtime/DocsAngularRuntime";

registerAngularDocsElements();
registerAngularDocsLayouts();

// Stories that inject `DocsAngularRuntime` (DocsPreviewComponent, DocsPageHostComponent,
// nested page composition) need a root instance. Storybook has no generated preview
// registry or docs snapshot, so provide the runtime with an empty registry and a minimal
// empty snapshot: previews fall back to their designed "preview unavailable" state and the
// page host resolves to its designed not-found view instead of fetching a missing asset or
// letting Angular's root factory fail with NG0202 on the un-tokenized constructor argument.
const STORYBOOK_SNAPSHOT = {
  schemaVersion: 1 as const,
  project: { name: "docaf", version: "0.0.0-storybook" },
  build: { id: "storybook", sourceRevision: "" },
  tables: {
    doclets: [],
    tags: [],
    types: [],
    parameters: [],
    returns: [],
    signatures: [],
    examples: [],
    sources: [],
    references: [],
    components: [],
    componentProperties: [],
    componentEvents: [],
    componentPreviews: [],
    tutorials: [],
    pages: [],
    sections: [],
    routes: [],
    links: [],
    navigation: [],
    search: [],
    lookups: [],
    layouts: [],
    manifests: [],
  },
};

const preview: Preview = {
  decorators: [
    applicationConfig({
      providers: [
        provideDecafI18nConfig(
          { fallbackLang: "en", lang: "en" },
          [],
          false,
          false
        ),
        {
          provide: TranslateLoader,
          useFactory: () => ({
            getTranslation: () => of({}),
          }),
        },
        provideRouter([{ path: "**", children: [] }], withDisabledInitialNavigation()),
        { provide: DOCS_ANGULAR_PREVIEWS, useValue: {} },
        {
          provide: DocsAngularRuntime,
          useFactory: () =>
            new DocsAngularRuntime({}, STORYBOOK_SNAPSHOT as any),
        },
      ],
    }),
  ],
  parameters: {
    controls: {
      matchers: {
        color: /(background|color)$/i,
        date: /Date$/i,
      },
    },
  },
};

export default preview;
