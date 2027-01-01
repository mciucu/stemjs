// Primitive utils for wrapping browser info

type BrowserName = "Opera" | "Firefox" | "Safari" | "Internet Explorer" | "Edge" | "Chrome" | "Unknown";
type CoordinateReference = "client" | "page" | "screen";
type CoordinateAxis = "X" | "Y";
type CoordinateKey = `${CoordinateReference}${CoordinateAxis}`;

// A vendor's own, which no standard has and so the DOM lib doesn't declare
declare global {
    interface Navigator {
        msMaxTouchPoints?: number;
    }
}

interface TouchEvent extends Event {
    touches: TouchList;
    originalEvent?: TouchEvent;
}

// Partial<Event>, not Event: a Touch carries the same coordinates but is not itself an event
interface EventWithCoordinates extends Partial<Event> {
    clientX?: number;
    clientY?: number;
    pageX?: number;
    pageY?: number;
    screenX?: number;
    screenY?: number;
    touches?: TouchList;
    originalEvent?: EventWithCoordinates;
}

export function isTouchDevice(): boolean {
    return !!(("createTouch" in window.document) ||
        (navigator.maxTouchPoints > 0) ||
        (navigator.msMaxTouchPoints > 0) ||
        ("ontouchstart" in window));
}

export function isMobileDevice(): boolean {
    const mobileDevices = ["Android", "webOS", "iPad", "iPhone", "iPod", "BlackBerry", "Windows Phone"];
    for (let device of mobileDevices) {
        if (navigator.userAgent.indexOf(device) !== -1) {
            return true;
        }
    }
    return false;
}

export function isLandscape(): boolean {
    if (!isMobileDevice()) {
        return window.innerWidth > window.innerHeight;
    }

    const width = (isMobileDevice() && window.screen?.width) ||  window.innerWidth;
    const height = (isMobileDevice() && window.screen?.height) ||  window.innerHeight;

    return width > height || height < 380;
}

export function getEventTouchIdentifier(event: TouchEvent): number {
    return Math.min(...Array.from(event.touches).map(touch => touch.identifier));
}

export function getEventTouch(event: TouchEvent): Touch | undefined {
    const identifier = getEventTouchIdentifier(event);
    return Array.from(event.touches).find(touch => touch.identifier === identifier);
}

export function getEventCoord(event: EventWithCoordinates, axis: CoordinateAxis, reference: CoordinateReference = "client"): number | undefined {
    const coordName: CoordinateKey = `${reference}${axis}`;
    // Against null, not truthiness: a touch on the left or top edge is at 0
    if (event[coordName] != null) {
        return event[coordName];
    }
    if (event.touches) {
        const touch = getEventTouch(event as TouchEvent);
        return touch ? touch[coordName] : undefined;
    }
    if (event.originalEvent) {
        return getEventCoord(event.originalEvent, axis, reference);
    }

    console.warn("Couldn't find coordinates for event. Maybe wrong reference point? (client/page/screen)");
    return undefined;
}

export function getEventX(event: EventWithCoordinates, reference: CoordinateReference = "client"): number | undefined {
    return getEventCoord(event, "X", reference);
}

export function getEventY(event: EventWithCoordinates, reference: CoordinateReference = "client"): number | undefined {
    return getEventCoord(event, "Y", reference);
}

export function getBrowser(): BrowserName {
    const {userAgent} = navigator;
    // Opera and Edge name Chrome too, and Chrome names Safari, so each is looked for before the one it names
    if (/ OPR\/|Opera/.test(userAgent)) {
        return "Opera";
    }
    if (/Edge?\/|EdgA\/|EdgiOS\//.test(userAgent)) {
        return "Edge";
    }
    if (/Firefox\//.test(userAgent)) {
        return "Firefox";
    }
    if (/Chrome\//.test(userAgent)) {
        return "Chrome";
    }
    if (/Safari\//.test(userAgent)) {
        return "Safari";
    }
    if (/MSIE |Trident\//.test(userAgent)) {
        return "Internet Explorer";
    }
    return "Unknown";
}

const supportsEventCache = new Map<string, boolean>();
export function supportsEvent(eventName: string): boolean {
    if (!supportsEventCache.has(eventName)) {
        const element = document.createElement("div");
        const onEventName = "on" + eventName;
        let isSupported = (onEventName in element);
        if (!isSupported) {
            element.setAttribute(onEventName, "return;");
            isSupported = typeof element[onEventName] === "function";
        }
        supportsEventCache.set(eventName, isSupported);
    }
    return supportsEventCache.get(eventName)!;
}

// TODO This object is deprecated, use the functions in this file directly instead.
export const Device = {
    isTouchDevice,
    isMobileDevice,
    isLandscape,
    getEventTouchIdentifier,
    getEventTouch,
    getEventCoord,
    getEventX,
    getEventY,
    getBrowser,
    supportsEvent,
};
