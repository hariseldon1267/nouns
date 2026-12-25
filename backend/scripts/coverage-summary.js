// Prints Jest's json-summary totals as a Markdown table, for the CI run page:
//   node scripts/coverage-summary.js coverage/unit/coverage-summary.json >> "$GITHUB_STEP_SUMMARY"
// Thresholds come from jest.config.js, so the table shows the margin too.
// The app's CI job (app-tests.yml) reuses it with its own config and title:
//   node ../backend/scripts/coverage-summary.js <summary.json> jest.config.js "App coverage (unit tests)"
const path = require("path");

const file = process.argv[2];
if (!file) {
  console.error("usage: node scripts/coverage-summary.js <coverage-summary.json> [jest.config.js] [title]");
  process.exit(2);
}

const { total } = require(path.resolve(file));
const config = process.argv[3] ? path.resolve(process.argv[3]) : "../jest.config.js";
const title = process.argv[4] ?? "Backend coverage (unit tests)";
const threshold = require(config).coverageThreshold?.global ?? {};

const rows = ["statements", "branches", "functions", "lines"].map((key) => {
  const { pct, covered, total: count } = total[key];
  const min = threshold[key];
  const status = min === undefined ? "" : pct >= min ? "✅" : "❌";
  return `| ${key} | ${pct.toFixed(2)}% | ${covered} / ${count} | ${min === undefined ? "–" : `${min}%`} | ${status} |`;
});

console.log(
  [
    `### ${title}`,
    "",
    "| | Coverage | Covered | Threshold | |",
    "|---|---|---|---|---|",
    ...rows,
    "",
  ].join("\n"),
);
