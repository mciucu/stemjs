import {UI, type UIChild} from "../UIBase";
import {Button} from "./Button";
import {SimpleStyledElement, type SimpleStyledElementOptions} from "../SimpleElements";
import {Orientation, type OrientationType} from "../Constants";
import {registerStyle} from "../Style";
import {ButtonGroupStyle, RadioButtonGroupStyle} from "./ButtonStyle";
import {NodeAttributes} from "../NodeAttributes";

export interface ButtonGroupOptions extends SimpleStyledElementOptions {
    orientation?: OrientationType;
}

export interface RadioButtonGroupOptions<T = any> extends SimpleStyledElementOptions {
    givenOptions: T[];
    index?: number;
}

// What setIndex dispatches, so a listener does not have to restate it
export interface RadioButtonGroupSetIndex<T = any> {
    index: number;
    oldIndex: number;
    value: T;
    oldValue: T;
}

@registerStyle(ButtonGroupStyle)
export class ButtonGroup extends SimpleStyledElement<ButtonGroupOptions> {
    getDefaultOptions(): Partial<ButtonGroupOptions> {
        return {
            orientation: Orientation.HORIZONTAL,
        };
    }

    extraNodeAttributes(attr: NodeAttributes): void {
        attr.addClass(this.styleSheet.Orientation(this.options.orientation!));
    }
}

@registerStyle(RadioButtonGroupStyle)
export class RadioButtonGroup<T = any> extends SimpleStyledElement<RadioButtonGroupOptions<T>> {
    // No initializers: they would overwrite what setOptions set
    declare private index: number;
    declare private givenIndex?: number; // The index option as last given

    // A parent's redraw gives the same index again, which must not undo the user's choice since
    setOptions(options: RadioButtonGroupOptions<T>): void {
        super.setOptions(options);
        const index = this.options.index || 0; // TODO @cleanup This should be an input type
        if (index !== this.givenIndex || this.index >= this.options.givenOptions.length) {
            this.index = this.givenIndex = index;
        }
    }

    render(): UIChild {
        return this.options.givenOptions.map(
            (option, index) => <Button
                key={index}
                onClick={() => this.setIndex(index)}
                size={this.getSize()}
                label={option.toString()}
                level={this.getLevel()}
                className={this.index === index ? "active" : ""}
            />
        );
    }

    getIndex(): number {
        return this.index;
    }

    getValue(): T {
        return this.options.givenOptions[this.index];
    }

    setIndex(index: number): void {
        this.dispatch("setIndex", {
            index: index,
            oldIndex: this.index,
            value: this.options.givenOptions[index],
            oldValue: this.options.givenOptions[this.index]
        });
        this.index = index;
        this.redraw();
    }
}


