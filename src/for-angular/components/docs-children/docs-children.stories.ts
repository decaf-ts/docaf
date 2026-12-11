import { DocsChildrenComponent } from "./docs-children.component";

const meta = {
  title: "Components/DocsChildrenComponent",
  component: DocsChildrenComponent,
};

export default meta;

export const Default = {
  args: {
    "children": [
      {
        "tag": "docs.heading",
        "value": "Nested block heading",
        "level": 2
      },
      {
        "tag": "docs.text",
        "value": "Child blocks are projected through the shared component renderer."
      }
    ]
  },
};
