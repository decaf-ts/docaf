import { DocsSidebarComponent } from "./docs-sidebar.component";

const meta = {
  title: "Components/DocsSidebarComponent",
  component: DocsSidebarComponent,
};

export default meta;

export const Default = {
  args: {
    "children": [
      {
        "tag": "docs.navigation.items",
        "value": [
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
      }
    ]
  },
};
