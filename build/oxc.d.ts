// The types of oxc.js, for a build config written in TypeScript. Kept loose so Stem pins no version of Oxc's types: the
// options are Oxc's own, as the bundler in use declares them
export function stemOxcOptions(options?: {jsx?: unknown; [option: string]: unknown}): Record<string, any>;
