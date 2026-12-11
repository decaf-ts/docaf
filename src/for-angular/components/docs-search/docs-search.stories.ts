import { DocsSearchComponent } from "./docs-search.component";

const meta = {
  title: "Components/DocsSearchComponent",
  component: DocsSearchComponent,
};

export default meta;

export const Default = {
  args: {
    "items": [
      {
        "uid": "s:search",
        "name": "DocsSearchComponent",
        "kind": "component",
        "summary": "Client-side search box.",
        "route": "/components/DocsSearchComponent"
      },
      {
        "uid": "s:nav",
        "name": "DocsNavigationItemsComponent",
        "kind": "component",
        "summary": "Sidebar navigation list.",
        "route": "/components/DocsNavigationItemsComponent"
      }
    ]
  },
};

export const EmptyIndex = {
  args: {
    "items": []
  },
};
