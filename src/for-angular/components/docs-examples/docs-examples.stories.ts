import { DocsExamplesComponent } from "./docs-examples.component";

const meta = {
  title: "Components/DocsExamplesComponent",
  component: DocsExamplesComponent,
};

export default meta;

export const Default = {
  args: {
    "items": [
      {
        "uid": "ex:1",
        "caption": "Basic usage",
        "code": "<docs-search [items]=\"entries\"></docs-search>",
        "language": "html"
      },
      {
        "uid": "ex:2",
        "caption": "Keyboard shortcut",
        "code": "// press / to focus the search input",
        "language": "ts"
      }
    ]
  },
};
