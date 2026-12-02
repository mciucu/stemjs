import {deepCopy} from "../base/Utils";
import {type StyleRuleObject, type StyleSheet} from "../ui/Style";
import {lazyInit} from "./LazyInitialize";
import {type LegacyPropertyDescriptor} from "./Utils";

interface StyleRuleOptions {
    targetMethodName?: string;
    getKey?: (key: string | symbol) => string;
    inherit?: boolean;
    selector?: string;
    // Applied to the rule as written, once evaluated: what a decorator built on styleRuleCustom changes in every rule it takes
    transform?: (style: StyleRuleObject) => StyleRuleObject;
}

interface StyleDescriptor extends LegacyPropertyDescriptor {
    objInitializer?: () => StyleRuleObject;
    initializer: (() => StyleRuleObject) | undefined;
}

type StyleRuleFunction = () => StyleRuleObject;

// What a @styleRule is written with: the object, a function that builds it, or an array merged into one.
// The name is local: `StyleRuleValue` in ui/Style.ts is the class name a rule reads back as, not this
type WrittenStyleRule = StyleRuleObject | StyleRuleFunction | (StyleRuleObject | StyleRuleFunction)[];

function evaluateStyleRuleObject(target: object, initializer: (() => StyleRuleObject) | undefined, value: WrittenStyleRule, _options: StyleRuleOptions): StyleRuleObject {
    let result = initializer ? initializer.call(target) : value;
    if (typeof result === "function") {
        result = result();
    }
    if (Array.isArray(result)) {
        result = Object.assign({}, ...result);
    }
    return result;
}

// The rule's own value, as written and evaluated, with what its decorator changes in it
function ownStyleRuleObject(target: object, initializer: (() => StyleRuleObject) | undefined, value: WrittenStyleRule, options: StyleRuleOptions): StyleRuleObject {
    const style = evaluateStyleRuleObject(target, initializer, value, options);
    return style !== undefined && options.transform ? options.transform(style) : style;
}

function getStyleRuleKey(key: string | symbol): string {
    return "__style__" + String(key);
}

function getKeyframesRuleKey(key: string | symbol): string {
    return "__keyframes__" + String(key);
}

export const PREFERRED_CLASS_NAME_KEY = Symbol("PreferredClassName");

function getPreferredClassName(cls: object, key: string | symbol, _descriptor: PropertyDescriptor): string {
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

// A rule compiled as TypeScript compiles a legacy decorator (tsc, esbuild, Oxc): the decorator gets no initializer, and the
// rule's value is assigned in the constructor. The setter records it; the getter makes the rule the first time it is read.
// A value a base rule reads and a subclass sets is read once every constructor has run only if the rule is a function
function assignedStyleRule(target: object, key: string | symbol, options: StyleRuleOptions, targetMethodName: string): PropertyDescriptor {
    const recordKey = options.getKey!(key);
    const record: {objInitializer: (this: StyleSheet) => StyleRuleObject} = {
        objInitializer(this: StyleSheet) {
            const written = (this as any)[WRITTEN_RULES]?.[key] as WrittenStyleRule[] | undefined;
            const level = declaringPrototypes(this, recordKey).indexOf(target);
            let style = ownStyleRuleObject(this, undefined, written?.[level] as WrittenStyleRule, options);
            if (style === undefined) {
                throw new Error(`${target.constructor.name}.${String(key)}: no value was assigned to the style rule yet. ` +
                    "A rule that reads it before its line has run is written as a function: rule = () => ({...})");
            }
            if (options.selector) {
                style["selectorName"] = options.selector;
            }
            if (options.inherit) {
                const parentRecord = Object.getPrototypeOf(target)[recordKey];
                if (!parentRecord) {
                    console.error("You're trying to inherit a rule that isn't implemented in the parent: " + String(key));
                }
                style = deepCopy({}, parentRecord.objInitializer.call(this), style);
            }
            style[PREFERRED_CLASS_NAME_KEY] = getPreferredClassName(target, key, {});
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
            // A rule read by another rule while a fresh instance captures them (refreshWrittenRules): the sheet's own
            const captureFor = this.options.captureFor;
            if (captureFor) {
                return (captureFor as any)[key];
            }
            const made = (this as any)[targetMethodName](record.objInitializer.call(this));
            Object.defineProperty(this, key, {configurable: true, enumerable: true, writable: true, value: made});
            return made;
        },
        set(this: StyleSheet, value: unknown): void {
            const written = ((this as any)[WRITTEN_RULES] ??= {}) as Record<string | symbol, unknown[]>;
            (written[key] ??= []).push(value);
        },
    };
}

// The rules as a theme change makes them again: the constructors run once more on a fresh instance, which only records what
// they assign, so every rule's value is worked out with the theme as it is now. Nothing to do where rules kept their initializer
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

    function styleRuleDecorator(target: object, key: string | symbol, descriptor?: StyleDescriptor): PropertyDescriptor {
        // Another decorator's accessor, not the rule as written: said here, where the class is declared, not when first read
        if (descriptor?.get) {
            throw new Error(`${target.constructor.name}.${String(key)} is decorated twice: a style rule takes one decorator`);
        }
        // Compiled the TypeScript way: no initializer to keep, the rule is assigned in the constructor
        if (!descriptor?.initializer) {
            return assignedStyleRule(target, key, options, targetMethodName);
        }
        const {initializer, value} = descriptor;

        descriptor.objInitializer = function (this: StyleSheet) {
            let style = ownStyleRuleObject(this, initializer, value, options);

            if (options.selector) {
                style["selectorName"] = options.selector;
            }

            if (options.inherit) {
                // Get the value we set in the prototype of the parent class
                let parentDesc = Object.getPrototypeOf(target)[options.getKey!(key)];
                if (!parentDesc) {
                    console.error("You're trying to inherit a rule that isn't implemented in the parent: " + String(key));
                }
                let parentStyle = evaluateStyleRuleObject(this, parentDesc.objInitializer, parentDesc.value, options);
                style = deepCopy({}, parentStyle, style);
            }

            style[PREFERRED_CLASS_NAME_KEY] = getPreferredClassName(target, key, descriptor);

            return style;
        };

        // Change the prototype of this object to be able to access the old descriptor/value
        (target as any)[options.getKey!(key)] = {...descriptor};

        descriptor.initializer = function (this: StyleSheet) {
            let style = descriptor.objInitializer!.call(this);
            return (this as any)[targetMethodName](style);
        };

        delete descriptor.value;

        return lazyInit(target, key, descriptor);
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

export {styleRule, styleRuleInherit, keyframesRule, keyframesRuleInherit, styleRuleWithOptions};

