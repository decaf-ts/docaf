import { DocsNavTreeComponent } from "./docs-nav-tree.component";

const meta = {
  title: "Components/DocsNavTreeComponent",
  component: DocsNavTreeComponent,
};

export default meta;

export const Default = {
  args: {
    "items": [
      {
        "uid": "nav:getting-started",
        "label": "Getting started",
        "route": "/getting-started"
      },
      {
        "uid": "nav:api",
        "label": "API",
        "route": "/api"
      }
    ]
  },
};

export const NestedTree = {
  args: {
    "items": [
      {
        "uid": "nav:components",
        "label": "Components",
        "children": [
          {
            "uid": "nav:components-search",
            "label": "DocsSearchComponent",
            "route": "/components/DocsSearchComponent"
          },
          {
            "uid": "nav:components-nav",
            "label": "DocsNavigationItemsComponent",
            "route": "/components/DocsNavigationItemsComponent"
          }
        ]
      }
    ]
  },
};
