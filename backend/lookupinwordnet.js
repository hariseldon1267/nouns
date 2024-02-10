const wordnet = require("wordnet")

wordnet.lookup("work", function (err, definitions) {
  definitions.forEach(function (definition) {
    console.log("------------------------------------")
    console.log("Word: %s", definition.glossary)
    console.log("Type: %s", definition.pos)
    console.log("Definition: %s", definition.glossary)
  })
})
