import { DocsTocComponent } from "./docs-toc.component";

const meta = {
  title: "Components/DocsTocComponent",
  component: DocsTocComponent,
};

export default meta;

export const Default = {
  args: {
    "items": [
      {
        "label": "Overview",
        "anchor": "section-overview",
        "level": 2
      },
      {
        "label": "Methods",
        "anchor": "section-methods",
        "level": 2
      },
      {
        "label": "Examples",
        "anchor": "section-examples",
        "level": 2
      }
    ]
  },
};

export const CustomTitle = {
  args: {
    "value": "Contents",
    "items": [
      {
        "label": "Overview",
        "anchor": "section-overview",
        "level": 2
      }
    ]
  },
};
