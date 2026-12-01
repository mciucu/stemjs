// TODO: This class is incomplete for horizontal orientation and more than 2 panels.

import {type ElementOptions, UI, UIElement, type UIChild, type NodeAttributes} from "../UIBase";
import {registerStyle} from "../Style";
import {unwrapArray} from "../../base/Utils";
import {DividerBar, SectionDivider, type SectionDividerOptions, type SectionDividerPanel, type SectionDividerPanelOptions} from "./SectionDivider";
import {TitledDividerStyle} from "./Style";
import {Orientation, type OrientationType} from "../Constants";
import {FAIcon} from "../FontAwesome";



@registerStyle(TitledDividerStyle)
class TitledSectionDividerBar extends DividerBar {
    declare leftButton?: UIElement;
    declare rightButton?: UIElement;

    render() {
        if (this.options.orientation === Orientation.VERTICAL) {
            return [

                <FAIcon icon="ellipsis-h" className={this.styleSheet.verticalDots} />,

            ]
        }

        return [
            <div><FAIcon ref="rightButton" icon="caret-right" className={this.styleSheet.arrowButton}/></div>,
            <div><FAIcon icon="bars" className={this.styleSheet.horizontalDots}/></div>,
            <div><FAIcon ref="leftButton" icon="caret-left" className={this.styleSheet.arrowButton} /></div>,
        ];
    }

    onMount() {
        super.onMount();
        this.leftButton.addNodeListener("mousedown", (event) => {
            event.stopPropagation();
        });
        this.leftButton.addClickListener(() => {
            this.dispatch("collapsePrevious");
        });
        this.rightButton.addNodeListener("mousedown", (event) => {
            event.stopPropagation();
        });
        this.rightButton.addClickListener(() => {
            this.dispatch("collapseNext");
        })
    }
}


interface TitledSectionDividerOptions extends SectionDividerOptions {
    collapsedSize?: number;
}

// The children given to a TitledSectionDivider, before each is wrapped in a BarCollapsePanel
interface TitledPanel extends UIElement<any, any, any> {
    options: ElementOptions<{title?: UIChild; collapsed?: boolean; size?: number}>;
}

interface BarCollapsePanelOptions extends SectionDividerPanelOptions {
    // Exactly one, which the divider wraps and this panel reads its size and collapsed state off
    children?: TitledPanel[];
    orientation?: OrientationType;
    collapsedSize?: number;
    title?: UIChild;
}

@registerStyle(TitledDividerStyle)
class BarCollapsePanel extends UI.Element<BarCollapsePanelOptions> {
    declare parent?: TitledSectionDivider;
    declare collapsed?: boolean;
    declare collapsedBarTitle?: UIElement;

    extraNodeAttributes(attr: NodeAttributes) {
        const panelChild = (this.options.children || [])[0];
        attr.addClass(this.styleSheet.barCollapsePanel);
        let panelSize = panelChild.options.size;
        if (this.collapsed) {
            attr.addClass(this.styleSheet.hiddenContent);
            panelSize = this.options.collapsedSize;
        }
        if (panelSize) {
            if (this.options.orientation === Orientation.VERTICAL) {
                attr.setStyle("height", panelSize);
            } else {
                attr.setStyle("width", panelSize);
            }
        }

        if (this.options.orientation === Orientation.VERTICAL) {
            attr.setStyle("width", "100%");
        } else {
            attr.setStyle("height", "100%");
        }
    }

    getChildrenToRender() {
        this.collapsed = (this.options.children || [])[0].options.collapsed;
        const isFirst = this.parent.panels.indexOf(this) === 0;
        const isLast = this.parent.panels.indexOf(this) === this.parent.panels.length - 1;
        const firstCaret = isLast ? "left" : "right";
        const lastCaret = isFirst ? "right" : "left";
        return [
            this.render(),
            <div ref="collapsedBarTitle" style={{display: this.collapsed ? "flex": " none"}}
                 className={this.styleSheet.collapsedBarTitle}>
                <div><FAIcon icon={"caret-" + firstCaret}/></div>
                <div>
                    <div>
                        {this.options.title}
                    </div>
                </div>
                <div><FAIcon icon={"caret-" + lastCaret}/></div>
            </div>
        ]
    }

    toggle() {
        if (this.collapsed) {
            this.collapsed = false;
            this.removeClass(this.styleSheet.hiddenContent);
            this.collapsedBarTitle.setStyle("display", "none");
        } else {
            this.collapsed = true;
            this.collapsedBarTitle.setStyle("display", "flex");
            setTimeout(() => {
                this.addClass(this.styleSheet.hiddenContent);
            }, 100)

        }
    }

    onMount() {
         this.collapsedBarTitle.addClickListener(() => {
             this.dispatch("expand");
         });
         this.addListener("resize", () => {
             for (const child of unwrapArray<UIElement>(this.render())) {
                 child.dispatch("resize");
             }
         })
    }
}


@registerStyle(TitledDividerStyle)
export class TitledSectionDivider extends SectionDivider<TitledSectionDividerOptions> {
    declare panels: BarCollapsePanel[];

    getDefaultOptions(): Partial<TitledSectionDividerOptions> {
        return {
            ...super.getDefaultOptions(),
            collapsedSize: 40,
            autoCollapse: true,
        };
    }

    getDividerBarClass() {
        return TitledSectionDividerBar;
    }

    setDimension(element: SectionDividerPanel, size: number | string) {
        if (this.getOrientation() === Orientation.HORIZONTAL) {
            element.setWidth(size);
        } else {
            element.setHeight(size);
        }
    }

    collapseChild(index: number) {
        if (this.clearListeners) {
            this.clearListeners();
        }

        this.addClass(this.styleSheet.paddingRemoved);
        this.addClass(this.styleSheet.animatedSectionDivider);

        let parentSize = this.getDimension(this);
        let child = this.panels[index];

        let childSize = this.getDimension(child);
        this.uncollapsedSizes.set(child, childSize);

        let unCollapsedCount = -1;
        for (let panel of this.panels) {
            if (!panel.collapsed && !panel.options.fixed) {
                unCollapsedCount += 1;
            }
        }

        this.setDimension(child, this.options.collapsedSize);
        child.toggle();

        for (let panel of this.panels) {
            if (!panel.collapsed && !panel.options.fixed) {
                this.setDimension(panel, (this.getDimension(panel) + (childSize - this.options.collapsedSize)/ unCollapsedCount) * 100
                                  / parentSize + "%");
            }
        }

        setTimeout(() => {
            this.removeClass(this.styleSheet.animatedSectionDivider);
            this.recalculateDimensions();
        }, this.styleSheet.transitionTime * 1000);
    }

    expandChild(index: number) {
        this.removeClass(this.styleSheet.paddingRemoved);
        this.addClass(this.styleSheet.animatedSectionDivider);

        let parentSize = this.getDimension(this);
        let child = this.panels[index];

        let unCollapsedCount = 1;
        for (let panel of this.panels) {
            if (!panel.collapsed && !panel.options.fixed) {
                unCollapsedCount += 1;
            }
        }

        let childSize = this.uncollapsedSizes.get(child);
        child.toggle();


        for (let panel of this.panels) {
            if (this.getDimension(panel) && !panel.options.fixed) {
                this.setDimension(panel, (this.getDimension(panel) - (childSize - this.options.collapsedSize)/ (unCollapsedCount - 1)) * 100
                                  / parentSize + "%");
            }
        }

        this.setDimension(child, childSize * 100 / parentSize + "%");


        setTimeout(() => {
            this.removeClass(this.styleSheet.animatedSectionDivider);
            this.recalculateDimensions();
        }, this.styleSheet.transitionTime * 1000);
    }


    getChildrenToRender() {
        const children = [];
        this.dividers = [];
        this.panels = [];
        const DividerBarClass = this.getDividerBarClass();

        for (const child of unwrapArray<TitledPanel>(this.render())) {
            if (child.options.collapsed) {
                this.addClass(this.styleSheet.paddingRemoved);
            }
            if (this.panels.length) {
                let divider = <DividerBarClass orientation={this.getOrientation()} />;
                children.push(divider);
                this.dividers.push(divider);
            }
            // Its one child written as the array the panel holds, as its children are typed
            const wrappedChild = <BarCollapsePanel orientation={this.options.orientation} collapsedSize={this.options.collapsedSize}
                                                   title={child.options.title || "..."}>{[child]}</BarCollapsePanel>;
            children.push(wrappedChild);
            this.panels.push(wrappedChild);
        }
        return children;
    }

    onMount() {
        super.onMount();
        for (let i = 0; i < this.panels.length; i += 1) {
            const panel = this.panels[i];
            this.attachListener(panel, "expand", () => {
                this.uncollapsedSizes.set(panel, this.getDimension(this) / this.panels.length);
                this.expandChild(i);
            });
        }
        for (let i = 0; i < this.dividers.length; i += 1) {
            this.attachListener(this.dividers[i], "collapseNext", () => this.collapseChild(i + 1));
            this.attachListener(this.dividers[i], "collapsePrevious", () => this.collapseChild(i));
        }
    }
}