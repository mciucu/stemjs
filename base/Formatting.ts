export const NON_BREAKING_SPACE = String.fromCharCode(160); // Looks like a space, but never breaks when wrapping lines

// Format a number between 0.0 and 100.0 as a percent string
export function formatPercent(percent: number, numDigits: number = 2): string {
    // TODO: when localizing, we might want the percent sign in front:
    //  https://en.wikipedia.org/wiki/Percent_sign#Form_and_spacing
    return percent.toFixed(numDigits) + NON_BREAKING_SPACE + "%";
}

// Will always return a number
export function ratioToPercent(a: number | null | undefined, b: number): number {
    if (a == null || isNaN(a)) {
        a = 0;
    }
    if (!b) {
        return 0.0;
    }
    return 100.0 * a / b;
}

export function formatPercentFromRatio(a: number | null | undefined, b: number, numDigits: number = 2): string {
    return formatPercent(ratioToPercent(a, b), numDigits);
}

// A size in three digits: "512 B", "1.50 KB", "11.3 MB", "163 MB" (four only from 1000 to 1023 of a unit)
export function formatBytes(bytes: number | string | null | undefined): string {
    const UNIT_SYMBOL = ["B", "KB", "MB", "GB", "TB", "PB"];
    if (bytes == null) {
        return "-";
    }
    let amount = parseInt(bytes as string, 10);
    let unitIndex = 0;
    // Compared as rounded, so what would read "1024 KB" reads "1.00 MB"
    while (Math.round(amount) >= 1024 && unitIndex < UNIT_SYMBOL.length - 1) {
        amount /= 1024;
        unitIndex += 1;
    }
    if (unitIndex === 0) {
        return amount + " " + UNIT_SYMBOL[unitIndex];
    }
    // From 9.995 and 99.95, as they round to "10.0" and "100"
    const decimalDigits = amount < 9.995 ? 2 : amount < 99.95 ? 1 : 0;
    return amount.toFixed(decimalDigits) + " " + UNIT_SYMBOL[unitIndex];
}

export function formatError(error: any): string {
    if (error == null) {
        return "Unknown error";
    }
    if (error.error) {
        return formatError(error.error);
    }
    if (error.message) {
        // May be a TranslationTextElement (Messages template), String() evaluates it below.
        return formatError(error.message);
    }
    const result = String(error);
    if (result === "[object Object]") {
        // Show the payload instead of "[object Object]".
        // TODO @Mihai better log and replace with "Unknown error"?
        try {
            return JSON.stringify(error);
        } catch (e) {
            return result;
        }
    }
    return result;
}
