import {type ElementOptions, TextUIElement, UI, type PartialOptions} from "../UIBase";
import {NodeAttributes} from "../NodeAttributes";
import {RateLimiter} from "../../base/RateLimiter";

export interface TemporaryMessageAreaOptions {
    value?: string;
    margin?: number;
}

export class TemporaryMessageArea extends UI.Primitive("span") {
    declare options: ElementOptions<TemporaryMessageAreaOptions>;
    // The message cleared once it has shown its time
    private readonly clearing = new RateLimiter(() => this.clear());
    textElement: TextUIElement;

    getDefaultOptions() {
        return {
            margin: 10
        } as PartialOptions<TemporaryMessageArea>;
    }

    render() {
        return [<UI.TextElement ref="textElement" value={this.options.value || ""}/>];
    }

    extraNodeAttributes(attr: NodeAttributes): void {
        attr.setStyle({
            marginLeft: this.options.margin,
            marginRight: this.options.margin,
        });
    }

    setValue(value: string): void {
        this.options.value = value;
        this.textElement.setValue(value);
    }

    setColor(color: string): void {
        this.setStyle("color", color);
    }

    showMessage(message: string, color: string = "black", displayDuration: number = 2000): void {
        this.setColor(color);
        this.clear();
        this.setValue(message);
        if (displayDuration) {
            this.addCleanupJob(this.clearing);
            this.clearing.schedule(displayDuration);
        }
    }

    clear(): void {
        this.setValue("");
        this.clearing.cancel();
    }
}
