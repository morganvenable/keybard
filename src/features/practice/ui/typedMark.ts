import type { TypedMiss } from "../state/lessonRun";

/** Names for characters that would otherwise draw nothing (a ␣ glyph is too faint at tag size). */
const NAMED: Record<number, string> = {
    0x20: "Space",
    0xa0: "Space",
    0x09: "Tab",
};

/**
 * The label the text shows for a wrong character typed on the caret's position:
 * the character itself, "Space", "Enter" or "Tab" for those keys, and a code point for any
 * other character that draws nothing.
 */
export function typedMarkLabel(miss: TypedMiss): string {
    if (miss.lineBreak) return "Enter";
    const named = NAMED[miss.codePoint];
    if (named) return named;
    const char = String.fromCodePoint(miss.codePoint);
    // Control and other invisible characters (Unicode Cc, Cf, Zs, Zl, Zp).
    if (/^[\p{Cc}\p{Cf}\p{Z}]$/u.test(char)) return `U+${miss.codePoint.toString(16).toUpperCase().padStart(4, "0")}`;
    return char;
}
