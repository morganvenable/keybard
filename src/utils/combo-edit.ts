import { AltRepeatKeyOptions, ComboOptions, LeaderOptions, type AltRepeatKeyEntry, type ComboEntry, type LeaderEntry } from "@/types/keyboard.types";
import { compactLeaderSequence } from "@/constants/leader-fallback";

const isEmptyKey = (kc: unknown) => kc === undefined || kc === null || kc === "" || kc === "KC_NO" || kc === 0;

/** An unused combo slot: no trigger keys and no output. */
export const isBlankCombo = (combo: ComboEntry | undefined): boolean =>
    !combo || ((combo.keys ?? []).every(isEmptyKey) && isEmptyKey(combo.output));

// New combos, leaders and alt-repeat keys start on: a slot the board has never
// used reads back zeroed, which is off.

/**
 * A new combo starts on. When an edit puts the first key or output into a
 * blank slot, the edited entry is turned on (its combo term is kept). Combos
 * that already had keys or an output keep their on/off as it is. Mutates and
 * returns `after`.
 */
export function startNewCombo(before: ComboEntry | undefined, after: ComboEntry): ComboEntry {
    if (isBlankCombo(before) && !isBlankCombo(after)) after.options = (after.options ?? 0) | ComboOptions.ENABLED;
    return after;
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
