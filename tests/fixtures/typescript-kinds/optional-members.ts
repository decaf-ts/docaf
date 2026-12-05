/**
 * Members with explicit optionality tags.
 * @category Shapes
 * @subcategory Optionality
 */
export class OptionalMembers {
  /**
   * Explicitly optional field.
   * @optional
   */
  explicit = 0;

  /** Plain required field. */
  mandatory = 1;
}

/**
 * Contract with an explicit optional member.
 * @category Shapes
 * @subcategory Optionality
 */
export interface OptionalContract {
  /**
   * Explicitly optional flag.
   * @optional
   */
  flag: boolean;

  /** Plain required label. */
  label: string;
}
