// The plugin's rewrite (transform.js) for a compiler that loads no language-service plugins, TypeScript 7 and its ports: a
// content mapper (TypeScript 7.1's protocol, JSON-RPC over stdio with Content-Length framing) that answers each of the
// project's .ts and .tsx files with the text transform.js makes of it, and how its positions map back. A renamed field is an
// Alias segment, an inserted or appended declaration a gap with no counterpart in the source, the rest verbatim. The compiler
// has to let a mapper take .ts and .tsx, which stock TypeScript 7 doesn't.
//
// The project names it in its tsconfig, with this folder installed as that package (a file: dependency):
//   "contentMappers": [{"package": "ts-plugin-registered-styles", "extensions": [".ts", ".tsx"], "options": {"stemRoot": "stemjs"}}]

const loadTypeScript = require("./loadTypeScript");
const {getAugmentedSource} = require("./transform");

const VERBATIM = 0;
const ALIAS = 2;

// TypeScript itself only parses here: the rewrite reads a file's syntax, never its types
const ts = loadTypeScript();
// The plugin's settings for each project the compiler opens, by its handle
const projects = new Map();

function respond(message) {
    const body = Buffer.from(JSON.stringify({jsonrpc: "2.0", ...message}));
    process.stdout.write(`Content-Length: ${body.length}\r\n\r\n`);
    process.stdout.write(body);
}

// The mapper entry's options (stemRoot, as the plugin entry takes it: a compiler that loads no plugins keeps none of an
// entry's settings), and the JSX runtime that says whether a tag is an instance
function openProject({projectHandle, options = {}, compilerOptions = {}}) {
    projects.set(projectHandle, {...options, jsxFactory: compilerOptions.jsxFactory, jsxImportSource: compilerOptions.jsxImportSource, annotateRules: true});
    return {};
}

// The rewritten text's segments against the source: an edit is a rename of the same length (a field's placeholder) or an
// insertion (shifts), and everything between them is the source as written
function mappingsOf(content, augmented) {
    const edits = augmented.fields.map(field => ({offset: field.sourceStart, length: field.name.length, inserted: 0}));
    let previousShift = 0;
    for (const {offset, shiftAfter} of augmented.shifts) {
        edits.push({offset, length: 0, inserted: shiftAfter - previousShift});
        previousShift = shiftAfter;
    }
    edits.sort((a, b) => a.offset - b.offset || b.length - a.length);
    const mappings = [];
    let source = 0;
    let virtual = 0;
    const verbatimTo = end => {
        if (end > source) {
            mappings.push([virtual, end - source, source, end - source, VERBATIM]);
            virtual += end - source;
            source = end;
        }
    };
    for (const edit of edits) {
        verbatimTo(edit.offset);
        if (edit.length) {
            mappings.push([virtual, edit.length, source, edit.length, ALIAS]);
            virtual += edit.length;
            source += edit.length;
        }
        virtual += edit.inserted;
    }
    verbatimTo(content.length);
    return mappings;
}

function transform({projectHandle, fileName, content}) {
    const extension = fileName.endsWith(".tsx") ? ".tsx" : ".ts";
    const augmented = getAugmentedSource(ts, fileName, content, projects.get(projectHandle) || {});
    if (!augmented) {
        return {text: content, extension, mappings: content.length ? [[0, content.length, 0, content.length, VERBATIM]] : []};
    }
    return {text: augmented.text, extension, mappings: mappingsOf(content, augmented)};
}

function handle(request) {
    if (request.id === undefined) {
        return;
    }
    try {
        switch (request.method) {
            case "initialize":
                return respond({id: request.id, result: {positionEncoding: "utf-16", diagnosticSource: "stem"}});
            case "openProject":
                return respond({id: request.id, result: openProject(request.params)});
            case "closeProject":
                projects.delete(request.params.projectHandle);
                return respond({id: request.id, result: null});
            case "transform":
                return respond({id: request.id, result: transform(request.params)});
            default:
                return respond({id: request.id, error: {code: -32601, message: `Unknown method: ${request.method}`}});
        }
    } catch (error) {
        respond({id: request.id, error: {code: -32603, message: String((error && error.stack) || error)}});
    }
}

let pending = Buffer.alloc(0);
process.stdin.on("data", chunk => {
    pending = Buffer.concat([pending, chunk]);
    for (;;) {
        const headerEnd = pending.indexOf("\r\n\r\n");
        if (headerEnd === -1) {
            return;
        }
        const length = /Content-Length:\s*(\d+)/i.exec(pending.subarray(0, headerEnd).toString());
        if (!length) {
            throw new Error("A message came without its Content-Length");
        }
        const start = headerEnd + 4;
        if (pending.length < start + Number(length[1])) {
            return;
        }
        const body = pending.subarray(start, start + Number(length[1])).toString();
        pending = pending.subarray(start + Number(length[1]));
        handle(JSON.parse(body));
    }
});
process.stdin.on("end", () => process.exit(0));
