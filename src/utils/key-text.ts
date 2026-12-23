// The one text name of a keycode, for everything that names a key in words
// rather than drawing it: inspector and combo chips, accessible names,
// tooltips, print, macro previews. It follows the chosen layout (German
// KC_Z is "Y") as the drawn keys do (src/utils/key-view.ts).
import { keyService } from "@/services/key.service";
import { getLabelForKeycode } from "@/components/Keyboards/layouts";
import type { KeyboardInfo } from "@/types/keyboard.types";
import { decomposeKeycode, type Modifier } from "@/utils/modifierUtils";

const KC_NO = 0;
const KC_TRNS = 1;

/** Short names Keybard uses for keys whose layout name is long or lowercase. */
const KNOWN: Record<string, string> = {
    ESCAPE: "Esc", ESC: "Esc", BSPACE: "Bksp", BSPC: "Bksp", TAB: "Tab", ENTER: "Enter", ENT: "Enter",
    DELETE: "Del", DEL: "Del", MINUS: "-", EQUAL: "=", CAPSLOCK: "Caps", CAPS: "Caps", LGUI: "GUI",
    QUOTE: "'", QUOT: "'", SCOLON: ";", SCLN: ";", BSLASH: "\\", BSLS: "\\", GRAVE: "`", GRV: "`",
    COMMA: ",", COMM: ",", DOT: ".", SLASH: "/", SLSH: "/", LSHIFT: "L Shift", LSFT: "L Shift",
    LCTRL: "L Ctrl", LCTL: "L Ctrl", LALT: "L Alt", SPACE: "Space", SPC: "Space",
};

/** A keycode Keybard has no name for: its QMK name without the KC_ prefix. */
const fallbackName = (s: string): string => s.replace(/^KC_/, "");

const MOD_LABEL: Record<Modifier, string> = { Ctrl: "Ctrl", Shift: "Shift", Alt: "Alt", Gui: "GUI" };
export const modLabel = (m: Modifier, right: boolean) => (right ? "Right " : "") + MOD_LABEL[m];

export const toCode = (k: string | number | undefined | null): number => {
    if (k == null || k === "") return KC_NO;
    if (typeof k === "number") return k;
    const n = Number(keyService.parse(k));
    return Number.isFinite(n) ? n : KC_NO;
};
export const toStr = (code: number) => String(keyService.stringify(code));

function plainLabel(code: number, s: string, intl: string): string {
    const intlLabel = getLabelForKeycode(s, intl);
    // The layout's own character first: German KC_SCLN is "Ö", not ";".
    // Layouts name letters in lowercase; keys and chips show them as capitals.
    if (intlLabel && [...intlLabel].length === 1) return intlLabel.toUpperCase();
    const known = KNOWN[s.replace(/^KC_/, "")];
    if (known) return known;
    if (intlLabel) return intlLabel.replace(/\n/g, " ");
    const def = keyService.define(code);
    if (def?.str && !/^0x/i.test(def.str)) return def.str.replace(/\n/g, " ");
    return fallbackName(s);
}

/** Short label for a keycode as it reads on a chip: like the key's own legend. */
export function keyLabel(kb: KeyboardInfo | null | undefined, k: string | number, intl = "us"): string {
    const code = toCode(k);
    const s = typeof k === "string" && !/^\d+$/.test(k) ? String(keyService.canonical(k)) : toStr(code);
    if (code === KC_NO) return "None";
    if (code === KC_TRNS) return "Transparent";
    if (code < 0x100) return plainLabel(code, s, intl);
    const dk = decomposeKeycode(code);
    if (dk) {
        const mods = dk.modifiers.map(m => modLabel(m, dk.side === "right"));
        const base = keyLabel(kb, dk.baseKeycode, intl);
        if (dk.isModTap) return `${base === "None" ? "" : base + " / "}${mods.join("+")}`;
        // Shifted symbols stringify to their own name (KC_EXLM): read them as a key.
        if (!s.includes("(")) return plainLabel(code, s, intl);
        return `${mods.join("+")} ${base}`;
    }
    let m: RegExpExecArray | null;
    if (code >= 0x4000 && code <= 0x4fff) {
        const base = keyLabel(kb, code & 0xff, intl);
        return `${base === "None" ? "" : base + " / "}L${(code >> 8) & 0xf}`;
    }
    if ((m = /^(MO|TG|TT|OSL|TO|DF|PDF)\((\d+)\)$/.exec(s))) return `${m[1]} ${m[2]}`;
    if ((m = /^TD\((\d+)\)$/.exec(s))) return `TD ${m[1]}`;
    if ((m = /^M(\d+)$/.exec(s))) return `Macro ${m[1]}`;
    if (code >= 0x52a0 && code <= 0x52bf) return `OSM ${oneShotMods(code).join("+")}`;
    const user = customKeycode(kb, s);
    if (user) return user.shortName.replace(/\\n|\n/g, " ");
    const def = keyService.define(code);
    if (def?.str && !/^0x/i.test(def.str)) return def.str.replace(/\n/g, " ");
    return fallbackName(s);
}

export function oneShotMods(code: number): string[] {
    const bits = code & 0x1f;
    const right = !!(bits & 0x10);
    return (["Ctrl", "Shift", "Alt", "Gui"] as Modifier[]).filter((_, i) => bits & (1 << i)).map(m => modLabel(m, right));
}

export function customKeycode(kb: KeyboardInfo | null | undefined, s: string) {
    let m: RegExpExecArray | null;
    let idx: number | null = null;
    if ((m = /^USER(\d+)$/.exec(s))) idx = parseInt(m[1], 10);
    else if ((m = /^QK_USER(?:_(\d+))?$/.exec(s))) idx = m[1] ? parseInt(m[1], 10) : 0;
    if (idx == null) return null;
    return kb?.custom_keycodes?.[idx] ?? null;
}

