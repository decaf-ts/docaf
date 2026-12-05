import { Component } from "../decorators";

/**
 * Story file path escapes the documented source root.
 * @component
 * @storybook ../../../../etc/passwd
 */
@Component({ selector: "app-traversal", standalone: true })
export class TraversalComponent {}
