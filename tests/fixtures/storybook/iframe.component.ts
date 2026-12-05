import { Component, Input } from "./decorators";

/**
 * Embedded remote story.
 * @category Components
 * @subcategory Storybook
 * @component
 * @storybook-iframe https://stories.example.test/iframe.html?id=card--fancy
 */
@Component({ selector: "app-card", standalone: true })
export class CardComponent {
  /** Card title. */
  @Input() title = "Card";
}
