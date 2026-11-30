import {Ajax} from "../../base/Ajax";
import {type FetchOptions} from "../../base/Fetch";
import {RateLimiter} from "../../base/RateLimiter";
import {ActionStatus} from "../Constants";
import {StateButton} from "./StateButton";

export interface AjaxButtonOptions {
    ajaxHandler?: typeof Ajax;
    resetToDefaultTimeout?: number;
}

// TODO @types rename to RequestButton, remove Ajax references
export class AjaxButton extends StateButton<AjaxButtonOptions> {
    // Back to its first state a while after the last request ended (resetToDefaultTimeout)
    private readonly stateReset = new RateLimiter(() => this.setState(ActionStatus.INITIAL));

    // Installed on the prototype at the bottom of this file, each forwarding to the handler's own method
    declare fetch: typeof Ajax.fetch;
    declare request: typeof Ajax.request;
    declare get: typeof Ajax.get;
    declare post: typeof Ajax.post;
    declare getJSON: typeof Ajax.getJSON;
    declare postJSON: typeof Ajax.postJSON;

    getDefaultOptions(): Partial<AjaxButtonOptions> {
        return Object.assign(super.getDefaultOptions() || {}, {
            resetToDefaultTimeout: 1000
        });
    }

    getAjaxHandler() {
        return this.options.ajaxHandler || Ajax;
    }

    setAjaxHandler(ajaxHandler: typeof Ajax) {
        this.options.ajaxHandler = ajaxHandler;
    }

    clearResetTimeout() {
        this.stateReset.cancel();
    }

    scheduleStateReset() {
        this.stateReset.schedule(this.options.resetToDefaultTimeout ?? 0);
    }

    // TODO @types rename to makeRequest
    // Left open: the handler is indexed by a name the loop below also installs, which no signature describes
    ajax(methodName: string, ...args: any[]) {
        this.setState(ActionStatus.RUNNING);
        let ajaxPromise = this.getAjaxHandler()[methodName](...args);
        ajaxPromise.getPromise().then(
            (data: unknown) => {
                this.setState(ActionStatus.SUCCESS);
                this.scheduleStateReset();
            },
            (error: unknown) => {
                this.setState(ActionStatus.FAILED);
                this.scheduleStateReset();
            }
        );
        return ajaxPromise;
    }

    ajaxCall(data: FetchOptions["data"]) {
        return this.ajax("fetch", data);
    }
}

for (const methodName of ["fetch", "request", "get", "post", "getJSON", "postJSON"]) {
    (AjaxButton.prototype as any)[methodName] = function(this: AjaxButton, ...args: any[]) {
        return this.ajax(methodName, ...args);
    }
}
