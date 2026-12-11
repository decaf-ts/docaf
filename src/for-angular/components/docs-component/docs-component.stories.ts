import { DocsComponentMetadataComponent } from "./docs-component.component";

const meta = {
  title: "Components/DocsComponentMetadataComponent",
  component: DocsComponentMetadataComponent,
};

export default meta;

export const Default = {
  args: {
    "value": {
      "name": "DocsCodeComponent",
      "selector": "docs-code",
      "framework": "angular",
      "properties": [
        {
          "name": "code",
          "typeText": "string",
          "description": "The code to highlight."
        },
        {
          "name": "language",
          "typeText": "string",
          "defaultValue": "ts",
          "description": "Language hint."
        }
      ],
      "events": []
    }
  },
};

export const WithEvents = {
  args: {
    "value": {
      "name": "DocsSearchComponent",
      "selector": "docs-search",
      "framework": "angular",
      "properties": [
        {
          "name": "items",
          "typeText": "DocsSearchEntry[]",
          "description": "Search index entries."
        }
      ],
      "events": [
        {
          "name": "searched",
          "payloadTypeText": "string",
          "description": "Emitted when a search term is submitted."
        }
      ]
    }
  },
};
