// Prints Jest's json-summary totals as a Markdown table, for the CI run page:
//   node scripts/coverage-summary.js coverage/unit/coverage-summary.json >> "$GITHUB_STEP_SUMMARY"
// Thresholds come from jest.config.js, so the table shows the margin too.
const path = require("path");

const file = process.argv[2];
if (!file) {
  console.error("usage: node scripts/coverage-summary.js <coverage-summary.json>");
  process.exit(2);
}

const { total } = require(path.resolve(file));
const threshold = require("../jest.config.js").coverageThreshold?.global ?? {};

const rows = ["statements", "branches", "functions", "lines"].map((key) => {
  const { pct, covered, total: count } = total[key];
  const min = threshold[key];
  const status = min === undefined ? "" : pct >= min ? "✅" : "❌";
  return `| ${key} | ${pct.toFixed(2)}% | ${covered} / ${count} | ${min === undefined ? "–" : `${min}%`} | ${status} |`;
});

console.log(
  [
    "### Backend coverage (unit tests)",
    "",
    "| | Coverage | Covered | Threshold | |",
    "|---|---|---|---|---|",
    ...rows,
    "",
  ].join("\n"),
);
