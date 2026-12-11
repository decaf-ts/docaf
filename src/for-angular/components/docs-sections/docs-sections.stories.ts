import { DocsSectionsComponent } from "./docs-sections.component";

const meta = {
  title: "Components/DocsSectionsComponent",
  component: DocsSectionsComponent,
};

export default meta;

export const Default = {
  args: {
    "items": [
      {
        "uid": "sec:overview",
        "key": "overview",
        "kind": "markdown",
        "title": "Overview",
        "content": "Resolves a route into a renderable documentation page."
      },
      {
        "uid": "sec:methods",
        "key": "methods",
        "kind": "members",
        "title": "Methods",
        "members": [
          {
            "uid": "m:resolvePage",
            "name": "resolvePage",
            "kind": "method",
            "description": "Resolves a route to its page."
          }
        ]
      },
      {
        "uid": "sec:examples",
        "key": "examples",
        "kind": "examples",
        "title": "Examples",
        "examples": [
          {
            "uid": "ex:1",
            "caption": "Resolve a page",
            "code": "await service.resolvePage('/components')",
            "language": "ts"
          }
        ]
      }
    ]
  },
};
