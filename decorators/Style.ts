import {deepCopy, isPlainObject} from "../base/Utils";
import {type StyleRuleObject, type StyleSheet, type StyleSheetOptions} from "../ui/Style";

interface StyleRuleOptions {
    targetMethodName?: string;
    getKey?: (key: string | symbol) => string;
    inherit?: boolean;
    selector?: string;
    // Applied to the rule as written, once evaluated: what a decorator built on styleRuleCustom changes in every rule it takes
    transform?: (style: StyleRuleObject) => StyleRuleObject;
}

type StyleRuleFunction = () => StyleRuleObject;

// What a @styleRule is written with: the object, a function that builds it, or an array merged into one.
// The name is local: `StyleRuleValue` in ui/Style.ts is the class name a rule reads back as, not this
type WrittenStyleRule = StyleRuleObject | StyleRuleFunction | (StyleRuleObject | StyleRuleFunction)[];

// What the prototype keeps of each rule it declares, under the rule's key (getKey): the style one sheet's rule is made of
interface StyleRuleRecord {
    styleFor(sheet: StyleSheet): StyleRuleObject;
}

function evaluateStyleRuleObject(written: WrittenStyleRule | undefined): StyleRuleObject | undefined {
    let result = written;
    if (typeof result === "function") {
        result = result();
    }
    if (Array.isArray(result)) {
        result = Object.assign({}, ...result);
    }
    return result;
}

function getStyleRuleKey(key: string | symbol): string {
    return "__style__" + String(key);
}

function getKeyframesRuleKey(key: string | symbol): string {
    return "__keyframes__" + String(key);
}

export const PREFERRED_CLASS_NAME_KEY = Symbol("PreferredClassName");

function getPreferredClassName(cls: object, key: string | symbol): string {
    if (key !== "container") {
        return String(key);
    }
    let className = cls.constructor.name;
    if (className.endsWith("Style")) {
        className = className.substr(0, className.length - 5);
    }
    className = className.replaceAll("$", ""); // Fix minify mangling
    return className + "-container";
}

// TS1271 requires a legacy decorator to answer with void or any, so the return cannot be narrowed
type FakedDecoratorType = (target: object, key: string | symbol, descriptor?: PropertyDescriptor) => any;

// What each class's constructor assigned to the sheet's rules, by rule, in the order the constructors ran: a base class's
// first. Every constructor's assignment reaches the most derived class's setter, so the n-th value is the n-th class, from
// the base, that declares the rule
const WRITTEN_RULES = Symbol("WrittenStyleRules");

// The classes, from the base, that declare the rule: those whose prototype holds its record
function declaringPrototypes(sheet: object, recordKey: string): object[] {
    const prototypes: object[] = [];
    for (let prototype = Object.getPrototypeOf(sheet); prototype && prototype !== Object.prototype; prototype = Object.getPrototypeOf(prototype)) {
        if (Object.hasOwn(prototype, recordKey)) {
            prototypes.unshift(prototype);
        }
    }
    return prototypes;
}

// The rules as a theme change makes them again: the constructors run once more on a fresh instance, which only records what
// they assign, so every rule's value is worked out with the theme as it is now
export function refreshWrittenRules(sheet: StyleSheet): void {
    if (!(sheet as any)[WRITTEN_RULES]) {
        return;
    }
    const fresh = new (sheet.constructor as new (options: object) => StyleSheet)({...sheet.options, delayedMount: true, captureFor: sheet});
    (sheet as any)[WRITTEN_RULES] = (fresh as any)[WRITTEN_RULES];
}

// TODO: this function can be made a lot more generic, to wrap plain object initializer with inheritance support
function styleRuleWithOptions(...optionsArgs: StyleRuleOptions[]): FakedDecoratorType {
    let options: StyleRuleOptions = Object.assign({}, ...optionsArgs);
    // TODO: Remove this if you don't think it's appropiate, I thought a warning would do no harm
    if (!options.targetMethodName) {
        console.error("WARNING: targetMethodName not specified in the options (default is \"css\")");
    }
    let targetMethodName = options.targetMethodName || "css";

    // A rule is a field, which TypeScript's legacy decorators (tsc, esbuild, Oxc) hand no value: the constructor assigns it.
    // The setter records what it assigns; the getter makes the rule the first time it is read. A value a rule reads that is
    // assigned after it (a subclass's, a later rule) is there by then only if the rule is a function
    function styleRuleDecorator(target: object, key: string | symbol, descriptor?: PropertyDescriptor & {initializer?: unknown}): PropertyDescriptor {
        // Another decorator's accessor, not the rule as written: said here, where the class is declared, not when first read
        if (descriptor?.get) {
            throw new Error(`${target.constructor.name}.${String(key)} is decorated twice: a style rule takes one decorator`);
        }
        // Babel's legacy decorators keep the value from the constructor, so no rule would ever have one
        if (descriptor?.initializer) {
            throw new Error(`${target.constructor.name}.${String(key)}: compiled as Babel compiles decorators; Stem's take TypeScript's (stemjs/build/oxc.js)`);
        }
        const recordKey = options.getKey!(key);
        const record: StyleRuleRecord = {
            styleFor(sheet) {
                const written = (sheet as any)[WRITTEN_RULES]?.[key] as WrittenStyleRule[] | undefined;
                const level = declaringPrototypes(sheet, recordKey).indexOf(target);
                let style = evaluateStyleRuleObject(written?.[level]);
                if (style === undefined) {
                    throw new Error(`${target.constructor.name}.${String(key)}: no value was assigned to the style rule yet. A rule that reads it before its line has run is written as a function: rule = () => ({...})`);
                }
                if (options.transform) {
                    style = options.transform(style);
                }
                if (options.selector) {
                    style["selectorName"] = options.selector;
                }
                if (options.inherit) {
                    const parentRecord = Object.getPrototypeOf(target)[recordKey] as StyleRuleRecord | undefined;
                    if (!parentRecord) {
                        throw new Error(`${target.constructor.name}.${String(key)} inherits a rule its parent doesn't declare`);
                    }
                    style = deepCopy<StyleRuleObject>({}, parentRecord.styleFor(sheet), style);
                }
                style[PREFERRED_CLASS_NAME_KEY] = getPreferredClassName(target, key);
                return style;
            },
        };
        (target as any)[recordKey] = record;
        return {
            configurable: true,
            enumerable: true,
            get(this: StyleSheet): unknown {
                if (this === target) {
                    return undefined;
                }
                // A sheet made only to be looked at makes no rule
                if (this.options.fieldsOnly) {
                    return "";
                }
                // A rule read by another rule while a fresh instance captures them (refreshWrittenRules): the sheet's own
                const captureFor = this.options.captureFor;
                if (captureFor) {
                    return (captureFor as any)[key];
                }
                const made = (this as any)[targetMethodName](record.styleFor(this));
                Object.defineProperty(this, key, {configurable: true, enumerable: true, writable: true, value: made});
                return made;
            },
            set(this: StyleSheet, value: unknown): void {
                const written = ((this as any)[WRITTEN_RULES] ??= {}) as Record<string | symbol, unknown[]>;
                (written[key] ??= []).push(value);
            },
        };
    }

    return styleRuleDecorator as FakedDecoratorType;
}

// TODO: Second argument is mostly useless (implied from targetMethodName)
const styleRule = styleRuleWithOptions({
    targetMethodName: "css",
    getKey: getStyleRuleKey,
    inherit: false,
});

const styleRuleInherit = styleRuleWithOptions({
    targetMethodName: "css",
    getKey: getStyleRuleKey,
    inherit: true,
});

export function styleRuleCustom(options: StyleRuleOptions): FakedDecoratorType {
    return styleRuleWithOptions(Object.assign({
        targetMethodName: "css",
        getKey: getStyleRuleKey,
        inherit: false,
    }, options));
}

const keyframesRule = styleRuleWithOptions({
    targetMethodName: "keyframes",
    getKey: getKeyframesRuleKey,
    inherit: false,
});

// TODO: This is currently not working (I think)
const keyframesRuleInherit = styleRuleWithOptions({
    targetMethodName: "keyframes",
    getKey: getKeyframesRuleKey,
    inherit: true,
});

type SheetClass = new (options: Partial<StyleSheetOptions>) => StyleSheet;

type WrittenRules = Record<string | symbol, unknown[]>;

// What an instance of a sheet class holds once its constructors have run
interface InstanceFields {
    // The names of its own properties: every field assigned that no rule's setter took
    ownNames: Set<string | symbol>;
    // By rule name, how many values were written to the rule: one for each class that assigns it
    ruleWriteCounts: Map<string | symbol, number>;
}

// What Stem keeps of a sheet class, for @styleClass
interface SheetClassRecord {
    // Whether the class is marked @styleClass
    isStyleClass: boolean;
    // The names of its fields marked @styleData
    dataFields: Set<string | symbol>;
    // Whether the rules @styleClass gives it are declared on its prototype (declareStyleClassRules)
    rulesDeclared: boolean;
    // What an instance of it holds, null until asked (instanceFieldsOf)
    instanceFields: InstanceFields | null;
}

const SHEET_CLASS_RECORDS = new WeakMap<object, SheetClassRecord>();

function sheetClassRecord(sheetClass: object): SheetClassRecord {
    let record = SHEET_CLASS_RECORDS.get(sheetClass);
    if (!record) {
        record = {isStyleClass: false, dataFields: new Set(), rulesDeclared: false, instanceFields: null};
        SHEET_CLASS_RECORDS.set(sheetClass, record);
    }
    return record;
}

// A sheet whose every field holding a plain object is a style rule, as if marked @styleRule. A field with a decorator of its
// own is what that says (@keyframesRule, @styleRuleInherit, @styleRuleCustom, @styleRule on a rule written as a function or an
// array), one marked @styleData stays the object it is, and one holding anything else (a number, a function) is left alone.
// Said of each class: a subclass says it for its own fields
function styleClass(target: Function): void {
    sheetClassRecord(target).isStyleClass = true;
}

// In a @styleClass sheet: a field holding a plain object that is no rule (a style several rules share)
function styleData(target: object, key: string | symbol): void {
    sheetClassRecord(target.constructor).dataFields.add(key);
}

// An instance made only for its fields to be read (options.fieldsOnly): it makes no rule and mounts nothing
function fieldsOnlyInstance(sheetClass: SheetClass, options: Partial<StyleSheetOptions>): Record<string | symbol, unknown> {
    return new sheetClass({
        ...(options.theme && {theme: options.theme}),
        // Named, or the instance would count as one more sheet of its class (getElementName)
        name: "fields-only",
        delayedMount: true,
        fieldsOnly: true,
    }) as unknown as Record<string | symbol, unknown>;
}

// What an instance of the class holds, read off one the first time and kept. It changes as the rules of the class, or of a
// class above it, are declared: asked only of a class past that, the parent of the one being declared
function instanceFieldsOf(sheetClass: SheetClass, options: Partial<StyleSheetOptions>): InstanceFields {
    const record = sheetClassRecord(sheetClass);
    if (!record.instanceFields) {
        const instance = fieldsOnlyInstance(sheetClass, options);
        const written = (instance[WRITTEN_RULES] ?? {}) as WrittenRules;
        record.instanceFields = {
            ownNames: new Set(Reflect.ownKeys(instance)),
            ruleWriteCounts: new Map(Reflect.ownKeys(written).map(name => [name, written[name].length])),
        };
    }
    return record.instanceFields;
}

// A field's decorator is told the field's name as the class is declared; a class's isn't, as fields are only on instances. So
// a @styleClass's rules are declared the first time a sheet of it is made, before any constructor assigns them. Asked of the
// sheet's class, it declares those of every @styleClass from it up that has none yet, a base's first: each rule is then
// declared by the class that writes it, as a decorator on the field would have it
export function declareStyleClassRules(sheetClass: Function, options: Partial<StyleSheetOptions>): void {
    if (options.fieldsOnly) {
        return;
    }
    const undeclared: SheetClass[] = [];
    for (let each = sheetClass; typeof each === "function" && each !== Function.prototype; each = Object.getPrototypeOf(each)) {
        const record = SHEET_CLASS_RECORDS.get(each);
        if (record?.isStyleClass && !record.rulesDeclared) {
            undeclared.unshift(each as SheetClass);
        }
    }
    for (const each of undeclared) {
        declareRulesOfClass(each, options);
        sheetClassRecord(each).rulesDeclared = true;
    }
}

// One @styleClass's rules: the fields its own constructor assigns, which are those an instance of it holds and one of its parent doesn't
function declareRulesOfClass(sheetClass: SheetClass, options: Partial<StyleSheetOptions>): void {
    const parentFields = instanceFieldsOf(Object.getPrototypeOf(sheetClass), options);
    const instance = fieldsOnlyInstance(sheetClass, options);
    const prototype = sheetClass.prototype;
    const {dataFields} = sheetClassRecord(sheetClass);

    for (const name of Object.keys(instance)) {
        const value = instance[name];
        if (parentFields.ownNames.has(name) || dataFields.has(name) || value === null || typeof value !== "object" || Array.isArray(value)) {
            continue;
        }
        // The types take any object for a rule, so one that can't be a rule is said, not left as data
        if (!isPlainObject(value)) {
            throw new Error(`${sheetClass.name}.${name} holds an object that is no plain one, which a @styleClass takes for a style rule: mark it @styleData`);
        }
        Object.defineProperty(prototype, name, styleRule(prototype, name));
    }

    // A rule of a class above that this one assigns again is this class's too: its value is otherwise taken for no class's
    const written = (instance[WRITTEN_RULES] ?? {}) as WrittenRules;
    for (const name of Reflect.ownKeys(written)) {
        if (written[name].length > (parentFields.ruleWriteCounts.get(name) ?? 0) && !Object.hasOwn(prototype, name)) {
            const sameKind = getKeyframesRuleKey(name) in prototype ? keyframesRule : styleRule;
            Object.defineProperty(prototype, name, sameKind(prototype, name));
        }
    }
}

export {styleRule, styleRuleInherit, keyframesRule, keyframesRuleInherit, styleRuleWithOptions, styleClass, styleData};
