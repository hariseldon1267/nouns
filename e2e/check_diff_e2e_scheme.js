const { execSync } = require("child_process")

console.log("Running e2e description generator...")
execSync("node e2e/e2e_description_generator.js", { stdio: "inherit" })

console.log("Checking for uncommitted changes in parsed E2E description...")
const diff = execSync("git diff --color e2e/parsed_e2e_description.md", { encoding: "utf8" })

if (diff.trim()) {
  console.error(`Parsed E2E description has uncommitted changes:\n${diff}`)
  console.log("\x1b[33m%s\x1b[0m", "Plz, RUN `node e2e/e2e_description_generator.js` and commit changes")
  process.exit(1)
}
console.log("All checks passed.")
