const { createDefaultPreset } = require("ts-jest");

// TS151002: ts-jest 29.4.15 warns that `module: node16` is only fully
// supported with isolatedModules. Turning that on would make ts-jest
// transpile-only and stop type-checking the tests (tsconfig excludes them, so
// ts-jest is their only type check). Tests compile to CommonJS either way.
// The tests' tsconfig adds the jest globals: the build config's `types` is
// just ["node"] (TypeScript 6 no longer loads every @types package).
const tsJestTransformCfg = createDefaultPreset({
  tsconfig: "<rootDir>/src/__tests__/tsconfig.json",
  diagnostics: { ignoreCodes: [151002] },
}).transform;

/** @type {import("jest").Config} **/
module.exports = {
  testEnvironment: "node",
  transform: {
    ...tsJestTransformCfg,
  },
  testPathIgnorePatterns: ["/node_modules/", "/dist/"],
};
