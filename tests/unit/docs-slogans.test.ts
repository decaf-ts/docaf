import path from "node:path";
import {
  DEFAULT_DECAF_SLOGAN,
  chooseSlogan,
  collectProjectSlogans,
} from "../../src/build/slogans";
import { cleanupTempDirs, makeTempDir, writeFile } from "../support/harness";

afterAll(() => cleanupTempDirs());

describe("documentation footer slogans", () => {
  it("prefers the documented repository's own slogans", () => {
    const root = makeTempDir("docaf-slogans-own-");
    writeFile(
      root,
      "workdocs/assets/slogans.json",
      JSON.stringify([{ Slogan: "Local slogan one." }, { Slogan: "Local slogan two." }])
    );
    writeFile(
      root,
      "node_modules/@decaf-ts/core/workdocs/assets/slogans.json",
      JSON.stringify([{ Slogan: "Decaf fallback." }])
    );

    expect(collectProjectSlogans(root)).toEqual([
      "Local slogan one.",
      "Local slogan two.",
    ]);
    expect(chooseSlogan(root, () => 0)).toBe("Local slogan one.");
    expect(chooseSlogan(root, () => 0.99)).toBe("Local slogan two.");
  });

  it("falls back to slogans from installed decaf packages", () => {
    const root = makeTempDir("docaf-slogans-decaf-");
    writeFile(
      root,
      "node_modules/@decaf-ts/core/workdocs/assets/slogans.json",
      JSON.stringify([{ Slogan: "Decaf core slogan." }])
    );
    writeFile(
      root,
      "node_modules/@decaf-ts/cli/workdocs/assets/slogans.json",
      JSON.stringify([{ Slogan: "Decaf cli slogan." }])
    );

    expect(collectProjectSlogans(root)).toEqual([
      "Decaf cli slogan.",
      "Decaf core slogan.",
    ]);
    expect(chooseSlogan(root, () => 0)).toBe("Decaf cli slogan.");
    expect(chooseSlogan(root, () => 0.99)).toBe("Decaf core slogan.");
  });

  it("uses the decaf fallback when no slogans exist", () => {
    const root = makeTempDir("docaf-slogans-empty-");

    expect(collectProjectSlogans(root)).toEqual([]);
    expect(chooseSlogan(root, () => 0.5)).toBe(DEFAULT_DECAF_SLOGAN);
    expect(
      collectProjectSlogans(path.join(root, "does-not-exist"))
    ).toEqual([]);
  });
});
