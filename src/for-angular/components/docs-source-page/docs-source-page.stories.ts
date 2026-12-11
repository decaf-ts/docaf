import { DocsSourcePageComponent } from "./docs-source-page.component";

const meta = {
  title: "Components/DocsSourcePageComponent",
  component: DocsSourcePageComponent,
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
            "value": "DocsPageService"
          },
          {
            "tag": "docs.text",
            "props": {
              "name": "kind"
            },
            "value": "class"
          }
        ]
      },
      {
        "tag": "docs.source",
        "value": {
          "fileName": "src/ui/DocsPageService.ts",
          "line": 42,
          "column": 3
        }
      }
    ]
  },
};
