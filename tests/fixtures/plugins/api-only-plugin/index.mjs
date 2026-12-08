import { definePlugin } from "@decaf-ts/integrations/plugins/sdk";

export const plugin = definePlugin({
  id: "api-only-fixture",
  setup(context) {
    context.registry.registerPanel({
      kind: "panel",
      id: "api-only.panel",
      slot: "docs.sidebar",
      title: "API only",
      order: 10,
    });
    context.registry.registerTheme({
      kind: "theme",
      id: "api-only.theme",
      name: "api-only",
      stylesheets: ["./assets/api-only.css"],
    });
    context.registry.registerLocaleNamespace({
      kind: "locale",
      id: "api-only.locale",
      namespace: "api-only",
      files: ["./assets/api-only.en.json"],
    });
  },
});
