// An enum entry declared bare (`static DRAFT;`) is a field without an initializer, which Stem's Oxc options leave out of
// the compiled class (oxc.js), as TypeScript itself does. @makeEnum runs on that class, so it would never see the entry:
// nothing it could do at runtime brings the name back. So each is given `= undefined` here, before the compiler, which
// keeps it as a key for makeEnum to build the entry from, the same as an entry written with its config.
//
// By the text, not the syntax tree: every bare SCREAMING_CASE static of a file that names @makeEnum, whichever class it
// is in. On another class that only assigns undefined to what would read as undefined anyway.
//
// Build-time module, so it stays .js: a build config imports it through Node.

const ENUM_DECORATOR = "@makeEnum";
const BARE_ENTRY = /^(\s+static [A-Z0-9_$]+)\s*(?::[^=;]+)?;/gm;

export function keepBareEnumEntries(code) {
    return code.includes(ENUM_DECORATOR) ? code.replace(BARE_ENTRY, "$1 = undefined;") : code;
}

// For a bundler that compiles with its own Oxc (rolldown, Vite); oxcRollup.js does the same itself. Ordered before the
// compiler, so the code here is still the TypeScript the entries were written in. Only the end of an entry's own line
// moves, so no source map is made for it
export const bareEnumEntriesPlugin = {
    name: "stem-bare-enum-entries",
    transform(code) {
        const kept = keepBareEnumEntries(code);
        return kept === code ? null : {code: kept, map: null};
    },
};
