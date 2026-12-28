import type { TypedMiss } from "../state/lessonRun";

/** Visible stand-ins for characters that would otherwise draw nothing. */
const NAMED: Record<number, string> = {
    0x20: "␣",
    0xa0: "␣",
    0x09: "⇥",
};

/**
 * The label the text shows for a wrong character typed on the caret's position:
 * the character itself, ␣ for a space, ↵ for Enter, ⇥ for Tab, and a code point for any
 * other character that draws nothing.
 */
export function typedMarkLabel(miss: TypedMiss): string {
    if (miss.lineBreak) return "↵";
    const named = NAMED[miss.codePoint];
    if (named) return named;
    const char = String.fromCodePoint(miss.codePoint);
    // Control and other invisible characters (Unicode Cc, Cf, Zs, Zl, Zp).
    if (/^[\p{Cc}\p{Cf}\p{Z}]$/u.test(char)) return `U+${miss.codePoint.toString(16).toUpperCase().padStart(4, "0")}`;
    return char;
}

/** What a screen reader says for the same character: Space, Enter and Tab by name. */
export function typedMarkSpoken(miss: TypedMiss): string {
    if (miss.lineBreak) return "Enter";
    if (miss.codePoint === 0x20 || miss.codePoint === 0xa0) return "Space";
    if (miss.codePoint === 0x09) return "Tab";
    return typedMarkLabel(miss);
}
