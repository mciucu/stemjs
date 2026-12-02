// TypeScript as the rewrite reads it: stem-ts's own parser and module resolution, through its JavaScript API (TypeScript 7's,
// as the fork ships it) on an API server of the binary the project is checked with (`tsrs --api`, started on first use). So
// a file being typed parses as the compiler parses it, recovering past what doesn't parse yet, and a module resolves as the
// compiler resolves it. The checkout, binary and API are stem-ts.js's, built there if they aren't yet.

const path = require("path");
const {checkout, binaryOf, apiOf} = require("./stem-ts");

function openStemTs() {
    const found = checkout();
    const binary = binaryOf(found);
    const dist = apiOf(found, binary);
    const {API} = require(path.join(dist, "api", "sync", "api.js"));
    const api = new API({cwd: process.cwd(), tsserverPath: binary});
    return {
        // The AST's guards and helpers, and its scanner's (a text's comment ranges), TypeScript's names for them
        ts: {...require(path.join(dist, "ast", "index.js")), ...require(path.join(dist, "ast", "scanner.js"))},
        // Hands `read` the file's syntax tree, which the server keeps until it is read
        parse(fileName, text, read) {
            const retained = api.createSourceFile(fileName, text);
            try {
                return read(retained.sourceFile);
            } finally {
                retained.dispose();
            }
        },
        // Whether `moduleName` resolves from `directory` under the project's compiler options (in the compiler's own form)
        resolves(moduleName, directory, compilerOptions) {
            const resolver = api.createModuleResolver(compilerOptions);
            try {
                return Boolean(resolver.resolveModuleName(moduleName, directory).resolvedModule);
            } finally {
                resolver.dispose();
            }
        },
        // A module's text compiled on its own, as TypeScript's transpileModule does: the JavaScript it emits
        transpile(text, compilerOptions) {
            return api.transpileModule(text, {compilerOptions}).outputText;
        },
        close() {
            api.close();
        },
    };
}

module.exports = {openStemTs};
