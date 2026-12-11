import { DocsNavigationItemsComponent } from "./docs-navigation.component";

const meta = {
  title: "Components/DocsNavigationItemsComponent",
  component: DocsNavigationItemsComponent,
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
      },
      {
        "uid": "nav:tutorials",
        "label": "Tutorials",
        "route": "/tutorials"
      }
    ]
  },
};
