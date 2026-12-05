import { DocletModel, DocsIds } from "../../src/models";
import type { PublicationDataset } from "../../src/publisher/dataset";
import { LinkRegistry } from "../../src/publisher/LinkRegistry";
import { PageBuilder } from "../../src/publisher/PageBuilder";

const PACKAGE = "page-kinds-fixture";

function doclet(name: string, kind: string): DocletModel {
  return new DocletModel({
    uid: DocsIds.doclet(PACKAGE, name),
    name,
    longname: `${PACKAGE}.${name}`,
    kind,
    package: PACKAGE,
  });
}

function dataset(doclets: DocletModel[]): PublicationDataset {
  return {
    doclets,
    tags: [],
    types: [],
    parameters: [],
    returns: [],
    signatures: [],
    examples: [],
    sources: [],
    references: [],
    components: [],
    componentProperties: [],
    componentEvents: [],
    componentPreviews: [],
    tutorials: [],
  };
}

function pagesFor(doclets: DocletModel[]) {
  const data = dataset(doclets);
  const links = new LinkRegistry();
  links.register(data.doclets);
  return new PageBuilder().build(data, links).pages;
}

function pageNamed(
  pages: ReturnType<typeof pagesFor>,
  name: string
): (typeof pages)[number] | undefined {
  return pages.find((page) => page.title === name && page.kind !== "global");
}

describe("PageBuilder page kinds", () => {
  it("produces module and namespace pages with their own kind", () => {
    const pages = pagesFor([
      doclet("geometry", "module"),
      doclet("shapes", "namespace"),
    ]);

    expect(pageNamed(pages, "geometry")).toMatchObject({
      kind: "module",
      layoutId: DocsIds.layout("docs.layout.page"),
      route: "/docs/modules/geometry",
    });
    expect(pageNamed(pages, "shapes")).toMatchObject({
      kind: "namespace",
      layoutId: DocsIds.layout("docs.layout.page"),
      route: "/docs/namespaces/shapes",
    });
  });

  it("produces a mixin page with the mixin kind", () => {
    const pages = pagesFor([doclet("Draggable", "mixin")]);

    expect(pageNamed(pages, "Draggable")).toMatchObject({
      kind: "mixin",
      layoutId: DocsIds.layout("docs.layout.page"),
      route: "/docs/mixins/Draggable",
    });
  });

  it("produces an event page with the event kind", () => {
    const pages = pagesFor([doclet("Clicked", "event")]);

    expect(pageNamed(pages, "Clicked")).toMatchObject({
      kind: "event",
      layoutId: DocsIds.layout("docs.layout.page"),
      route: "/docs/events/Clicked",
    });
  });
});
