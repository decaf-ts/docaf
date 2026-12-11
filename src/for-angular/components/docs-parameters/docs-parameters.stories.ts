import { DocsParametersComponent } from "./docs-parameters.component";

const meta = {
  title: "Components/DocsParametersComponent",
  component: DocsParametersComponent,
};

export default meta;

export const Default = {
  args: {
    "items": [
      {
        "uid": "p:path",
        "name": "path",
        "typeText": "string",
        "description": "The route or URL path to resolve."
      },
      {
        "uid": "p:options",
        "name": "options",
        "typeText": "ResolveOptions",
        "optional": true,
        "description": "Resolution options."
      }
    ]
  },
};
