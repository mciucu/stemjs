# stem-ts-mapper

Teaches TypeScript what Stem's decorators do, so the types you'd have to write by hand come from the decorator
you already wrote.

TypeScript can't do this on its own. A decorator is not allowed to change the type of what it decorates - not a
class ([microsoft/TypeScript#4881](https://github.com/Microsoft/TypeScript/issues/4881)), and not a property
either. Even if the class proposal ever lands it wouldn't help: it would retype the class *binding*, while `this`
inside the class body is typed from the class declaration. The annotation has to come from somewhere else, and
this package is that somewhere: a content mapper (TypeScript 7.1's protocol) that hands the compiler each file with
the declarations its decorators imply, and maps every position back to the file you have open. It runs in stem-ts,
the TypeScript Stem is checked with, on the command line and in the editor alike (below).

## `@registerStyle(X)`

`this.styleSheet` resolves to the style sheet registered for the class instead of the base `StyleSheet`. For every
decorated class, a merged interface is appended to the text the compiler sees - never to the file on disk:

```ts
@registerStyle(DashboardTitleStyle)
export class DashboardTitle extends UI.Element<DashboardTitleOptions> {
    render() {
        return <div className={this.styleSheet.title}/>;   // title is known, and is a class name
    }
}
// appended in memory:
export interface DashboardTitle {get styleSheet(): StyleRules<InstanceType<typeof DashboardTitleStyle>>;}
```

`StyleRules` (in `stem-core/ui/Style.ts`) corrects the second half of the problem: a `@styleRule` field is declared
with an object literal but holds the generated class name at runtime, and a property decorator can't retype it
either.

A class declared inside a function - a mixin, or one built per call - is in that function's declaration space,
where an interface appended at the end of the file would merge with nothing. Its interface is inserted on one line
right after the class instead. That interface carries the class's `@styleRule` members too, on the same terms as a
top-level class's: the only difference is that an inserted declaration's offset is known from where the edit loop
writes it rather than from the start of the appended region. A sheet a *function* builds is as fully typed as one
declared at the top level, which is what `BasicLevelStyleSheet` in `stem-core/ui/GlobalStyle.ts` relies on - without
it its seven level rules read as the object `colorStyleRule` answers with, and every sheet inheriting one,
`ButtonStyle` included, could not override it.

## `@styleClass`

A sheet marked `@styleClass` makes a rule of every field that holds a plain object, with no `@styleRule` on each:

```ts
@styleClass
class TabAreaStyle extends StyleSheet {
    gap = 8;                                // a number: left as it is
    tab = {marginBottom: "-1px"};           // a rule
    row = flexRow(this.gap);                // a rule, as flexRow answers an object
    widthOf = (tabs: number) => tabs * 80;  // a function: left as it is
    @styleData
    font = {family: "mono"};                // an object that is no rule
    @keyframesRule
    spin = {to: {transform: "rotate(360deg)"}};
}
```

A field with a decorator of its own is what that decorator says, so a rule written as a function or an array keeps its
`@styleRule`. It is said of each class: a subclass says `@styleClass` for its own fields.

A class's decorator isn't told its fields, which exist only on an instance. So the rules are declared the first time a
sheet of the class is made, from an instance of the class and one of its parent made only for their fields to be read
(`fieldsOnly`: they make no rule and mount nothing): what the class assigns and its parent doesn't is its own. A parent's
fields are read once, for all its subclasses. A field holding an object that is no
plain one (a `Date`, a class's instance) throws there, naming the field, as the types below would call it a rule.

For the types, a field written as an object literal is declared as a `@styleRule`'s is. What another field holds only its
type tells, so its name too is given to a declaration, by the type of the placeholder left in its place:

```ts
// appended in memory:
interface TabAreaStyle {
    gap: StyleClassField<TabAreaStyle["gap$571"]>;          // number
    tab: StyleRuleField;
    row: StyleClassField<TabAreaStyle["row$573"]>;          // StyleRuleField, as flexRow answers an object
    widthOf: StyleClassField<TabAreaStyle["widthOf$574"]>;  // the function
}
```

`StyleRuleField`, what every rule is declared as, is the object it is written as or the class name it reads as. So a
subclass may write any rule again, and inside the sheet `{...this.row}` and `this.row.padding` report: a rule gives none of
what it declares, and an object others take from is marked `@styleData`.

What the types can't follow:

- The types go by fields with an initializer; the decorator by what the constructors assign. A plain object assigned in a
  constructor's body is a rule the types don't know of.
- A `@styleData` field typed `StyleRuleObject` still reads as a class name through `styleSheet`, as any member of that type
  does.

`test/fixture/styleClass.tsx` asserts both directions.

## `@field(X)`

A field with no type annotation gets the type its spec loads, plus the raw id that comes with a foreign key:

```ts
export class ChatMessage extends BaseStore("ChatMessage") {
    @field(MessageThread) messageThread;   // messageThread: MessageThread, messageThreadId: StoreId
    @field(Date) createdAt;                // createdAt: StemDate, and no raw id - Date isn't a foreign key
}
```

A class and a merged interface can't both declare the same member (TS2300), so before the interface can declare
`messageThread`, the class has to stop declaring it. Its *name* is replaced, in the text the compiler sees, by a
placeholder of the same length (typed `any`, as it is no more than room for the decorator):

```ts
    @field(MessageThread) messageThre$1: any;
// appended in memory:
type $StemRawIds$ChatMessage = FieldRawIds<{messageThread: typeof MessageThread; createdAt: typeof Date}>;
export interface ChatMessage extends $StemRawIds$ChatMessage {
    messageThread: FieldValue<typeof MessageThread>;
}
```

The name declared in the appended interface maps back to the field's own (an Alias segment), so a definition lands on
the field, the field's uses are the member's, and its hover is the type it loads; the placeholder maps nowhere. Equal
length keeps the rest of the file where it was, and leaves the decorator alone, so `MessageThread` there is still
type-checked, navigable, renameable, and counts as a used import.

`FieldValue` and `FieldRawIds` (in `stem-core/state/StoreField.ts`) hold the semantics - that `Date` loads a
`StemDate`, that only a foreign key has a raw id. The rewrite only decides which member is declared where.

**A field that already has an annotation is left alone**, and only gains its `<name>Id`; so is one whose spec isn't a
plain name or string. Same for a member the class body or a hand-written merged interface already declares - the
rewrite never fights an existing declaration.

## `@makeEnum`

Every `SCREAMING_CASE` static holds an instance of the class once the decorator has run, not the config it is
written with. Statics merge through a namespace rather than an interface, and the entry's name is relocated
the same way a `@field`'s is:

```ts
@makeEnum
export class Timezone extends BaseEnum {
    static UTC: TimezoneConfig = {value: "UTC", name: "Universal Time, Coordinated"};
    static getFiltersTimezone(): Timezone {return this.US_EASTERN;}   // no cast
}
// appended in memory:
export declare namespace Timezone {
    const UTC: Timezone;
    const allEntries: Timezone[];
}
```

Unlike an annotated `@field`, an annotated entry is **not** left alone: the annotation is the config
`makeEnum` consumes, which is exactly what it replaces, so every entry is relocated regardless.

Only those two members are declared. `all()` and `fromValue()` already reach their own class through the
`this: EnumConstructor<T>` parameter, whose `NoInfer` leaves the construct signature as the single inference
site; `allEntries` is a property, so it has nothing to infer from, and an entry has no inference site at all.
Declaring the two methods here would be worse than useless - a namespace cannot narrow a generic static, and
TypeScript rejects the attempt with TS2417.

A generic enum class is left alone, since a namespace can't take type parameters, and so is one that already
has a hand-written namespace. The namespace is emitted `export`ed exactly when the class is, or TS2395.

## `@globalStore`

`GlobalState.getStore("Name")` finds a store by the name it was declared with, and a string carries no type.
The decorator is what puts the class in `GlobalState`, so it is exactly the set `getStore` can return - and
each one adds an entry to a registry interface in the global scope:

```ts
@globalStore
export class AceThemeObject extends BaseStore("AceTheme") {...}
// appended in memory:
declare global {interface StemStoreRegistry {AceTheme: AceThemeObject;}}
```

`getStore` is overloaded on `keyof StemStoreRegistry`, so `getStore("AceTheme")` resolves to
`StoreInterface<AceThemeObject>` with **nothing written at the call site** - no type argument, no cast. The
key is the store's declared name, which is often not the class name, as above. A name nothing registered
still resolves through the general signature, at `StoreObject` precision.

The global scope is what makes this work across files: a store module can add to the registry without
knowing any path back to stem. A class with type parameters, or a file that isn't a module, is skipped.

A store's own `objectType` is typed from that set too, rather than a bare string, and so are its
`dependencies` - the stores whose objects have to be loaded before its own, each written as either spelling
the registry holds or as the store class itself. A name nothing registered reports against the ones that do:

```ts
export class ContestTask extends BaseStore("ContestTask", {dependencies: ["contst"]}) {}
// Type '"contst"' is not assignable to type 'StoreDependency'. Did you mean '"Contest"'?
```

A store object's class is also its own store, which `obj.getStore()` returns. Each store gets a member of its
own naming that class, which `OwnStore` reads it back off. It isn't `constructor`: every object inherits one
of those as `Function`, so declaring the class there would stop `{isoCode: "EUR"}` being a `Partial<Currency>`.
A class that reads `this.constructor.something` gets `constructor` retyped as well:

```ts
@globalStore
export class Currency extends BaseStore("Currency") {
    sameAs(isoCode: string) {return this === this.getStore().getByIsoCode(isoCode);}   // no cast
    static getByIsoCode(isoCode: string): Currency | undefined {...}
}
// appended in memory:
export interface Currency {$stemOwnStore?: Omit<typeof Currency, "prototype"> & (new (...args: any[]) => Currency);}
```

A base that stores are built on top of extends `StoreObject` directly and carries no decorator, since nothing
registers it - it gets the declaration for extending `StoreObject`. Anything else the rewrite doesn't recognize
as a store falls back to `StoreObject`'s own statics, which is what `getStore()` was before.

## Operands with a numeric `valueOf`

An operator reads its operands through `valueOf` at runtime; TypeScript consults neither `valueOf` nor
`Symbol.toPrimitive` and offers no way to say a class coerces. `StemDate`, `Duration` and `TimeUnit` all answer
with a number, so `duration >= 2 * TimeUnit.DAY` runs correctly and reports three errors.

stem-ts states the rule as a compiler option, `valueOfArithmetic`: an operand coerces if it is number-like already, or
if its type declares a `valueOf` returning a number. Nothing is added to the code being typed - no cast, no explicit
`.valueOf()`, no intersection with `number`. It stays narrow deliberately:

- only `- * / % ** < > <= >=`. `+` concatenates as readily as it adds, so an object reaching it is worth
  reporting even when it would coerce
- a union coerces only if every constituent does, so a `string | number` id still reports
- a `valueOf` returning anything but a number does not count, which is what keeps `number * boolean` an error

`test/fixture/numeric.ts` asserts both directions: the coercing forms compile, and the ones that must keep reporting
do.

## What a tag takes, and what an element holds

`createElement` normalizes two options as it builds an element: the children are collected into a
`UICleanChild[]` whatever spelling they arrive in, and a string `ref` is resolved into the `RefLinkOptions` it
names. So `this.options` is narrower than a tag. `stem-core/ui/UIBase.ts` says what is held - `UIElementOptions`,
`UIOptions` - and derives what a tag takes from it: `WrittenUIElementOptions`, `WrittenUIOptions`. A constructor
takes what is held: only `createElement` normalizes, and it has by the time it constructs.

TypeScript reads a tag's attributes off one property, `JSX.ElementAttributesProperty`. Stem's source declares no
such property - it would be a field nothing reads. The rewrite names it once, globally, in `UIBase.ts`'s augmented
text, and declares it for every class that declares `options`, from that annotation. **Without the mapper,
TypeScript falls back to the constructor's parameter**, which is what is held, so a string ref or a lone child
reports - like an un-annotated `@field`, JSX needs the mapper running:

```ts
class UIElement<..., OptionsType extends UIElementOptions<TagType> = UIOptions<NodeType, ExtraOptions, TagType>> {
    declare options: OptionsType;                     // a type parameter answers with its default, and
}                                                     // a held alias with its written twin:
// appended in memory:
interface UIElement<...> {$stemJsxOptions: import("stem-core/ui/UIBase").WrittenUIOptions<NodeType, ExtraOptions, TagType>;}

class Router extends Switcher {
    declare options: ExtendedOptions<Switcher, RouterOptions>;   // keeps the base's tag shape under its own
}
// appended in memory:
interface Router {$stemJsxOptions: NonNullable<Switcher["$stemJsxOptions"]> & RouterOptions;}

class Sheet extends UIElement {
    declare options: ElementOptions<SheetOptions>;    // anything else is mapped from what is held
}
// appended in memory:
interface Sheet {$stemJsxOptions: import("stem-core/ui/UIBase").WrittenOptions<NonNullable<Sheet["options"]>>;}
```

A mixin's class expression can't merge with an interface, so it gets the member inside its body instead,
written from its annotation. A class that inherits `options` needs nothing.

The twins matter for inference: `ExtraOptions` stays a bare constituent of `WrittenUIOptions`, so a generic tag - `<Select options={…} onChange={value => …}>` - still infers from its attributes. A mapped
type over the same intersection hands everything to `ExtraOptions` and leaves the value type unknown, which is why the
mapped `WrittenOptions` is reserved for a respelling of the class's own shape, where the class is concrete. Two other
shapes were measured and are worth not repeating: deriving the property from `this["options"]` on the base
recurses in every mixin (TS2589), and an optional property reads as `T | undefined` under `strictNullChecks`.

One consequence in the source: an extra-options interface must not `extends UIElementOptions`. `UIOptions`
intersects the base in anyway, and restating it drags the held `ref` and `children` into the written
intersection, where they reject a string ref and a lone child.

`test/fixture/options.tsx` asserts a respelled option reaches its tag from a declaration, from a mixin and
through `ExtendedOptions`, that a string ref and a lone child are accepted as written, and that what is held is
the array. `test/transform.test.js` pins what `UIBase.ts` itself gets.

## A single JSX child against a list of children

An element whose own options hold its children as a list (mutated in place) has a tag checked against that list.
TypeScript follows React's convention that a lone child is passed through as itself, so it would check one child against
the whole list and report it, though `createElement` collects one child, several or an array alike.

stem-ts states Stem's convention as a compiler option, `jsxChildrenCollected`: where the children prop holds only lists
(or nothing), a lone child is checked as a list of one, and a wrong one reports at itself, as it would among several. An
array written as the lone child is the list itself, as `createElement` flattens it, and a prop that also takes a single
child (`UIChild`, a `string`) is checked as TypeScript has it. The types are left alone: rewriting the children of a
class's own options into their written form was tried, and broke generic elements' compatibility with their bases (an
`SVGUIElement<ExtraOptions & SVGOptions>` subclass). `test/fixture/children.tsx` asserts both directions.

## A sheet a subclass registers for itself

`registerStyle` replaces the sheet a class reads; it doesn't extend the one its base registered. So the `styleSheet`
declared for a subclass that registers a sheet of its own is `RegisteredStyleRules` (in `stem-core/ui/Style.ts`): a
sheet that doesn't extend the base's replaces it, and keeps the base's member beside its own, so the class is no
incompatible override.

A sheet that **does** extend the base's is a real override, and there the check earns its keep - it is what
catches a rule redeclared with the object it is written with rather than with what it becomes:

```ts
class ValuePropositionCardStyle extends ProductCardStyle {
    clickable = {};   // the base declares StyleRuleObject, so the rule reads as a class name and this doesn't
}
```

It reports on the class: of the class itself, and of the interface the rewrite merges into it, whose name maps back to
the class's. A `@ts-expect-error` above the class reaches only the first, since the second is said in the appended
text. `test/fixture/registeredStyle.tsx` asserts both directions.

## What it costs

The rewrite renames members in place and appends declarations; the one thing written into the file's own text is a
JSX assertion, after the tag it types. Every position of the file maps back from what the compiler sees, so
completion, hover, go-to-definition and errors land on the text you actually have. Nothing is hidden: an error in what
the rewrite declares for a class is said of the class.

The one real cost is that **an un-annotated `@field` only has a type when the mapper is running**. Plain `tsc`
reports it as an implicit `any`. **Stem's own source relies on this**: `MoneyObject.currency` in
`stem-core/localization/Money.ts` is un-annotated, so a project that consumes stem without the mapper reads it as
`any` (or fails with TS7008 under `noImplicitAny`).

## Install in another project

1. Add the dependency, pointing at wherever stem lives:

```json
"devDependencies": {
    "stem-ts-mapper": "file:./stem-core/ts-plugin"
}
```

2. Name the mapper in `tsconfig.json`, with `valueOfArithmetic` and `jsxChildrenCollected`:

```json
"compilerOptions": {"valueOfArithmetic": true, "jsxChildrenCollected": true},
"contentMappers": [{"package": "stem-ts-mapper", "extensions": [".ts", ".tsx"]}]
```

If stem isn't importable as `stem-core` from your files, say where it is - the modules the rewrite references
all move together, so the directory is the only thing to set: `"options": {"stemRoot": "your/path/to/stem"}`. If it
doesn't resolve, the mapper says so on that option (stem99001), since everything the rewrite declares would otherwise
type as `any` without an error.

3. Check with stem-ts: `stem-ts.js` runs the stem-ts this Stem is checked with, the repository and tag `stem-ts.json`
   names, from a checkout of it the machine names in `STEM_TS_REPO` (set in the shell's profile). It builds there,
   into the checkout's own `target/`, the first time a commit is run (a few minutes, with the Rust toolchain the
   repository names, through `rustup`), and its JavaScript API with it (`npm/tsrs/dist`, compiled by that binary, with
   the Node types `npm/package.json` names installed by npm); it refuses a checkout at another commit, saying how to move
   it, and never moves it itself:

```sh
node stem-core/ts-plugin/stem-ts.js -p tsconfig.json --noEmit --pretty false --runExternalCode
node stem-core/ts-plugin/stem-ts.js --skip-stem ...   # leave out what it says of Stem's own sources
node stem-core/ts-plugin/stem-ts.js --lsp --stdio      # as an editor's language server
```

`--runExternalCode` lets the compiler start the mapper, which it otherwise refuses to; a language server takes it as its
client's `initializationOptions.runExternalCode`. stem-ts is tsrs (TypeScript 7 in Rust) with what Stem needs: a
mapper may take `.ts` and `.tsx`, which stock TypeScript 7 lets it take only for files of other kinds (`.vue`,
`.css`), `valueOfArithmetic` and `jsxChildrenCollected`.

`"liftNoCheck": true` among the mapper's options blanks every `// @ts-nocheck` line, for a preview of what a project
would report without them, no file changed.

## A project stricter than Stem

Stem is written without `strict`, so a project that turns it on gets Stem's own sources reported along with its
own. `stem-ts.js --skip-stem` leaves them out of its report, the way `skipLibCheck` leaves out `.d.ts` files; Stem's
declarations still apply, read with the project's settings. Stem is recognized as the folder that holds this
package, so a copy of Stem in the project and one in a submodule both work.

## Tests

Run them from a project with this folder installed as the package, and `STEM_TS_REPO` set:

```sh
cd web-admin && node ../stem-core/ts-plugin/test/run.js
```

Two suites over one fixture: what the transform emits (including the invariant that putting each name back where its
placeholder sits reproduces the file exactly, and that every name declared for a member or a class is where the
mapper maps it from), and what the fixture compiles to through stem-ts (its `ts-expect-error` directives are the
assertions - an implied type that came out `any` leaves them unsatisfied, which is itself an error).

## The parser

The rewrite reads each file through stem-ts's own parser: the fork ships TypeScript 7's JavaScript API, which `stem-ts.js`
builds in the checkout beside its binary, and the mapper asks a server of that binary (`tsrs --api`) for each file's syntax
tree, and for how `stemRoot` resolves. So a file parses as the compiler parses it, and that matters most while it is
typed: the text rarely parses then, and TypeScript's parser reads on past what doesn't, so the file's rules, fields and
tags keep their types. A parser that gives up at the first syntax error (Oxc's) would drop them at every keystroke that
leaves the text broken, and the errors of every file that imports it with them.

## Files

- `transform.js` - decides what to declare and what to rename for a file. The only part with any real logic.
- `contentMapper.js` - the transform as a content mapper: the protocol, the segments that map the rewritten text
  back, `liftNoCheck`, and the `stemRoot` check.
- `stemTsApi.js` - TypeScript as the rewrite reads it: stem-ts's parser, scanner and module resolution, through its API,
  and its transpiler, for a project's own scripts that compile or parse TypeScript.
- `stem-ts.js` and `stem-ts.json` - the stem-ts it runs with, its binary and its API built in its checkout.
- `test/` - see above.
