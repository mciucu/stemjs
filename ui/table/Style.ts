import {StyleSheet, type StyleRuleObject} from "../Style";
import {styleRule} from "../../decorators/Style";

export class TableStyle extends StyleSheet {
    // Subclasses override this with their own partial rule
    cellStyle: StyleRuleObject = {
        padding: 8,
        lineHeight: "1.42857143",
        verticalAlign: "top",
        borderTop: "1px solid #ddd",
    };

    @styleRule
    thead = {
        borderBottom: "2px solid #ddd",
        borderTop: 0,
    }

    // A function, so it reads the cellStyle a subclass sets once its constructor has run
    @styleRule
    container = () => ({
        width: "100%",
        maxWidth: "100%",
        marginBottom: 20,
        borderSpacing: 0,
        borderCollapse: "collapse",
        ">*>*>td,th": this.cellStyle,
    });

    @styleRule
    tableStripped = {
        ">tbody>tr:nth-of-type(odd)": {
            backgroundColor: "#f5f5f5",
        }
    };

    @styleRule
    tableRow = {
        // Available for overwriting
    }
}
