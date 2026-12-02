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
const ATOM = 1;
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

// The rewritten text's segments against the source: an edit is a rename of the same length (a field's placeholder, or a
// lifted @ts-nocheck, replaced whole) or an insertion (shifts), and everything between them is the source as written. A
// renamed field's own name is its declaration's, in the text added for it: that name maps back to the field (an Alias), so
// a definition lands on the field and the field's uses are the member's, and the placeholder left in its place maps nowhere
function mappingsOf(content, augmented, lifted) {
    const edits = [
        ...augmented.fields.map(field => ({offset: field.sourceStart, length: field.name.length, inserted: 0, kind: null})),
        ...lifted.map(span => ({...span, inserted: 0, kind: ATOM})),
    ];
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
            if (edit.kind !== null) {
                mappings.push([virtual, edit.length, source, edit.length, edit.kind]);
            }
            virtual += edit.length;
            source += edit.length;
        }
        virtual += edit.inserted;
    }
    verbatimTo(content.length);
    // In the added text, after the source's segments, or inside an insertion's (a nested class's interface), where no
    // segment is: the segments are then put in the order of the rewritten text
    for (const field of augmented.fields) {
        mappings.push([field.appendedStart, field.name.length, field.sourceStart, field.name.length, ALIAS]);
    }
    return mappings.sort((a, b) => a[0] - b[0]);
}

// A file's @ts-nocheck line directives, blanked: what it would say checked, with its text the same length and lines. The
// spans blanked, each as long as the directive's word
const NO_CHECK = /^([ \t]*\/\/[ \t]*)@ts-nocheck\b/gm;

function withNoCheckLifted(content) {
    const lifted = [];
    const text = content.replace(NO_CHECK, (directive, before, offset) => {
        lifted.push({offset: offset + before.length, length: directive.length - before.length});
        return before + " ".repeat(directive.length - before.length);
    });
    return {text, lifted};
}

function transform({projectHandle, fileName, content: written}) {
    const options = projects.get(projectHandle) || {};
    // liftNoCheck (a mapper entry's option): every @ts-nocheck lifted, for a preview of what a project would report
    const {text: content, lifted} = options.liftNoCheck ? withNoCheckLifted(written) : {text: written, lifted: []};
    const extension = fileName.endsWith(".tsx") ? ".tsx" : ".ts";
    const augmented = getAugmentedSource(ts, fileName, content, options) || {text: content, fields: [], shifts: []};
    return {text: augmented.text, extension, mappings: mappingsOf(written, augmented, lifted)};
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
