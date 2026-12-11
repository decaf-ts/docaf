import { DocsComponentPageComponent } from "./docs-component-page.component";

const meta = {
  title: "Components/DocsComponentPageComponent",
  component: DocsComponentPageComponent,
};

export default meta;

export const Default = {
  args: {
    "children": [
      {
        "tag": "docs.breadcrumbs",
        "value": [
          {
            "label": "Home",
            "route": "/"
          },
          {
            "label": "DocsSearchComponent"
          }
        ]
      },
      {
        "tag": "docs.symbol",
        "children": [
          {
            "tag": "docs.text",
            "props": {
              "name": "title"
            },
            "value": "DocsSearchComponent"
          },
          {
            "tag": "docs.text",
            "props": {
              "name": "kind"
            },
            "value": "component"
          },
          {
            "tag": "docs.text",
            "props": {
              "name": "summary"
            },
            "value": "Client-side documentation search box."
          }
        ]
      },
      {
        "tag": "docs.preview",
        "value": {
          "uid": "preview:docs-search",
          "title": "DocsSearchComponent",
          "framework": "angular",
          "entry": "DocsSearchComponent",
          "kind": "native",
          "initialProps": {},
          "controls": [],
          "events": []
        }
      },
      {
        "tag": "docs.sections",
        "value": [
          {
            "uid": "sec:inputs",
            "key": "inputs",
            "kind": "members",
            "title": "Inputs",
            "members": [
              {
                "uid": "m:items",
                "name": "items",
                "kind": "property",
                "description": "Search index entries."
              }
            ]
          }
        ]
      },
      {
        "tag": "docs.related",
        "value": [
          {
            "uid": "rel:DocsNavigationItemsComponent",
            "name": "DocsNavigationItemsComponent",
            "kind": "component",
            "route": "/components/DocsNavigationItemsComponent"
          }
        ]
      }
    ]
  },
};
