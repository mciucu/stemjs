// A getter run once per object, on its first read, as Python's cached_property: the value is then kept on the object, and deleting it there runs the getter again
export function cached<T>(target: object, key: string | symbol, descriptor: TypedPropertyDescriptor<T>): TypedPropertyDescriptor<T> {
    const {get, set, enumerable} = descriptor;
    if (!get || set) {
        throw new Error(`${String(key)}: @cached takes a getter without a setter`);
    }
    return {
        configurable: true,
        enumerable,
        get(this: object): T {
            const value = get.call(this);
            Object.defineProperty(this, key, {configurable: true, enumerable, writable: false, value});
            return value;
        },
    };
}
