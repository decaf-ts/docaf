import {
  PluginError,
  catalogFromContributions,
  type ContributionCatalog,
  type FlowStepContribution,
  type GeneratorContribution,
  type LocaleNamespaceContribution,
  type PageContribution,
  type PanelContribution,
  type PluginContribution,
  type PluginContributionKind,
  type PluginContributionRegistry,
  type PluginDisposable,
  type ThemeContribution,
} from "@decaf-ts/integrations/plugins/sdk";

const KIND_ORDER: Record<PluginContributionKind, number> = {
  panel: 0,
  page: 1,
  flow: 2,
  theme: 3,
  locale: 4,
  generator: 5,
};

function requireString(value: unknown, label: string): string {
  if (typeof value !== "string" || !value.trim().length) {
    throw new PluginError(`${label} must be a non-empty string`);
  }
  return value;
}

function requireStringArray(value: unknown, label: string): string[] {
  if (!Array.isArray(value) || !value.length) {
    throw new PluginError(`${label} must be a non-empty array of strings`);
  }
  return value.map((entry, index) =>
    requireString(entry, `${label}[${index}]`)
  );
}

/**
 * @description Validates a plugin contribution's shape for its kind.
 * @summary Checks that the contribution is an object with a non-empty `id` and then enforces the
 * required string fields for its `kind` (for example `slot` for panels, `path` for pages, and
 * `namespace`/`files` for locales). Throws a {@link PluginError} describing the first missing or
 * malformed field; returns the contribution unchanged when valid.
 * @param {PluginContribution} contribution - The contribution to validate.
 * @returns {PluginContribution} The same contribution, once validated.
 * @throws {PluginError} When the contribution is not a valid object for its kind.
 * @function validateContribution
 * @memberOf module:docaf
 */
export function validateContribution(
  contribution: PluginContribution
): PluginContribution {
  if (!contribution || typeof contribution !== "object") {
    throw new PluginError("Plugin contribution must be an object");
  }
  requireString(contribution.id, "Plugin contribution id");
  switch (contribution.kind) {
    case "panel":
      requireString(contribution.slot, "Panel slot");
      break;
    case "page":
      requireString(contribution.path, "Page path");
      break;
    case "flow":
      requireString(contribution.phase, "Flow phase");
      break;
    case "theme":
      requireString(contribution.name, "Theme name");
      requireStringArray(contribution.stylesheets, "Theme stylesheets");
      break;
    case "locale":
      requireString(contribution.namespace, "Locale namespace");
      requireStringArray(contribution.files, "Locale files");
      break;
    case "generator":
      requireString(contribution.phase, "Generator phase");
      requireString(contribution.handler, "Generator handler");
      break;
    default:
      throw new PluginError(
        `Unsupported plugin contribution kind "${String(
          (contribution as { kind?: unknown }).kind
        )}"`
      );
  }
  return contribution;
}

function contributionKey(contribution: PluginContribution): string {
  return `${contribution.kind}:${contribution.id}`;
}

/**
 * @description Comparator that orders contributions deterministically.
 * @summary Sorts first by a fixed kind precedence (panels, pages, flow, theme, locale, generator),
 * then by ascending `order` (unset sorts last), then by panel `weight`, and finally by contribution
 * id. The total order makes catalogs and rendered slots stable across builds.
 * @param {PluginContribution} left - First contribution to compare.
 * @param {PluginContribution} right - Second contribution to compare.
 * @returns {number} Negative, zero, or positive per the standard `Array.sort` contract.
 * @function compareContributions
 * @memberOf module:docaf
 */
export function compareContributions(
  left: PluginContribution,
  right: PluginContribution
): number {
  const kind = KIND_ORDER[left.kind] - KIND_ORDER[right.kind];
  if (kind !== 0) return kind;
  const order =
    (left.order ?? Number.MAX_SAFE_INTEGER) -
    (right.order ?? Number.MAX_SAFE_INTEGER);
  if (order !== 0) return order;
  const weight =
    ((left as PanelContribution).weight ?? 0) -
    ((right as PanelContribution).weight ?? 0);
  if (weight !== 0) return weight;
  return left.id.localeCompare(right.id);
}

/**
 * @description Returns a sorted copy of a contribution list.
 * @summary Copies the input and orders it with {@link compareContributions} without mutating the
 * caller's array.
 * @param {readonly PluginContribution[]} contributions - Contributions to sort.
 * @returns {PluginContribution[]} A new, deterministically ordered array.
 * @function sortContributions
 * @memberOf module:docaf
 */
export function sortContributions(
  contributions: readonly PluginContribution[]
): PluginContribution[] {
  return [...contributions].sort(compareContributions);
}

/**
 * @description In-memory registry of plugin contributions keyed by kind and id.
 * @summary Implements the SDK {@link PluginContributionRegistry} contract on top of a `Map` keyed
 * by `"<kind>:<id>"`. Every registration is validated with {@link validateContribution}, later
 * registrations replace earlier ones for the same key, and the typed `register*` helpers all
 * delegate to {@link DocsPluginRegistry.register}. `list` and `catalog` expose a deterministically
 * ordered view for catalog building and rendering.
 * @class DocsPluginRegistry
 * @implements {PluginContributionRegistry}
 * @memberOf module:docaf
 */
export class DocsPluginRegistry implements PluginContributionRegistry {
  private readonly entries = new Map<string, PluginContribution>();

  register(contribution: PluginContribution): PluginDisposable {
    validateContribution(contribution);
    const key = contributionKey(contribution);
    this.entries.set(key, contribution);
    return () => {
      if (this.entries.get(key) === contribution) this.entries.delete(key);
    };
  }

  registerPanel(contribution: PanelContribution): PluginDisposable {
    return this.register(contribution);
  }

  registerPage(contribution: PageContribution): PluginDisposable {
    return this.register(contribution);
  }

  registerFlowStep(contribution: FlowStepContribution): PluginDisposable {
    return this.register(contribution);
  }

  registerTheme(contribution: ThemeContribution): PluginDisposable {
    return this.register(contribution);
  }

  registerLocaleNamespace(
    contribution: LocaleNamespaceContribution
  ): PluginDisposable {
    return this.register(contribution);
  }

  registerGenerator(contribution: GeneratorContribution): PluginDisposable {
    return this.register(contribution);
  }

  get<K extends PluginContributionKind>(
    kind: K,
    id: string
  ): Extract<PluginContribution, { kind: K }> | undefined {
    return this.entries.get(`${kind}:${id}`) as
      | Extract<PluginContribution, { kind: K }>
      | undefined;
  }

  list(): PluginContribution[] {
    return sortContributions([...this.entries.values()]);
  }

  catalog(catalogRevision = 1): ContributionCatalog {
    return catalogFromContributions(this.list(), catalogRevision);
  }

  get size(): number {
    return this.entries.size;
  }

  clear(): void {
    this.entries.clear();
  }
}
