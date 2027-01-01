import {type PartialOptions, UI, type UIChild} from "../UIBase";
import {styleRule, StyleSheet, registerStyle} from "../Style";
import {isLocalUrl, isString, trimLocalUrl} from "../../base/Utils";
import {Router} from "../Router";

interface LinkOptions {
    // Custom properties not on HTMLAnchorElement
    newTab?: boolean;  // Custom property to automatically set target="_blank"
    value?: UIChild;   // Rendered as the link's content, so anything renderable
    label?: UIChild;   // Same, and the one used when value is absent
    // Note: href, target, etc. are inherited from Partial<HTMLAnchorElement>
}

// The text fields this replaces on an invalid URL, across every element that carries one
interface UrlBearingOptions extends LinkOptions {
    alt?: string;
    [key: string]: any;
}

// Whether a browser would open the url with one of the protocols, or it is relative, which may hold a colon too (/search?at=10:30)
export function hasAllowedProtocol(url: string, allowedProtocols: string[]): boolean {
    if (!url.includes(":")) {
        return true;
    }
    try {
        return allowedProtocols.includes(new URL(url, document.baseURI).protocol);
    } catch {
        return false;
    }
}

// The options as they are, or a copy saying the url is invalid where no link should open it
export function sanitizeUrlFromOptions<T extends UrlBearingOptions>(options: T, key: string): T {
    const rawURL = options[key];

    if (!rawURL || hasAllowedProtocol(rawURL, ["http:", "https:", "mailto:", "tel:"])) {
        return options;
    }

    console.error("Invalid URL", rawURL);
    const message = "[Invalid URL]";
    return {...options, [key]: "", value: message, label: message, alt: message};
}


export class LinkStyle extends StyleSheet {
    @styleRule
    container = {
        cursor: "pointer",
    }
}

@registerStyle(LinkStyle)
export class Link<ExtraOptions = {}> extends UI.Primitive("a")<LinkOptions & ExtraOptions, HTMLAnchorElement> {
    getDefaultOptions(options?: PartialOptions<Link>): PartialOptions<Link> {
        return {
            newTab: false,
        }
    }

    setOptions(options: this["options"]): this["options"] {
        options = sanitizeUrlFromOptions(options, "href");

        super.setOptions(options);

        if (this.options.newTab) {
            this.options.target = "_blank";
        }

        return options;
    }

    render() {
        const {value, label} = this.options;

        return value || label || super.render();
    }

    changeRouteInternal(): void {
        // TODO Only if Router.Global exists?
        Router.changeURL(trimLocalUrl(this.options.href));
    }

    onMount(): void {
        this.addClickListener((event: MouseEvent) => {
            const {href, newTab, target} = this.options;

            const specialKeyPressed = event.shiftKey || event.ctrlKey || event.metaKey;
            const unroutable = !href || href.startsWith("#") || !isLocalUrl(href); // "#part" is a place in this page

            if (specialKeyPressed || unroutable || newTab || (target && target !== "_self")) {
                // Leave it to the browser
                return;
            }

            event.preventDefault();
            event.stopPropagation();

            this.changeRouteInternal();
        });
    }
}
