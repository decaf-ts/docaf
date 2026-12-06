import { Component } from "../decorators";

/**
 * Story file path does not exist.
 * @component
 * @story ./not-here.stories.ts
 */
@Component({ selector: "app-missing", standalone: true })
export class MissingStoryComponent {}
