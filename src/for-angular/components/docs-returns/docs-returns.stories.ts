import { DocsReturnsComponent } from "./docs-returns.component";

const meta = {
  title: "Components/DocsReturnsComponent",
  component: DocsReturnsComponent,
};

export default meta;

export const Default = {
  args: {
    "items": [
      {
        "uid": "r:page",
        "role": "returns",
        "typeText": "Promise<DocPageModel>",
        "description": "The page serving the path."
      }
    ]
  },
};

export const NullableReturn = {
  args: {
    "items": [
      {
        "uid": "r:maybe",
        "role": "returns",
        "typeText": "DocsPreviewEntry",
        "nullable": true,
        "description": "The matching preview, when present."
      }
    ]
  },
};
