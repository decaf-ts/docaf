import { DocsBodyLayoutComponent } from "./docs-body-layout.component";

const meta = {
  title: "Components/DocsBodyLayoutComponent",
  component: DocsBodyLayoutComponent,
};

export default meta;

export const Default = {
  args: {
    "children": [
      {
        "tag": "docs.sidebar",
        "children": [
          {
            "tag": "docs.navigation.items",
            "value": [
              {
                "uid": "nav:getting-started",
                "label": "Getting started",
                "route": "/getting-started"
              },
              {
                "uid": "nav:api",
                "label": "API",
                "route": "/api"
              }
            ]
          }
        ]
      },
      {
        "tag": "docs.toc",
        "children": [
          {
            "name": "title",
            "value": "Storybook sections"
          }
        ],
        "value": [
          {
            "label": "Overview",
            "anchor": "section-overview",
            "level": 2
          },
          {
            "label": "Examples",
            "anchor": "section-examples",
            "level": 2
          }
        ]
      },
      {
        "tag": "docs.layout.content",
        "children": [
          {
            "tag": "docs.text",
            "value": "The body layout places the sidebar, content, and TOC side by side."
          }
        ]
      }
    ]
  },
};

export const WithoutTableOfContents = {
  args: {
    "children": [
      {
        "tag": "docs.sidebar",
        "children": [
          {
            "tag": "docs.navigation.items",
            "value": [
              {
                "uid": "nav:getting-started",
                "label": "Getting started",
                "route": "/getting-started"
              }
            ]
          }
        ]
      },
      {
        "tag": "docs.layout.content",
        "children": [
          {
            "tag": "docs.text",
            "value": "A body layout with only a sidebar and content."
          }
        ]
      }
    ]
  },
};
