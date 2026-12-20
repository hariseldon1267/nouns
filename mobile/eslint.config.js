// https://docs.expo.dev/guides/using-eslint/
const { defineConfig } = require('eslint/config');
const expoConfig = require("eslint-config-expo/flat");

module.exports = defineConfig([
  expoConfig,
  {
    ignores: ["dist/*"],
  },
  {
    // The backend's contract schemas are zod code for the server; the app takes
    // only their types, so nothing from the backend ends up in the bundle.
    files: ["**/*.ts", "**/*.tsx"],
    rules: {
      "@typescript-eslint/no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              group: ["@contracts/*", "**/backend/**"],
              allowTypeImports: true,
              message: "Import contract types with `import type`; the schemas themselves are backend code.",
            },
          ],
        },
      ],
    },
  },
]);
