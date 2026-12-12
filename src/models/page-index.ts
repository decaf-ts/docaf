import { column, pk, table } from "@decaf-ts/core";
import { prop } from "@decaf-ts/decoration";
import { list, model, required, type ModelArg } from "@decaf-ts/decorator-validation";
import { stableName } from "./naming";
import { DocsModel } from "./base";

/**
 * @description Decaf model for a single entry of the lightweight page index.
 * @summary Holds only the page link and metadata the runtime needs to route and
 * search: the canonical route, the prebuilt static href, the page title/kind,
 * breadcrumb labels, section anchors and search tokens. It deliberately omits
 * page bodies, sections, doclets and other snapshot tables, so the runtime
 * `RamAdapter` can hydrate the whole index in one bulk pass instead of
 * replaying the full documentation snapshot.
 * @class DocPageIndexModel
 * @category Models
 */
@table("docs_page_index")
@model()
@stableName("DocPageIndexModel")
export class DocPageIndexModel extends DocsModel {
  @required()
  @pk({ type: String, generated: false })
  uid!: string;

  @column()
  @required()
  @prop()
  route!: string;

  @column()
  @required()
  @prop()
  href!: string;

  @column()
  @required()
  @prop()
  title!: string;

  @column()
  @required()
  @prop()
  kind!: string;

  @column()
  @prop()
  @list(String)
  breadcrumbs: string[] = [];

  @column()
  @prop()
  @list(String)
  anchors: string[] = [];

  @column()
  @prop()
  @list(String)
  tokens: string[] = [];

  @column()
  @prop()
  order?: number;

  constructor(arg?: ModelArg<DocPageIndexModel>) {
    super(arg);
  }
}
