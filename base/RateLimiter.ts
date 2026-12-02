// A call held to a rate, both a throttler and a debouncer, the call given once, as the limiter is made: schedule() asks for it,
// flush() makes the one waited for at once, cancel() lets it go, cleanup() cancels (so an element's cleanup jobs take it).
//   - debounce (ms): the call waits for the asks to stop this long, each ask waiting again
//   - throttle (ms): at least this long between two calls; or RateLimiter.ON_ANIMATION_FRAME, once a frame, before the next draw
//   - both: a call once the asks pause, and at the latest a throttle after the one before (a live search asking a backend)
//   - dropThrottled: an ask the throttle would hold back is dropped instead
//   - leading (default true): false, the first ask waits the throttle too, and the asks while it waits join it (a grace, a batch)
//   - unref: in Node, a call waiting doesn't keep the process alive
// An ask while a call waits doesn't set another timer: it moves when the waiting one is due, which waits on when it comes early.

export interface RateLimiterOptions {
    debounce?: number;
    throttle?: number | typeof RateLimiter.ON_ANIMATION_FRAME;
    dropThrottled?: boolean;
    leading?: boolean;
    unref?: boolean;
}

export class RateLimiter {
    static readonly ON_ANIMATION_FRAME = Symbol("ON_ANIMATION_FRAME");

    readonly debounce?: number;
    readonly throttle?: number | typeof RateLimiter.ON_ANIMATION_FRAME;
    readonly dropThrottled: boolean;
    readonly leading: boolean;
    readonly unref: boolean;
    private lastCallTime = 0;
    // What waits: a timer, with when it fires and when the call is due by the asks since, or a frame
    private timer: ReturnType<typeof setTimeout> | null = null;
    private timerAt = 0;
    private due = 0;
    private frame: number | null = null;

    constructor(private readonly call: () => void, {debounce, throttle, dropThrottled = false, leading = true, unref = false}: RateLimiterOptions = {}) {
        this.debounce = debounce;
        this.throttle = throttle;
        this.dropThrottled = dropThrottled;
        this.leading = leading;
        this.unref = unref;
    }

    // Whether a call is waited for
    get pending(): boolean {
        return this.timer !== null || this.frame !== null;
    }

    // Asks for the call; debounce: this ask's own, in the place of the one the limiter was made with
    schedule(debounce = this.debounce): void {
        if (this.throttle === RateLimiter.ON_ANIMATION_FRAME) {
            this.frame ??= requestAnimationFrame(() => {
                this.frame = null;
                this.run();
            });
            return;
        }
        if (!this.leading && this.timer !== null) {
            return;
        }
        const now = Date.now();
        const delay = this.delayAt(now, debounce);
        if (this.dropThrottled) {
            this.cancel();
            if (delay === 0) {
                this.run();
            }
            return;
        }
        this.due = now + delay;
        // Allowing a ms of error in the time read
        if (this.timer !== null && this.timerAt <= this.due + 1) {
            return;
        }
        this.wait(delay);
    }

    // The call waited for, made now; nothing where none is waited for
    flush(): void {
        if (this.pending) {
            this.cancel();
            this.run();
        }
    }

    cancel(): void {
        if (this.timer !== null) {
            clearTimeout(this.timer);
            this.timer = null;
        }
        if (this.frame !== null) {
            cancelAnimationFrame(this.frame);
            this.frame = null;
        }
    }

    cleanup(): void {
        this.cancel();
    }

    // How long a call asked for now waits: the rest of the throttle since the last call (all of it, not leading), and at most the
    // debounce
    private delayAt(now: number, debounce: number | undefined): number {
        const rest = (throttle: number) => (this.leading ? Math.max(this.lastCallTime + throttle - now, 0) : throttle);
        const throttled = typeof this.throttle === "number" ? rest(this.throttle) : null;
        return debounce === undefined ? throttled ?? 0 : Math.min(throttled ?? debounce, debounce);
    }

    private wait(delay: number) {
        if (this.timer !== null) {
            clearTimeout(this.timer);
        }
        this.timerAt = Date.now() + delay;
        this.timer = setTimeout(() => {
            this.timer = null;
            const now = Date.now();
            // An ask since moved the call later: it waits on, allowing a ms of error in the time read
            if (now + 1 < this.due) {
                this.wait(this.due - now);
            } else {
                this.run();
            }
        }, delay);
        if (this.unref) {
            // A browser's timer is a number, with no unref
            const timer: unknown = this.timer;
            (timer as {unref?: () => void}).unref?.();
        }
    }

    private run() {
        this.lastCallTime = Date.now();
        this.call();
    }
}
