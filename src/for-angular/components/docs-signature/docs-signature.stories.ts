import { DocsSignatureComponent } from "./docs-signature.component";

const meta = {
  title: "Components/DocsSignatureComponent",
  component: DocsSignatureComponent,
};

export default meta;

export const Default = {
  args: {
    "section": {
      "uid": "sec:resolvePage",
      "key": "resolvePage",
      "kind": "signature",
      "title": "resolvePage",
      "members": [
        {
          "uid": "m:resolvePage",
          "name": "resolvePage",
          "kind": "method",
          "signature": "resolvePage(path: string): Promise<DocPageModel>",
          "description": "Resolves a route to its page."
        }
      ],
      "parameters": [
        {
          "uid": "p:path",
          "name": "path",
          "typeText": "string",
          "description": "The route to resolve."
        }
      ],
      "returns": [
        {
          "uid": "r:page",
          "role": "returns",
          "typeText": "Promise<DocPageModel>",
          "description": "The matching page."
        }
      ]
    }
  },
};

export const WithReturns = {
  args: {
    "section": {
      "uid": "sec:layoutFor",
      "key": "layoutFor",
      "kind": "signature",
      "title": "layoutFor",
      "members": [
        {
          "uid": "m:layoutFor",
          "name": "layoutFor",
          "kind": "method",
          "signature": "layoutFor(page: DocPageModel): Promise<DocsSiteLayout>"
        }
      ],
      "parameters": [
        {
          "uid": "p:page",
          "name": "page",
          "typeText": "DocPageModel"
        }
      ],
      "returns": [
        {
          "uid": "r:layout",
          "role": "returns",
          "typeText": "Promise<DocsSiteLayout>",
          "description": "The composed site layout."
        }
      ]
    }
  },
};
