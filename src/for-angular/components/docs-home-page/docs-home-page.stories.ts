import { DocsHomePageComponent } from "./docs-home-page.component";

const meta = {
  title: "Components/DocsHomePageComponent",
  component: DocsHomePageComponent,
};

export default meta;

export const Default = {
  args: {
    "children": [
      {
        "tag": "docs.symbol",
        "children": [
          {
            "tag": "docs.text",
            "props": {
              "name": "title"
            },
            "value": "docaf"
          },
          {
            "tag": "docs.text",
            "props": {
              "name": "summary"
            },
            "value": "Decaf-native documentation generator."
          }
        ]
      },
      {
        "tag": "docs.sections",
        "value": [
          {
            "uid": "sec:explore",
            "key": "explore",
            "kind": "members",
            "title": "Explore",
            "members": [
              {
                "uid": "m:components",
                "name": "Components",
                "kind": "component",
                "route": "/components"
              },
              {
                "uid": "m:tutorials",
                "name": "Tutorials",
                "kind": "tutorial",
                "route": "/tutorials"
              },
              {
                "uid": "m:api",
                "name": "API",
                "kind": "class",
                "route": "/api"
              }
            ]
          }
        ]
      }
    ]
  },
};
