// What the compiler is handed: the file with its @field members renamed in place, and the declarations that
// replace them appended past the end.

const fs = require("fs");
const path = require("path");
const {getAugmentedSource} = require("../transform");

const FIXTURE = path.join(__dirname, "fixture");
// jsxFactory mirrors fixture/tsconfig.json: the classic Stem transform, where a tag is an instance
const OPTIONS = {stemRoot: "@stemjs", jsxFactory: "UI.createElement"};
const FIELD_VALUE = 'import("@stemjs/state/StoreField").FieldValue';
const FIELD_RAW_IDS = 'import("@stemjs/state/StoreField").FieldRawIds';

function augment(stemTs, name) {
    const filePath = path.join(FIXTURE, name);
    const text = fs.readFileSync(filePath, "utf8");
    const result = getAugmentedSource(stemTs, filePath, text, OPTIONS);
    return {text, result, appended: result.text.slice(result.originalLength)};
}

module.exports = (stemTs, check) => {
    const {text, result, appended} = augment(stemTs, "stores.ts");

    // A file with nothing inserted keeps the original invariant: a position means the same thing to the
    // editor and to us. A JSX assertion breaks it on purpose, and `shifts` is what maps across - asserted
    // at the end of this file.
    check("the source half is byte-identical in length", result.originalLength, text.length);
    check("a file with no insertions needs no mapping", result.shifts.length, 0);
    // Putting each name back where its placeholder sits has to reproduce the file exactly - proof that the
    // rewrite touched the member names and nothing else
    let restored = result.text.slice(0, result.originalLength);
    for (const field of result.fields) {
        restored = restored.slice(0, field.sourceStart) + field.name + restored.slice(field.sourceStart + field.name.length);
    }
    check("the source half differs only at the renamed members", restored, text);
    check("every placeholder is the length of the name it replaced",
        result.fields.every(field => field.placeholder.length === field.name.length), true);
    check("placeholders are unique", new Set(result.fields.map(field => field.placeholder)).size, result.fields.length);
    check("each placeholder sits where its name was",
        result.fields.every(field => result.text.substr(field.sourceStart, field.name.length) === field.placeholder), true);
    check("each appendedStart lands on the member name",
        result.fields.every(field => result.text.substr(field.appendedStart, field.name.length) === field.name), true);
    check("the relocated members", result.fields.map(field => field.name).join(","),
        "createdAt,messageThread,createdAt,message");

    check("a foreign key declares its value",
        appended.includes(`messageThread: ${FIELD_VALUE}<typeof MessageThread>;`), true);
    check("the spec map drives the raw ids",
        appended.includes(`${FIELD_RAW_IDS}<{messageThread: typeof MessageThread; createdAt: typeof Date; editedAt: typeof Date}>`), true);
    // It still appears in the spec map, since its raw id is ours to declare - just not as a member
    check("an annotated field is not re-declared",
        appended.includes(`editedAt: ${FIELD_VALUE}`), false);
    check("a hand-declared raw id is omitted",
        appended.includes(`${FIELD_RAW_IDS}<{message: typeof ChatMessage}, "messageId">`), true);
    // An interface may only extend a name (TS2499), and the error would land in the region we suppress
    check("the raw ids are extended through an alias, not an import type",
        /interface ChatMessage extends \$StemRawIds\$ChatMessage \{/.test(appended), true);

    const optional = augment(stemTs, "optional.ts");
    check("an optional field keeps its question mark",
        optional.appended.includes(`completedAt?: ${FIELD_VALUE}<typeof Date | null>;`), true);
    check("an optional spec carries the null on to its raw id",
        optional.appended.includes("thread: typeof Thread | null"), true);
    check("a required field stays required",
        optional.appended.includes(`startedAt: ${FIELD_VALUE}<typeof Date>;`), true);

    const styles = augment(stemTs, "styles.tsx");
    // Where a source position is in the rewritten text: moved on by every insertion before it
    const augmentedAt = (shifts, position) => position + (shifts.filter(shift => shift.offset < position).pop()?.shiftAfter ?? 0);
    // From the last member back, so a longer placeholder put back doesn't move the ones before it
    let restoredStyles = styles.result.text.slice(0, styles.result.originalLength);
    for (const field of [...styles.result.fields].reverse()) {
        const at = augmentedAt(styles.result.shifts, field.sourceStart);
        restoredStyles = restoredStyles.slice(0, at) + field.name + restoredStyles.slice(at + field.placeholder.length);
    }
    check("a .tsx source half differs only at the renamed members", restoredStyles, styles.text);
    const shortRules = styles.result.fields.filter(field => field.name.length < 3);
    check("a name too short for its placeholder is relocated anyway", shortRules.map(field => field.name).join(","), "xs,s");
    // xs still fits a bare `$3`; s doesn't, so its placeholder is longer and recorded as a shift
    check("the placeholders of short names", shortRules.map(field => `${field.placeholder.length > field.name.length}:${/\$\d+$/.test(field.placeholder)}`).join(","), "false:true,true:true");
    check("only the longer one is a shift", styles.result.shifts.length, 1);
    // The suffix comes from the file's path, so every tag a path can give is tried
    const manyRules = `export class S extends StyleSheet {\n${Array.from({length: 30}, (_, index) => `    @styleRule\n    ${"abcdef".slice(0, 2 + index % 5)}${String.fromCharCode(97 + index % 26)} = {};\n`).join("")}}\n`;
    const clashing = Array.from({length: 100}, (_, index) => `/sheet${String(index).padStart(2, "0")}.ts`).filter(name => {
        const placeholders = getAugmentedSource(stemTs, name, manyRules, OPTIONS).fields.map(field => field.placeholder);
        return placeholders.length !== 30 || new Set(placeholders).size !== 30;
    });
    check("short names of a long sheet never share a placeholder", clashing.join(","), "");
    check("@registerStyle declares the style sheet",
        styles.appended.includes('export interface DashboardTitle {get styleSheet(): import("@stemjs/ui/Style").StyleRules<InstanceType<typeof DashboardTitleStyle>>;}'), true);
    check("a class that declares styleSheet is left alone",
        styles.appended.includes("AnnotatedTitle"), false);

    const STYLE_RULE = 'import("@stemjs/ui/Style").StyleRuleField';
    check("@styleRule declares the rule as a rule's field",
        styles.appended.includes(`title: ${STYLE_RULE};`), true);
    check("@styleRuleInherit is a rule too",
        styles.appended.includes(`heading: ${STYLE_RULE};`), true);
    check("an annotated rule is left alone",
        styles.appended.includes("annotated:"), false);
    check("a plain field is not a rule",
        styles.appended.includes("plainField"), false);
    check("every rule name is renamed in the source half",
        ["title", "heading", "xs", "s"].every(name => styles.result.fields.some(field => field.name === name)), true);
    check("a short rule is declared like any other", styles.appended.includes(`xs: ${STYLE_RULE};`) && styles.appended.includes(`    s: ${STYLE_RULE};`), true);

    const styleClass = augment(stemTs, "styleClass.tsx");
    // How a field of a sheet is declared by the type it is written with, which its placeholder keeps
    const typedField = (sheet, name) => {
        const {placeholder} = styleClass.result.fields.find(field => field.name === name && styleClass.result.text.includes(`${sheet}["${field.placeholder}"]`));
        return `${name}: import("@stemjs/ui/Style").StyleClassField<${sheet}["${placeholder}"]>;`;
    };
    check("a @styleClass's undecorated fields are declared anew: one written as an object as a rule, another by its type",
        styleClass.appended.includes(`interface CardStyle {\n    ${typedField("CardStyle", "gap")}\n    ${typedField("CardStyle", "unit")}\n    card: ${STYLE_RULE};\n` +
            `    ${typedField("CardStyle", "row")}\n    ${typedField("CardStyle", "cell")}\n    ${typedField("CardStyle", "widthOf")}\n    ${typedField("CardStyle", "sizes")}\n`), true);
    check("the placeholder of one declared by its type has its whole name, so a base's and a subclass's don't meet",
        /CardStyle\["gap\$\d+"\]/.test(styleClass.appended), true);
    check("a @styleData field is not", /\bfont\b/.test(styleClass.appended), false);
    check("a subclass that says it declares its own", styleClass.appended.includes(
        `interface WideCardStyle {\n    card: ${STYLE_RULE};\n    row: ${STYLE_RULE};\n    ${typedField("WideCardStyle", "cell")}\n    ${typedField("WideCardStyle", "wide")}\n}`), true);
    check("a subclass that doesn't is left alone", styleClass.appended.includes("LooseCardStyle {"), false);
    check("a @styleClass inside a function gets its fields next to it", styleClass.result.text.includes(
        `} interface BadgeStyle {${typedField("BadgeStyle", "size")}badge: ${STYLE_RULE};${typedField("BadgeStyle", "dot")}}`), true);

    const nested = augment(stemTs, "nested.tsx");
    const nestedStyle = 'get styleSheet(): import("@stemjs/ui/Style").StyleRules<InstanceType<typeof PopupStyle>>;';
    const nestedInterface = nested.result.text.slice(0, nested.result.originalLength).match(/\} interface Popup \{[^}]*\}/);
    check("a class inside a function gets its interface written next to it", Boolean(nestedInterface), true);
    check("with its style sheet in it", nestedInterface && nestedInterface[0].includes(nestedStyle), true);
    check("and nothing about it is appended, where it would merge with nothing",
        nested.appended.includes("interface Popup {"), false);

    const nestedRule = nested.result.text.match(/\} interface LevelStyle \{[^}]*\}/);
    check("a sheet built by a function gets its rules in that interface too",
        nestedRule && nestedRule[0].includes(`level: ${STYLE_RULE};`), true);
    const levelField = nested.result.fields.find(field => field.name === "level");
    check("its rule is relocated like any other", Boolean(levelField && levelField.placeholder), true);
    check("and the declaration it was relocated to is where the field says it is",
        nested.result.text.substr(levelField.appendedStart, "level".length), "level");

    const written = augment(stemTs, "options.tsx");
    const WRITTEN = 'import("@stemjs/ui/UIBase").WrittenOptions';
    check("a class that respells options gets the tag shape respelled from it",
        written.appended.includes(`interface Sheet {$stemJsxOptions: ${WRITTEN}<NonNullable<Sheet["options"]>>;}`), true);
    check("a class that inherits options is left to the base's",
        written.appended.includes("interface Holder"), false);
    check("a mixin's class expression gets it inside its body, from the annotation",
        written.result.text.includes(`class Draggable extends Base { declare $stemJsxOptions: ${WRITTEN}<NonNullable<ElementOptions<{handle?: string}>>>;`), true);
    check("ExtendedOptions keeps the base's tag shape under the new options",
        written.appended.includes('interface Wide {$stemJsxOptions: NonNullable<Sheet["$stemJsxOptions"]> & {wide?: boolean};}'), true);

    // The base classes themselves: UIElement's tag shape is the written twin of its OptionsType default, so
    // ExtraOptions stays bare and a generic tag infers; and the property is named once, globally, from here
    const basePath = path.join(__dirname, "..", "..", "ui", "UIBase.ts");
    const base = getAugmentedSource(stemTs, basePath, fs.readFileSync(basePath, "utf8"), OPTIONS);
    const baseAppended = base.text.slice(base.originalLength);
    check("UIElement's tag shape is the written twin of its options default",
        baseAppended.includes('interface UIElement<ExtraOptions = {}, NodeType extends (HTMLElement | SVGElement) = HTMLElement, TagType extends string = HTMLTagType, OptionsType extends UIElementOptions<TagType> = UIOptions<NodeType, ExtraOptions, TagType>> {$stemJsxOptions: import("@stemjs/ui/UIBase").WrittenUIOptions<NodeType, ExtraOptions, TagType>;}'), true);
    check("BaseUIElement's is the written twin of UIElementOptions",
        baseAppended.includes('interface BaseUIElement<NodeType extends ChildNode = SVGElement | HTMLElement | Text> {$stemJsxOptions: import("@stemjs/ui/UIBase").WrittenUIElementOptions<string>;}'), true);
    check("the property a tag is read off is named once, from UIBase",
        baseAppended.includes("declare global {namespace JSX {interface ElementAttributesProperty {$stemJsxOptions: {};}}}"), true);
    check("and not from anywhere else", written.appended.includes("ElementAttributesProperty"), false);

    const enums = augment(stemTs, "enums.ts");
    let restoredEnums = enums.result.text.slice(0, enums.result.originalLength);
    for (const field of enums.result.fields) {
        restoredEnums = restoredEnums.slice(0, field.sourceStart) + field.name +
            restoredEnums.slice(field.sourceStart + field.name.length);
    }
    check("an enum source half differs only at the relocated entries", restoredEnums, enums.text);
    check("statics merge through a namespace, not an interface",
        enums.appended.includes("export declare namespace Planet {"), true);
    check("an entry is declared as the class it becomes",
        enums.appended.includes("const EARTH: Planet;"), true);
    // The annotation is the config makeEnum consumes, not the author's answer, so it is not a reason to skip
    check("an annotated entry is relocated all the same",
        enums.result.fields.some(field => field.name === "ALPHA_CENTAURI_B"), true);
    check("allEntries is restated, since a property has nothing to infer from",
        enums.appended.includes("const allEntries: Planet[];"), true);
    // Both reach their class through the `this` parameter, so declaring them would only lose precision
    check("all() and fromValue() are left to BaseEnum",
        /function (all|fromValue)\(/.test(enums.appended), false);
    check("a lowercase static is not an entry",
        enums.appended.includes("defaultSymbol"), false);
    check("a class without @makeEnum gets no namespace",
        enums.appended.includes("namespace Untouched"), false);

    const registry = augment(stemTs, "registry.ts");
    // A store registers lowercased and getStore() lowercases what it is called with, so both spellings are keys
    check("a @globalStore class is registered under the name its store was declared with",
        registry.appended.includes("declare global {interface StemStoreRegistry {Planet: Planet; planet: Planet;}}"), true);
    // AceThemeObject registers as "AceTheme" in the real codebase, so the key can't be the class name
    check("the key is the store name, not the class name",
        registry.appended.includes("{Moon: MoonObject; moon: MoonObject;}"), true);
    check("a class without @globalStore is not registered",
        registry.appended.includes("Unregistered:"), false);
    // Nothing is redeclared, so unlike an entry or a field no name has to move
    check("registering renames nothing",
        registry.result.fields.length, 0);

    // getStore() is typed off this member, so a store needs it without ever naming this.constructor - that is
    // what makes it the store's own statics rather than StoreObject's
    check("a store declares its own store member",
        registry.appended.includes('export interface Planet {$stemOwnStore?: Omit<typeof Planet, "prototype"> & (new (...args: any[]) => Planet);}'), true);
    check("a base extending StoreObject declares one too, since nothing registers it",
        registry.appended.includes("export interface CelestialBody {$stemOwnStore?:"), true);
    check("a store built on that base declares its own",
        registry.appended.includes("export interface Star {$stemOwnStore?:"), true);
    check("a store that never names this.constructor leaves constructor alone",
        registry.appended.includes('["constructor"]'), false);

    check("a file with neither decorator is not touched at all",
        getAugmentedSource(stemTs, "/x/plain.ts", "export const value = 1;\n", OPTIONS), null);

    // A file being typed rarely parses: TypeScript's parser reads on past what doesn't, so its rules keep their types while
    // the text around them is half-written, a member access left hanging, a call not closed yet, an import half-typed
    const sheetStart = "class DashboardTitleStyle extends StyleSheet {";
    const typing = [
        text => text.replace(sheetStart, sheetStart + "\n    draft() { return this.; }"),
        text => text.replace(sheetStart, sheetStart + "\n    draft() { load(1, 2; }"),
        text => "import {sty\n" + text,
    ];
    const rulesWhole = styles.result.fields.map(field => field.name).join(",");
    check("a file mid-edit keeps every rule's rewrite", typing.map(edit => {
        const augmented = getAugmentedSource(stemTs, path.join(FIXTURE, "styles.tsx"), edit(styles.text), OPTIONS);
        return augmented ? augmented.fields.map(field => field.name).join(",") : "none";
    }).join(" | "), [rulesWhole, rulesWhole, rulesWhole].join(" | "));


    // A JSX assertion is inserted rather than substituted, so the source half grows and every position after
    // it moves. Removing what we inserted has to give the file back exactly, and the two mappings have to be
    // inverses of each other - that is what lets a diagnostic, a hover or a definition land where it was written.
    const jsx = augment(stemTs, "jsx.tsx");

    check("a JSX file records one shift per assertion", jsx.result.shifts.length > 0, true);

    let stripped = jsx.result.text.slice(0, jsx.result.originalLength);
    for (const {offset, shiftAfter} of [...jsx.result.shifts].reverse()) {
        const previous = jsx.result.shifts.filter(entry => entry.offset < offset).pop();
        const start = offset + (previous ? previous.shiftAfter : 0);
        stripped = stripped.slice(0, start) + stripped.slice(start + shiftAfter - (previous ? previous.shiftAfter : 0));
    }
    check("removing the assertions gives the file back", stripped, jsx.text);

    check("the JSX itself is never rewritten", jsx.result.text.includes("<Panel/> as __stemJsxInstance<typeof Panel>"), true);

    // What the content mapper maps back from: every added declaration's name, a member's and a class's merged interface,
    // where its offset says, in every fixture, a JSX file's helper ahead of them included
    const misplaced = [];
    for (const name of fs.readdirSync(FIXTURE).filter(file => /\.tsx?$/.test(file))) {
        const filePath = path.join(FIXTURE, name);
        const augmented = getAugmentedSource(stemTs, filePath, fs.readFileSync(filePath, "utf8"), OPTIONS);
        for (const declared of augmented ? [...augmented.fields, ...augmented.classNames] : []) {
            if (augmented.text.substr(declared.appendedStart, declared.name.length) !== declared.name) {
                misplaced.push(`${name}: ${declared.name}`);
            }
        }
    }
    check("every added declaration's name is where its offset says", misplaced.join(", "), "");

    // On React's own runtime a tag is an element, not an instance, and a component returning one would be
    // retyped into something React rejects as a component
    const reactPath = path.join(FIXTURE, "jsx.tsx");
    const onReact = getAugmentedSource(stemTs, reactPath, fs.readFileSync(reactPath, "utf8"), {stemRoot: "@stemjs"});
    check("a project on React's JSX gets no assertions", onReact, null);
};
