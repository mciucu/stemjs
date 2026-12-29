const UINT32_RANGE = 2 ** 32;

// Seeded pseudorandom generator: the same seed always gives the same sequence. Not cryptographically secure.
// The algorithm is sfc32, from PractRand (public domain).
export class RandGen {
    static readonly instance = new RandGen();

    private a = 0;
    private b = 0;
    private c = 0;
    private counter = 1;

    // Number seeds are mixed in as text too, so that consecutive seeds give unrelated sequences
    constructor(seed: number | string = Date.now() ^ Math.floor(100000 * Math.random())) {
        const text = String(seed);
        for (let i = 0; i < text.length; i++) {
            this.a ^= text.charCodeAt(i);
            this.nextInt();
        }
        for (let i = 0; i < 10; i++) {
            this.nextInt();
        }
    }

    // Uniform integer in [0, 2^32)
    nextInt(): number {
        const result = (this.a + this.b + this.counter) | 0;
        this.counter = (this.counter + 1) | 0;
        this.a = this.b ^ (this.b >>> 9);
        this.b = (this.c + (this.c << 3)) | 0;
        this.c = (((this.c << 21) | (this.c >>> 11)) + result) | 0;
        return result >>> 0;
    }

    // Uniform float in [0, 1)
    random(): number {
        return this.nextInt() / UINT32_RANGE;
    }

    // Uniform integer in [0, N), for N from 1 to 2^32
    rand(N: number): number {
        if (!(N >= 1 && N <= UINT32_RANGE)) {
            throw new RangeError(`rand(N) needs N from 1 to 2^32, not ${N}`);
        }
        for (;;) {
            const value = this.nextInt();
            const result = value % N;
            const groupStart = value - result;
            // Debias: 2^32 is rarely a multiple of N, so its last group of N values is incomplete. Values in that group are redrawn
            if (groupStart + N <= UINT32_RANGE) {
                return result;
            }
        }
    }

    hex(count: number = 8): string {
        let result = "";
        while (count > 0) {
            const charAvailable = 8;
            const hexStr = this.nextInt().toString(16).padStart(charAvailable, "0");
            const charTaken = Math.min(charAvailable, count);
            count -= charTaken;
            result += hexStr.substring(0, charTaken);
        }
        return result;
    }

    // Throws if there are no elements
    pick<T>(elements: readonly T[]): T {
        const poz = this.rand(elements.length);
        return elements[poz];
    }

    // Returns a shuffled copy (Fisher-Yates)
    shuffled<T>(elements: readonly T[]): T[] {
        const result = [...elements];
        for (let i = result.length - 1; i > 0; i--) {
            const other = this.rand(i + 1);
            [result[i], result[other]] = [result[other], result[i]];
        }
        return result;
    }

    // TODO Should probably have a decorator that creates an instance and adds all static methods
    static random(): number {
        return this.instance.random();
    }

    static nextInt(): number {
        return this.instance.nextInt();
    }

    static rand(N: number): number {
        return this.instance.rand(N);
    }

    static hex(count?: number): string {
        return this.instance.hex(count);
    }

    static pick<T>(elements: readonly T[]): T {
        return this.instance.pick(elements);
    }

    static shuffled<T>(elements: readonly T[]): T[] {
        return this.instance.shuffled(elements);
    }
}
