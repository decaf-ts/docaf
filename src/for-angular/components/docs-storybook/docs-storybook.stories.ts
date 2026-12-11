import { DocsStorybookComponent } from "./docs-storybook.component";

const meta = {
  title: "Components/DocsStorybookComponent",
  component: DocsStorybookComponent,
};

export default meta;

export const Configured = {
  args: {
    "value": {
      "uid": "preview:storybook:docs-search",
      "title": "DocsSearchComponent",
      "framework": "angular",
      "entry": "docs-search--default",
      "kind": "storybook",
      "storybookFile": "for-angular/components/docs-search/docs-search.stories.ts",
      "storybookExport": "Default",
      "iframeUrl": "https://storybook.example.com/iframe.html?id=docs-search--default",
      "initialProps": {},
      "controls": [],
      "events": []
    }
  },
};

export const NotConfigured = {
  args: {
    "value": {
      "uid": "preview:storybook:docs-search",
      "title": "DocsSearchComponent",
      "framework": "angular",
      "entry": "docs-search--default",
      "kind": "storybook",
      "storybookFile": "for-angular/components/docs-search/docs-search.stories.ts",
      "storybookExport": "Default",
      "initialProps": {},
      "controls": [],
      "events": []
    }
  },
};
