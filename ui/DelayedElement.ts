import {ensure} from "../base/Require";
import {UIElement, type UIChild} from "./UIBase";

export const DelayedElement = <T extends new (...args: any[]) => UIElement<any, any, any, any>>(BaseClass: T) => class DelayedElement extends BaseClass {
    // Read by subclasses deciding what to render before the load lands
    protected _loaded: boolean = false;
    // The node onDelayedMount last ran for: an element mounted again has another
    private delayedMountNode?: HTMLElement | SVGElement;

    applyNodeAttributesNotLoaded(): void {
        super.applyNodeAttributes();
    }

    applyNodeAttributesLoaded(): void {
        super.applyNodeAttributes();
    }

    applyNodeAttributes(): void {
        if (!this._loaded) {
            return this.applyNodeAttributesNotLoaded();
        } else {
            return this.applyNodeAttributesLoaded();
        }
    }

    renderNotLoaded(): UIChild {
        return "Loading component...";
    }

    renderLoaded(): UIChild {
        return super.render();
    }

    render(): UIChild {
        if (!this._loaded) {
            return this.renderNotLoaded();
        } else {
            return this.renderLoaded();
        }
    }

    setLoaded(): void {
        if (this._loaded) {
            return;
        }
        this._loaded = true;
        if (!this.node) {
            return;
        }
        super.redraw();
        this.ensureDelayedMount();
    }

    ensureDelayedMount(): void {
        if (this.delayedMountNode !== this.node) {
            this.delayedMountNode = this.node;
            this.onDelayedMount();
        }
    }

    beforeRedrawNotLoaded(): void {
        // Implement here anything you might need
    }

    redrawNotLoaded(): boolean | void {
        this.beforeRedrawNotLoaded();
        // The previous code might have triggered a redraw, skip if that was the case
        if (!this._loaded) {
            return super.redraw();
        }
        return false;
    }

    redrawLoaded(): boolean | void {
        return super.redraw();
    }

    redraw(): boolean | void {
        if (!this._loaded) {
            return this.redrawNotLoaded();
        }
        return this.redrawLoaded();
    }

    onMount(): void {
        // Loaded before it was mounted, or mounted again: no load is on its way to run it
        if (this._loaded) {
            this.ensureDelayedMount();
        }
    }

    onDelayedMount(): void {
        super.onMount();
    }
};

export const ScriptDelayedElement = <T extends new (...args: any[]) => UIElement<any, any, any, any>>(BaseClass: T, scripts?: string | string[]) => class ScriptDelayedElement extends DelayedElement(BaseClass) {
    beforeRedrawNotLoaded(): void {
        ensure(scripts, () => {
            this.setLoaded();
        });
    }
};
