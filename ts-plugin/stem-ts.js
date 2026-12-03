#!/usr/bin/env node
// Runs stem-ts, the TypeScript Stem is checked with: tsrs (TypeScript 7 in Rust) with what Stem needs added, at the tag
// stem-ts.json names, from a checkout of that repository the machine names in STEM_TS_REPO. Nothing is kept elsewhere: the
// binary is the checkout's own build (target/release, which the repository ignores), made there the first time a commit is
// run, with the Rust toolchain the repository's rust-toolchain.toml names (rustup installs it), which takes some minutes; so
// is its JavaScript API (npm/tsrs/dist), which the content mapper parses with, compiled by that binary, with the one package
// the compile needs (the Node types npm/package.json names) installed beside it. A checkout at another commit is refused,
// with how to move it: this never changes it.
//
// Usage: node <stem>/ts-plugin/stem-ts.js [--skip-stem] <its own arguments>
// --skip-stem leaves out of the report what it says of Stem's own sources (they aren't written to a strict project's rules):
// a run's exit code is then that of what is left. As a language server: node <stem>/ts-plugin/stem-ts.js --lsp --stdio

const {spawnSync} = require("child_process");
const fs = require("fs");
const path = require("path");

const {repository, tag} = require("./stem-ts.json");
const STEM_ROOT = path.resolve(__dirname, "..");
const BINARY = process.platform === "win32" ? "tsrs.exe" : "tsrs";

function git(repo, args) {
    const result = spawnSync("git", ["-C", repo, ...args], {encoding: "utf8"});
    if (result.error) {
        throw new Error(`git couldn't be run: ${result.error.message}`);
    }
    return result.status === 0 ? result.stdout.trim() : null;
}

// The checkout named, at the commit of the pinned tag; else why not, and what to do
function checkout() {
    const repo = process.env.STEM_TS_REPO;
    const setUp = `clone it once (git clone ${repository}), check out ${tag}, and name its folder in STEM_TS_REPO (in the ` +
        "shell's profile, so every program started from it has it); building it needs Rust's rustup";
    if (!repo) {
        throw new Error(`Stem is checked with stem-ts at ${tag}, and STEM_TS_REPO doesn't say where its checkout is: ${setUp}.`);
    }
    if (!fs.existsSync(path.join(repo, "Cargo.toml"))) {
        throw new Error(`STEM_TS_REPO is ${repo}, which isn't a checkout of stem-ts: ${setUp}.`);
    }
    const wanted = git(repo, ["rev-parse", "--verify", "--quiet", `${tag}^{commit}`]);
    if (!wanted) {
        throw new Error(`The checkout in ${repo} has no tag ${tag}: fetch it (git -C ${repo} fetch origin --tags), then check it out.`);
    }
    const head = git(repo, ["rev-parse", "HEAD"]);
    if (head !== wanted) {
        throw new Error(`Stem is checked with stem-ts at ${tag}, and the checkout in ${repo} is at another commit: ` +
            `check out ${tag} there (git -C ${repo} checkout ${tag}).`);
    }
    return {repo, commit: head};
}

// The checkout's binary, built from the commit it is at: a stamp beside it says which commit that was
function binaryOf({repo, commit}) {
    const binary = path.join(repo, "target", "release", BINARY);
    const stamp = `${binary}.commit`;
    const builtFrom = fs.existsSync(stamp) ? fs.readFileSync(stamp, "utf8").trim() : null;
    if (builtFrom !== commit || !fs.existsSync(binary)) {
        process.stderr.write(`Building stem-ts ${tag} in ${repo}, once for this commit: some minutes\n`);
        const result = spawnSync("cargo", ["build", "--release", "-p", "tsrs_cli", "--bin", "tsrs"], {cwd: repo, stdio: ["ignore", process.stderr, process.stderr]});
        if (result.error) {
            throw new Error(`cargo couldn't be run (${result.error.message}): building stem-ts needs Rust's rustup.`);
        }
        if (result.status !== 0) {
            throw new Error(`Building stem-ts in ${repo} failed (exit code ${result.status}): what cargo said is above.`);
        }
        fs.writeFileSync(stamp, commit + "\n");
    }
    return binary;
}

// Runs a step of a build, its output on stderr (a mapper's stdout is its protocol); what failed says which step. On Windows a
// command named without its path (npm) is a .cmd, which only a shell runs; one by its path (node's own) is run as it is, since a
// shell would split it at a space (C:\Program Files)
function buildStep(command, args, cwd, what) {
    const shell = process.platform === "win32" && !path.isAbsolute(command);
    const result = spawnSync(command, args, {cwd, stdio: ["ignore", process.stderr, process.stderr], shell});
    if (result.error) {
        throw new Error(`${what}: ${command} couldn't be run (${result.error.message}).`);
    }
    if (result.status !== 0) {
        throw new Error(`${what} failed (exit code ${result.status}): what ${command} said is above.`);
    }
}

function sleep(milliseconds) {
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, milliseconds);
}

// Runs `build` holding a lock file, which names the process holding it: several launchers start at once (an editor's
// windows), and a build that empties its folder first mustn't run beside another, or beside a mapper reading the folder.
// A lock whose process has ended is taken over
function withBuildLock(lock, build) {
    for (;;) {
        try {
            fs.writeFileSync(lock, String(process.pid), {flag: "wx"});
            break;
        } catch (error) {
            if (error.code !== "EEXIST") {
                throw error;
            }
        }
        const holder = Number(fs.readFileSync(lock, "utf8"));
        try {
            process.kill(holder, 0);
            sleep(200);
        } catch (error) {
            if (error.code !== "ESRCH") {
                throw error;
            }
            fs.rmSync(lock, {force: true});
        }
    }
    try {
        return build();
    } finally {
        fs.rmSync(lock, {force: true});
    }
}

// The checkout's JavaScript API (TypeScript 7's, as the fork ships it), compiled by its own binary from the commit it is at,
// with the stamp beside it saying which; its folder
function apiOf({repo, commit}, binary) {
    const dist = path.join(repo, "npm", "tsrs", "dist");
    const stamp = path.join(dist, "stem-ts.commit");
    const isBuilt = () => fs.existsSync(stamp) && fs.readFileSync(stamp, "utf8").trim() === commit;
    if (isBuilt()) {
        return dist;
    }
    withBuildLock(path.join(repo, "npm", "stem-ts-build.lock"), () => {
        // Another launcher may have built it while this one waited
        if (!isBuilt()) {
            buildApi(repo, binary);
            fs.writeFileSync(stamp, commit + "\n");
        }
    });
    return dist;
}

function buildApi(repo, binary) {
    process.stderr.write(`Building stem-ts ${tag}'s JavaScript API in ${repo}, once for this commit\n`);
    const npmFolder = path.join(repo, "npm");
    const nodeTypes = require(path.join(npmFolder, "package.json")).devDependencies["@types/node"];
    const installed = path.join(npmFolder, "node_modules", "@types", "node", "package.json");
    if (!fs.existsSync(installed) || JSON.parse(fs.readFileSync(installed, "utf8")).version !== nodeTypes) {
        buildStep("npm", ["install", "--no-save", "--no-package-lock", "--ignore-scripts", `@types/node@${nodeTypes}`], npmFolder,
            "Installing the Node types stem-ts's JavaScript API is compiled with");
    }
    buildStep(process.execPath, [path.join(npmFolder, "build.mjs"), "--sdk-only", "--tsc", binary], repo, "Building stem-ts's JavaScript API");
}

// What tsrs said, with the diagnostics about Stem's own files taken out: a diagnostic is its first line, `path(line,col):
// error TSnnnn: ...` (or with no path, about the project as a whole), and the indented lines that follow it
function withoutStem(output, cwd) {
    const kept = [];
    let keeping = true;
    let errors = 0;
    let stemErrors = 0;
    for (const line of output.split("\n")) {
        const diagnostic = /^(?:(.+?)\(\d+,\d+\): )?(error|warning) TS\d+:/.exec(line);
        if (diagnostic) {
            const file = diagnostic[1] && path.resolve(cwd, diagnostic[1]);
            keeping = !file || !(file === STEM_ROOT || file.startsWith(STEM_ROOT + path.sep));
            if (diagnostic[2] === "error") {
                if (keeping) {
                    errors += 1;
                } else {
                    stemErrors += 1;
                }
            }
        } else if (!/^\s/.test(line)) {
            // A line of its own (tsrs's summary): said again below, for what is left
            keeping = !/^Found \d+ errors?/.test(line);
        }
        if (keeping && line !== "") {
            kept.push(line);
        }
    }
    return {text: kept.join("\n"), errors, stemErrors};
}

function main() {
    const found = checkout();
    const binary = binaryOf(found);
    // Built before the compiler starts, so the mapper it starts finds it
    apiOf(found, binary);
    const args = process.argv.slice(2);
    const skipStem = args.includes("--skip-stem");
    const tsrsArgs = args.filter(arg => arg !== "--skip-stem");
    if (!skipStem) {
        const result = spawnSync(binary, tsrsArgs, {stdio: "inherit"});
        process.exitCode = result.status ?? 1;
        return;
    }
    const result = spawnSync(binary, tsrsArgs, {encoding: "utf8", maxBuffer: 1 << 30});
    process.stderr.write(result.stderr || "");
    const {text, errors, stemErrors} = withoutStem(result.stdout || "", process.cwd());
    process.stdout.write(text ? text + "\n" : "");
    process.stdout.write(`${errors} errors\n`);
    // A failure that said no error at all (a crash) keeps its own exit code; one that only said errors of Stem's passes
    const failedSilently = result.status !== 0 && errors === 0 && stemErrors === 0;
    process.exitCode = errors > 0 ? 1 : failedSilently ? (result.status ?? 1) : 0;
}

// The content mapper finds the same checkout, binary and API through these
module.exports = {checkout, binaryOf, apiOf};

if (require.main === module) {
    try {
        main();
    } catch (error) {
        process.stderr.write(`${error.message}\n`);
        process.exitCode = 1;
    }
}
