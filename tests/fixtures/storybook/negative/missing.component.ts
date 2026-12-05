import { Component } from "../decorators";

/**
 * Story file path does not exist.
 * @component
 * @storybook ./not-here.stories.ts
 */
@Component({ selector: "app-missing", standalone: true })
export class MissingStoryComponent {}
