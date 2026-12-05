import path from "node:path";
import { GeneratedDocsStore } from "../../src/generator/store";
import { TypeScriptPlugin } from "../../src/generator/betterdocs/typescript/TypeScriptPlugin";
import {
  TypeConverter,
  type ConvertedMember,
} from "../../src/generator/betterdocs/typescript/TypeConverter";
import type { DocletModel } from "../../src/models";
import {
  FIXTURES,
  capturingEmitter,
  contextForFile,
} from "./support/typescript";

const OPTIONAL_FIXTURE = path.join(
  FIXTURES,
  "typescript-kinds/optional-members.ts"
);
const PACKAGE_NAME = "docaf-optional";

function member(store: GeneratedDocsStore, longname: string): DocletModel {
  const doclet = store
    .get<DocletModel>("doclets")
    .find((entry) => entry.longname === longname);
  if (!doclet) throw new Error(`Missing doclet ${longname}`);
  return doclet;
}

function converted(longname: string): ConvertedMember {
  const capture = capturingEmitter();
  new TypeConverter(capture.emitter, { packageName: PACKAGE_NAME }).convertFile(
    contextForFile(OPTIONAL_FIXTURE)
  );
  const found = capture.members.find((entry) => entry.longname === longname);
  if (!found) throw new Error(`Missing converted member ${longname}`);
  return found;
}

describe("TypeConverter @optional tag", () => {
  const store = new GeneratedDocsStore();
  new TypeScriptPlugin({ packageName: PACKAGE_NAME, store }).extract(
    contextForFile(OPTIONAL_FIXTURE)
  );

  it("marks a class member with an explicit @optional tag in the conversion", () => {
    expect(converted(`${PACKAGE_NAME}.OptionalMembers.explicit`).optional).toBe(
      true
    );
    expect(
      converted(`${PACKAGE_NAME}.OptionalMembers.mandatory`).optional
    ).toBe(false);
  });

  it("marks an interface member with an explicit @optional tag in the conversion", () => {
    expect(converted(`${PACKAGE_NAME}.OptionalContract.flag`).optional).toBe(
      true
    );
    expect(converted(`${PACKAGE_NAME}.OptionalContract.label`).optional).toBe(
      false
    );
  });

  it("records the optionality on the persisted class doclet metadata", () => {
    const explicit = member(store, `${PACKAGE_NAME}.OptionalMembers.explicit`);
    const mandatory = member(store, `${PACKAGE_NAME}.OptionalMembers.mandatory`);

    expect(explicit.metadata?.optional).toBe("true");
    expect(mandatory.metadata?.optional).toBeUndefined();
  });

  it("records the optionality on the persisted interface doclet metadata", () => {
    const flag = member(store, `${PACKAGE_NAME}.OptionalContract.flag`);
    const label = member(store, `${PACKAGE_NAME}.OptionalContract.label`);

    expect(flag.metadata?.optional).toBe("true");
    expect(label.metadata?.optional).toBeUndefined();
  });
});
