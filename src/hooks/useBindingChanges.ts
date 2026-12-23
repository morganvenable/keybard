import { useChanges } from "@/contexts/ChangesContext";
import { useKeyboard } from "@/contexts/KeyboardContext";
import { keyboardService } from "@/services/keyboard.service";
import type { ComboEntry, KeyboardInfo } from "@/types/keyboard.types";
import { settleCombo, withComboForBoard } from "@/utils/combo-edit";

export type BindingKind = "combo" | "tapdance" | "macro" | "override" | "altrepeat" | "leader";
const fields = { combo: "combos", tapdance: "tapdances", macro: "macros", override: "key_overrides", altrepeat: "alt_repeat_keys", leader: "leaders" } as const;

/** Coalesce by the unit written by the firmware, not the individual UI control. */
export function useBindingChanges() {
    const { queue, registerUndo } = useChanges();
    const { keyboard: previous, setKeyboard, getKeyboardSnapshot } = useKeyboard();
    const persist = (keyboard: KeyboardInfo, kind: BindingKind, index: number): Promise<void> => {
        const field = fields[kind];
        const oldEntry = previous?.[field]?.[index];
        if (kind === "combo" && keyboard.combos?.[index]) {
            // Every combo edit made in Keybard (keys, output, on/off, clear, undo) is
            // settled: a half-made combo is off, and the board holds it inert.
            const entry = keyboard.combos[index];
            const settled = settleCombo(oldEntry as ComboEntry | undefined, { ...entry });
            if (settled.options !== entry.options) {
                const combos = [...keyboard.combos];
                combos[index] = settled;
                keyboard = { ...keyboard, combos };
                setKeyboard(keyboard);
            }
        }
        if (oldEntry) {
            const restore = structuredClone(oldEntry);
            registerUndo?.(`${kind} ${index}`, async () => {
                const current = getKeyboardSnapshot?.() ?? keyboard;
                if (!current) return;
                // Restore just this entry, preserving unrelated edits made afterward.
                const entries = [...(current[field] ?? [])];
                entries[index] = restore;
                const restored = { ...current, [field]: entries } as KeyboardInfo;
                setKeyboard(restored);
                await persist(restored, kind, index);
            });
        }
        return queue(`${kind} ${index}`, async () => {
            switch (kind) {
                case "combo": await keyboardService.updateCombo(withComboForBoard(keyboard, index), index); break;
                case "tapdance": await keyboardService.updateTapdance(keyboard, index); break;
                case "macro": await keyboardService.updateMacros(keyboard); break;
                case "override": await keyboardService.updateKeyoverride(keyboard, index); break;
                case "altrepeat": await keyboardService.updateAltRepeatKey(keyboard, index); break;
                case "leader": await keyboardService.updateLeader(keyboard, index); break;
            }
            await keyboardService.saveSvil();
        }, { type: kind === "altrepeat" || kind === "leader" ? "key" : kind,
            writeKey: kind === "macro" ? "macros" : `${kind}:${index}` });
    };
    return persist;
}
