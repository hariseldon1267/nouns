const fs = require("fs")
const path = require("path")

const e2eDir = path.join(__dirname)
const outputMarkdownFilePath = path.join(e2eDir, "parsed_e2e_description.md")

function findSpecFiles(dir, fileList = []) {
  const files = fs.readdirSync(dir)

  files.forEach((file) => {
    const filePath = path.join(dir, file)

    if (fs.statSync(filePath).isDirectory()) {
      findSpecFiles(filePath, fileList)
    } else if (file.endsWith(".spec.ts")) {
      fileList.push(filePath)
    }
  })

  return fileList
}

function parseSpecFile(fileContent) {
  const lines = fileContent.split("\n")
  const results = []
  let currentTest = null

  for (const line of lines) {
    const trimmed = line.trim()

    // Match: test.describe("...", ...)
    const describeMatch = trimmed.match(/^test\.describe\(["'`](.+?)["'`]/)
    if (describeMatch) {
      results.push({ type: "describe", description: describeMatch[1], tests: [] })
      continue
    }

    // Match: test("...", ...)
    const testMatch = trimmed.match(/^test\(["'`](.+?)["'`]/)
    if (testMatch) {
      currentTest = { description: testMatch[1], steps: [] }
      const parent = results.length > 0 ? results[results.length - 1] : null
      if (parent && parent.type === "describe") {
        parent.tests.push(currentTest)
      } else {
        results.push({ type: "test", ...currentTest })
      }
      continue
    }

    // Match: await test.step("...", ...) or test.step("...", ...)
    const stepMatch = trimmed.match(/(?:await\s+)?test\.step\(["'`](.+?)["'`]/)
    if (stepMatch && currentTest) {
      currentTest.steps.push(stepMatch[1])
      continue
    }
  }

  return results
}

function processSpecFiles() {
  const allSpecFiles = findSpecFiles(e2eDir)
  const output = []
  let hasAddedContent = false

  allSpecFiles.forEach((filePath) => {
    const relativeFilePath = path.relative(path.join(e2eDir, ".."), filePath)
    const fileContent = fs.readFileSync(filePath, "utf8")
    const parsed = parseSpecFile(fileContent)

    if (parsed.length === 0) return

    if (hasAddedContent) {
      output.push("\n")
    }
    output.push(`Spec: ${relativeFilePath}:\n\n`)
    hasAddedContent = true

    parsed.forEach((item, index) => {
      if (item.type === "describe") {
        if (index > 0) output.push("\n")
        output.push(`  Describe: ${item.description}\n\n`)

        item.tests.forEach((test, testIndex) => {
          if (testIndex > 0) output.push("\n")
          output.push(`    Test: ${test.description}\n`)
          test.steps.forEach((step, stepIndex) => {
            output.push(`      ${stepIndex + 1}. ${step}\n`)
          })
        })
      } else if (item.type === "test") {
        if (index > 0) output.push("\n")
        output.push(`  Test: ${item.description}\n`)
        item.steps.forEach((step, stepIndex) => {
          output.push(`    ${stepIndex + 1}. ${step}\n`)
        })
      }
    })
  })

  if (output.length > 0) {
    const finalReport = output.join("")
    fs.writeFileSync(outputMarkdownFilePath, finalReport)
    console.log(`Parsed e2e description saved to ${outputMarkdownFilePath}`)
  } else {
    console.log("No spec files or test blocks found.")
  }
}

processSpecFiles()
