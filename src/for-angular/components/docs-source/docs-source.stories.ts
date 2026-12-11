import { DocsSourceComponent } from "./docs-source.component";

const meta = {
  title: "Components/DocsSourceComponent",
  component: DocsSourceComponent,
};

export default meta;

export const Default = {
  args: {
    "value": {
      "fileName": "src/ui/DocsPageService.ts",
      "line": 42,
      "column": 3
    }
  },
};

export const WithRepository = {
  args: {
    "value": {
      "fileName": "src/ui/DocsPageService.ts",
      "line": 42,
      "column": 3,
      "repository": "https://github.com/decaf-ts/docaf/blob/master/src/ui/DocsPageService.ts#L42"
    }
  },
};
