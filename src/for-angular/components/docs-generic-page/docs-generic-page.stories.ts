import { DocsGenericPageComponent } from "./docs-generic-page.component";

const meta = {
  title: "Components/DocsGenericPageComponent",
  component: DocsGenericPageComponent,
};

export default meta;

export const HomeLayout = {
  args: {
    "children": [
      {
        "tag": "docs.layout.home",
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
              }
            ]
          }
        ]
      }
    ]
  },
};

export const FallbackContent = {
  args: {
    "children": [
      {
        "tag": "docs.text",
        "value": "Generic fallback content with no dedicated page layout."
      },
      {
        "tag": "docs.code",
        "value": "npm run docs",
        "props": {
          "language": "bash"
        }
      }
    ]
  },
};
