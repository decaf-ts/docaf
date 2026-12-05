import { Component, Input } from "./decorators";
import { BaseWidgetComponent as WidgetBase } from "./base.component";

/**
 * Derived widget proving inherited input extraction.
 * @category Components
 * @subcategory Storybook
 * @component
 */
@Component({ selector: "app-derived", standalone: true })
export class DerivedWidgetComponent extends WidgetBase {
  /** Own title. */
  @Input() title = "derived";
}
