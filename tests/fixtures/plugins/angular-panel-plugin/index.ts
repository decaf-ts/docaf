import { Component } from "@angular/core";

@Component({
  selector: "docs-angular-fixture-panel",
  standalone: true,
  template: `
    <aside class="docs-angular-fixture-panel">
      <strong class="docs-angular-fixture-panel-title">Angular fixture panel</strong>
      <span class="docs-angular-fixture-panel-body">Bundled from the build-time plugin registry.</span>
    </aside>
  `,
})
export class DocsAngularFixturePanelComponent {}

@Component({
  selector: "docs-angular-fixture-page",
  standalone: true,
  template: `
    <main class="docs-angular-fixture-page">
      <h1 class="docs-angular-fixture-page-heading">Angular fixture page</h1>
      <p class="docs-angular-fixture-page-body">This page is contributed by the build-time plugin.</p>
    </main>
  `,
})
export class DocsAngularFixturePageComponent {}

export const plugin = {
  id: "angular-panel-fixture",
  setup(context: any) {
    context.registry.registerPanel({
      kind: "panel",
      id: "angular-panel-fixture.panel",
      slot: "docs.header",
      title: "Angular fixture panel",
      order: 5,
      component: "DocsAngularFixturePanelComponent",
      props: { fixture: "angular-panel" },
    });
    context.registry.registerPage({
      kind: "page",
      id: "angular-panel-fixture.page",
      path: "fixture/angular",
      title: "Angular fixture page",
      component: "DocsAngularFixturePageComponent",
    });
    context.registry.registerTheme({
      kind: "theme",
      id: "angular-panel-fixture.theme",
      name: "angular-panel-fixture",
      stylesheets: ["./assets/angular-panel.css"],
    });
    context.registry.registerLocaleNamespace({
      kind: "locale",
      id: "angular-panel-fixture.locale",
      namespace: "angular-panel-fixture",
      files: ["./assets/angular-panel.en.json"],
    });
  },
};
