// Lints the e2e suite (specs, page objects, support code, Playwright config).
// eslint-plugin-playwright catches the mistakes that make UI tests flaky or
// silently pointless: un-awaited actions/assertions, waitForTimeout sleeps,
// conditional expects, focused/skipped tests left in.
import playwright from "eslint-plugin-playwright"
import tseslint from "typescript-eslint"

export default tseslint.config(
  { ignores: ["**/node_modules/**", "playwright-report/**", "test-results/**"] },
  {
    files: ["e2e/**/*.ts", "e2e/**/*.mts", "playwright.config.ts"],
    extends: [tseslint.configs.recommended],
    rules: {
      "@typescript-eslint/no-floating-promises": "error"
    },
    languageOptions: {
      parserOptions: { projectService: true, tsconfigRootDir: import.meta.dirname }
    }
  },
  {
    files: ["e2e/specs/**/*.ts", "e2e/pages/**/*.ts", "e2e/support/**/*.ts"],
    ...playwright.configs["flat/recommended"],
    rules: {
      ...playwright.configs["flat/recommended"].rules,
      // Page objects assert through expect*() methods (alice.end.expectOutcome(...)).
      "playwright/expect-expect": ["error", { assertFunctionPatterns: ["^expect[A-Z]"] }],
      "playwright/no-wait-for-timeout": "error",
      "playwright/no-conditional-in-test": "error",
      "playwright/no-focused-test": "error",
      // A skip left in is still an error; a conditional one (a condition plus a
      // reason, e.g. "needs the stack Playwright boots") is allowed.
      "playwright/no-skipped-test": ["error", { allowConditional: true }],
      "playwright/missing-playwright-await": "error",
      "playwright/no-useless-await": "error",
      "playwright/prefer-web-first-assertions": "error"
    }
  }
)
