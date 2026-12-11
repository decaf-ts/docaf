import { DocsSiteLayoutComponent } from "./docs-site-layout.component";

const meta = {
  title: "Components/DocsSiteLayoutComponent",
  component: DocsSiteLayoutComponent,
};

export default meta;

export const Default = {
  args: {
    "children": [
      {
        "tag": "docs.header",
        "children": [
          {
            "tag": "docs.brand",
            "value": "docaf"
          }
        ]
      },
      {
        "tag": "docs.layout.body",
        "children": [
          {
            "tag": "docs.sidebar",
            "children": [
              {
                "tag": "docs.navigation.items",
                "value": [
                  {
                    "uid": "nav:home",
                    "label": "Home",
                    "route": "/"
                  }
                ]
              }
            ]
          },
          {
            "tag": "docs.layout.content",
            "children": [
              {
                "tag": "docs.text",
                "value": "Page content"
              }
            ]
          }
        ]
      },
      {
        "tag": "docs.footer",
        "value": "docaf - 1.0.0"
      }
    ]
  },
};
