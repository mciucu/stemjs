import {StyleElement, KeyframeElement, DynamicStyleElement} from "./StyleElement";
import {toArray} from "../base/Utils";
import {type Callback, Dispatchable, type ListenerHandle} from "../base/Dispatcher";
import {declareStyleClassRules, PREFERRED_CLASS_NAME_KEY, refreshWrittenRules} from "../decorators/Style";
import {type ElementClassLike, Theme, type ThemeProps} from "./style/Theme";
import {type PartialOptions, type UIResolvedChild} from "./UIBase";

export interface StyleSheetOptions {
    parent: HTMLElement;
    theme: Theme;
    name?: string;
    delayedMount?: boolean;
    // The element made for the sheet ahead of its construction, where getInstance was asked (createLazily)
    styleElement?: StyleElement;
    // The sheet an instance only records the rules of, as a theme change works them out again (refreshWrittenRules)
    captureFor?: StyleSheet;
    // An instance made only for the fields its constructors assign to be read off it: it makes no rule (declareStyleClassRules)
    fieldsOnly?: boolean;
}

// The object a @styleRule is declared with
export interface StyleRuleObject {
    [PREFERRED_CLASS_NAME_KEY]?: string;
    [key: string]: any;
}

interface KeyframeObject {
    [key: string]: StyleRuleObject;
}

// What a @styleRule field actually holds at runtime. The decorator replaces the object literal you write with the
// DynamicStyleElement returned by css(), but a property decorator can't change the declared type of the property
// (microsoft/TypeScript#4881), so TypeScript still sees the literal. StyleRules<T> below applies the correction.
//
// It's typed as the class name it stands for rather than as DynamicStyleElement, because that's how rules are used
// everywhere: assigned to className, concatenated with each other, passed to addClass. The element stringifies to
// its class name through toString/valueOf, so all of that is valid at runtime. Reach for css() directly on the rare
// occasion you want the element itself.
export type StyleRuleValue = string;

// What ts-plugin declares on a @styleClass sheet, under a symbol of that class alone: the names of the fields the class
// writes with no decorator. Which of them are rules is read off their types, as the decorator reads it off their values
declare const UNDECORATED_FIELDS: unique symbol;
export interface StyleClassUndecoratedFields<Names extends string> {
    readonly [UNDECORATED_FIELDS]: Names;
}

// Those names for a sheet type: every @styleClass's among its class and the classes above it. An `any` member (container)
// would otherwise answer for every name
type UndecoratedFieldNames<Sheet> = {
    [Key in keyof Sheet]-?: Key extends symbol ? 0 extends 1 & Sheet[Key] ? never :
        Sheet[Key] extends StyleClassUndecoratedFields<infer Names> | undefined ? Names : never : never;
}[keyof Sheet];

// The type a style sheet has when you read rules off it: every rule is the class name it generates, not the object
// literal it was declared with. Members inherited from StyleSheet, and plain (non-object) fields such as a
// transitionTime, are left alone - only the ones a @styleRule could have replaced are rewritten.
export type StyleRules<T> = {
    // ts-plugin renames each @styleRule field and re-declares the real name, so skip the stand-ins it leaves
    [Key in keyof T as Key extends `${string}$${number}` | "container" ? never : Key]:
        Key extends keyof StyleSheet ? T[Key] :
        T[Key] extends (...args: any[]) => any ? T[Key] : // a method, which @styleRule is never on
        // The plugin declares every rule as StyleRuleObject, and its symbol key is what tells a rule apart
        // from a plain object field such as an inline style two rules share
        typeof PREFERRED_CLASS_NAME_KEY extends keyof T[Key] ? StyleRuleValue :
        // A @styleClass's field is a rule where it holds an object, whatever the object's type: an array isn't one
        Key extends UndecoratedFieldNames<T> ? (T[Key] extends readonly unknown[] ? T[Key] : T[Key] extends object ? StyleRuleValue : T[Key]) :
        T[Key];
} & {
    // `container` is on StyleSheet for the elements that read it, and is also the commonest rule name;
    // optional so that an element registering a sheet unrelated to its base's still overrides styleSheet
    container?: StyleRuleValue;
    // The sheet the rules were made from, which tells a subclass's sheet apart as an override or a replacement
    readonly [SHEET_OF]?: T;
};

declare const SHEET_OF: unique symbol;

// The styleSheet of a class that registers Sheet over a base whose own is BaseRules. A sheet that extends the base's
// overrides it, and is checked as an override, so a rule redeclared with the wrong shape reports; one that doesn't replaces
// it, which is what registerStyle is for, and the base's member is kept beside its own so the base accepts it
export type RegisteredStyleRules<Sheet, BaseRules> = StyleRules<Sheet> &
    (BaseRules extends {readonly [SHEET_OF]?: infer BaseSheet} ? [Sheet] extends [BaseSheet] ? unknown : BaseRules : unknown);

// Class meant to group multiple classes inside a single <style> element, for convenience
// TODO: pattern should be more robust, to be able to only update classes
class StyleSheet extends Dispatchable {
    static elementNameCounter?: number;
    static theme?: Theme;

    options: StyleSheetOptions;
    elements: Set<DynamicStyleElement | KeyframeElement>;
    declare styleElement?: StyleElement;
    // Set in the constructor, so every rule may read it
    declare themeProps: ThemeProps;
    declare _firstUpdate?: boolean;
    // The commonest rule name, left open because @styleRule cannot retype the object literal a subclass
    // writes, so every subclass's container is declared as that literal rather than as what it becomes
    declare container?: any;

    constructor(options: Partial<StyleSheetOptions> = {}) {
        super();
        // Before a subclass's constructor assigns its fields, which then reach the rules declared for them
        declareStyleClassRules(new.target, options);
        this.options = {
            ...this.getDefaultOptions(options),
            ...options,
        };
        this.elements = new Set();
        if (this.options.styleElement) {
            this.styleElement = this.options.styleElement;
        }
        const {delayedMount} = this.options;
        if (!delayedMount) {
            this.ensureMounted();
        }

        this.themeProps = this.options.theme.props;
    }

    getDefaultOptions(options: Partial<StyleSheetOptions>): StyleSheetOptions {
        const theme = options.theme || Theme.Global;
        return {
            parent: document.head,
            theme,
            name: options.name || this.constructor.getElementName(theme), // call only if needed
        }
    }

    ensureMounted(): void {
        if (this.styleElement) {
            return;
        }
        const styleElementOptions: PartialOptions<StyleElement> = {
            children: [],
            name: this.options.name,
        };
        this.styleElement = StyleElement.create(this.options.parent, styleElementOptions);
    }


    // A sheet and its class are interchangeable to every caller, so the receiver is either; the body still
    // only ever runs with the class, which is what the implementation signature below keeps saying
    static getInstance<T extends typeof StyleSheet>(this: T | StyleSheet, theme?: Theme): StyleRules<InstanceType<T>>;
    static getInstance<T extends typeof StyleSheet>(this: T, theme = (this.theme || Theme.Global)): StyleRules<InstanceType<T>> {
        return theme.getStyleSheetInstance(this) as StyleRules<InstanceType<T>>;
    }

    // The theme's instance of the sheet, made when it is first used: the rules its constructors assign are worked out then,
    // with the theme as it is by that time. Its element is made now, so the document holds the sheets in the order they were
    // asked for, as when each was made at once
    static createLazily(this: typeof StyleSheet, theme: Theme): StyleSheet {
        const name = this.getElementName(theme);
        const styleElement = StyleElement.create(document.head, {children: [], name});
        let made: StyleSheet | null = null;
        const make = (): StyleSheet => made ??= new this({theme, name, styleElement});
        // Answered without making the sheet, which is what asking it is for
        const isBuilt = (): boolean => made !== null;
        return new Proxy(Object.create(this.prototype), {
            get: (_target, key) => (key === "isBuilt") ? isBuilt : Reflect.get(make(), key),
            set: (_target, key, value) => Reflect.set(make(), key, value),
            has: (_target, key) => Reflect.has(make(), key),
            ownKeys: () => Reflect.ownKeys(make()),
            getOwnPropertyDescriptor: (_target, key) => {
                const descriptor = Reflect.getOwnPropertyDescriptor(make(), key);
                return descriptor && {...descriptor, configurable: true};
            },
            defineProperty: (_target, key, descriptor) => Reflect.defineProperty(make(), key, descriptor),
            deleteProperty: (_target, key) => Reflect.deleteProperty(make(), key),
        });
    }

    // Whether the sheet exists yet: only an instance made lazily (createLazily) answers false, until it is first used
    isBuilt(): boolean {
        return true;
    }

    // Just to have the same pattern as objects or not
    getInstance(_theme?: Theme): StyleSheet {
        return this;
    }

    // Generate an instance, and also make sure to instantiate all style elements
    static initialize(): void {
        this.getInstance().initializeRules();
    }

    // Every rule of this sheet made now, rather than each the first time it is read. A base sheet's rules are made before a
    // subclass's, so a subclass's rule that overrides one of the base's comes later in the document and wins, as it does when
    // an element reads the base's rule first
    initializeRules(): void {
        const prototypes: object[] = [];
        for (let prototype = Object.getPrototypeOf(this); prototype && prototype !== StyleSheet.prototype; prototype = Object.getPrototypeOf(prototype)) {
            prototypes.unshift(prototype);
        }
        for (const prototype of prototypes) {
            for (const key of Object.keys(prototype)) {
                // Just hit the getter to instantiate the style
                if (!(this as unknown as Record<string, unknown>)[key]) {
                    console.log("This is here to prevent a bundling optimization bug");
                }
            }
        }
    }

    static getElementName(theme: Theme): string {
        this.elementNameCounter = (this.elementNameCounter || 0) + 1;
        let name = this.name;
        if (theme !== Theme.Global) {
            name += "-" + theme.name;
        }
        name = name.replaceAll("$", ""); // Fix minify mangling
        if (this.elementNameCounter > 1) {
            name += "-" + this.elementNameCounter;
        }
        return name;
    }

    ensureFirstUpdate(): void {
        if (this._firstUpdate) {
            return;
        }

        this._firstUpdate = true;
        this.ensureMounted();
        // Call all listeners before update for the very first time, to update any possible variables
        this.dispatch("beforeUpdate", this);
    }

    css(style: StyleRuleObject, ...args: StyleRuleObject[]): DynamicStyleElement {
        this.ensureFirstUpdate();
        if (arguments.length > 1) {
            style = Object.assign({}, style, ...args);
        }
        let elementOptions: PartialOptions<DynamicStyleElement> = {style: style};

        if (style[PREFERRED_CLASS_NAME_KEY]) {
            elementOptions.name = style[PREFERRED_CLASS_NAME_KEY];
        }

        let element = new DynamicStyleElement(elementOptions);
        this.elements.add(element);
        element.putIn(this.styleElement!);
        return element;
    }

    keyframes(keyframes: KeyframeObject, ...args: KeyframeObject[]): KeyframeElement {
        this.ensureFirstUpdate();
        // This is not really necessarily as I don't believe it will ever be used
        if (arguments.length > 1) {
            keyframes = Object.assign({}, keyframes, ...args);
        }
        let element = new KeyframeElement({keyframe: keyframes});
        this.elements.add(element);
        this.styleElement!.appendChild(element);
        return element;
    }

    addBeforeUpdateListener(callback: Callback): ListenerHandle {
        return this.addListener("beforeUpdate", callback);
    }

    update(): void {
        // No rule made yet, but the constructor already worked out what it assigns them, with the theme as it was then (a sheet
        // made before the app set its props): recorded again, so the rules made later from it follow the theme
        if (!this._firstUpdate) {
            refreshWrittenRules(this);
            return;
        }
        this.dispatch("beforeUpdate", this);
        refreshWrittenRules(this);

        for (const key of Object.keys(this)) {
            const rule = (this as any)[key];
            // The rule's record (decorators/Style.ts), on the prototype of the class that declares it
            if (rule instanceof DynamicStyleElement) {
                const record = (this as any)["__style__" + key];
                if (record) {
                    rule.options.style = record.styleFor(this);
                }
            } else if (rule instanceof KeyframeElement) {
                const record = (this as any)["__keyframes__" + key];
                if (record) {
                    rule.options.keyframe = record.styleFor(this);
                }
            }
        }

        // A keyframe renders to its rule text where a style element renders to its instances, so what
        // comes back is wrapped rather than spread - a string spreads into one child per character
        let children: UIResolvedChild[] = [];
        for (let value of this.elements) {
            if (value instanceof StyleElement) {
                children.push(...toArray<UIResolvedChild>(value.render()));
            }
        }
        this.styleElement!.options.children = children;
        this.styleElement!.redraw();
    }
}

function wrapCSS(context: string, style: StyleRuleObject): StyleRuleObject {
    return {
        [context]: style
    };
}

function hover(style: StyleRuleObject): StyleRuleObject {
    return wrapCSS(":hover", style);
}

function active(style: StyleRuleObject): StyleRuleObject {
    return wrapCSS(":active", style);
}

function focus(style: StyleRuleObject): StyleRuleObject {
    return wrapCSS(":focus", style);
}

// Returning the widened class here is what a decorator can't do (microsoft/TypeScript#4881); the styleSheet
// member is declared by ts-plugin/transform.js instead, so this only ever registers.
export function registerStyle<T extends typeof StyleSheet>(styleClass: T, theme: Theme = Theme.Global) {
    return function <ElementClass extends ElementClassLike>(target: ElementClass): ElementClass {
        theme.register(target, styleClass);
        return target;
    };
}

export {StyleSheet, wrapCSS, hover, focus, active};

export * from "../decorators/Style";
