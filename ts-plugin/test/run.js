#!/usr/bin/env node
// Runs the plugin's tests: what the rewrite makes of the fixture, and the fixture compiled by stem-ts. Both go through
// stem-ts.js, so STEM_TS_REPO names its checkout; run it from a project with this folder installed as
// ts-plugin-registered-styles:
//     cd web-admin && node ../stem-core/ts-plugin/test/run.js

const {openStemTs} = require("../stemTsApi");
const {createChecker} = require("./check");

const SUITES = [
    ["transform", require("./transform.test")],
    ["compile", require("./compile.test")],
];

const stemTs = openStemTs();
let failures = 0;

try {
    for (const [name, runSuite] of SUITES) {
        console.log(`\n${name}`);
        const checker = createChecker();
        runSuite(stemTs, checker.check);
        failures += checker.failures.length;
    }
} finally {
    stemTs.close();
}

console.log(failures === 0 ? "\nall checks passed" : `\n${failures} failed`);
process.exitCode = failures === 0 ? 0 : 1;
