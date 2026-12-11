import { DocsMembersComponent } from "./docs-members.component";

const meta = {
  title: "Components/DocsMembersComponent",
  component: DocsMembersComponent,
};

export default meta;

export const Default = {
  args: {
    "items": [
      {
        "uid": "m:resolvePage",
        "name": "resolvePage",
        "kind": "method",
        "signature": "resolvePage(path: string): Promise<DocPageModel>",
        "description": "Resolves a route to its page."
      },
      {
        "uid": "m:manifest",
        "name": "manifest",
        "kind": "property",
        "description": "The loaded documentation manifest."
      }
    ]
  },
};

export const GroupedByKind = {
  args: {
    "items": [
      {
        "uid": "m:resolvePage",
        "name": "resolvePage",
        "kind": "method",
        "description": "Resolves a route to its page."
      },
      {
        "uid": "m:layoutFor",
        "name": "layoutFor",
        "kind": "method",
        "description": "Composes the layout for a page."
      },
      {
        "uid": "m:page",
        "name": "page",
        "kind": "property",
        "description": "The current page model."
      },
      {
        "uid": "m:changed",
        "name": "changed",
        "kind": "event",
        "description": "Fires when the page changes."
      }
    ]
  },
};
