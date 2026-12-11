import { DocsPreviewComponent } from "./docs-preview.component";

const meta = {
  title: "Components/DocsPreviewComponent",
  component: DocsPreviewComponent,
};

export default meta;

export const Default = {
  args: {
    "value": {
      "uid": "preview:docs-search",
      "title": "DocsSearchComponent",
      "framework": "angular",
      "entry": "DocsSearchComponent",
      "kind": "native",
      "initialProps": {
        "items": [
          {
            "uid": "s:1",
            "name": "DocsSearchComponent",
            "kind": "component"
          }
        ]
      },
      "controls": [
        {
          "name": "items",
          "type": "array"
        }
      ],
      "events": []
    }
  },
};

export const WithoutControls = {
  args: {
    "value": {
      "uid": "preview:docs-text",
      "title": "DocsTextComponent",
      "framework": "angular",
      "entry": "DocsTextComponent",
      "kind": "native",
      "initialProps": {
        "value": "Hello docs",
        "level": 2
      },
      "controls": [],
      "events": []
    }
  },
};
