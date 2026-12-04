import { describe, it, expect } from 'vitest';
import {
    COMBO_LEADER_REFUSAL, effectiveLeaderTimeout, FALLBACK_LEADER_REFUSAL, FALLBACK_MODIFIER_REFUSAL, FALLBACK_NOT_CHARACTER, fallbackRefusal, fallbackEntryIndex, SVIL_FLAG5_LEADER_FALLBACK, comboInputRefusal,
    fallbackLegend, hasLeaderFallback, isLeaderKeycode, leaderFallbackIndex, leaderFallbackKeycode, setLeaderFallback,
} from '../../src/constants/leader-fallback';
import { keyService } from '../../src/services/key.service';
import { LeaderOptions, type LeaderEntry } from '../../src/types/keyboard.types';
import { getKeyContents } from '../../src/utils/keys';

const ON = LeaderOptions.ENABLED;
const entry = (ldrid: number, sequence: string[], output = 'KC_NO', options = 0): LeaderEntry => ({ ldrid, sequence, output, options });
const blanks = (n: number) => Array.from({ length: n }, (_, i) => entry(i, []));
describe('the fallback in the Leader table', () => {
    it('is the first enabled entry with no sequence, only on firmware with flags5 bit 2', () => {
        const leaders = [entry(0, ['KC_A'], 'KC_B', ON), entry(1, [], 'KC_DOT'), entry(2, [], 'KC_COMMA', ON), entry(3, [], 'KC_SCLN', ON)];
        expect(hasLeaderFallback(SVIL_FLAG5_LEADER_FALLBACK)).toBe(true);
        expect(hasLeaderFallback(0x03)).toBe(false);
        expect(leaderFallbackIndex({ leaders, feature_flags5: SVIL_FLAG5_LEADER_FALLBACK })).toBe(2);
        expect(leaderFallbackKeycode({ leaders, feature_flags5: SVIL_FLAG5_LEADER_FALLBACK })).toBe('KC_COMMA');
        expect(leaderFallbackIndex({ leaders, feature_flags5: 0x03 })).toBe(-1);
        expect(leaderFallbackKeycode({ leaders: blanks(4), feature_flags5: SVIL_FLAG5_LEADER_FALLBACK })).toBeNull();
    });

    it('is set in the last blank slot, and written as an enabled entry with an empty sequence', () => {
        const leaders = [entry(0, ['KC_A'], 'KC_B', ON), entry(1, ['KC_C']), ...blanks(2).map((e, i) => ({ ...e, ldrid: i + 2 }))];
        const r = setLeaderFallback(leaders, 'KC_COMMA')!;
        expect(r.changed).toEqual([3]);
        expect(r.leaders[3]).toEqual(entry(3, [], 'KC_COMMA', ON));
        expect(r.leaders[2]).toEqual(leaders[2]);
        expect(r.leaders[0]).toEqual(leaders[0]);
    });

    it('keeps exactly one: changing it reuses its slot, and other fallback-shaped entries turn off', () => {
        const leaders = [entry(0, [], 'KC_DOT', ON), entry(1, [], 'KC_SCLN', ON), entry(2, [])];
        const r = setLeaderFallback(leaders, 'KC_COMMA')!;
        expect(r.changed).toEqual([0, 1]);
        expect(r.leaders[0]).toEqual(entry(0, [], 'KC_COMMA', ON));
        expect(r.leaders[1].options & ON).toBe(0);
        expect(r.leaders.filter((e) => e.options & ON).length).toBe(1);
    });

    it('clears to a blank slot', () => {
        const r = setLeaderFallback([entry(0, ['KC_A'], 'KC_B', ON), entry(1, [], 'KC_COMMA', ON)], null)!;
        expect(r.changed).toEqual([1]);
        expect(r.leaders[1]).toEqual(entry(1, []));
    });

    it('needs a free slot for a new fallback', () => {
        expect(setLeaderFallback([entry(0, ['KC_A'], 'KC_B', ON)], 'KC_COMMA')).toBeNull();
    });

    it('draws the character the key types', () => {
        expect(fallbackLegend('<\n,')).toBe(',');
        expect(fallbackLegend('A')).toBe('A');
        expect(fallbackLegend(undefined)).toBe('');
    });
});

describe('Leader keys', () => {
    it('are the Leader key; there is no second Leader key', () => {
        expect(isLeaderKeycode('QK_LEADER')).toBe(true);
        expect(isLeaderKeycode('QK_LEAD')).toBe(true);
        expect(isLeaderKeycode('KC_COMMA')).toBe(false);
        expect(isLeaderKeycode('KC_NO')).toBe(false);
    });

    it("can't be combo inputs, with a short reason", () => {
        expect(comboInputRefusal('QK_LEADER')).toBe(COMBO_LEADER_REFUSAL);
        expect(comboInputRefusal('KC_A')).toBeNull();
        expect(COMBO_LEADER_REFUSAL).toBe("Leader keys can't trigger combos.");
    });
});

describe('the Leader legend', () => {
    const board = (leaders: LeaderEntry[], flags5 = SVIL_FLAG5_LEADER_FALLBACK) => ({ leaders, feature_flags5: flags5 }) as any;

    it('is Leader on top with the fallback character inside when a fallback is set', () => {
        const c = getKeyContents(board([entry(0, [], 'KC_COMMA', ON)]), 'QK_LEADER');
        expect(c.type).toBe('leadfallback');
        expect(c.top).toBe('Leader');
        expect(c.str).toBe(',');
    });

    it('is plain Leader with no fallback, a fallback entry that is off, or older firmware', () => {
        expect(getKeyContents(board([]), 'QK_LEADER').type).not.toBe('leadfallback');
        expect(getKeyContents(board([entry(0, [], 'KC_COMMA')]), 'QK_LEADER').type).not.toBe('leadfallback');
        expect(getKeyContents(board([entry(0, [], 'KC_COMMA', ON)], 0x03), 'QK_LEADER').type).not.toBe('leadfallback');
    });
});

describe('fallbackEntryIndex', () => {
    it('is the fallback entry, or else the last free slot, or -1 when full', () => {
        expect(fallbackEntryIndex([entry(0, ['KC_A'], 'KC_B', ON), entry(1, [], 'KC_COMMA', ON), entry(2, [])])).toBe(1);
        expect(fallbackEntryIndex([entry(0, ['KC_A'], 'KC_B', ON), entry(1, []), entry(2, [])])).toBe(2);
        expect(fallbackEntryIndex([entry(0, ['KC_A'], 'KC_B', ON)])).toBe(-1);
    });
});

describe('fallbackRefusal', () => {
    it('takes character keys, alone or with Shift', () => {
        for (const kc of ['KC_COMM', 'KC_A', 'KC_1', 'KC_SPC', 'KC_SLSH', 'LSFT(KC_COMM)', 'RSFT(KC_DOT)', 0x36]) {
            expect(fallbackRefusal(kc)).toBeNull();
        }
    });
    it('refuses keys that type no character', () => {
        for (const kc of ['KC_F1', 'KC_ENT', 'KC_LEFT', 'KC_LSFT', 'MO(1)', 'LT(1,KC_A)', 'KC_P1', '']) {
            expect(fallbackRefusal(kc)).toBe(FALLBACK_NOT_CHARACTER);
        }
    });
    it('refuses Ctrl, Alt and GUI', () => {
        for (const kc of ['LCTL(KC_A)', 'LALT(KC_COMM)', 'LGUI(KC_A)', 'C_S(KC_A)']) {
            expect(fallbackRefusal(kc)).toBe(FALLBACK_MODIFIER_REFUSAL);
        }
    });
    it('refuses Leader keys', () => {
        expect(fallbackRefusal('QK_LEADER')).toBe(FALLBACK_LEADER_REFUSAL);
    });
});

describe('Leader timeout shown for a stored 0', () => {
    it('is 1000 ms on Sval Leader firmware (the fallback flag)', () => {
        expect(effectiveLeaderTimeout(0, SVIL_FLAG5_LEADER_FALLBACK, 300)).toBe(1000);
        expect(effectiveLeaderTimeout(undefined, SVIL_FLAG5_LEADER_FALLBACK | 0x03, 300)).toBe(1000);
    });
    it('stays 300 ms on older firmware', () => {
        expect(effectiveLeaderTimeout(0, 0x03, 300)).toBe(300);
        expect(effectiveLeaderTimeout(0, undefined, 300)).toBe(300);
    });
    it('shows a stored value as it is on both', () => {
        expect(effectiveLeaderTimeout(750, SVIL_FLAG5_LEADER_FALLBACK, 300)).toBe(750);
        expect(effectiveLeaderTimeout(750, 0, 300)).toBe(750);
    });
});
