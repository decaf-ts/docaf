import { DocsBreadcrumbsComponent } from "./docs-breadcrumbs.component";

const meta = {
  title: "Components/DocsBreadcrumbsComponent",
  component: DocsBreadcrumbsComponent,
};

export default meta;

export const Default = {
  args: {
    "value": [
      {
        "label": "Home",
        "route": "/"
      },
      {
        "label": "Components",
        "route": "/components"
      },
      {
        "label": "DocsSearchComponent"
      }
    ]
  },
};

export const SingleCrumb = {
  args: {
    "value": [
      {
        "label": "Home",
        "route": "/"
      }
    ]
  },
};
