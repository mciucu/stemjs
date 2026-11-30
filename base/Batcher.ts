import {Dispatchable} from "./Dispatcher";
import {RateLimiter} from "./RateLimiter";

type BatchProcessor<T> = (batch: T[]) => Promise<void>;

export class Batcher<T> extends Dispatchable {
    queue: T[] = [];
    processBatch: BatchProcessor<T>;
    timeout: number;
    maxBatchSize: number;
    // The batch handled `timeout` ms after its first value, unless it fills before
    private readonly waiting = new RateLimiter(() => void this.handleBatch());

    constructor(processBatch: BatchProcessor<T>, {timeout = 20, maxBatchSize = 64}: {timeout?: number; maxBatchSize?: number} = {}) {
        super();
        this.processBatch = processBatch;
        this.timeout = timeout;
        this.maxBatchSize = maxBatchSize;
    }

    async handleBatch(): Promise<void> {
        this.waiting.cancel();
        const {queue} = this;
        this.queue = [];
        await this.processBatch(queue);
    }

    // TODO make this async, and have processBatch be an async [] => []
    process(value: T): void {
        this.queue.push(value);
        if (this.queue.length === this.maxBatchSize) {
            this.handleBatch().then();
        } else if (!this.waiting.pending) {
            this.waiting.schedule(this.timeout);
        }
    }
}
