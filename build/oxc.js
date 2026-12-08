// How Stem code compiles with Oxc, for every build of it: a bundler's own Oxc (Vite's oxc option) takes these options, and a
// Rollup build takes oxcRollup.js, which runs oxc-transform with them. What Stem needs: TypeScript's legacy decorators, and
// fields assigned in the constructor as useDefineForClassFields: false has them, the fields that are only declared left out.
// That is what lets a @styleRule's setter see the value a constructor assigns (decorators/Style.ts). An enum's entries are
// declared the same way and must stay, so a build with these options also takes enumEntries.js (oxcRollup.js has it).
// Said here rather than read from a tsconfig, since Stem's own files are in no project's include.
//
// Build-time module, so it stays .js: a build config imports it through Node.

// jsx: Oxc's JSX options, the runtime and its import source, or a classic pragma. The rest is Oxc's own, passed on
export function stemOxcOptions({jsx, ...options} = {}) {
    return {
        ...options,
        jsx,
        decorator: {legacy: true},
        typescript: {...options.typescript, removeClassFieldsWithoutInitializer: true},
        assumptions: {...options.assumptions, setPublicClassFields: true},
    };
}
