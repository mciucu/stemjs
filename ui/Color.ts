export const COLORS_BY_NAME: {[key: string]: string} = {
    aliceblue: "#f0f8ff",
    antiquewhite: "#faebd7",
    aqua: "#00ffff",
    aquamarine: "#7fffd4",
    azure: "#f0ffff",
    beige: "#f5f5dc",
    bisque: "#ffe4c4",
    black: "#000000",
    blanchedalmond: "#ffebcd",
    blue: "#0000ff",
    blueviolet: "#8a2be2",
    brown: "#a52a2a",
    burlywood: "#deb887",
    cadetblue: "#5f9ea0",
    chartreuse: "#7fff00",
    chocolate: "#d2691e",
    coral: "#ff7f50",
    cornflowerblue: "#6495ed",
    cornsilk: "#fff8dc",
    crimson: "#dc143c",
    cyan: "#00ffff",
    darkblue: "#00008b",
    darkcyan: "#008b8b",
    darkgoldenrod: "#b8860b",
    darkgray: "#a9a9a9",
    darkgreen: "#006400",
    darkkhaki: "#bdb76b",
    darkmagenta: "#8b008b",
    darkolivegreen: "#556b2f",
    darkorange: "#ff8c00",
    darkorchid: "#9932cc",
    darkred: "#8b0000",
    darksalmon: "#e9967a",
    darkseagreen: "#8fbc8f",
    darkslateblue: "#483d8b",
    darkslategray: "#2f4f4f",
    darkturquoise: "#00ced1",
    darkviolet: "#9400d3",
    deeppink: "#ff1493",
    deepskyblue: "#00bfff",
    dimgray: "#696969",
    dodgerblue: "#1e90ff",
    firebrick: "#b22222",
    floralwhite: "#fffaf0",
    forestgreen: "#228b22",
    fuchsia: "#ff00ff",
    gainsboro: "#dcdcdc",
    ghostwhite: "#f8f8ff",
    gold: "#ffd700",
    goldenrod: "#daa520",
    gray: "#808080",
    green: "#008000",
    greenyellow: "#adff2f",
    honeydew: "#f0fff0",
    hotpink: "#ff69b4",
    indianred: "#cd5c5c",
    indigo: "#4b0082",
    ivory: "#fffff0",
    khaki: "#f0e68c",
    lavender: "#e6e6fa",
    lavenderblush: "#fff0f5",
    lawngreen: "#7cfc00",
    lemonchiffon: "#fffacd",
    lightblue: "#add8e6",
    lightcoral: "#f08080",
    lightcyan: "#e0ffff",
    lightgoldenrodyellow: "#fafad2",
    lightgray: "#d3d3d3",
    lightgreen: "#90ee90",
    lightpink: "#ffb6c1",
    lightsalmon: "#ffa07a",
    lightseagreen: "#20b2aa",
    lightskyblue: "#87cefa",
    lightslategray: "#778899",
    lightsteelblue: "#b0c4de",
    lightyellow: "#ffffe0",
    lime: "#00ff00",
    limegreen: "#32cd32",
    linen: "#faf0e6",
    magenta: "#ff00ff",
    maroon: "#800000",
    mediumaquamarine: "#66cdaa",
    mediumblue: "#0000cd",
    mediumorchid: "#ba55d3",
    mediumpurple: "#9370db",
    mediumseagreen: "#3cb371",
    mediumslateblue: "#7b68ee",
    mediumspringgreen: "#00fa9a",
    mediumturquoise: "#48d1cc",
    mediumvioletred: "#c71585",
    midnightblue: "#191970",
    mintcream: "#f5fffa",
    mistyrose: "#ffe4e1",
    moccasin: "#ffe4b5",
    navajowhite: "#ffdead",
    navy: "#000080",
    oldlace: "#fdf5e6",
    olive: "#808000",
    olivedrab: "#6b8e23",
    orange: "#ffa500",
    orangered: "#ff4500",
    orchid: "#da70d6",
    palegoldenrod: "#eee8aa",
    palegreen: "#98fb98",
    paleturquoise: "#afeeee",
    palevioletred: "#db7093",
    papayawhip: "#ffefd5",
    peachpuff: "#ffdab9",
    peru: "#cd853f",
    pink: "#ffc0cb",
    plum: "#dda0dd",
    powderblue: "#b0e0e6",
    purple: "#800080",
    red: "#ff0000",
    rosybrown: "#bc8f8f",
    royalblue: "#4169e1",
    saddlebrown: "#8b4513",
    salmon: "#fa8072",
    sandybrown: "#f4a460",
    seagreen: "#2e8b57",
    seashell: "#fff5ee",
    sienna: "#a0522d",
    silver: "#c0c0c0",
    skyblue: "#87ceeb",
    slateblue: "#6a5acd",
    slategray: "#708090",
    snow: "#fffafa",
    springgreen: "#00ff7f",
    steelblue: "#4682b4",
    tan: "#d2b48c",
    teal: "#008080",
    thistle: "#d8bfd8",
    tomato: "#ff6347",
    turquoise: "#40e0d0",
    violet: "#ee82ee",
    wheat: "#f5deb3",
    white: "#ffffff",
    whitesmoke: "#f5f5f5",
    yellow: "#ffff00",
    yellowgreen: "#9acd32"
};


type ColorInput = string | Color | number[];
type RGBAArray = [number, number, number, number];

const HEX_COLOR_REGEXP = /^#([0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/;
const COLOR_NUMBER = "([-+]?\\d*\\.?\\d+(?:%|deg)?)";
// "rgba(255, 0, 0, 0.5)", "hsl(120, 100%, 50%)", or with spaces ("rgb(255 0 0 / 50%)")
const COLOR_FUNCTION_REGEXP = new RegExp(`^(rgb|hsl)a?\\s*\\(\\s*${COLOR_NUMBER}[\\s,]+${COLOR_NUMBER}[\\s,]+${COLOR_NUMBER}(?:[\\s,/]+${COLOR_NUMBER})?\\s*\\)$`);

// A percentage is a part of the whole, any other number is as written
function parseColorNumber(text: string, whole: number): number {
    const value = parseFloat(text);
    return text.endsWith("%") ? value * whole / 100 : value;
}

// The hue in degrees, the saturation and lightness from 0 to 1
function hslToRgb(hue: number, saturation: number, lightness: number): [number, number, number] {
    const reach = saturation * Math.min(lightness, 1 - lightness);
    const channel = (offset: number): number => {
        const position = (((offset + hue / 30) % 12) + 12) % 12;
        return Math.round(255 * (lightness - reach * Math.max(-1, Math.min(position - 3, 9 - position, 1))));
    };
    return [channel(0), channel(8), channel(4)];
}

// Null for a text that isn't a colour it knows
function parseColorText(text: string): RGBAArray | null {
    text = text.trim().toLowerCase();
    if (text === "transparent") {
        return [0, 0, 0, 0];
    }
    if (COLORS_BY_NAME.hasOwnProperty(text)) {
        text = COLORS_BY_NAME[text];
    }

    const hex = text.match(HEX_COLOR_REGEXP);
    if (hex) {
        const digits = hex[1].length <= 4 ? hex[1].replace(/./g, "$&$&") : hex[1]; // "f80" is "ff8800"
        const [red, green, blue, alpha = 255] = digits.match(/../g)!.map(pair => parseInt(pair, 16));
        return [red, green, blue, alpha / 255];
    }

    const match = text.match(COLOR_FUNCTION_REGEXP);
    if (!match) {
        return null;
    }
    const [, name, first, second, third, alphaText = "1"] = match;
    const alpha = parseColorNumber(alphaText, 1);
    if (name === "rgb") {
        return [parseColorNumber(first, 255), parseColorNumber(second, 255), parseColorNumber(third, 255), alpha];
    }
    return [...hslToRgb(parseFloat(first), parseFloat(second) / 100, parseFloat(third) / 100), alpha];
}

/*
 * This class contains methods for operating with colors. Its objects are kept in hsva format with normalized
 * attributes (each attribute has value between 0 and 1 inclusive), and can be converted from/to rgba.
 */
export class Color {
    color: RGBAArray;

    constructor(color?: ColorInput) {
        if (color) {
            this.setColor(color);
        }
    }

    setColor(color: ColorInput): void {
        this.color = this.constructor.parseColor(color);
    }

    getColor(): string {
        let rgba = Color.parseColor(this);
        return `rgba(${rgba[0]}, ${rgba[1]}, ${rgba[2]}, ${rgba[3]})`;
    }

    /*
     * @param color A color string of the types: native name, transparent, hex3, hex6 (or with an alpha: hex4, hex8),
     *              rgb, rgba, hsl, hsla, or a Color object, or an rgba color array. Black for any other string
     */
    static parseColor(color: ColorInput): RGBAArray {
        if (color instanceof Color) {
            return color.color;
        } else if (color instanceof Array) {
            // Add the alpha parameter at the end
            return (color.length === 3 ? [...color, 1] : color) as RGBAArray;
        }
        return parseColorText(color as string) ?? [0, 0, 0, 1];
    }

    // TODO: this should be implemented as a factory that generates an interpolator object, that just takes in a t
    static interpolate(firstColor: ColorInput, secondColor: ColorInput, t: number = 0.5): string {
        let firstColorArray = Color.parseColor(firstColor);
        let secondColorArray = Color.parseColor(secondColor);

        return Color.convertToRgba([
            parseInt(firstColorArray[0] * (1 - t) + secondColorArray[0] * t + ""),
            parseInt(firstColorArray[1] * (1 - t) + secondColorArray[1] * t + ""),
            parseInt(firstColorArray[2] * (1 - t) + secondColorArray[2] * t + ""),
            parseFloat(firstColorArray[3] * (1 - t) + secondColorArray[3] * t + "")
        ] as RGBAArray);
    }

    static addOpacity(color: ColorInput, opacity: number): string {
        let colorArray = Color.parseColor(color);
        return Color.convertToRgba([
            parseInt(colorArray[0] + ""),
            parseInt(colorArray[1] + ""),
            parseInt(colorArray[2] + ""),
            opacity
        ] as RGBAArray);
    }

    static convertToRgba(rgba: RGBAArray): string {
        return `rgba(${rgba[0]}, ${rgba[1]}, ${rgba[2]}, ${rgba[3]})`;
    }

    static isLight(color: ColorInput): boolean {
        let values = Color.parseColor(color);
        return values[0] * 0.3 + values[1] * 0.59 + values[2] * 0.11 > 188;
    }

    static isWhite(color: ColorInput): boolean {
        let values = Color.parseColor(color);
        return values[0] === 255 && values[1] === 255 && values[2] === 255 && values[3] === 1;
    }

    static isBlack(color: ColorInput): boolean {
        let values = Color.parseColor(color);
        return values[0] === 0 && values[1] === 0 && values[2] === 0 && values[3] === 1;
    }
}


export function lighten(color: ColorInput, amount: number): string {
    if (amount >= 0) {
        return Color.interpolate(color, "#fff", amount);
    } else {
        return darken(color, -amount);
    }
}


export function darken(color: ColorInput, amount: number): string {
    if (amount >= 0) {
        let rgba = Color.parseColor(Color.interpolate(color, "#000", amount));
        for (let i = 0; i < 3; i += 1) {
            let root = Math.pow(255 - rgba[i], 0.7);
            rgba[i] = parseInt((rgba[i] - root * amount) + "");
            if (rgba[i] < 0) {
                rgba[i] = 0;
            }
        }
        return Color.convertToRgba(rgba);
    } else {
        return lighten(color, -amount);
    }
}


const COLOR_MATCHER_REGEXP = new RegExp(`(#(?:[0-9a-f]{8}|[0-9a-f]{6}|[0-9a-f]{3,4})|(?:rgb|hsl)a?\\s*\\([^()]*\\))|${Object.keys(COLORS_BY_NAME).sort((a,b) => b.length - a.length).join("|")}`, "gi");

function saturateColor(color: ColorInput, saturate: number): string {
    const rgba = Color.parseColor(color);
    const rgb = rgba.slice(0, 3);
    if (Math.max(...rgb) === Math.min(...rgb)) {
        return Color.convertToRgba(rgba); // A grey has no hue to bring out
    }
    const maxValueIndex = rgb.findIndex(x => x === Math.max(...rgb));
    const minValueIndex = rgb.findIndex((x, i) => x === Math.min(...rgb) && i !== maxValueIndex);
    const midValueIndex = 3 - minValueIndex - maxValueIndex;
    const lightness = (rgb[maxValueIndex] + rgb[minValueIndex]) / 2 / 255;
    const grayValue = lightness * 255;
    const saturationRange = Math.round(Math.min(255 - grayValue, grayValue));
    const saturateSign = saturate > 0 ? 1 : -1;
    const saturateValue = Math.abs(saturate);
    const maxChange = saturate > 0 ? Math.min(255 - rgb[maxValueIndex], Math.max(saturate * 30, rgb[minValueIndex])) : grayValue - rgb[minValueIndex];
    const changeAmount = Math.min(saturationRange * saturateValue, maxChange);
    const highDiff = grayValue - rgb[maxValueIndex];
    const midDiff = grayValue - rgb[midValueIndex];
    let midValueRatio;
    if (highDiff === 0) {
        midValueRatio = 1;
    } else {
        midValueRatio = midDiff / highDiff;
    }
    rgb[minValueIndex] -= saturateSign * changeAmount;
    rgb[maxValueIndex] += saturateSign * changeAmount;
    rgb[midValueIndex] = (grayValue + (rgb[maxValueIndex] - grayValue) * midValueRatio);
    const newRGBA = rgb.map(x => Math.min(255, Math.max(0, Math.round(x))));
    newRGBA.push(rgba[3]);

    return Color.convertToRgba(newRGBA as RGBAArray);
}

function enhanceColor(color: ColorInput, amount: number, saturate: number): string {
    let enhancedColor;
    if (Color.isLight(color)) {
        enhancedColor = darken(color, amount);
    } else {
        enhancedColor = lighten(color, amount);
    }
    return saturateColor(enhancedColor, saturate);
}

// gamma: [-1,1], saturate: [-1,1] (you can also try bigger values, seems to be working fine, heh)
export function enhance(colorContainingString: string, gamma: number, saturate: number = 0): string {
    return colorContainingString.replace(COLOR_MATCHER_REGEXP, color => parseColorText(color) ? enhanceColor(color, gamma, saturate) : color);
}

export function autoenhance(color: ColorInput): string {
    const enhanceToDark = Color.isLight(color) || Color.isBlack(color);
    const gammaEnhance = enhanceToDark ? 0.03 : -0.15;
    const saturationEnhance = enhanceToDark ? 0.1 : 0.2;
    return enhance(color as string, gammaEnhance, saturationEnhance);
}

export function buildColors(color: ColorInput, dark: boolean = true): string[] {
    let colors: string[] = [];
    let darkenPercents: number[];
    if (!dark) {
        darkenPercents = [0.1, 0, -0.2, -0.3, -0.35, -0.2, -1];
    } else if (Color.isLight(color)) {
        darkenPercents = [0.05, 0, 0.05, 0.1, 0.15, 0.3, 0.8];
    } else {
        darkenPercents = [-0.3, 0, 0.1, 0.2, 0.23, 0.1, -1];
    }
    for (let i = 0; i < darkenPercents.length; i += 1) {
        colors.push(darken(color, darkenPercents[i]));
    }
    return colors;
}


export class ColorGenerator {
    static FIRST_COLORS: string[] = ["#337ab7", "#5cb85c",  "#f0ad4e", "#5bc0de", "#d9534f"];
    static cache = new Map<number, string>();

    static getPersistentColor(uniqueId: number): string {
        if (uniqueId < this.FIRST_COLORS.length) {
            return this.FIRST_COLORS[uniqueId];
        }
        if (!this.cache.has(uniqueId)) {
            this.cache.set(uniqueId, this.getRandomColor());
        }
        return this.cache.get(uniqueId)!;
    }

    static getRandomColor(): string {
        const allowed = "3456789ABC";
        let color = "#";
        for (let i = 0; i < 6; i += 1) {
            color += allowed.charAt(parseInt((Math.random() * allowed.length) + ""));
        }
        return color;
    }
}
