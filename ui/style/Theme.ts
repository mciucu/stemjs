import {Dispatchable} from "../../base/Dispatcher";
import {resolveFuncValue} from "../../base/Utils";
import {RateLimiter} from "../../base/RateLimiter";
import {ThemeType, type ThemeValue} from "./ThemeTypes";
import type {StyleSheet} from "../Style"; // Type-only on purpose: a runtime edge here would close a cycle
import type {UIElement} from "../UIBase"; // Type-only on purpose: a runtime edge here would close a cycle

declare global {
    // Every module that sets theme properties registers them here, so a reader sees the union of all of them.
    // A contributor extends it from its own literal rather than restating the names
    interface StemThemeProps {
        // Parked by the constructor, so a prop function can reach the theme it is being resolved against
        theme: Theme;
    }

    // A repo whose every theme prop is in StemThemeProps declares `complete: true` here, which closes ThemeProps to any other name
    interface StemThemeRegistry {}
}

// What reading one written prop answers with, following the two unwrappings setProperties and the props
// proxy perform: a ThemeType hands over the value it wraps, and a function is called with the other props.
// A wrapper answers with what its maker declared rather than with the value it holds, so SizeType(14) still
// reads back as string | number and a theme is free to override it with a CSS string.
// Recursive because the two compose - a ThemeType built by hand wraps a ThemeValue, which may be the function
type ResolvedThemeValue<Written> =
    Written extends ThemeType<any, infer Declared> ? ResolvedThemeValue<Declared> :
    Written extends (props: any) => infer Resolved ? Resolved :
    Written;

// What a contributor's literal reads back as, which is what it registers
export type ResolvedThemeProps<Written> = {
    [Key in keyof Written]: ResolvedThemeValue<Written[Key]>;
};

// What one prop may be written as: the value, a function of the other props, or either wrapped in a ThemeType.
// Unlike ThemeValue, the function's parameter is typed here: this is what a caller writes against a theme that
// already exists, so naming ThemeProps costs nothing. Only a literal the registry reads its props back from
// has to avoid mentioning it
export type WrittenThemeValue<Resolved> = Resolved | ((props: ThemeProps) => Resolved) | ThemeType<ThemeValue<Resolved>>;

// Props outside the registry read as `any`, until a repo declares its registry complete: then they are type errors
type Unregistered = StemThemeRegistry extends {complete: true} ? unknown : Record<string, any>;

// What a theme holds, read through Theme.props or an element's themeProps
export type ThemeProps = StemThemeProps & Unregistered;

// What setProperties takes: any subset, each value written directly or as a function of the others
export type WrittenThemeProps = {[Key in keyof StemThemeProps]?: WrittenThemeValue<StemThemeProps[Key]>} & Unregistered;


// What @registerStyle decorates: any class that makes elements, abstract ones included. `typeof UIElement`
// carries UIElement's own generic construct signature, which no concrete subclass satisfies - Backlog item 12
export type ElementClassLike = abstract new (...args: any[]) => UIElement<any, any, any, any>;

// A symbol index signature would say where the sheet is kept, but no class satisfies one as an argument
type StyledElementClass = ElementClassLike & {theme?: Theme};
// The same class as register keeps its sheet on it, under each theme's own symbol: a property of the class, so a subclass
// finds its parent's through the constructors' prototype chain
type SheetHolder = StyledElementClass & {[sheet: symbol]: typeof StyleSheet | undefined};

// The props as setProperties writes them and getProperty reads them, by a name the caller gives
type PropertiesByName = Record<string, unknown>;

export class Theme extends Dispatchable {
    static Global = new this(null, "Global");

    classSet = new Set<StyledElementClass>();
    missingProps = new Set<string>();
    styleSheetInstances = new Map<typeof StyleSheet, StyleSheet>(); // map from StyleSheet class to instance
    // The style sheets made again at most every 50 ms, however many changes ask for it
    readonly updateThrottled = new RateLimiter(() => this.updateStyleSheets(), {throttle: 50});
    // Whether a window sized makes them again, for rules that read its size. An app whose sheets don't turns it off: every rule of
    // every sheet would be worked out for nothing at each step of the window's edge dragged
    followsWindowSize = true;
    name: string;
    baseTheme: Theme | null;
    properties: WrittenThemeProps;
    propTypes: Record<string, ThemeType>;
    props: ThemeProps;
    styleSheetSymbol: symbol;

    constructor(baseTheme: Theme | null, name: string, props?: WrittenThemeProps) {
        super();
        this.name = name;
        this.baseTheme = baseTheme;
        this.properties = {theme: this};
        this.propTypes = {};
        this.setProperties(props || {}, false);

        // The proxy resolves each value as it is read, so what it presents is the resolved form of its target
        this.props = new Proxy(this.properties, {
            get: (_properties, key: string, _receiver) => {
                const rawValue = this.getProperty(key);
                const value = resolveFuncValue(rawValue, {args: [this.props]});

                if (globalThis.STEM_DEBUG && value === undefined && !this.missingProps.has(key)) {
                    this.missingProps.add(key);
                    console.warn("Failed to find theme prop", key);
                }

                return value;
            },
            set: (_properties, key: string, value) => {
                this.setProperties({[key]: value});
                // TODO this should also update all themes that inherit from us
                return true;
            }
        }) as ThemeProps;

        this.styleSheetSymbol = Symbol(this.name + "StyleSheet");
    }

    // Create a new Theme, based on the current one
    fork(name: string, extraProps?: WrittenThemeProps): Theme {
        return new Theme(this, name, extraProps);
    }

    // A constructor type rather than `typeof UIElement`, which no concrete subclass satisfies - Backlog item 12
    register(cls: StyledElementClass, styleSheet: typeof StyleSheet): void {
        cls.theme = this;
        (cls as SheetHolder)[this.styleSheetSymbol] = styleSheet;
        this.classSet.add(cls);
    }

    // Answers with what register stored, which is the class rather than an instance
    getStyleSheet(cls: StyledElementClass): typeof StyleSheet {
        return (cls as SheetHolder)[this.styleSheetSymbol] || this.baseTheme?.getStyleSheet(cls)!;
    }

    getProperty(key: string): unknown {
        if (this.properties.hasOwnProperty(key)) {
            // Return nulls as well
            return (this.properties as PropertiesByName)[key];
        }
        return this.baseTheme?.getProperty(key);
    }

    setProperties(properties: WrittenThemeProps, update: boolean = true): void {
        const written = this.properties as PropertiesByName;
        for (const [key, value] of Object.entries(properties)) {
            if (value instanceof ThemeType) {
                written[key] = value.value;
                this.propTypes[key] = value;
            } else {
                written[key] = value;
            }
        }
        if (update) {
            this.updateThrottled.schedule();
        }
    }

    getAllStyleSheets(): StyleSheet[] {
        // Deduplicated after resolving, since a cached instance and the class it was built from are two objects
        const styleSheets = [...this.styleSheetInstances.values()];
        for (const cls of this.classSet.values()) {
            styleSheets.push(this.getStyleSheet(cls).getInstance(this));
        }
        // Deduplicated style instances
        return [...new Set(styleSheets)];
    }

    // Every rule of every style sheet of the theme made now, whatever has been drawn so far: the rules the document holds are
    // then the same however it got there
    initializeAllStyleSheets(): void {
        for (const styleSheet of this.getAllStyleSheets()) {
            styleSheet.initializeRules();
        }
    }

    getStyleSheetInstance<T extends typeof StyleSheet>(Cls: T): InstanceType<T> {
        let instance = this.styleSheetInstances.get(Cls);
        if (!instance) {
            // Followed from its first sheet on: a theme made only for its props to be read (with or without a window) follows nothing,
            // so nothing keeps it
            if (!this.styleSheetInstances.size && typeof window !== "undefined") {
                window.addEventListener("resize", () => this.followsWindowSize && this.updateThrottled.schedule());
            }
            instance = Cls.createLazily(this) as InstanceType<T>;
            this.styleSheetInstances.set(Cls, instance);
        }
        return instance as InstanceType<T>;
    }

    updateStyleSheets(): void {
        this.dispatch("beforeUpdateStyleSheets");
        for (const styleSheet of this.getAllStyleSheets()) {
            // One not built yet has nothing to update, and is built later with the theme as it is then
            if (styleSheet.isBuilt()) {
                styleSheet.update();
            }
        }
        this.dispatch("afterUpdateStyleSheets");
    }

    static register(cls: StyledElementClass, styleSheet: typeof StyleSheet): void {
        return this.Global.register(cls, styleSheet);
    }

    static setProperties(properties: WrittenThemeProps): void {
        this.Global.setProperties(properties);
    }

    static get props() {
        return this.Global.props;
    }
}
