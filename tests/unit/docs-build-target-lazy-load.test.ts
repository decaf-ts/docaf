const LIGHT_MODULES = [
  "src/build/angular/angular-build-host.ts",
  "src/build/angular/angular-build-process.ts",
  "src/build/angular/angular-file-io.ts",
  "src/build/angular/angular-stylesheet.ts",
];

const HEAVY_MODULES = [
  "src/build/StaticSiteRenderer.ts",
  "src/ui/DocsPageService.ts",
  "src/database/DocsDatabase.ts",
  "src/snapshot/validate.ts",
  "src/plugins/resolver.ts",
];

describe("AngularDocsBuildTarget lazy loading", () => {
  it("does not eagerly load heavy build collaborators when the module is required", () => {
    jest.resetModules();
    const cache: Record<string, unknown> = {};
    jest.isolateModules(() => {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      require("../../src/build/AngularDocsBuildTarget");
      Object.assign(cache, require.cache);
    });
    const files = Object.keys(cache).map((file) => file.replace(/\\/g, "/"));
    expect(
      files.some((file) => file.endsWith("src/build/AngularDocsBuildTarget.ts"))
    ).toBe(true);
    for (const light of LIGHT_MODULES) {
      expect(files.some((file) => file.endsWith(light))).toBe(true);
    }
    const eagerlyLoaded = HEAVY_MODULES.filter((heavy) =>
      files.some((file) => file.endsWith(heavy))
    );
    expect(eagerlyLoaded).toEqual([]);
  });
});
