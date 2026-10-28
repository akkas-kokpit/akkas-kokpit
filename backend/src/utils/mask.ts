/** 10000000146 → 1********46 */
export function maskTcNo(tc: string): string {
    if (tc.length < 4) return "*".repeat(tc.length);
    return tc[0] + "*".repeat(tc.length - 3) + tc.slice(-2);
}

/** TR330006100519786457841326 → TR** **** **** **** **** **13 26 */
export function maskIban(iban: string): string {
    if (iban.length < 8) return "*".repeat(iban.length);
    const masked =
        iban.slice(0, 2) + "*".repeat(iban.length - 6) + iban.slice(-4);
    return masked.replace(/(.{4})/g, "$1 ").trim();
}