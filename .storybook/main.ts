import type { StorybookConfig } from "@storybook/angular";

const config: StorybookConfig = {
  stories: ["../src/for-angular/**/*.stories.ts"],
  addons: [],
  framework: {
    name: "@storybook/angular",
    options: {},
  },
};

export default config;
