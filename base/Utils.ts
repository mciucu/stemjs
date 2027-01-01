// TypeScript type definitions
type UnwrapFunc<T = any> = (element: T) => T | undefined;
type VersioningFunc = (str: string, index: number | string) => string;
type FilterFunc = (key: string, value: unknown) => boolean;

// Browser timer types (to avoid Node.js conflicts)
export type TimeoutHandler = ReturnType<typeof setTimeout>;
export type IntervalHandler = ReturnType<typeof setInterval>;

// Map lookups are total over keys (a nullish key is just a miss), so allow nullish keys without a cast.
// This only adds new methods, so get(K) still returns non-null V
declare global {
    interface Map<K, V> {
        get(key: K | null | undefined): V | undefined;
    }
    interface ReadonlyMap<K, V> {
        get(key: K | null | undefined): V | undefined;
    }
    //WeakMap might also make sense later

    // Set by the page, not by us, so it is only ever read
    var STEM_DEBUG: boolean | undefined;
}

interface CleanObjectOptions {
    skipEmptyString?: boolean;
    filterFunc?: FilterFunc | null;
    emptyAsNull?: boolean;
}

interface Base64Options {
    jsonFormat?: boolean;
}

interface ResolveFuncValueOptions {
    maxIter?: number;
    args?: unknown[] | null;
    allowUnresolved?: boolean;
}

// TODO @cleanup merge with unwrapArray
export function toArray<T>(objOrArray: T | T[] | null | undefined): T[] {
    if (objOrArray == null) {
        return [];
    }
    return Array.isArray(objOrArray) ? objOrArray : [objOrArray];
}

export function unwrapElementPlain<T>(element: T): T | undefined {
    if (element == null || element === false) {
        return undefined;
    }
    return element;
}

export function unwrapElementWithFunc<T>(element: T | (() => T)): T | undefined {
    while (isFunction(element)) {
        element = (element as () => T)();
    }
    return unwrapElementPlain(element);
}

export function unwrapArray<T = any>(elements: any, unwrapFunc: UnwrapFunc<T> = unwrapElementPlain): T[] {
    if (elements == null || elements === false) {
        return [];
    }

    if (!Array.isArray(elements)) {
        // Convert to an array
        if (elements[Symbol.iterator] && !isString(elements)) {
            elements = Array.from(elements);
        } else {
            elements = [elements];
        }
    }

    let result: T[] = [];
    for (const rawElement of elements) {
        if (rawElement == null) {
            continue;
        }
        const element = Array.isArray(rawElement) ? rawElement : unwrapFunc(rawElement); // First unwrap the element
        if (element == null) {
            continue;
        }
        if (Array.isArray(element)) {
            const subelements = unwrapArray(element, unwrapFunc);
            for (const subelement of subelements) {
                result.push(subelement);
            }
        } else {
            result.push(element);
        }
    }

    let sameAsInput = (result.length === elements.length);

    for (let index = 0; sameAsInput && index < result.length; index += 1) {
        if (result[index] !== elements[index]) {
            sameAsInput = false;
        }
    }

    return sameAsInput ? elements : result;
}

export function areSetsEqual<T>(a: Set<T>, b: Set<T>): boolean {
    if (a.size !== b.size) {
        return false;
    }
    for (const element of a) {
        if (!b.has(element)) {
            return false;
        }
    }
    return true;
}

export function haveSameElements<T>(a: T | T[], b: T | T[]): boolean {
    const setA = new Set(toArray(a));
    const setB = new Set(toArray(b));
    return areSetsEqual(setA, setB);
}

// Whether a url is the base or under it: example.com.evil.com only begins as example.com does
function isUrlUnder(url: string, base: string): boolean {
    return url.startsWith(base) && /^(?:[/?#]|$)/.test(url.slice(base.length));
}

export function isLocalUrl(url: string, host: string = self.location.host, origin: string = self.location.origin): boolean {
    // Empty url is considered local
    if (!url) {
        return true;
    }
    // Protocol-relative url is local if the host matches
    if (url.startsWith("//")) {
        return isUrlUnder(url, "//" + host);
    }
    // A url with a scheme (https:, mailto:) is local if the origin matches
    if (/^[a-z][a-z0-9+.-]*:/i.test(url)) {
        return isUrlUnder(url, origin);
    }
    // Root-relative and document-relative urls are always local
    return true;
}

// Trims a local url to root-relative or document-relative url.
// If the url is protocol-relative, removes the starting "//"+host, transforming it in a root-relative url.
// If the url is absolute, removes the origin, transforming it in a root-relative url.
// If the url is root-relative or document-relative, leaves it as is.
export function trimLocalUrl(url: string, host: string = self.location.host, origin: string = self.location.origin): string {
    if (!isLocalUrl(url, host, origin)) {
        throw new Error("Trying to trim non-local url!");
    }
    if (!url) {
        return url;
    }
    if (url.startsWith("//" + host)) {
        return url.slice(("//" + host).length);
    }
    if (url.startsWith(origin)) {
        return url.slice(origin.length);
    }
    return url;
}

// Split the passed in array into arrays with at most maxChunkSize elements
export function splitInChunks<T>(array: T[], maxChunkSize: number): T[][] {
    let chunks: T[][] = [];
    for (let start = 0; start < array.length; start += maxChunkSize) {
        chunks.push(array.slice(start, start + maxChunkSize));
    }
    return chunks;
}

export function isIterable(obj: unknown): obj is Iterable<unknown> {
    if (obj == null) {
        return false;
    }
    return obj[Symbol.iterator] !== undefined;
}

// What a value sorts by: a date answers with its instant
function numericSortKey(value: unknown): number | null {
    if (isNumber(value)) {
        return value;
    }
    const primitive = (value as {valueOf?: () => unknown})?.valueOf?.();
    return isNumber(primitive) ? primitive : null;
}

export function defaultComparator(a: unknown, b: unknown): number {
    if (a == null && b == null) {
        return 0;
    }

    if (b == null) {
        return 1;
    }

    if (a == null) {
        return -1;
    }

    // Numeric order wherever a value offers one, so a date sorts by time rather than by its text
    const aNumber = numericSortKey(a), bNumber = numericSortKey(b);
    if (aNumber != null && bNumber != null) {
        return aNumber - bNumber;
    }

    let aStr = a.toString();
    let bStr = b.toString();

    if (aStr === bStr) {
        return 0;
    }
    return aStr < bStr ? -1 : 1;
}

interface MultikeySortOptions {
    desc?: boolean;
}

// Sort by a tuple of keys, comparing lexicographically. Returns a new array, keys are evaluated once per element.
export function multikeySort<T>(array: T[], keyFunc: (obj: T) => unknown, options: MultikeySortOptions = {}): T[] {
    const sign = options.desc ? -1 : 1;
    const entries = array.map(obj => ({keys: toArray(keyFunc(obj)), obj}));
    entries.sort((a, b) => {
        for (let index = 0; index < a.keys.length; index++) {
            const cmp = defaultComparator(a.keys[index], b.keys[index]);
            if (cmp !== 0) {
                return sign * cmp;
            }
        }
        return 0;
    });
    return entries.map(entry => entry.obj);
}

export function slugify(string: string): string {
    string = string.trim();

    string = string.replace((/[^a-zA-Z0-9-\s]/g), ""); // remove anything non-latin alphanumeric
    string = string.replace((/\s+/g), "-"); // replace whitespace with dashes
    string = string.replace((/-{2,}/g), "-"); // remove consecutive dashes
    string = string.toLowerCase();

    return string;
}

// If the first argument is a number, it's returned concatenated with the suffix, otherwise it's returned unchanged
export function suffixNumber<T>(value: T, suffix: string): T | string {
    return isNumber(value) ? value + suffix : value;
}

export function capitalize(text: string): string {
    return text && (text.charAt(0).toUpperCase() + text.slice(1));
}

export function decapitalize(text: string): string {
    return text && (text.charAt(0).toLowerCase() + text.slice(1));
}

export function pluralize(count: number, text: string): string {
    return `${count} ${text}${count !== 1 ? "s" : ""}`;
}

export function titleCase(text: string): string {
     return text.toLowerCase().split(" ").map(word => capitalize(word)).join(" ");
}

// Cap a string (when sending to DB for instance), and also add a total length info
// Don't use this in the frontend, use ellipsis css
// Length is exceeded a bit by the extra description
export function limitString(str: string, maxLength: number): string {
    if (str.length > maxLength) {
        const newStr = str.substring(0, maxLength) + `...[${str.length} initial chr.]`;
        // Even if we're a bit over the length limit, let's not be stupid and bloat the input
        if (newStr.length < str.length) {
            str = newStr;
        }
    }
    return str;
}

export function setObjectPrototype<T>(obj: any, Class: new (...args: any[]) => T): T {
    (obj as any).__proto__ = Class.prototype;
    return obj;
}

export type Nullable<T> = T | null | undefined;

// What a mixin has to take for the class it returns to keep the members of the class it extends
export type Constructor<T = {}> = new (...args: any[]) => T;

export function isNotNull<T>(obj: T | null | undefined): obj is T {
    return obj != null;
}

export function isNotNullOrFalse<T>(obj: T | null | false): obj is T {
    return obj !== null && obj !== false;
}

export function isFunction(obj: unknown): obj is Function {
    return typeof obj === "function";
}

export function isBoolean(obj: unknown): obj is boolean {
    return obj === true || obj === false;
}

export function isNumber(obj: unknown): obj is number {
    return (typeof obj === "number") || (obj instanceof Number);
}

export function isString(obj: unknown): obj is string {
    return (typeof obj === "string") || (obj instanceof String);
}

export function isNumericString(str: unknown, acceptPadding: boolean = false): boolean {
    if (!isString(str)) {
        return false;
    }
    if (!acceptPadding && str.trim() !== str) {
        return false;
    }
    // Both of these are needed to cover all cases
    return !isNaN(str as any) && !isNaN(parseFloat(str));
}

// The guard replaces rather than intersects, on purpose. `obj is T & Record<string, any>` keeps the caller's
// type and makes it indexable, but it also keeps the union members this excludes at runtime - a Request in
// Fetch's input, a string in NodeAttributes' style - and no guard type can say "plain object, not a Request"
export function isPlainObject(obj: unknown): obj is Record<string, any> {
    if (!obj || typeof obj !== "object") {
        return false;
    }
    if (obj.constructor && obj.constructor != Object) {
        return false;
    }
    return true;
}

function FILTER_NULLS(_key: string, value: unknown): boolean {
    return value != null;
}

function FILTER_NULLS_AND_EMPTY_STR(_key: string, value: unknown): boolean {
    return value != null && value !== "";
}

export function cleanObject(obj: Record<string, unknown>, options: CleanObjectOptions = {}): Record<string, unknown> | null {
    const {skipEmptyString = true, filterFunc = null, emptyAsNull = false} = options;
    const cleanedObject: Record<string, unknown> = {};
    const filterFunction = filterFunc || (skipEmptyString ? FILTER_NULLS_AND_EMPTY_STR : FILTER_NULLS);
    
    for (const [key, value] of Object.entries(obj)) {
        if (filterFunction(key, value)) {
            cleanedObject[key] = value;
        }
    }
    if (emptyAsNull && Object.keys(cleanedObject).length === 0) {
        return null;
    }
    return cleanedObject;
}

export function deepSetAttr(obj: Record<string, any>, keys: string[], value: unknown): void {
    keys.forEach((key, index) => {
        if (index + 1 < keys.length) {
            if (!obj[key]) {
                obj[key] = {};
            }
            obj = obj[key];
        } else {
            obj[key] = value;
        }
    });
}

export function deepGetAttr(obj: Record<string, any>, keys: string[]): unknown {
    for (const key of keys) {
        obj = obj && obj[key];
    }
    return obj;
}

export function deepCopy<T = any>(...sources: any[]): T {
	let target = sources[0] || {};
	// Handle case when target is a string or something (possible in deep copy)
	if (typeof target !== "object" && typeof target !== "function") {
		target = {};
	}

	for (let i = 1; i < sources.length; i += 1) {
        let obj = sources[i];
        if (obj == null) {
            continue;
        }

        // Extend the base object
        for (let [key, value] of Object.entries(obj)) {
            // Recurse if we're merging plain objects or arrays
            if (value && isPlainObject(value) || Array.isArray(value)) {
                let clone;
                let src = target[key];

                if (Array.isArray(value)) {
                    clone = (src && Array.isArray(src)) ? src : [];
                } else {
                    clone = (src && isPlainObject(src)) ? src : {};
                }

                target[key] = deepCopy(clone, value);
            } else {
                // TODO: if value has .clone() method, use that?
                target[key] = value;
            }
        }
	}

	return target;
}

export function isDeepEqual(obj1: unknown, obj2: unknown): boolean {
    // Only two arrays or two plain objects are compared by what they hold
    const haveEntries = (Array.isArray(obj1) && Array.isArray(obj2)) || (isPlainObject(obj1) && isPlainObject(obj2));
    if (!haveEntries) {
        return obj1 === obj2;
    }

    const obj1Keys = Object.keys(obj1);
    if (obj1Keys.length !== Object.keys(obj2).length) {
        return false;
    }
    // If the entry count is the same, it's enough to check that the second object has each of the first's entries.
    for (const key of obj1Keys) {
        if (!Object.hasOwn(obj2, key) || !isDeepEqual((obj1 as Record<string, any>)[key], (obj2 as Record<string, any>)[key])) {
            return false;
        }
    }
    // The objects have the same entries. That means they are equal.
    return true;
}

export function dashCase(str: string): string {
    let rez = "";
    for (let i = 0; i < str.length; i++) {
        if ("A" <= str[i] && str[i] <= "Z") {
            if (i > 0) {
                rez += "-";
            }
            rez += str[i].toLowerCase();
        } else {
            rez += str[i];
        }
    }
    return (rez == str) ? str : rez;
}

// TODO: have a Cookie helper file
export function getCookie(name: string): string {
    let cookies = (document.cookie || "").split(";");
    for (let cookie of cookies) {
        cookie = cookie.trim();
        if (cookie.startsWith(name + "=")) {
            return cookie.substring(name.length + 1);
        }
    }
    return "";
}

export function setCookie(name: string, value: string | number, maxAge: number = 60*60*4 /* 4 hours */, domain?: string): void {
    let cookie = `${name}=${value}; path=/; max-age=${maxAge}; ${window.location.protocol === "http:" ? "" : "SameSite=None; Secure; "}`;
    if (domain && domain.trim().length) {
        cookie += `domain=${domain};`
    }
    document.cookie = cookie;
}

export function serializeCookie(name: string, value: unknown, maxAge: number = 60*60*4): void {
    setCookie(name, encodeURIComponent(JSON.stringify(value)), maxAge);
}

export function deserializeCookie(name: string): unknown {
    const value = getCookie(name);
    if (!value) {
        return value;
    }
    return JSON.parse(decodeURIComponent(value));
}

// The counters uniqueId keeps between calls, hung on the function itself rather than on the module
export declare namespace uniqueId {
    let objectWeakMap: WeakMap<object, string>;
    let constructorWeakMap: WeakMap<object, number>;
    let totalObjectCount: number;
}

export function uniqueId(obj: object): string {
    if (!uniqueId.objectWeakMap) {
        uniqueId.objectWeakMap = new WeakMap();
        uniqueId.constructorWeakMap = new WeakMap();
        uniqueId.totalObjectCount = 0;
    }
    let objectWeakMap = uniqueId.objectWeakMap;
    let constructorWeakMap = uniqueId.constructorWeakMap;
    if (!objectWeakMap.has(obj)) {
        const objConstructor = (obj as any).constructor || (obj as any).__proto__ || Object;
        // Increment the object count
        const objIndex = (constructorWeakMap.get(objConstructor) || 0) + 1;
        constructorWeakMap.set(objConstructor, objIndex);

        const objUniqueId = objIndex + "-" + (++uniqueId.totalObjectCount);
        objectWeakMap.set(obj, objUniqueId);
    }
    return objectWeakMap.get(obj);
}

// args[0] is a string where the "%[number]" block will be replaced by the args[number]
export function evaluateSprintf(...args: [string, ...any[]]): string {
    return args[0].replace(/%([1-9]\d*)/g, (block, index) => index in args ? args[index] : block);
}

// TODO: should be done with String.padLeft
export function padNumber(num: number, minLength: number): string {
    let strNum = String(num);
    while (strNum.length < minLength) {
        strNum = "0" + strNum;
    }
    return strNum;
}

// Returns the english ordinal suffix of a number
export function getOrdinalSuffix(num: number): string {
    let suffixes = ["th", "st", "nd", "rd"];
    let lastDigit = num % 10;
    let isTeen = Math.floor(num / 10) % 10 === 1;
    return (!isTeen && suffixes[lastDigit]) || suffixes[0];
}

export function suffixWithOrdinal(num: number): string {
    return num + getOrdinalSuffix(num);
}

function appendNumberInParanthesis(str: string, index: number | string): string {
    if (!index) {
        return str;
    }
    return str + " (" + index + ")";
}

// Starting from the suggestion, tries a bunch of versioning values until one is free (passes checkFunc)
export function findFirstFreeVersion(suggestion: string, checkFunc: (str: string) => unknown, versioning: VersioningFunc = appendNumberInParanthesis): string {
    for (let index = 0; index < 100; index++) {
        const str = versioning(suggestion, index);
        if (!checkFunc(str)) {
            return str;
        }
    }
    // Hail Mary
    return versioning(suggestion, Math.random().toString().substring(2));
}

export function base64Encode(value: any, options: Base64Options = {}): string {
    const {jsonFormat = true} = options;
    if (jsonFormat) {
        // btoa takes no character past \xff, and JSON may write those as escapes
        value = JSON.stringify(value)?.replace(/[\u0100-\uffff]/g, char => "\\u" + char.charCodeAt(0).toString(16).padStart(4, "0"));
    }
    return btoa(value);
}

// Left open rather than unknown: with jsonFormat it answers with a parsed payload whose fields callers
// read directly, and narrowing it is a change for each of them rather than for this declaration
export function base64Decode(value: string, options: Base64Options = {}): any {
    const {jsonFormat = true} = options;
    let decoded = atob(value);
    if (jsonFormat) {
        decoded = JSON.parse(decoded);
    }
    return decoded;
}

// Erase the first instance of the value from the given array. In-place, returns the array
export function eraseFirst<T>(array: T[], value: T): T[] {
    const index = array.indexOf(value);
    if (index >= 0) {
        array.splice(index, 1);
    }
    return array;
}

// What a map (or a WeakMap) holds for a key, made by `make` and put in the map first when it holds nothing for it
export function getOrSet<K, V>(map: {has(key: K): boolean; get(key: K): V | undefined; set(key: K, value: V): unknown}, key: K, make: (key: K) => NoInfer<V>): V {
    if (map.has(key)) {
        return map.get(key)!;
    }
    const value = make(key);
    map.set(key, value);
    return value;
}

// What a map holds of what is asked for a key (a promise), asked by `make` when it holds none: kept for the calls after, and
// taken out of the map if it fails, so the next call asks again
export function getOrAsk<K, V>(map: {get(key: K): Promise<V> | undefined; set(key: K, value: Promise<V>): unknown; delete(key: K): unknown}, key: K, make: (key: K) => Promise<NoInfer<V>>): Promise<V> {
    const known = map.get(key);
    if (known) {
        return known;
    }
    const asked = make(key);
    map.set(key, asked);
    // Only itself: what was asked again since stays
    asked.catch(() => map.get(key) === asked && map.delete(key));
    return asked;
}

// The same, kept only while it is asked: the calls that come meanwhile share one asking, and once it ends, failed or not, the
// next call asks anew
export function whileAsked<K, V>(map: {get(key: K): Promise<V> | undefined; set(key: K, value: Promise<V>): unknown; delete(key: K): unknown}, key: K, make: (key: K) => Promise<NoInfer<V>>): Promise<V> {
    const known = map.get(key);
    if (known) {
        return known;
    }
    const asked: Promise<V> = make(key).finally(() => map.get(key) === asked && map.delete(key));
    map.set(key, asked);
    return asked;
}

export async function sleep(milliseconds: number): Promise<void> {
    return new Promise(resolve => setTimeout(resolve, Math.max(milliseconds, 0)));
}

// Still does a sleep(0) if date is in the past
export async function sleepUntil(date: Date) {
    const diff = date.valueOf() - Date.now();
    return sleep(diff);
}


interface CallWithRetryOptions {
    maxAttempts?: number;
    delayMs?: number;
    onFailedAttempt?: (attempt: number, options: CallWithRetryOptions) => void;
}

export async function callWithRetry<T>(fn: () => Promise<T>, options: CallWithRetryOptions = {}): Promise<T | null> {
    const {maxAttempts = 5, delayMs = 2000, onFailedAttempt} = options;
    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
        const result = await fn();
        if (result != null) {
            return result;
        }
        if (attempt < maxAttempts) {
            onFailedAttempt?.(attempt, options);
            await sleep(delayMs);
        }
    }
    return null;
}

export const UNICODE_BOM_CHARACTER = 0xFEFF;
// Typed to take anything, since it stands in as the default for callbacks of every shape
export const NOOP_FUNCTION: (...args: any[]) => void = () => undefined;

export function isFirefox(): boolean {
    return (navigator.userAgent.indexOf("Firefox") !== -1
        || navigator.userAgent.indexOf("FxiOS") !== -1) && navigator.userAgent.indexOf("Chrome") === -1;
}

export function isSafari(): boolean {
    let firefox = isFirefox();
    let safari = navigator.userAgent.indexOf("Safari") > -1;
    let chrome = navigator.userAgent.indexOf("Chrome") > -1;
    if (chrome || firefox) {
        safari = false;
    }
    return safari;
}

// Helpers to wrap iterators, to wrap all values in a function or to filter them
export function* mapIterator<T, U>(iter: Iterable<T>, func: (value: T) => U): Generator<U, void, unknown> {
    for (let value of iter) {
        yield func(value);
    }
}

export function* filterIterator<T>(iter: Iterable<T>, func: (value: T) => boolean): Generator<T, void, unknown> {
    for (let value of iter) {
        if (func(value)) {
            yield value;
        }
    }
}

// Used so that a value or a function can be used anywhere
// If the value is a function, it will call it at most maxIter (default 32) times
export function resolveFuncValue<T>(value: T | ((...args: any[]) => T), options: ResolveFuncValueOptions = {}): T {
    const {maxIter = 32, args = null, allowUnresolved = false} = options;
    let currentValue = value;
    let iterations = maxIter;
    
    while (iterations > 0 && isFunction(currentValue)) {
        currentValue = currentValue(...(args || []));
        iterations -= 1;
    }
    if (!allowUnresolved && iterations === 0) {
        console.error("Failed to resolve value to a non-function");
    }
    return currentValue as T;
}
