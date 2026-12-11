import { DocsSymbolComponent } from "./docs-symbol.component";

const meta = {
  title: "Components/DocsSymbolComponent",
  component: DocsSymbolComponent,
};

export default meta;

export const Default = {
  args: {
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
          "name": "category"
        },
        "value": "Components"
      },
      {
        "tag": "docs.text",
        "props": {
          "name": "summary"
        },
        "value": "Client-side documentation search box with live results."
      }
    ]
  },
};
