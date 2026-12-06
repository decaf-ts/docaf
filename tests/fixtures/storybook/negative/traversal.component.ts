import { Component } from "../decorators";

/**
 * Story file path escapes the documented source root.
 * @component
 * @story ../../../../etc/passwd
 */
@Component({ selector: "app-traversal", standalone: true })
export class TraversalComponent {}
