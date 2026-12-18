// Keep the offline reviewers self-contained and use the very same source in tests.
const fs = require('node:fs')
const path = require('node:path')
const IDENTITY = require('./identity.json')
const MARK = fs.readFileSync(path.join(__dirname, 'mark.svg'), 'utf8').trim()
const BRANCH = fs.readFileSync(path.join(__dirname,'../apps/web/src/assets/branch.svg'), 'utf8').trim()
const bindings = 'const BRANCH=' + JSON.stringify(BRANCH) + ';\n' + 'const IDENTITY=' + JSON.stringify(IDENTITY) + ',MARK=' + JSON.stringify(MARK) + ';\n'
module.exports = { IDENTITY, MARK, BRANCH, bindings }
