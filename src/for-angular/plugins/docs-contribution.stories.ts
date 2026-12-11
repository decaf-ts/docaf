import { DocsContributionComponent } from "./docs-contribution.component";

const meta = {
  title: "Components/DocsContributionComponent",
  component: DocsContributionComponent,
};

export default meta;

export const Default = {
  args: {
    "contribution": {
      "id": "example.panel",
      "title": "Example panel",
      "slot": "docs.layout.site",
      "props": {
        "message": "Hello from a contributed panel"
      }
    }
  },
};
