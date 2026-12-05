import path from "node:path";
import ts from "typescript";
import { AngularComponentExtractor } from "../../src/generator/extractors/AngularComponentExtractor";
import { FIXTURES, contextForFile } from "./support/typescript";

const STORYBOOK = path.join(FIXTURES, "storybook");
const DERIVED_FILE = path.join(STORYBOOK, "derived.component.ts");

function derivedExtraction() {
  const context = contextForFile(DERIVED_FILE);
  const declaration = context.sourceFile.statements.find(
    (statement) =>
      ts.isClassDeclaration(statement) &&
      statement.name?.text === "DerivedWidgetComponent"
  );
  if (!declaration) throw new Error("Missing derived fixture class");
  return {
    context,
    declaration,
    extracted: new AngularComponentExtractor().extract(declaration, context),
  };
}

describe("AngularComponentExtractor inherited inputs", () => {
  it("extracts inputs declared on a base class with alias/default/required/type", async () => {
    const { extracted } = derivedExtraction();
    const result = await extracted;
    const properties = Object.fromEntries(
      result.properties.map((property) => [property.name, property])
    );

    expect(Object.keys(properties)).toEqual(["title", "label", "count", "rate"]);

    expect(properties.title).toMatchObject({
      kind: "input",
      alias: undefined,
      typeText: "string",
      required: false,
      optional: true,
      defaultValue: '"derived"',
    });
    expect(properties.label).toMatchObject({
      kind: "input",
      alias: undefined,
      typeText: "string",
      required: false,
      optional: true,
      defaultValue: '"base"',
    });
    expect(properties.count).toMatchObject({
      kind: "input",
      alias: "itemCount",
      typeText: "number",
      required: true,
      optional: false,
      defaultValue: undefined,
    });
    expect(properties.rate).toMatchObject({
      kind: "input",
      alias: undefined,
      typeText: "number",
      required: false,
      optional: true,
      defaultValue: undefined,
    });

    expect(result.component?.propertyUids).toEqual(
      result.properties.map((property) => property.uid)
    );
    expect(result.propertyLocations.title).toMatchObject({
      fileName: "derived.component.ts",
    });
    for (const inherited of ["label", "count", "rate"]) {
      expect(result.propertyLocations[inherited]).toMatchObject({
        fileName: "base.component.ts",
        line: expect.any(Number),
      });
    }
  });

  it("resolves an aliased base class import through the checker", async () => {
    const { context, declaration, extracted } = derivedExtraction();
    const bases = (
      new AngularComponentExtractor() as unknown as {
        baseDeclarations: (
          declaration: ts.ClassDeclaration,
          context: typeof context
        ) => ts.ClassDeclaration[];
      }
    ).baseDeclarations(declaration as ts.ClassDeclaration, context);

    expect(bases.map((base) => base.name?.text)).toEqual([
      "BaseWidgetComponent",
    ]);
    await extracted;
  });
});
