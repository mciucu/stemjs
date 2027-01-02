// A @styleClass sheet makes a rule of every field that holds a plain object, so each reads as the class name it makes,
// however it is written, and every other field as what it is.

import {keyframesRule, registerStyle, styleClass, styleData, styleRule, type StyleRuleObject, StyleSheet} from "../../../ui/Style";
import {UIElement} from "../../../ui/UIBase";

const centered = (): StyleRuleObject => ({display: "flex", alignItems: "center"});
// Typed as the object it answers, which says nothing of a rule
const padded = (padding: number) => ({padding});

@styleClass
class CardStyle extends StyleSheet {
    gap = 8;
    unit = "px";
    card = {padding: this.gap};
    row = centered();
    cell = padded(this.gap);
    widthOf = (columns: number) => columns * this.gap;
    sizes = [1, 2];
    @styleData
    font = {family: "mono", size: 13};
    @styleRule
    late = () => ({fontFamily: this.font.family});
    @keyframesRule
    spin = {to: {transform: "rotate(360deg)"}};
    // Inside the sheet a rule is read for its name alone: an object other rules take from is marked @styleData
    nested = {
        ...this.font,
        [`.${this.row}`]: {animationName: this.spin, width: this.widthOf(this.sizes.length)},
    };
    // @ts-expect-error
    spreadsLiteral = {...this.card};
    // @ts-expect-error
    spreadsCall = {...this.row};
    // @ts-expect-error
    readsLiteral = {padding: this.card.padding};
    // @ts-expect-error
    readsCall = {padding: this.cell.padding};
}

@registerStyle(CardStyle)
class Card extends UIElement {
    names(): string[] {
        const {styleSheet} = this;
        return [styleSheet.card, styleSheet.row, styleSheet.cell, styleSheet.late, styleSheet.spin];
    }

    plain(): number {
        const {styleSheet} = this;
        const family: string = styleSheet.font.family;
        const sizes: number[] = styleSheet.sizes;
        const unit: string = styleSheet.unit;
        return styleSheet.gap + styleSheet.widthOf(2) + sizes.length + family.length + unit.length;
    }

    wrong(): void {
        const {styleSheet} = this;
        // A rule is no object to read a style off, written as a literal or as a call
        // @ts-expect-error
        styleSheet.card.padding;
        // @ts-expect-error
        styleSheet.cell.padding;
        // What holds no object stays what it is
        // @ts-expect-error
        const gap: string = styleSheet.gap;
        // @ts-expect-error
        const sizes: string = styleSheet.sizes;
        // @ts-expect-error
        const font: string = styleSheet.font;
        // @ts-expect-error
        styleSheet.missing;
    }
}

// Said of each class: a subclass says it for its own fields, and a base's rule it writes again with another shape is no
// mismatched override
@styleClass
class WideCardStyle extends CardStyle {
    card = {margin: "auto"};
    row = {display: "grid"};
    cell = centered();
    wide = padded(4);
}

// A subclass that doesn't say it: its fields are what they are written as
class LooseCardStyle extends WideCardStyle {
    shared = {color: "red"};
}

// One may still write a base's rule as an object
export class RewrittenCardStyle extends CardStyle {
    card = {margin: 0};
    row = {display: "block"};
}

@registerStyle(LooseCardStyle)
export class LooseCard extends Card {
    names(): string[] {
        const {styleSheet} = this;
        return [styleSheet.card, styleSheet.row, styleSheet.cell, styleSheet.wide, styleSheet.shared.color];
    }

    wrong(): void {
        // @ts-expect-error
        this.styleSheet.wide.padding;
        // @ts-expect-error
        const shared: string = this.styleSheet.shared;
    }
}

// A sheet a function builds takes the same, declared beside it
export function makeBadgeStyle(color: string) {
    @styleClass
    class BadgeStyle extends StyleSheet {
        size = 6;
        badge = {color};
        dot = padded(this.size);
    }

    return BadgeStyle;
}

const RedBadgeStyle = makeBadgeStyle("red");

@registerStyle(RedBadgeStyle)
export class Badge extends UIElement {
    names(): string[] {
        return [this.styleSheet.badge, this.styleSheet.dot];
    }

    size(): number {
        // @ts-expect-error
        this.styleSheet.dot.padding;
        return this.styleSheet.size;
    }
}
