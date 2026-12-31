// Computes the type declarations that Stem's decorators imply but that TypeScript can't infer.
//
// A decorator cannot change the type of what it decorates - not a class (microsoft/TypeScript#4881),
// and not a property either. The way around it is to declare the member somewhere else and append that
// declaration to the text the compiler is handed. Appending (rather than inserting) is what keeps every
// offset in the original file valid, which is what lets the editor keep working against the text you have.
//
// @registerStyle(SomeStyle) gives the class a styleSheet:
//
//     @registerStyle(DashboardTitleStyle)
//     export class DashboardTitle extends UI.Element {}
//     // appended: export interface DashboardTitle {get styleSheet(): StyleRules<...>;}
//
// @styleRule gives the property the object it is written with, rather than that object's exact literal type.
// The decorator swaps the literal for the class name it generates, so the literal type is never what anyone
// reads - and it makes a subclass's own literal a mismatched override.
//
//     @styleRule tab = {marginBottom: "-1px"};   on disk
//     @styleRule t$1 = {marginBottom: "-1px"};   what the compiler parses
//     // appended: interface TabAreaStyle {tab: StyleRuleObject;}
//
// @styleClass makes a rule of every field of the sheet that holds a plain object. One written as an object literal is
// declared as a @styleRule's is; of the others only the type tells, so their names are declared for StyleRules to decide:
//
//     @styleClass class TabAreaStyle extends StyleSheet {
//         gap = 8;
//         tab = {marginBottom: "-1px"};
//         row = flexRow(this.gap);
//     }
//     // appended: interface TabAreaStyle {tab: StyleRuleObject;}
//     //           declare const $stemStyleClass$TabAreaStyle: unique symbol;
//     //           interface TabAreaStyle {[$stemStyleClass$TabAreaStyle]?: StyleClassUndecoratedFields<"gap" | "row">;}
//
// @field(SomeStore) gives the property the type its spec loads, plus the raw id that comes with a foreign
// key. A class and a merged interface can't both declare the same member (TS2300), so an un-annotated
// field first has to stop being a member: its *name* is replaced by a placeholder, of equal length where it fits.
//
//     @field(MessageThread) messageThread;      on disk
//     @field(MessageThread) messageThre$1;      what the compiler parses
//     // appended: export interface ChatMessage extends FieldRawIds<{messageThread: typeof MessageThread}> {
//     //              messageThread: FieldValue<typeof MessageThread>;
//     //          }
//
// @makeEnum turns every SCREAMING_CASE static into an instance of the class. Statics merge through a
// namespace rather than an interface, and the entry is written as the config it is built from, so its name
// is relocated the same way a field's is:
//
//     @makeEnum class Timezone extends BaseEnum {
//         static UTC: TimezoneConfig = {value: "UTC", name: "..."};   on disk
//         static UT$1: TimezoneConfig = {value: "UTC", name: "..."};  what the compiler parses
//     }
//     // appended: export declare namespace Timezone {
//     //              const UTC: Timezone;
//     //              const allEntries: Timezone[];
//     //          }
//
// Only those two: BaseEnum's all() and fromValue() already reach their class through a `this` parameter,
// while an entry has no inference site at all and allEntries, being a property, has nothing to infer from.
//
// this.constructor is typed as Function by lib.es5.d.ts, which loses every static the class has. The
// declaration drops the class's own construct signature - keeping it would make a derived class's
// constructor an incompatible override of its base's - and adds one back that returns the instance:
//
//     class StemDate extends Date {
//         static toDate(date: DateInput): StemDate {...}
//         set(date: DateInput) {date = this.constructor.toDate(date); ...}
//         clone() {return new this.constructor(this.getTime());}
//     }
//     // appended: interface StemDate {
//     //              ["constructor"]: Omit<typeof StemDate, "prototype"> &
//     //                               (new (...args: any[]) => StemDate);
//     //          }
//
// Both halves are load-bearing there: Omit carries `toDate`, and the signature it adds back is what
// `new this.constructor(...)` needs - and it returns the instance, so a subclass's stays covariant.
//
// A store gets the same declaration whether or not it names this.constructor itself: a store object's
// class *is* its store, and getStore() hands it back as this["constructor"], so the declaration is what
// makes getStore() reach the statics that store declares.
//
// Only a class declared at the top level gets one, since a merged interface needs a name to attach to;
// a class declared inside a function - what the mixins return - still needs a cast.
//
// Equal length is the point of the placeholder: the file keeps its exact shape, so a position means the same
// thing to the editor and to the compiler. A name too short for one is the exception, mapped like a JSX
// assertion. The decorator itself is untouched, so its argument
// keeps its type checking, its completion and its go-to-definition, and its import still counts as used.
// FieldValue and FieldRawIds hold the semantics (Date loads a StemDate, only foreign keys get a raw id);
// this file only decides which member goes where.

const STYLE_MEMBER = "styleSheet";
const CONSTRUCTOR_MEMBER = "constructor";
// What OwnStore reads a store's own class off, kept off `constructor` since every object inherits one
const OWN_STORE_MEMBER = "$stemOwnStore";
const STYLE_DECORATOR = "registerStyle";
// The other way a sheet is attached, leaving nothing on the class for a decorator scan to find
const THEME_REGISTER = "Theme.register";
const FIELD_DECORATOR = "field";
const ENUM_DECORATOR = "makeEnum";
const STORE_DECORATOR = "globalStore";
// The root of the store hierarchy, in stem's Store.ts. A class extending it directly is a store base, which
// the decorator doesn't mark since only the classes registered in a state carry it.
const STORE_OBJECT_CLASS = "StoreObject";
const EXTENDS_STORE_OBJECT = new RegExp("extends\\s+" + STORE_OBJECT_CLASS + "\\b");
// Declared in stem's State.ts, in the global scope so a store file can add to it without knowing a path
const STORE_REGISTRY = "StemStoreRegistry";
// The one static BaseEnum can't narrow on its own: a property has no inference site, while all() and
// fromValue() reach their class through the `this` parameter and are better left alone
const ENUM_ENTRIES_MEMBER = "allEntries";
// @keyframesRule is here too: it swaps the literal for the animation name, exactly as @styleRule does.
// Matched by name rather than a fixed list, so a project's own wrapper - one that sanitizes before
// delegating to styleRule, say - is recognised as long as it is named after what it builds.
const STYLE_RULE_NAME = /styleRule|keyframesRule/i;
const isStyleRuleDecorator = (name) => STYLE_RULE_NAME.test(name);
// On a sheet: every field holding a plain object is a rule
const STYLE_CLASS_DECORATOR = "styleClass";
// The name of the symbol such a sheet's undecorated fields are listed under, before the class's name
const STYLE_CLASS_SYMBOL_PREFIX = "$stemStyleClass$";
// Reading a static off this.constructor is what needs the class behind Function
const THIS_CONSTRUCTOR_STATIC = "this." + CONSTRUCTOR_MEMBER + ".";
// Where stem itself lives, as this project's files import it. Set `stemRoot` in the tsconfig plugin entry
// for a project that places it elsewhere - the two modules below move together, so it is the only knob.
const DEFAULT_STEM_ROOT = "stem-core";
const STYLE_MODULE = "/ui/Style";
const STATE_MODULE = "/state/StoreField";
const UI_MODULE = "/ui/UIBase";
const getStemRoot = (options) => options.stemRoot || DEFAULT_STEM_ROOT;
// What a tag may be written with, which JSX.ElementAttributesProperty names. Both are declared here and
// nowhere in the source: for every class that declares `options`, from that annotation.
const JSX_OPTIONS_MEMBER = "$stemJsxOptions";
const OPTIONS_MEMBER = "options";

// The decorators a node is written with, which TypeScript keeps among its modifiers
function getDecorators(ts, node) {
    return (node.modifiers || []).filter(ts.isDecorator);
}

// A string as written, in quotes or in backticks with nothing substituted
function isStringLiteralLike(ts, node) {
    return ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node);
}

// Only an entity name can appear after `typeof`, so anything fancier than Foo or Foo.Bar is left alone
function isEntityName(ts, node) {
    if (ts.isIdentifier(node)) {
        return true;
    }
    return ts.isPropertyAccessExpression(node) && isEntityName(ts, node.expression) && ts.isIdentifier(node.name);
}

function getDecoratorCall(ts, node, decoratorName) {
    for (const decorator of getDecorators(ts, node)) {
        const {expression} = decorator;
        if (!ts.isCallExpression(expression) || !ts.isIdentifier(expression.expression)) {
            continue;
        }
        if (expression.expression.text === decoratorName) {
            return expression;
        }
    }
    return null;
}

// A decorator is used bare (@styleRule, @makeEnum) or called (@styleRuleCustom({...}))
// decoratorNames is either the names to accept or a predicate over the name
function hasDecorator(ts, node, decoratorNames) {
    const matchesName = typeof decoratorNames === "function"
        ? decoratorNames
        : (name) => decoratorNames.includes(name);
    for (const decorator of getDecorators(ts, node)) {
        let {expression} = decorator;
        if (ts.isCallExpression(expression)) {
            expression = expression.expression;
        }
        if (ts.isIdentifier(expression) && matchesName(expression.text)) {
            return true;
        }
    }
    return false;
}

function isInstanceField(ts, member) {
    return ts.isPropertyDeclaration(member) && ts.isIdentifier(member.name) &&
        !(ts.getCombinedModifierFlags(member) & (ts.ModifierFlags.Static | ts.ModifierFlags.Ambient));
}

// The fields declared as the object a rule is written with: those a rule's decorator is on and, in a @styleClass, those
// written as an object literal with no decorator
function collectStyleRules(ts, classNode, sourceFile) {
    const isStyleClass = hasDecorator(ts, classNode, [STYLE_CLASS_DECORATOR]);
    const rules = [];
    for (const member of classNode.members) {
        if (!isInstanceField(ts, member) || member.type) {
            continue;
        }
        const undecoratedObjectLiteral = isStyleClass && getDecorators(ts, member).length === 0 &&
            member.initializer && ts.isObjectLiteralExpression(member.initializer);
        if (hasDecorator(ts, member, isStyleRuleDecorator) || undecoratedObjectLiteral) {
            rules.push({name: member.name.text, nameStart: member.name.getStart(sourceFile)});
        }
    }
    return rules;
}

// What is declared of a @styleClass's undecorated fields that `styleRules` (those already declared as rules) leaves out: their
// names, for StyleRules to read as rules those whose type is an object. They go under a symbol of the class's own, so a
// subclass's names add to its base's. Answers the symbol's declaration and the interface member that lists the names under
// it, or null where there is nothing to list
function undecoratedFieldsDeclaration(ts, classNode, styleRules, styleModule) {
    if (!hasDecorator(ts, classNode, [STYLE_CLASS_DECORATOR])) {
        return null;
    }
    const declaredAsRules = new Set(styleRules.map(rule => rule.name));
    const fieldNames = classNode.members
        .filter(member => isInstanceField(ts, member) && member.initializer && getDecorators(ts, member).length === 0)
        .map(member => member.name.text)
        .filter(name => !declaredAsRules.has(name));
    if (fieldNames.length === 0) {
        return null;
    }
    const symbolName = STYLE_CLASS_SYMBOL_PREFIX + classNode.name.text;
    const namesType = fieldNames.map(name => JSON.stringify(name)).join(" | ");
    return {
        // A function's body takes no `declare`: there the symbol is a constant of the checked text, which nothing ever runs
        symbolDeclaration: classNode.parent.kind === ts.SyntaxKind.SourceFile
            ? `declare const ${symbolName}: unique symbol;`
            : `const ${symbolName}: unique symbol = Symbol();`,
        interfaceMember: `[${symbolName}]?: import("${styleModule}").StyleClassUndecoratedFields<${namesType}>;`,
    };
}

// Every `Theme.register(SomeClass, SomeStyle)` in the file, by the class it names; read once a file
const themeRegistrations = new WeakMap();

function getThemeRegistrations(ts, sourceFile) {
    if (!themeRegistrations.has(sourceFile)) {
        const registrations = new Map();
        (function walk(node) {
            if (ts.isCallExpression(node) && node.arguments.length >= 2 &&
                    node.expression.getText(sourceFile) === THEME_REGISTER &&
                    isEntityName(ts, node.arguments[0]) && isEntityName(ts, node.arguments[1])) {
                registrations.set(node.arguments[0].getText(sourceFile), node.arguments[1].getText(sourceFile));
            }
            node.forEachChild(walk);
        })(sourceFile);
        themeRegistrations.set(sourceFile, registrations);
    }
    return themeRegistrations.get(sourceFile);
}

function getRegisteredStyle(ts, classNode, sourceFile) {
    const call = getDecoratorCall(ts, classNode, STYLE_DECORATOR);
    const styleArg = call && call.arguments[0];
    if (styleArg && isEntityName(ts, styleArg)) {
        return styleArg.getText(sourceFile);
    }
    return classNode.name ? getThemeRegistrations(ts, sourceFile).get(classNode.name.text) || null : null;
}

// The type of a field spec: a class reference is used as `typeof User`, a store name stays the string it is
function getSpecType(ts, specArg, sourceFile) {
    if (!specArg) {
        return null;
    }
    if (isEntityName(ts, specArg)) {
        return "typeof " + specArg.getText(sourceFile);
    }
    if (isStringLiteralLike(ts, specArg)) {
        return JSON.stringify(specArg.text);
    }
    return null;
}

// A member by its name however it is written: `constructor`, `"constructor"` or `["constructor"]`
function declaresMember(members, memberName) {
    return members.some(member => {
        const name = member.name;
        if (!name) {
            return false;
        }
        const written = name.expression || name;
        return written.text === memberName;
    });
}

// makeEnum walks the class's own statics and replaces every SCREAMING_CASE one with an instance built from
// it, so what an entry is written as is never what anyone reads back. Same rule the runtime applies, and
// only property declarations - a static method isn't enumerable, so makeEnum never reaches one.
function collectEnumEntries(ts, classNode, sourceFile) {
    const entries = [];
    for (const member of classNode.members) {
        if (!ts.isPropertyDeclaration(member) || !ts.isIdentifier(member.name)) {
            continue;
        }
        const modifiers = ts.getCombinedModifierFlags(member);
        if (!(modifiers & ts.ModifierFlags.Static) || (modifiers & ts.ModifierFlags.Ambient)) {
            continue;
        }
        const name = member.name.text;
        if (name === name.toUpperCase()) {
            entries.push({name, nameStart: member.name.getStart(sourceFile)});
        }
    }
    return entries;
}

function getBaseExpression(classNode) {
    const heritage = (classNode.heritageClauses || [])[0];
    return (heritage && heritage.types[0] && heritage.types[0].expression) || null;
}

// A store declares the name it is registered under as the first argument of whatever it extends -
// BaseStore("EvalTask", ...), FetchStoreMixin("EvalTask", ...). That name is what getStore() is called with,
// and it is not always the class name: AceThemeObject registers as "AceTheme".
function getStoreName(ts, classNode) {
    const base = getBaseExpression(classNode);
    if (!base || !ts.isCallExpression(base)) {
        return null;
    }
    const nameArg = base.arguments[0];
    return nameArg && isStringLiteralLike(ts, nameArg) ? nameArg.text : null;
}

// A store object's class is its own store, which is what getStore() returns. @globalStore marks the ones a
// state registers; a base that others are built on top of extends StoreObject directly and carries neither
// the decorator nor a name of its own.
function isStoreClass(ts, classNode) {
    if (hasDecorator(ts, classNode, [STORE_DECORATOR])) {
        return true;
    }
    const base = getBaseExpression(classNode);
    return base != null && ts.isIdentifier(base) && base.text === STORE_OBJECT_CLASS;
}

// A hand-written namespace is the only other thing that can declare a static, so one means the entries are
// already spoken for and we stay out entirely
function hasMergedNamespace(ts, sourceFile, className) {
    return sourceFile.statements.some(
        statement => ts.isModuleDeclaration(statement) && statement.name.text === className
    );
}

// A hand-written merged interface wins over anything we'd say about the same member
function interfaceDeclaresMember(ts, sourceFile, className, memberName) {
    return sourceFile.statements.some(
        statement => ts.isInterfaceDeclaration(statement) &&
            statement.name.text === className &&
            declaresMember(statement.members, memberName)
    );
}

function isExported(ts, node) {
    return (ts.getCombinedModifierFlags(node) & ts.ModifierFlags.Export) !== 0;
}

// A merged interface has to repeat the class's type parameters verbatim, or TS2428 kicks in
function getTypeParameterText(classNode, sourceFile) {
    if (!classNode.typeParameters || classNode.typeParameters.length === 0) {
        return "";
    }
    return "<" + classNode.typeParameters.map(param => param.getText(sourceFile)).join(", ") + ">";
}

// The instance type refers to its own parameters by name, without constraints or defaults
function getTypeArgumentText(classNode) {
    if (!classNode.typeParameters || classNode.typeParameters.length === 0) {
        return "";
    }
    return "<" + classNode.typeParameters.map(param => param.name.text).join(", ") + ">";
}

function collectFields(ts, classNode, sourceFile) {
    const fields = [];
    for (const member of classNode.members) {
        if (!ts.isPropertyDeclaration(member) || !ts.isIdentifier(member.name)) {
            continue;
        }
        const modifiers = ts.getCombinedModifierFlags(member);
        if (modifiers & (ts.ModifierFlags.Static | ts.ModifierFlags.Ambient)) {
            continue;
        }
        const call = getDecoratorCall(ts, member, FIELD_DECORATOR);
        const specType = call && getSpecType(ts, call.arguments[0], sourceFile);
        if (!specType) {
            continue;
        }
        // `foo?` keeps its question mark; the spec carries the null so the raw id turns nullable with it
        const postfix = member.postfixToken;
        const isOptional = Boolean(postfix) && postfix.kind === ts.SyntaxKind.QuestionToken;
        fields.push({
            name: member.name.text,
            nameStart: member.name.getStart(sourceFile),
            // Where a type would be written: after the name, or its `?` or `!`
            typeAt: (postfix || member.name).getEnd(),
            specType: isOptional ? specType + " | null" : specType,
            isOptional,
            isAnnotated: Boolean(member.type),
        });
    }
    return fields;
}

// A same-length stand-in for a member name: staying the same length is what keeps the substitution
// invisible to every offset in the file. It keeps as much of the real name as the `$<counter>` suffix
// leaves room for, so the rare placeholder that reaches the screen still reads as the field it stands in
// for. Nothing real ends in `$<digits>`, so it can't collide with a name the file already uses.
// A renamed member still takes part in inheritance, so a base and a subclass in different files must not
// land on the same placeholder - two rules called className would otherwise report as mismatched overrides.
// The suffix names the file as well as the member's position, in as many characters as the name can spare.
function fileTag(fileName) {
    let hash = 0;
    for (let index = 0; index < fileName.length; index += 1) {
        hash = (hash * 31 + fileName.charCodeAt(index)) % 100;
    }
    return hash;
}

// A name too short for even the bare `$<counter>` (`xs`, from the tenth member on) gets a longer stand-in, recorded
// as a shift like a JSX assertion. StyleRules skips a stand-in by matching `${string}$${number}`, so everything after
// the $ stays decimal. Nothing marks where the tag ends and the counter starts (`$113` is 11 then 3, or 1 then 13), so
// `taken`, the file's stand-ins so far, decides whether one is free.
function makePlaceholder(name, index, hash, taken) {
    const longer = name + "$" + String(hash).padStart(2, "0") + index;
    const candidates = [2, 1, 0].map(tagLength => "$" + String(hash).padStart(2, "0").slice(2 - tagLength) + index)
        .filter(suffix => name.length >= suffix.length)
        .map(suffix => name.slice(0, name.length - suffix.length) + suffix);
    let placeholder = candidates.find(candidate => !taken.has(candidate)) ?? longer;
    while (taken.has(placeholder)) {
        placeholder += "0";
    }
    taken.add(placeholder);
    return placeholder;
}

// TypeScript types every JSX expression as JSX.Element, whatever the tag, and jsxFactory drives emit
// rather than inference, so UI.createElement's overloads are never consulted. The element itself is left
// exactly as written and a type assertion is appended after it, which is enough to make the type real.
// The helper falls back to JSX.Element for a tag that isn't constructable, so nothing new can break.
const JSX_HELPER_NAME = "__stemJsxInstance";
// `0 extends 1 & T` is the standard test for any: an untyped tag has to stay any rather than collapse to
// unknown, which is what the conditional would otherwise give for both of its branches.
const JSX_HELPER = `type ${JSX_HELPER_NAME}<T> = 0 extends 1 & T ? any :`
    + ` T extends abstract new (...args: any[]) => infer R ? R : JSX.Element;`;
// A capitalised tag somewhere in the file. Generic arguments match too; they simply yield no insertions.
const HAS_COMPONENT_TAG = /<[A-Z][\w.]*[\s/>]/;
// A class respelling what it holds, which is the only one whose tag shape needs respelling too
const RESPELLS_OPTIONS = /\boptions\s*[?!]?\s*:/;

// A Stem JSX element is an instance of its tag's class; under React's own runtime it is an element, and the
// assertion would retype every component that returns one. Redirecting JSX is how a project says which it is.
function usesStemJsx(options) {
    return Boolean(options.jsxFactory || options.jsxImportSource);
}

// Where the assertion goes, for every JSX element in expression position. A direct JSX child is skipped:
// appending there would turn the assertion into JSX text rather than an expression.
function collectJsxAssertions(ts, sourceFile) {
    const insertions = [];
    const visit = (node) => {
        if (ts.isJsxElement(node) || ts.isJsxSelfClosingElement(node)) {
            const tagName = ts.isJsxElement(node) ? node.openingElement.tagName : node.tagName;
            const isChild = node.parent && (ts.isJsxElement(node.parent) || ts.isJsxFragment(node.parent));
            if (!isChild && ts.isIdentifier(tagName) && /^[A-Z]/.test(tagName.text)) {
                insertions.push({offset: node.end, text: ` as ${JSX_HELPER_NAME}<typeof ${tagName.text}>`});
            }
        }
        node.forEachChild(visit);
    };
    sourceFile.forEachChild(visit);
    return insertions;
}

// A class that respells `options` gets the tag shape respelled to match. One that doesn't inherits the base's,
// which UIElement already derives from its generic, so nothing needs declaring for it.
function respellsOptions(ts, classNode) {
    return declaresMember(classNode.members, OPTIONS_MEMBER);
}

function optionsAnnotation(ts, classNode) {
    const member = classNode.members.find(member => ts.isPropertyDeclaration(member) &&
        ts.isIdentifier(member.name) && member.name.text === OPTIONS_MEMBER);
    return member ? member.type : null;
}

// The held aliases in UIBase that have a written twin, by name
const WRITTEN_TWINS = new Map([
    ["UIOptions", "WrittenUIOptions"],
    ["UIElementOptions", "WrittenUIElementOptions"],
]);
const EXTENDED_OPTIONS = "ExtendedOptions";

// Emitted on one line, so a comment inside would swallow the rest of it
function oneLine(text) {
    return /\/[/*]/.test(text) ? null : text.replace(/\s+/g, " ");
}

function typeReference(ts, typeNode, sourceFile) {
    if (!typeNode || !ts.isTypeReferenceNode(typeNode) || !ts.isIdentifier(typeNode.typeName)) {
        return null;
    }
    const args = (typeNode.typeArguments || []).map(arg => oneLine(arg.getText(sourceFile)));
    return args.includes(null) ? null : {name: typeNode.typeName.text, args};
}

// The written shape for what a class holds. A held alias answers with its twin, which keeps ExtraOptions a
// bare constituent so a generic tag still infers; ExtendedOptions<Base, Own> keeps the base's own tag shape
// under Own; a type parameter answers with its default. Anything else - an interface of the class's own, an
// Omit, an intersection - is mapped from `held`, which is exact for a concrete class.
function writtenTypeFor(ts, classNode, typeNode, sourceFile, uiModule, held) {
    const reference = typeReference(ts, typeNode, sourceFile);
    if (reference) {
        const twin = WRITTEN_TWINS.get(reference.name);
        if (twin) {
            return `import("${uiModule}").${twin}` + (reference.args.length ? `<${reference.args.join(", ")}>` : "");
        }
        if (reference.name === EXTENDED_OPTIONS && reference.args.length === 2) {
            return `NonNullable<${reference.args[0]}["${JSX_OPTIONS_MEMBER}"]> & ${reference.args[1]}`;
        }
        const param = (classNode.typeParameters || []).find(param => param.name.text === reference.name);
        if (param && param.defaultType) {
            return writtenTypeFor(ts, classNode, param.defaultType, sourceFile, uiModule, held);
        }
    }
    return `import("${uiModule}").WrittenOptions<NonNullable<${held}>>`;
}

function jsxOptionsDeclaration(ts, classNode, sourceFile, uiModule, options) {
    if (!classNode.name || !usesStemJsx(options) || !respellsOptions(ts, classNode) ||
            declaresMember(classNode.members, JSX_OPTIONS_MEMBER)) {
        return "";
    }
    const held = `${classNode.name.text}${getTypeArgumentText(classNode)}["${OPTIONS_MEMBER}"]`;
    const written = writtenTypeFor(ts, classNode, optionsAnnotation(ts, classNode), sourceFile, uiModule, held);
    return `${JSX_OPTIONS_MEMBER}: ${written};`;
}

// A class expression - a mixin's result - can't merge with an interface, and has no name to index from outside
// its body. The member goes inside the body instead, written from the annotation it respells `options` with.
function inlineJsxOptionsDeclaration(ts, classNode, sourceFile, uiModule, options) {
    if (!usesStemJsx(options) || declaresMember(classNode.members, JSX_OPTIONS_MEMBER)) {
        return null;
    }
    const annotation = optionsAnnotation(ts, classNode);
    const held = annotation && oneLine(annotation.getText(sourceFile));
    if (!held) {
        return null;
    }
    return {
        offset: classNode.members.pos,
        text: ` declare ${JSX_OPTIONS_MEMBER}: ${writtenTypeFor(ts, classNode, annotation, sourceFile, uiModule, held)};`,
    };
}

// A class inside a function body is in its own declaration space, so its merged interface has to go there
// too - appending it at the end of the file would declare something else entirely. The interface is written
// on one line right after the class, which is a statement position in every body a class can be declared in.
//
// It carries the class's @styleRule members as well, on the same terms as a top-level class's: each one is
// renamed to a placeholder and declared here under its real name. The only difference is where the
// declaration lands, and so how its offset is known - an appended one is measured from the appended region,
// an inserted one only from where the edit loop writes it, which is what `fields` below is for.
function collectNestedClassInterfaces(ts, sourceFile, styleModule, uiModule, options, impliedFields, tag, taken) {
    const insertions = [];
    const visit = (node) => {
        if (ts.isClassExpression(node)) {
            const inline = inlineJsxOptionsDeclaration(ts, node, sourceFile, uiModule, options);
            if (inline) {
                insertions.push(inline);
            }
        }
        if (ts.isClassDeclaration(node) && node.name && node.parent !== sourceFile) {
            const className = node.name.text;
            let members = jsxOptionsDeclaration(ts, node, sourceFile, uiModule, options);
            const styleName = !declaresMember(node.members, STYLE_MEMBER) && getRegisteredStyle(ts, node, sourceFile);
            if (styleName) {
                members += `get ${STYLE_MEMBER}(): import("${styleModule}").StyleRules<InstanceType<typeof ${styleName}>>;`;
            }
            const typeParams = getTypeParameterText(node, sourceFile);
            const styleRules = collectStyleRules(ts, node, sourceFile).filter(
                rule => !interfaceDeclaresMember(ts, sourceFile, className, rule.name));
            const undecorated = undecoratedFieldsDeclaration(ts, node, styleRules, styleModule);
            const header = `${undecorated ? " " + undecorated.symbolDeclaration : ""} interface ${className}${typeParams} {`;
            if (undecorated) {
                members += undecorated.interfaceMember;
            }
            // Where each relocated rule's name sits in the text below, for the edit loop to turn into an offset
            const fields = [];
            for (const rule of styleRules) {
                const placeholder = makePlaceholder(rule.name, impliedFields.length + 1, tag, taken);
                const field = {
                    name: rule.name,
                    placeholder,
                    sourceStart: rule.nameStart,
                    appendedStart: 0, // filled in once the edit loop knows where the interface was written
                    inline: true,
                };
                impliedFields.push(field);
                fields.push({field, offsetInText: header.length + members.length});
                members += `${rule.name}: import("${styleModule}").StyleRuleObject;`;
            }
            if (members) {
                insertions.push({offset: node.end, text: header + members + "}", fields});
            }
        }
        node.forEachChild(visit);
    };
    sourceFile.forEachChild(visit);
    return insertions;
}

// Returns {text, originalLength, fields, classNames, shifts} for the augmented file, or null when there's nothing to do.
// `fields` pairs each renamed member with the declaration that replaced it, and `classNames` each class with the name of an
// interface merged into it, for the mapper to map between. `parser` is TypeScript's: `ts`, its AST's guards and helpers, and
// `parse(fileName, text, read)`, which hands `read` the file's syntax tree and answers what it answers.
function getAugmentedSource(parser, fileName, text, options = {}) {
    const hasStyleRule = /@\w*(?:styleRule|keyframesRule)/i.test(text) || text.includes("@" + STYLE_CLASS_DECORATOR);
    const usesThisConstructor = text.includes(THIS_CONSTRUCTOR_STATIC);
    const hasEnum = text.includes("@" + ENUM_DECORATOR);
    const hasStore = text.includes("@" + STORE_DECORATOR) || EXTENDS_STORE_OBJECT.test(text);
    const hasComponentTag = usesStemJsx(options) && HAS_COMPONENT_TAG.test(text);
    const hasSubclass = usesStemJsx(options) && RESPELLS_OPTIONS.test(text);
    if (!text.includes(STYLE_DECORATOR) && !text.includes(THEME_REGISTER) && !text.includes("@" + FIELD_DECORATOR) &&
            !hasStyleRule && !usesThisConstructor && !hasEnum && !hasStore && !hasComponentTag && !hasSubclass) {
        return null;
    }
    return parser.parse(fileName, text, sourceFile => augmentedFrom(parser.ts, sourceFile, fileName, text, options, hasComponentTag));
}

// What getAugmentedSource answers, from the file's syntax tree
function augmentedFrom(ts, sourceFile, fileName, text, options, hasComponentTag) {
    const stemRoot = getStemRoot(options);
    const styleModule = stemRoot + STYLE_MODULE;
    const stateModule = stemRoot + STATE_MODULE;
    const uiModule = stemRoot + UI_MODULE;

    // Only a module can carry a `declare global` block, so a plain script gets no registry entry
    const isModule = ts.isExternalModule(sourceFile);
    const tag = fileTag(fileName);
    const taken = new Set();
    const impliedFields = [];
    const placeholderAnnotations = [];
    let appended = "";

    for (const statement of sourceFile.statements) {
        if (!ts.isClassDeclaration(statement) || !statement.name) {
            continue;
        }
        const className = statement.name.text;
        const prefix = isExported(ts, statement) ? "export " : "";
        const typeParams = getTypeParameterText(statement, sourceFile);
        const alreadyDeclares = (memberName) => declaresMember(statement.members, memberName) ||
            interfaceDeclaresMember(ts, sourceFile, className, memberName);

        // lib.es5.d.ts types Object.constructor as Function, so every static is lost. Omit drops the
        // construct signature the class carries - keeping it would make a subclass's own constructor an
        // incompatible override - and the signature added back returns the instance, which stays covariant.
        const usesConstructorStatic = statement.getText(sourceFile).includes(THIS_CONSTRUCTOR_STATIC);
        const isStore = isStoreClass(ts, statement);
        if (usesConstructorStatic || isStore) {
            const instance = className + getTypeArgumentText(statement);
            const classType = `Omit<typeof ${className}, "prototype"> & (new (...args: any[]) => ${instance})`;
            if (usesConstructorStatic && !alreadyDeclares(CONSTRUCTOR_MEMBER)) {
                appended += `${prefix}interface ${className}${typeParams} {["${CONSTRUCTOR_MEMBER}"]: ${classType};}\n`;
            }
            // A store never has to name this.constructor to need its class: getStore() is typed off this member
            if (isStore && !alreadyDeclares(OWN_STORE_MEMBER)) {
                appended += `${prefix}interface ${className}${typeParams} {${OWN_STORE_MEMBER}?: ${classType};}\n`;
            }
        }

        // @globalStore is what puts the class in GlobalState, so it is exactly the set getStore() can find.
        // Nothing is redeclared here, so no name has to move - the entry only adds what the name maps to.
        if (isModule && hasDecorator(ts, statement, [STORE_DECORATOR]) && !typeParams) {
            const storeName = getStoreName(ts, statement);
            if (storeName) {
                // A store registers under its lowercased name and getStore() lowercases what it is called with,
                // so both spellings reach it - and both have to be keys, or the canonical one misses the registry
                // and falls through to the untyped signature. Deduped, since a name can already be lowercase.
                const members = [...new Set([storeName, storeName.toLowerCase()])]
                    .map(name => `${name}: ${className};`).join(" ");
                appended += `declare global {interface ${STORE_REGISTRY} {${members}}}\n`;
            }
        }

        // Every SCREAMING_CASE static holds an instance once makeEnum has run, not the config it is written
        // with, and that config is not the author's answer the way an annotated @field is - so every entry is
        // relocated. A namespace is what merges onto the class object, and it can't take type parameters,
        // so a generic enum class is left alone.
        if (hasDecorator(ts, statement, [ENUM_DECORATOR]) && !typeParams &&
                !hasMergedNamespace(ts, sourceFile, className)) {
            let entryDeclarations = "";
            for (const entry of collectEnumEntries(ts, statement, sourceFile)) {
                const placeholder = makePlaceholder(entry.name, impliedFields.length + 1, tag, taken);
                entryDeclarations += "    const ";
                impliedFields.push({
                    name: entry.name,
                    placeholder,
                    sourceStart: entry.nameStart,
                    appendedStart: 0, // filled in once the namespace it lands in has a known offset
                    pendingOffset: entryDeclarations.length,
                });
                entryDeclarations += `${entry.name}: ${className};\n`;
            }
            if (entryDeclarations !== "") {
                if (!alreadyDeclares(ENUM_ENTRIES_MEMBER)) {
                    entryDeclarations += `    const ${ENUM_ENTRIES_MEMBER}: ${className}[];\n`;
                }
                // Ambient, so every member is exported without saying so and nothing is emitted for it.
                // TS2395: it has to be exported exactly when the class it merges with is.
                const header = `${prefix}declare namespace ${className} {\n`;
                for (const fieldInfo of impliedFields) {
                    if (fieldInfo.pendingOffset != null) {
                        fieldInfo.appendedStart = appended.length + header.length + fieldInfo.pendingOffset;
                        delete fieldInfo.pendingOffset;
                    }
                }
                appended += header + entryDeclarations + "}\n";
            }
        }

        const jsxOptions = alreadyDeclares(JSX_OPTIONS_MEMBER) ? "" : jsxOptionsDeclaration(ts, statement, sourceFile, uiModule, options);
        if (jsxOptions) {
            appended += `${prefix}interface ${className}${typeParams} {${jsxOptions}}\n`;
        }

        const styleName = getRegisteredStyle(ts, statement, sourceFile);
        if (styleName && !alreadyDeclares(STYLE_MEMBER)) {
            // StyleRules is what corrects each rule from the object literal it's declared with to the class name it is;
            // over a base, RegisteredStyleRules tells a sheet replacing the base's from one overriding it. The base is named
            // through its value, which a type position can't always name itself (UI.Element); a mixin's call is named by a
            // constant of the checked text, which nothing ever runs
            const base = getBaseExpression(statement);
            let baseValue = null;
            if (base && (ts.isIdentifier(base) || ts.isPropertyAccessExpression(base))) {
                baseValue = base.getText(sourceFile);
            } else if (base && ts.isCallExpression(base)) {
                baseValue = `$StemBase$${className}`;
                appended += `const ${baseValue} = ${base.getText(sourceFile)};\n`;
            }
            const sheet = `InstanceType<typeof ${styleName}>`;
            const styleType = baseValue
                ? `import("${styleModule}").RegisteredStyleRules<${sheet}, InstanceType<typeof ${baseValue}>["${STYLE_MEMBER}"]>`
                : `import("${styleModule}").StyleRules<${sheet}>`;
            appended += `${prefix}interface ${className}${typeParams} {get ${STYLE_MEMBER}(): ${styleType};}\n`;
        }

        // The decorator swaps the object literal for the class name it generates, so the literal type it was
        // written with is never what anyone reads - and it makes a subclass's own literal a mismatched override
        const styleRules = collectStyleRules(ts, statement, sourceFile).filter(
            rule => !interfaceDeclaresMember(ts, sourceFile, className, rule.name));
        let ruleDeclarations = "";
        for (const rule of styleRules) {
            // For a checker that maps positions back (a content mapper): the renamed field typed `any`, since the literal it
            // holds is never what the rule reads as, so a subclass redefining the rule with another shape isn't a mismatch
            if (options.annotatePlaceholders) {
                placeholderAnnotations.push({offset: rule.nameStart + rule.name.length, text: ": any"});
            }
            const placeholder = makePlaceholder(rule.name, impliedFields.length + 1, tag, taken);
            ruleDeclarations += "    ";
            impliedFields.push({
                name: rule.name,
                placeholder,
                sourceStart: rule.nameStart,
                appendedStart: 0, // filled in once the interface it lands in has a known offset
                pendingOffset: ruleDeclarations.length,
            });
            ruleDeclarations += `${rule.name}: import("${styleModule}").StyleRuleObject;\n`;
        }
        if (ruleDeclarations !== "") {
            const header = `${prefix}interface ${className}${typeParams} {\n`;
            for (const fieldInfo of impliedFields) {
                if (fieldInfo.pendingOffset != null) {
                    fieldInfo.appendedStart = appended.length + header.length + fieldInfo.pendingOffset;
                    delete fieldInfo.pendingOffset;
                }
            }
            appended += header + ruleDeclarations + "}\n";
        }
        const undecorated = undecoratedFieldsDeclaration(ts, statement, styleRules, styleModule);
        if (undecorated) {
            appended += `${undecorated.symbolDeclaration}\n${prefix}interface ${className}${typeParams} {${undecorated.interfaceMember}}\n`;
        }

        const fields = collectFields(ts, statement, sourceFile);
        if (fields.length === 0) {
            continue;
        }

        const specs = [];
        const omittedRawIds = [];
        const relocated = [];
        // A self key cannot go through FieldRawIds: that reaches the class through its extends clause, where
        // naming the class is circular. Emitted as a plain member instead, which can say `X["id"]` freely
        const selfRawIds = [];
        for (const fieldInfo of fields) {
            if (fieldInfo.specType.startsWith('"self"')) {
                if (!alreadyDeclares(fieldInfo.name + "Id")) {
                    const nullable = fieldInfo.isOptional ? " | null" : "";
                    selfRawIds.push(`    ${fieldInfo.name}Id: ${className}["id"]${nullable};\n`);
                }
            } else {
                specs.push(`${fieldInfo.name}: ${fieldInfo.specType}`);
            }
            if (alreadyDeclares(fieldInfo.name + "Id")) {
                omittedRawIds.push(JSON.stringify(fieldInfo.name + "Id"));
            }
            // An annotated field keeps the type it was given; only its raw id is ours to declare
            if (fieldInfo.isAnnotated || interfaceDeclaresMember(ts, sourceFile, className, fieldInfo.name)) {
                continue;
            }
            // The placeholder left in its place typed `any`, as it is no more than room for the decorator: without a type it is
            // an implicit any, which a strict project reports, at a name a content mapper maps nowhere
            if (options.annotatePlaceholders) {
                placeholderAnnotations.push({offset: fieldInfo.typeAt, text: ": any"});
            }
            relocated.push({...fieldInfo, placeholder: makePlaceholder(fieldInfo.name, impliedFields.length + relocated.length + 1, tag, taken)});
        }

        const omitArgument = omittedRawIds.length > 0 ? `, ${omittedRawIds.join(" | ")}` : "";
        const rawIds = `import("${stateModule}").FieldRawIds<{${specs.join("; ")}}${omitArgument}>`;
        // An interface can only extend a name (TS2499), so the raw ids need one. The class's own type
        // parameters never reach it - a spec is a value, so it can't mention them.
        const rawIdsAlias = `$StemRawIds$${className}`;
        appended += `type ${rawIdsAlias} = ${rawIds};\n`;
        appended += `${prefix}interface ${className}${typeParams} extends ${rawIdsAlias} {\n`;
        appended += selfRawIds.join("");
        for (const fieldInfo of relocated) {
            appended += "    ";
            impliedFields.push({
                name: fieldInfo.name,
                placeholder: fieldInfo.placeholder,
                sourceStart: fieldInfo.nameStart,
                appendedStart: appended.length,
            });
            const optional = fieldInfo.isOptional ? "?" : "";
            // "self" is the one spec a class cannot write as a value - its own binding is still in the
            // temporal dead zone when the decorator runs. Resolved for the member only: the raw ids reach
            // the class through its extends clause, where naming the class it merges into is circular
            const specType = fieldInfo.specType.replace('"self"', `typeof ${className}`);
            appended += `${fieldInfo.name}${optional}: import("${stateModule}").FieldValue<${specType}>;\n`;
        }
        appended += "}\n";
    }

    // The property a tag's attributes are read off is named in the global scope, once, from UIBase. Without
    // the plugin there is no such property, and a tag is checked against the constructor's parameter instead.
    if (usesStemJsx(options) && fileName.replace(/\\/g, "/").endsWith(UI_MODULE + ".ts")) {
        appended += `declare global {namespace JSX {interface ElementAttributesProperty {${JSX_OPTIONS_MEMBER}: {};}}}\n`;
    }

    const jsxAssertions = hasComponentTag ? collectJsxAssertions(ts, sourceFile) : [];
    if (jsxAssertions.length > 0) {
        appended = JSX_HELPER + "\n" + appended;
        // The declarations appended so far, every field's, move down with it
        for (const fieldInfo of impliedFields) {
            fieldInfo.appendedStart += JSX_HELPER.length + 1;
        }
    }

    // Each interface and namespace appended for a class merges into it: its name there stands for the class's, so what it
    // declares wrong (a styleSheet that is no override of the base's) is said of the class
    const classNames = [];
    for (const statement of sourceFile.statements) {
        if (ts.isClassDeclaration(statement) && statement.name) {
            const name = statement.name.text;
            const merged = new RegExp(`(?<=\\b(?:interface|namespace) )${name.replace(/\$/g, "\\$")}(?![\\w$])`, "g");
            for (const found of appended.matchAll(merged)) {
                classNames.push({name, sourceStart: statement.name.getStart(sourceFile), appendedStart: found.index});
            }
        }
    }
    const insertions = [
        ...placeholderAnnotations,
        ...jsxAssertions,
        ...collectNestedClassInterfaces(ts, sourceFile, styleModule, uiModule, options, impliedFields, tag, taken),
    ];
    if (appended === "" && insertions.length === 0) {
        return null;
    }

    impliedFields.sort((left, right) => left.sourceStart - right.sourceStart);

    let rewritten = "";
    let cursor = 0;
    // A field placeholder is the same length as the name it stands in for, but for a short name; a JSX assertion is inserted.
    // Both are applied in one pass, in source order, so the shift each one contributes stays accountable.
    const edits = [
        ...impliedFields.map(field => ({offset: field.sourceStart, skip: field.name.length, text: field.placeholder, field})),
        ...insertions.map(insertion => ({offset: insertion.offset, skip: 0, text: insertion.text, insertion})),
    ].sort((a, b) => a.offset - b.offset);

    let shift = 0;
    for (const edit of edits) {
        rewritten += text.slice(cursor, edit.offset);
        // Where this edit's text starts in the augmented file, which is what an inserted declaration's
        // offset has to be measured from - everything before it has been written by now
        const writtenAt = rewritten.length;
        rewritten += edit.text;
        cursor = edit.offset + edit.skip;
        if (edit.field) {
            edit.field.sourceStart += 0; // the name stays where the user wrote it
        }
        for (const {field, offsetInText} of (edit.insertion && edit.insertion.fields) || []) {
            field.appendedStart = writtenAt + offsetInText;
        }
        shift += edit.text.length - edit.skip;
        edit.shiftAfter = shift;
    }
    rewritten += text.slice(cursor);

    const originalLength = text.length + shift;
    for (const fieldInfo of impliedFields) {
        // An inserted declaration already sits at a known offset; only an appended one moves with the halves
        if (fieldInfo.inline) {
            delete fieldInfo.inline;
            continue;
        }
        fieldInfo.appendedStart += originalLength + 1; // +1 for the newline that separates the two halves
    }
    for (const className of classNames) {
        className.appendedStart += originalLength + 1;
    }

    return {
        text: rewritten + "\n" + appended,
        originalLength,
        fields: impliedFields,
        classNames,
        // Sorted; each entry says how much the augmented side has grown by that point in the source
        shifts: edits.filter(edit => edit.text.length !== edit.skip).map(edit => ({offset: edit.offset, shiftAfter: edit.shiftAfter})),
    };
}

module.exports = {getAugmentedSource, getStemRoot, UI_MODULE};
