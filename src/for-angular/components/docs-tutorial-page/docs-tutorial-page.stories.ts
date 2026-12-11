import { DocsTutorialPageComponent } from "./docs-tutorial-page.component";

const meta = {
  title: "Components/DocsTutorialPageComponent",
  component: DocsTutorialPageComponent,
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
            "value": "Getting started with docaf"
          }
        ]
      },
      {
        "tag": "docs.tutorial",
        "value": "# Getting started\n\nInstall docaf and run the build."
      }
    ]
  },
};
