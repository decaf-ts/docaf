import { Component } from "../decorators";

/**
 * Iframe origin is not allowlisted.
 * @component
 * @story-iframe https://evil.example.test/iframe.html?id=card--fancy
 */
@Component({ selector: "app-disallowed", standalone: true })
export class DisallowedOriginComponent {}
