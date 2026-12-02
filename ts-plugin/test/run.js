#!/usr/bin/env node
// Runs the plugin's tests: what the rewrite makes of the fixture, and the fixture compiled by stem-ts (stem-ts.js, so
// STEM_TS_REPO names its checkout). Needs a TypeScript it can resolve, the rewrite's parser, so run it from a project that has
// one, with this folder installed as ts-plugin-registered-styles:
//     cd web-admin && node ../stem-core/ts-plugin/test/run.js

const loadTypeScript = require("../loadTypeScript");
const {createChecker} = require("./check");

const SUITES = [
    ["transform", require("./transform.test")],
    ["compile", require("./compile.test")],
];

const ts = loadTypeScript();
let failures = 0;

for (const [name, runSuite] of SUITES) {
    console.log(`\n${name}`);
    const checker = createChecker();
    runSuite(ts, checker.check);
    failures += checker.failures.length;
}

console.log(failures === 0 ? "\nall checks passed" : `\n${failures} failed`);
process.exitCode = failures === 0 ? 0 : 1;
