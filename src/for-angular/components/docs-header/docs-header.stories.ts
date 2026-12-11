import { DocsHeaderComponent } from "./docs-header.component";

const meta = {
  title: "Components/DocsHeaderComponent",
  component: DocsHeaderComponent,
};

export default meta;

export const Default = {
  args: {
    "children": [
      {
        "tag": "docs.brand",
        "value": "docaf"
      },
      {
        "tag": "docs.text",
        "props": {
          "name": "version"
        },
        "value": "1.0.0"
      },
      {
        "tag": "docs.search",
        "value": [
          {
            "uid": "s:1",
            "name": "DocsSearchComponent",
            "kind": "component",
            "summary": "Search box"
          }
        ]
      }
    ]
  },
};
