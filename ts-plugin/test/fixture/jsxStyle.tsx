// A component tag and a style rule in one file: the tag's assertion puts a helper ahead of the declarations appended for the
// rule, which still map back to it (transform.test.js)

import {styleRule, StyleSheet, registerStyle} from "../../../ui/Style";
import {UI, UIElement} from "../../../ui/UIBase";

class BadgeStyle extends StyleSheet {
    @styleRule
    badge = {
        color: "green",
    };
}

@registerStyle(BadgeStyle)
class Badge extends UIElement {
    badged(): string {
        return this.styleSheet.badge;
    }
}

export const badge = <Badge/>;
export {UI};
