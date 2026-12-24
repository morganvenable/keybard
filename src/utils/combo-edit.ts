import { AltRepeatKeyOptions, ComboOptions, LeaderOptions, type AltRepeatKeyEntry, type ComboEntry, type LeaderEntry } from "@/types/keyboard.types";
import { compactLeaderSequence } from "@/constants/leader-fallback";

const isEmptyKey = (kc: unknown) => kc === undefined || kc === null || kc === "" || kc === "KC_NO" || kc === 0;

/** An unused combo slot: no trigger keys and no output. */
export const isBlankCombo = (combo: ComboEntry | undefined): boolean =>
    !combo || ((combo.keys ?? []).every(isEmptyKey) && isEmptyKey(combo.output));

// New leaders, alt-repeat keys and combos start on: a slot the board has
// never used reads back zeroed, which is off.

/** The trigger keys that are set, in slot order. */
const setKeys = (combo: ComboEntry | undefined): string[] => (combo?.keys ?? []).filter((k) => !isEmptyKey(k));

/**
 * A combo the board can run: at least two trigger keys and an output. With
 * fewer keys it would fire on one key alone (Mouse 1 would stop clicking), and
 * with no output it would swallow its keys.
 */
export const isComboComplete = (combo: ComboEntry | undefined): boolean =>
    !!combo && setKeys(combo).length >= 2 && !isEmptyKey(combo.output);

/**
 * The on/off of a combo edited in Keybard. A combo's options keep the on/off
 * the user wants, also while the combo is incomplete; the board gets an
 * incomplete combo off (comboForBoard), so it never runs a half-made one. The
 * first key or output put into a blank slot starts a new combo, which is on.
 * Any other edit keeps the on/off: a combo that is off stays off when a key is
 * swapped, and one that is on comes back on once it is complete again.
 * Mutates and returns `after`.
 */
export function settleCombo(before: ComboEntry | undefined, after: ComboEntry): ComboEntry {
    if (isBlankCombo(before) && !isBlankCombo(after)) after.options = (after.options ?? 0) | ComboOptions.ENABLED;
    return after;
}

/**
 * The entry Keybard writes to the board for a combo edited in Keybard. The
 * firmware reads trigger keys up to the first blank slot, so set keys are
 * moved to the front: [A, -, B] is written [A, B, -]. An incomplete combo is
 * written off, so the board holds it inert while keys are being picked.
 */
export function comboForBoard(combo: ComboEntry): ComboEntry {
    const keys = setKeys(combo);
    const length = Math.max(4, combo.keys?.length ?? 0);
    const options = isComboComplete(combo) ? combo.options ?? 0 : (combo.options ?? 0) & ~ComboOptions.ENABLED;
    return { ...combo, keys: [...keys, ...Array(length - keys.length).fill("KC_NO")], options };
}

/** A copy of `keyboard` whose combo `index` is what the board should get (comboForBoard). */
export function withComboForBoard<T extends { combos?: ComboEntry[] }>(keyboard: T, index: number): T {
    const entry = keyboard.combos?.[index];
    if (!entry) return keyboard;
    const combos = [...keyboard.combos!];
    combos[index] = comboForBoard(entry);
    return { ...keyboard, combos };
}

/** An unused leader slot: no sequence keys and no output. */
export const isBlankLeader = (leader: LeaderEntry | undefined): boolean =>
    !leader || ((leader.sequence ?? []).every(isEmptyKey) && isEmptyKey(leader.output));

const hasSequence = (leader: LeaderEntry | undefined) => !!leader && (leader.sequence ?? []).some((k) => !isEmptyKey(k));

/**
 * The same rule for leaders: the first sequence key in a slot that had none
 * turns it on. A sequence leader with no sequence is always off: the firmware
 * reads an enabled entry with an empty sequence as the board's fallback
 * (src/constants/leader-fallback.ts). Blank sequence slots are closed up, so a
 * blank key never leaves a gap (the firmware stops a sequence at its first
 * blank). Mutates and returns `after`.
 */
export function startNewLeader(before: LeaderEntry | undefined, after: LeaderEntry): LeaderEntry {
    if (after.sequence) {
        const keys = compactLeaderSequence(after.sequence);
        const length = Math.max(after.sequence.length, keys.length);
        after.sequence = [...keys, ...Array(length - keys.length).fill("KC_NO")];
    }
    if (!hasSequence(after)) after.options = (after.options ?? 0) & ~LeaderOptions.ENABLED;
    else if (!hasSequence(before) && !isBlankLeader(after)) after.options = (after.options ?? 0) | LeaderOptions.ENABLED;
    return after;
}

/** An unused alt-repeat slot: no key and no alternate key. */
export const isBlankAltRepeat = (entry: AltRepeatKeyEntry | undefined): boolean =>
    !entry || (isEmptyKey(entry.keycode) && isEmptyKey(entry.alt_keycode));

/** The same rule for alt-repeat keys. Mutates and returns `after`. */
export function startNewAltRepeat(before: AltRepeatKeyEntry | undefined, after: AltRepeatKeyEntry): AltRepeatKeyEntry {
    if (isBlankAltRepeat(before) && !isBlankAltRepeat(after)) after.options = (after.options ?? 0) | AltRepeatKeyOptions.ENABLED;
    return after;
}
