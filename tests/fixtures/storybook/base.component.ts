import { Input } from "./decorators";

/**
 * Base class carrying shared inputs.
 */
export class BaseWidgetComponent {
  /** Base label. */
  @Input() label = "base";

  /** Required item count. */
  @Input({ alias: "itemCount", required: true }) count!: number;

  /** Optional rate. */
  @Input() rate?: number;
}
