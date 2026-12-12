import { describe, expect, it, vi } from 'vitest';
import { fileService } from '../../src/services/file.service';
import { leftOutNote, prepareImport } from '../../src/services/import-preflight';
import { ImportService } from '../../src/services/import.service';
import type { KeyboardInfo } from '../../src/types/keyboard.types';

// A layout file never writes more table entries than the connected board holds.
// The preflight imports each table up to the board's count and names what was left out.

const combo = (cmbid: number, key = 'KC_A') => ({ cmbid, keys: [key, 'KC_B', 'KC_NO', 'KC_NO'], output: 'KC_C', options: 0x8000 });
const blankCombo = (cmbid: number) => ({ cmbid, keys: ['KC_NO', 'KC_NO', 'KC_NO', 'KC_NO'], output: 'KC_NO', options: 0 });
const td = (idx: number, tap = 'KC_A') => ({ idx, enabled: true, tap, hold: 'KC_B', doubletap: 'KC_NO', taphold: 'KC_NO', tapping_term: 200 });
const ko = (koid: number) => ({ koid, trigger: 'KC_A', replacement: 'KC_B', layers: 0xFFFF, trigger_mods: 0, negative_mod_mask: 0, suppressed_mods: 0, options: 0x80 });
const ark = (arkid: number) => ({ arkid, keycode: 'KC_A', alt_keycode: 'KC_B', allowed_mods: 0, options: 8 });
const leader = (ldrid: number) => ({ ldrid, sequence: ['KC_E'], output: 'KC_F', options: 0x8000 });
const macro = (mid: number) => ({ mid, actions: [['tap', 'KC_A']] as any });
const range = <T,>(n: number, make: (i: number) => T) => Array.from({ length: n }, (_, i) => make(i));

const board = (overrides: Partial<KeyboardInfo> = {}): KeyboardInfo => ({
    rows: 1, cols: 2, layers: 1, keymap: [[4, 5]], svil_proto: 3, macros_size: 256,
    macros: range(2, i => ({ mid: i, actions: [] })), macro_count: 2,
    combos: range(2, blankCombo), combo_count: 2,
    tapdances: range(2, i => td(i, 'KC_NO')), tapdance_count: 2,
    key_overrides: [], key_override_count: 2,
    alt_repeat_keys: [], alt_repeat_key_count: 2,
    leaders: [], leader_count: 2,
    ...overrides,
});

const file = (n: number, overrides: Partial<KeyboardInfo> = {}): KeyboardInfo => board({
    macros: range(n, macro), combos: range(n, i => combo(i)), tapdances: range(n, i => td(i)),
    key_overrides: range(n, ko), alt_repeat_keys: range(n, ark), leaders: range(n, leader),
    ...overrides,
});

function writesFor(wanted: KeyboardInfo, current: KeyboardInfo) {
    const keyboardService = {
        saveSvil: vi.fn(), updateKey: vi.fn(), updateMacros: vi.fn(), updateCombo: vi.fn(), updateTapdance: vi.fn(),
        updateKeyoverride: vi.fn(), updateQMKSetting: vi.fn(), updateAltRepeatKey: vi.fn(), updateLeader: vi.fn(),
    };
    const keys: string[] = [];
    return new ImportService().syncWithKeyboard(wanted, current, async (_d, _cb, m) => { keys.push(m?.writeKey ?? ''); }, { keyboardService })
        .then(() => keys);
}

describe('layout import bounds', () => {
    it('imports a file with more entries than the board holds up to its count and names what was left out', () => {
        const review = prepareImport(file(5), board());
        expect(review.errors).toEqual([]);
        expect(review.warnings).toEqual([
            'This keyboard holds 2 macros. 3 more in the file are left out.',
            'This keyboard holds 2 combos. 3 more in the file are left out.',
            'This keyboard holds 2 tap dances. 3 more in the file are left out.',
            'This keyboard holds 2 key overrides. 3 more in the file are left out.',
            'This keyboard holds 2 alt-repeat keys. 3 more in the file are left out.',
            'This keyboard holds 2 leader sequences. 3 more in the file are left out.',
        ]);
        const kb = review.keyboard;
        expect(kb.macros).toHaveLength(2);
        expect(kb.combos).toEqual([combo(0), combo(1)]);
        expect(kb.tapdances).toHaveLength(2);
        expect(kb.key_overrides).toHaveLength(2);
        expect(kb.alt_repeat_keys).toHaveLength(2);
        expect(kb.leaders).toHaveLength(2);
    });

    it('never plans a write past the end of a table', async () => {
        const current = board();
        const keys = await writesFor(prepareImport(file(5), current).keyboard, current);
        for (const prefix of ['combo', 'tapdance', 'override', 'altrepeat', 'leader']) {
            const indices = keys.filter(k => k.startsWith(`${prefix}:`)).map(k => Number(k.split(':')[1]));
            expect(indices.length, prefix).toBeGreaterThan(0);
            expect(Math.max(...indices), prefix).toBeLessThan(2);
        }
    });

    it('stops writes at the board count even when a caller skips the preflight', async () => {
        const current = board({ combos: range(2, i => combo(i, 'KC_Z')) });
        const keys = await writesFor(file(5), current);
        expect(keys.filter(k => k.startsWith('combo:'))).toEqual(['combo:0', 'combo:1']);
        expect(keys.filter(k => k.startsWith('leader:'))).toEqual(['leader:0', 'leader:1']);
    });

    it('imports a file with exactly the board count without a note', () => {
        const review = prepareImport(file(2), board());
        expect(review.errors).toEqual([]);
        expect(review.warnings).toEqual([]);
        expect(review.keyboard.combos).toEqual([combo(0), combo(1)]);
    });

    it('leaves out blank entries past the end without a note', () => {
        const review = prepareImport(board({ combos: [combo(0), blankCombo(1), blankCombo(2), blankCombo(3)] }), board());
        expect(review.warnings).toEqual([]);
        expect(review.keyboard.combos).toEqual([combo(0), blankCombo(1)]);
    });

    it('counts only entries with something in them', () => {
        const review = prepareImport(board({ combos: [combo(0), combo(1), blankCombo(2), combo(3)] }), board());
        expect(review.warnings).toEqual(['This keyboard holds 2 combos. 1 more in the file is left out.']);
    });

    it('says so when the board has none of a table', () => {
        const review = prepareImport(board({ leaders: range(3, leader) }), board({ leader_count: 0 }));
        expect(review.errors).toEqual([]);
        expect(review.warnings).toEqual(['This keyboard has no leader sequences. The file’s 3 are left out.']);
        expect(review.keyboard.leaders).toEqual([]);
    });

    it('does not reject entries that were left out', () => {
        const review = prepareImport(board({ combos: [combo(0), combo(1), combo(2, 'NOT_A_KEY')] }), board());
        expect(review.errors).toEqual([]);
        expect(review.warnings).toEqual(['This keyboard holds 2 combos. 1 more in the file is left out.']);
    });

    it('names app rules past the 64 the board holds', () => {
        const rules = range(66, i => ({ app_id: i + 1, layers_on: 1, layers_off: 0, key: `app${i}` })) as any;
        const review = prepareImport(board({ app_rules: rules }), board({ feature_flags5: 0x01, app_rules: [] }));
        expect(review.warnings).toEqual(['This keyboard holds 64 app rules. 2 more in the file are left out.']);
        expect(review.keyboard.app_rules).toHaveLength(64);
    });

    it('words a single entry and a one-entry table', () => {
        expect(leftOutNote('tapdances', 1, 1)).toBe('This keyboard holds 1 tap dance. 1 more in the file is left out.');
        expect(leftOutNote('app_rules', 64, 2)).toBe('This keyboard holds 64 app rules. 2 more in the file are left out.');
    });

    it('bounds a legacy .viable file', () => {
        const legacy = fileService.parseContent(JSON.stringify({
            uid: 1, version: 1, viable_protocol: 1, layout: [[['KC_A', 'KC_B']]],
            combo: range(4, () => ({ keys: ['KC_A', 'KC_B'], output: 'KC_C', combo_term: 0, on: true })),
            tap_dance: range(3, () => ({ on_tap: 'KC_A', on_hold: 'KC_B', tapping_term: 200 })),
            macro: [], key_override: [], alt_repeat_key: [], leader: [],
        }));
        const review = prepareImport(legacy, board());
        expect(review.errors).toEqual([]);
        expect(review.warnings).toEqual([
            'This keyboard holds 2 combos. 2 more in the file are left out.',
            'This keyboard holds 2 tap dances. 1 more in the file is left out.',
        ]);
        expect(review.keyboard.combos).toHaveLength(2);
        expect(review.keyboard.tapdances).toHaveLength(2);
    });

    it('bounds a Vial .vil file', () => {
        const vil = fileService.parseContent(JSON.stringify({
            version: 1, vial_protocol: 6, via_protocol: 9, uid: 1,
            layout: [[['KC_A', 'KC_B']]],
            tap_dance: range(3, () => ['KC_A', 'KC_B', 'KC_NO', 'KC_NO', 200]),
            combo: [...range(3, () => ['KC_A', 'KC_B', 'KC_NO', 'KC_NO', 'KC_C']), ['KC_NO', 'KC_NO', 'KC_NO', 'KC_NO', 'KC_NO']],
            key_override: [], macro: [],
        }));
        const review = prepareImport(vil, board());
        expect(review.errors).toEqual([]);
        expect(review.warnings).toEqual(expect.arrayContaining([
            'This keyboard holds 2 combos. 1 more in the file is left out.',
            'This keyboard holds 2 tap dances. 1 more in the file is left out.',
        ]));
        expect(review.keyboard.combos).toHaveLength(2);
        expect(review.keyboard.tapdances).toHaveLength(2);
    });
});
