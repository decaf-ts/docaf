import { Component } from "../decorators";

/**
 * Insecure iframe URL.
 * @component
 * @story-iframe http://stories.example.test/iframe.html?id=card--fancy
 */
@Component({ selector: "app-insecure", standalone: true })
export class InsecureIframeComponent {}
