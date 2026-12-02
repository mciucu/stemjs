// Compiles the fixture as `npm run typecheck` does: stem-ts, with the content mapper its tsconfig names. The fixture's
// @ts-expect-error directives are the real assertions: an implied type that came out as `any` leaves them unsatisfied, and
// TypeScript reports that as an error of its own.

const {spawnSync} = require("child_process");
const fs = require("fs");
const path = require("path");

const FIXTURE = path.join(__dirname, "fixture");
const STEM_TS = path.join(__dirname, "..", "stem-ts.js");

// The exports of numeric.ts that must still report, which only valueOfArithmetic's own reading can show
const NUMERIC_REPORTED = ["counted", "discounted", "looselyOrdered", "mislabelled", "overBudget", "scaled", "summed"];

// What stem-ts says of the fixture's own files, each "file(line,col): error CODE: message" with the file from the fixture's
// folder; Stem's own sources, which the fixture imports and which aren't under test, left out
function diagnosticsOf(tsconfig) {
    const run = spawnSync(process.execPath, [STEM_TS, "-p", tsconfig, "--noEmit", "--pretty", "false", "--runExternalCode"], {cwd: FIXTURE, encoding: "utf8"});
    if (run.status !== 0 && !run.stdout) {
        throw new Error(`stem-ts didn't run: ${run.stderr}`);
    }
    return run.stdout.split("\n").flatMap(line => {
        const found = /^(.+?)\((\d+),(\d+)\): error (\w+): (.*)$/.exec(line);
        return found && !found[1].startsWith("..") ? [{file: found[1], line: Number(found[2]), code: found[4], message: found[5]}] : [];
    });
}

module.exports = (stemTs, check) => {
    const diagnostics = diagnosticsOf("tsconfig.json");
    const isNumeric = diagnostic => diagnostic.file === "numeric.ts";
    // Said of the class and of the interface merged into it, which maps to the class: no @ts-expect-error in the source
    // reaches the second
    const isRebuilt = diagnostic => diagnostic.file === "registeredStyle.tsx";
    const rebuilt = diagnostics.filter(isRebuilt).map(diagnostic => `${diagnostic.line}: ${diagnostic.message}`);
    check("a sheet that redeclares a base's rule with another shape reports, on the class", rebuilt.join(" | "),
        "45: Class 'Rebuilt' incorrectly extends base class 'Framed'. | 45: Interface 'Rebuilt' incorrectly extends interface 'Framed'.");
    const messages = diagnostics.filter(diagnostic => !isNumeric(diagnostic) && !isRebuilt(diagnostic)).map(
        diagnostic => `${diagnostic.file}(${diagnostic.line}): ${diagnostic.message}`
    );
    check("the fixture compiles clean, so every @ts-expect-error held", messages.join(" | "), "");

    const lines = fs.readFileSync(path.join(FIXTURE, "numeric.ts"), "utf8").split("\n");
    const exportAt = diagnostic => /export const (\w+)/.exec(lines[diagnostic.line - 1])?.[1] ?? `line ${diagnostic.line}`;
    const reported = [...new Set(diagnostics.filter(isNumeric).map(exportAt))].sort();
    check("numeric.ts reports exactly the operations it should", reported.join(", "), NUMERIC_REPORTED.join(", "));

    // The same project with a stemRoot it doesn't import Stem from: said of the mapper's option, once
    const unresolvedConfig = path.join(FIXTURE, "tsconfig.unresolved.json");
    fs.writeFileSync(unresolvedConfig, JSON.stringify({
        extends: "./tsconfig.json",
        contentMappers: [{package: "ts-plugin-registered-styles", extensions: [".ts", ".tsx"], options: {stemRoot: "stem-core"}}],
    }));
    try {
        const unresolved = diagnosticsOf(path.basename(unresolvedConfig)).filter(diagnostic => diagnostic.code === "stem99001");
        check("a stemRoot that doesn't resolve says so", unresolved.map(diagnostic => diagnostic.message.split(",")[0]).join(" | "),
            `Stem's content mapper can't find "stem-core/ui/UIBase"`);
    } finally {
        fs.rmSync(unresolvedConfig, {force: true});
    }
};
