import { DocsClassPageComponent } from "./docs-class-page.component";

const meta = {
  title: "Components/DocsClassPageComponent",
  component: DocsClassPageComponent,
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
            "label": "DocsPageService"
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
            "value": "DocsPageService"
          },
          {
            "tag": "docs.text",
            "props": {
              "name": "kind"
            },
            "value": "class"
          },
          {
            "tag": "docs.text",
            "props": {
              "name": "summary"
            },
            "value": "Resolves routes to documentation pages and layouts."
          }
        ]
      },
      {
        "tag": "docs.sections",
        "value": [
          {
            "uid": "sec:overview",
            "key": "overview",
            "kind": "markdown",
            "title": "Overview",
            "content": "Resolves a route into a renderable page layout."
          }
        ]
      },
      {
        "tag": "docs.related",
        "value": [
          {
            "uid": "rel:DocsAngularRuntime",
            "name": "DocsAngularRuntime",
            "kind": "class",
            "route": "/classes/DocsAngularRuntime"
          }
        ]
      }
    ]
  },
};
