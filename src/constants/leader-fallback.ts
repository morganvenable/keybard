// Leader with fallback (firmware: modules/svalboard/core/sval_leader.c).
//
// SV_LEAD_FALLBACK is Svalboard's custom keycode 32 (QK_USER_32). It starts
// Leader like QK_LEADER; when no sequence matches, it types the board's one
// fallback character. Plain Leader never types it.
//
// The fallback is stored in the Leader table: the first enabled entry whose
// sequence is empty, with the fallback as its output. Keybard keeps at most one
// such entry, and only on firmware that reports flags5 bit 2: older firmware
// would treat an enabled empty entry as "Leader, then nothing".
import { LeaderOptions, type KeyboardInfo, type LeaderEntry } from "@/types/keyboard.types";
import { keyService } from "@/services/key.service";

export const LEAD_FALLBACK = "SV_LEAD_FALLBACK";
/** QK_USER_32: the definition's customKeycodes position 32. */
export const LEAD_FALLBACK_POSITION = 32;
/** GET_INFO byte 22 (feature_flags5) bit 2: sval_flag5_leader_fallback. */
export const SVIL_FLAG5_LEADER_FALLBACK = 0x04;

/** The board stores a fallback (an empty-sequence Leader entry) and runs SV_LEAD_FALLBACK. */
export const hasLeaderFallback = (featureFlags5: number | undefined | null): boolean =>
    ((featureFlags5 ?? 0) & SVIL_FLAG5_LEADER_FALLBACK) !== 0;

/**
 * The Leader timeout a board uses in place of a stored 0. Sval Leader firmware
 * (svalboard/qmk #109, which every board reporting the fallback flag runs) uses
 * its 1000 ms default; older firmware uses 300 ms (ZERO_REPLACED_SETTINGS).
 */
export const SVAL_LEADER_TIMEOUT_DEFAULT = 1000;
export function leaderTimeoutForZero(featureFlags5: number | undefined | null, olderDefault: number): number {
    return hasLeaderFallback(featureFlags5) ? SVAL_LEADER_TIMEOUT_DEFAULT : olderDefault;
}

/** The Leader timeout shown for a stored value: a 0 shows as what the board uses in its place. */
export function effectiveLeaderTimeout(stored: number | undefined, featureFlags5: number | undefined | null, olderDefault: number): number {
    return stored === undefined || stored === 0 ? leaderTimeoutForZero(featureFlags5, olderDefault) : stored;
}

/** The board's definition names SV_LEAD_FALLBACK, so it can be placed. */
export const boardHasLeadFallbackKey = (kb: Pick<KeyboardInfo, "custom_keycodes"> | null | undefined): boolean =>
    kb?.custom_keycodes?.[LEAD_FALLBACK_POSITION]?.name === LEAD_FALLBACK;

const isEmptyKey = (kc: unknown) => kc === undefined || kc === null || kc === "" || kc === "KC_NO" || kc === 0;

/** The entry has at least one sequence key. */
export const leaderHasSequence = (entry: Pick<LeaderEntry, "sequence"> | undefined): boolean =>
    !!entry && (entry.sequence ?? []).some((k) => !isEmptyKey(k));

const isEnabled = (entry: LeaderEntry) => (entry.options & LeaderOptions.ENABLED) !== 0;

/** An enabled entry with no sequence and an output: what the firmware reads as a fallback. */
const isFallbackShaped = (entry: LeaderEntry | undefined): entry is LeaderEntry =>
    !!entry && isEnabled(entry) && !leaderHasSequence(entry) && !isEmptyKey(entry.output);

/** The index of the board's fallback entry, or -1 (none, or firmware without the feature). */
export function leaderFallbackIndex(kb: Pick<KeyboardInfo, "leaders" | "feature_flags5"> | null | undefined): number {
    if (!kb || !hasLeaderFallback(kb.feature_flags5)) return -1;
    return (kb.leaders ?? []).findIndex(isFallbackShaped);
}

/** The fallback keycode, or null when unset. */
export function leaderFallbackKeycode(kb: Pick<KeyboardInfo, "leaders" | "feature_flags5"> | null | undefined): string | null {
    const i = leaderFallbackIndex(kb);
    return i < 0 ? null : kb!.leaders![i].output;
}

/** Leader keys: plain Leader and Leader with fallback. */
export function isLeaderKeycode(keycode: string | number | undefined | null): boolean {
    if (keycode === undefined || keycode === null || keycode === "") return false;
    const code = typeof keycode === "number" ? keycode : keyService.parse(keycode);
    if (!Number.isFinite(code) || code <= 0) return false;
    if (code === keyService.parse("QK_LEADER")) return true;
    return keyService.stringify(code) === LEAD_FALLBACK;
}

/** Why a key can't be a combo input, or null when it can. Combos may still output Leader. */
export const COMBO_LEADER_REFUSAL = "Leader keys can't trigger combos.";
export function comboInputRefusal(keycode: string | number | undefined | null): string | null {
    return isLeaderKeycode(keycode) ? COMBO_LEADER_REFUSAL : null;
}

/** Why a key can't be the fallback, or null when it can. */
export const FALLBACK_LEADER_REFUSAL = "A Leader key can't be the fallback.";
/** Shown when the key isn't a character key. */
export const FALLBACK_NOT_CHARACTER = "Pick a letter, number or symbol.";
/** Shown when Ctrl, Alt or GUI was held. */
export const FALLBACK_MODIFIER_REFUSAL = "Shift is the only modifier it takes.";
/** The slot's prompt while it waits for a key. */
export const FALLBACK_PROMPT = "Press a key";

const QK_LSFT = 0x0200;
const QK_RSFT = 0x1200;
/** A character key: letters, digits, space, the punctuation keys and the ISO backslash key. */
const isCharacterCode = (code: number) =>
    (code >= 0x04 && code <= 0x27) || (code >= 0x2c && code <= 0x38) || code === 0x64;

/**
 * Why a keycode can't be the fallback, or null when it can. The firmware types
 * the fallback as a basic keycode: a character key, alone or with Shift
 * (Shift and comma give "<").
 */
export function fallbackRefusal(keycode: string | number | undefined | null): string | null {
    if (keycode === undefined || keycode === null || keycode === "") return FALLBACK_NOT_CHARACTER;
    const code = typeof keycode === "number" ? keycode : keyService.parse(keycode);
    if (!Number.isFinite(code) || code <= 0) return FALLBACK_NOT_CHARACTER;
    if (isLeaderKeycode(code)) return FALLBACK_LEADER_REFUSAL;
    const base = code & 0xff;
    const mods = code & 0xff00;
    if (code > 0x1fff || !isCharacterCode(base)) return FALLBACK_NOT_CHARACTER;
    if (mods === 0 || mods === QK_LSFT || mods === QK_RSFT) return null;
    return FALLBACK_MODIFIER_REFUSAL;
}

/** Window event the Leaders panel listens for, to show why a key wasn't taken as the fallback. */
export const LEADER_FALLBACK_REFUSED_EVENT = "keybard:leader-fallback-refused";
export function announceFallbackRefusal(reason: string): void {
    if (typeof window === "undefined") return;
    window.dispatchEvent(new CustomEvent(LEADER_FALLBACK_REFUSED_EVENT, { detail: { reason } }));
}

const blankEntry = (ldrid: number): LeaderEntry => ({ ldrid, sequence: [], output: "KC_NO", options: 0 });

/**
 * Sets (keycode) or clears (null) the board's one fallback. A new fallback
 * takes the last free slot. Returns the edited
 * leaders and the indices to write, or null when there's no free slot for a new
 * fallback. Every other fallback-shaped entry is turned off, so the board has
 * exactly one.
 */
export function setLeaderFallback(
    leaders: readonly LeaderEntry[],
    keycode: string | null,
): { leaders: LeaderEntry[]; changed: number[] } | null {
    const next = leaders.map((e) => ({ ...e, sequence: [...(e.sequence ?? [])] }));
    const changed: number[] = [];
    let index = next.findIndex(isFallbackShaped);
    if (keycode !== null && index < 0) {
        // The last free slot, so the sequence list (the slots before it) shows no gap.
        for (let i = next.length - 1; i >= 0 && index < 0; i--) {
            if (!leaderHasSequence(next[i]) && isEmptyKey(next[i].output)) index = i;
        }
        if (index < 0) return null;
    }
    next.forEach((e, i) => {
        if (i !== index && isFallbackShaped(e)) {
            e.options &= ~LeaderOptions.ENABLED;
            changed.push(i);
        }
    });
    if (index >= 0) {
        next[index] = keycode === null
            ? blankEntry(next[index].ldrid ?? index)
            : { ldrid: next[index].ldrid ?? index, sequence: [], output: keycode, options: LeaderOptions.ENABLED };
        changed.push(index);
    }
    return { leaders: next, changed: changed.sort((a, b) => a - b) };
}

/** The fallback's legend: the character the key types ("," for KC_COMMA), from its key name. */
export function fallbackLegend(str: string | undefined): string {
    if (!str) return "";
    const parts = str.split("\n");
    return parts[parts.length - 1];
}

/** Window event the combo editor listens for, to show why a key was refused. */
export const COMBO_INPUT_REFUSED_EVENT = "keybard:combo-input-refused";
export function announceComboInputRefusal(reason: string): void {
    if (typeof window === "undefined") return;
    window.dispatchEvent(new CustomEvent(COMBO_INPUT_REFUSED_EVENT, { detail: { reason } }));
}
