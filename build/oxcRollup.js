// A Rollup plugin compiling TypeScript and JSX with Oxc as Stem needs (oxc.js), through oxc-transform. The code it emits
// imports Oxc's helpers (a decorator's __decorate) from @oxc-project/runtime, which the plugin resolves itself, so a build
// needs no resolver of packages for them. Both packages are dependencies of the project that builds with it, not of Stem.
// A project whose bundler has Oxc of its own (Vite) takes oxc.js's options instead.
//
// Build-time module, so it stays .js: a Rollup config imports it through Node.

import {readFileSync} from "fs";
import {findPackageJSON} from "module";
import {dirname, join} from "path";
import {transformSync} from "oxc-transform";
import {stemOxcOptions} from "./oxc.js";
import {keepBareEnumEntries} from "./enumEntries.js";

const COMPILED = /\.(?:[cm]?[jt]sx?|es6?)$/;
const PACKAGE = /[\\/]node_modules[\\/]/;
const HELPERS_PACKAGE = "@oxc-project/runtime";

// A helper's ES module, as a bundler picks it from the package's exports: Node's own resolution takes its "node" entry,
// which is CommonJS. Found from Stem's folder up, which reaches the project's packages
function helperModule(source) {
    const packageFile = findPackageJSON(HELPERS_PACKAGE, import.meta.url);
    const exported = JSON.parse(readFileSync(packageFile, "utf8")).exports["." + source.slice(HELPERS_PACKAGE.length)];
    const target = [exported].flat().map(entry => typeof entry === "string" ? entry : entry?.import ?? entry?.default).find(Boolean);
    if (!target) {
        throw new Error(`${source} is not exported by ${packageFile}`);
    }
    return join(dirname(packageFile), target);
}

// options: those of stemOxcOptions, with what Oxc takes beyond them (target, typescript.onlyRemoveTypeImports)
export function stemOxcPlugin(options = {}) {
    const oxcOptions = stemOxcOptions({sourcemap: true, ...options});
    return {
        name: "stem-oxc",
        resolveId(source) {
            return source.startsWith(HELPERS_PACKAGE + "/") ? helperModule(source) : null;
        },
        transform(code, id) {
            if (id.startsWith("\0") || PACKAGE.test(id) || !COMPILED.test(id.split("?")[0])) {
                return null;
            }
            const result = transformSync(id, keepBareEnumEntries(code), oxcOptions);
            if (result.errors.length > 0) {
                this.error(result.errors.map(error => error.codeframe ?? error.message).join("\n"));
            }
            return {code: result.code, map: result.map};
        },
    };
}
