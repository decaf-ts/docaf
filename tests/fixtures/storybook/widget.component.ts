import { Component, EventEmitter, Input, Output } from "./decorators";

/**
 * Documented widget with a hosted Storybook story.
 * @category Components
 * @subcategory Storybook
 * @component
 * @example
 * <caption>Widget</caption>
 * <app-widget [label]="'Hello'"></app-widget>
 * @storybook ./widget.stories.ts
 * @storybook-export Primary
 */
@Component({ selector: "app-widget", standalone: true })
export class WidgetComponent {
  /** Visible label. */
  @Input() label = "hello";

  /** Number of presses. */
  @Input({ alias: "pressCount", required: true }) count!: number;

  /** Emitted when the widget is pressed. */
  @Output() pressed = new EventEmitter<{ count: number }>();
}
