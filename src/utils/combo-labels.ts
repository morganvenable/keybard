// Combo sentences for the combo preview readout and accessible labels. Keys are
// named by keyLabel (src/utils/key-text.ts), as everywhere else.
import type { ComboMembership } from "./combo-membership";

/** "Combo 3, off: J plus K gives Esc"; with a name, "Dictation (Combo 3): J plus K gives Esc". */
export function comboSentence(c: ComboMembership, name: string | undefined, keyName: (keycode: string) => string): string {
    const who = name?.trim() ? `${name.trim()} (Combo ${c.index})` : `Combo ${c.index}`;
    return `${who}${c.enabled ? "" : ", off"}: ${c.inputs.map(keyName).join(" plus ")} gives ${keyName(c.output)}`;
}

/** Accessible label for a key in one or more combos. `names` is keyboard.cosmetic.combos. */
export function keyComboAriaLabel(keyName: string, ms: ComboMembership[], names: Record<string, string> | undefined, nameKey: (keycode: string) => string): string {
    return `${keyName}: in ${ms.length} combo${ms.length > 1 ? "s" : ""}. ${ms.map(c => comboSentence(c, names?.[String(c.index)], nameKey)).join(". ")}`;
}
