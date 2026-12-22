import { describe, expect, it } from 'vitest';
import { AltRepeatKeyOptions, ComboOptions, LeaderOptions, type ComboEntry } from '../../src/types/keyboard.types';
import { comboForBoard, isBlankCombo, isComboComplete, settleCombo, startNewAltRepeat, startNewLeader, withComboForBoard } from '../../src/utils/combo-edit';

const ON = ComboOptions.ENABLED;
const combo = (keys: string[], output = 'KC_NO', options = 0): ComboEntry =>
    ({ cmbid: 0, keys, output, options }) as ComboEntry;
const blank = () => combo(['KC_NO', 'KC_NO', 'KC_NO', 'KC_NO']);

describe('combos edited in Keybard', () => {
    it('knows a blank slot', () => {
        expect(isBlankCombo(blank())).toBe(true);
        expect(isBlankCombo(undefined)).toBe(true);
        expect(isBlankCombo(combo(['KC_J', 'KC_NO', 'KC_NO', 'KC_NO']))).toBe(false);
        expect(isBlankCombo(combo(['KC_NO', 'KC_NO', 'KC_NO', 'KC_NO'], 'KC_ESC'))).toBe(false);
    });

    it('is complete only with two keys and an output', () => {
        expect(isComboComplete(undefined)).toBe(false);
        expect(isComboComplete(blank())).toBe(false);
        expect(isComboComplete(combo(['KC_BTN1', 'KC_NO', 'KC_NO', 'KC_NO']))).toBe(false);
        expect(isComboComplete(combo(['KC_BTN1', 'KC_NO', 'KC_NO', 'KC_NO'], 'KC_PSCR'))).toBe(false);
        expect(isComboComplete(combo(['KC_BTN1', 'KC_BTN3', 'KC_NO', 'KC_NO']))).toBe(false);
        expect(isComboComplete(combo(['KC_BTN3', 'KC_BTN1', 'KC_NO', 'KC_NO'], 'KC_PSCR'))).toBe(true);
        // Blank slots between keys don't matter: the keys are moved up when written.
        expect(isComboComplete(combo(['KC_NO', 'KC_J', 'KC_NO', 'KC_K'], 'KC_ESC'))).toBe(true);
        expect(isComboComplete(combo(['', 'KC_J', 'KC_K'], ''))).toBe(false);
    });

    it('keeps a combo off while it is being made', () => {
        // Mouse 1 into the first slot of a blank combo: it must not go live.
        expect(settleCombo(blank(), combo(['KC_BTN1', 'KC_NO', 'KC_NO', 'KC_NO'])).options & ON).toBe(0);
        expect(settleCombo(blank(), combo(['KC_NO', 'KC_NO', 'KC_NO', 'KC_NO'], 'KC_ESC')).options & ON).toBe(0);
        expect(settleCombo(blank(), combo(['KC_BTN1', 'KC_BTN3', 'KC_NO', 'KC_NO'], 'KC_NO', ON)).options & ON).toBe(0);
    });

    it('turns a combo on when it becomes complete, keeping its combo term', () => {
        const before = combo(['KC_BTN3', 'KC_BTN1', 'KC_NO', 'KC_NO'], 'KC_NO', 80);
        const after = combo(['KC_BTN3', 'KC_BTN1', 'KC_NO', 'KC_NO'], 'KC_PSCR', 80);
        expect(settleCombo(before, after).options).toBe(ON | 80);
    });

    it('leaves a complete combo that stays complete as it was, off or on', () => {
        const before = combo(['KC_J', 'KC_K', 'KC_NO', 'KC_NO'], 'KC_ESC', 0);
        expect(settleCombo(before, combo(['KC_J', 'KC_L', 'KC_NO', 'KC_NO'], 'KC_ESC', 0)).options).toBe(0);
        expect(settleCombo(before, combo(['KC_J', 'KC_L', 'KC_NO', 'KC_NO'], 'KC_ESC', ON)).options).toBe(ON);
    });

    it('turns a complete combo off when a key or the output is removed', () => {
        const before = combo(['KC_J', 'KC_K', 'KC_NO', 'KC_NO'], 'KC_ESC', ON | 50);
        expect(settleCombo(before, combo(['KC_J', 'KC_NO', 'KC_NO', 'KC_NO'], 'KC_ESC', ON | 50)).options).toBe(50);
        expect(settleCombo(before, combo(['KC_J', 'KC_K', 'KC_NO', 'KC_NO'], 'KC_NO', ON | 50)).options).toBe(50);
    });

    it('does nothing when the slot stays blank (clearing an empty slot)', () => {
        expect(settleCombo(blank(), blank()).options).toBe(0);
    });

    it('writes an incomplete combo to the board off, with its keys kept', () => {
        const half = combo(['KC_BTN1', 'KC_NO', 'KC_NO', 'KC_NO'], 'KC_NO', ON | 40);
        expect(comboForBoard(half)).toEqual({ ...half, options: 40 });
    });

    it('writes a complete combo with its keys moved to the front', () => {
        const gappy = combo(['KC_NO', 'KC_J', 'KC_NO', 'KC_K'], 'KC_ESC', ON);
        expect(comboForBoard(gappy)).toEqual({ ...gappy, keys: ['KC_J', 'KC_K', 'KC_NO', 'KC_NO'], options: ON });
    });

    it('changes only the one combo in the board copy', () => {
        const kb = { combos: [combo(['KC_J', 'KC_K', 'KC_NO', 'KC_NO'], 'KC_ESC', ON), combo(['KC_BTN1', 'KC_NO', 'KC_NO', 'KC_NO'], 'KC_NO', ON)] };
        const copy = withComboForBoard(kb, 1);
        expect(copy.combos[0]).toBe(kb.combos[0]);
        expect(copy.combos[1].options & ON).toBe(0);
        expect(kb.combos[1].options & ON).toBe(ON); // the caller's keyboard is untouched
    });
});

describe('new leaders and alt-repeat keys start on', () => {
    const NO5 = ['KC_NO', 'KC_NO', 'KC_NO', 'KC_NO', 'KC_NO'];
    const leader = (sequence: string[], output = 'KC_NO', options = 0) => ({ ldrid: 0, sequence, output, options });
    const alt = (keycode: string, alt_keycode = 'KC_NO', options = 0) => ({ arkid: 0, keycode, alt_keycode, allowed_mods: 0, options });

    it('turns a leader on when its first key goes into a blank slot', () => {
        expect(startNewLeader(leader([...NO5]), leader(['KC_A', ...NO5.slice(1)])).options).toBe(LeaderOptions.ENABLED);
    });
    it('keeps a leader with no sequence off: on, the firmware reads it as the fallback', () => {
        expect(startNewLeader(leader([...NO5]), leader([...NO5], 'KC_B')).options).toBe(0);
        expect(startNewLeader(leader([...NO5], 'KC_B'), leader(['KC_A', ...NO5.slice(1)], 'KC_B')).options).toBe(LeaderOptions.ENABLED);
        expect(startNewLeader(leader(['KC_A'], 'KC_B', LeaderOptions.ENABLED), leader([], 'KC_B', LeaderOptions.ENABLED)).options).toBe(0);
    });
    it('leaves a leader that had keys as it was, and a blank one that stays blank', () => {
        expect(startNewLeader(leader(['KC_A', ...NO5.slice(1)]), leader(['KC_A', 'KC_B', 'KC_NO', 'KC_NO', 'KC_NO'])).options).toBe(0);
        expect(startNewLeader(leader([...NO5]), leader([...NO5])).options).toBe(0);
    });
    it('turns an alt-repeat key on when its first key goes into a blank slot, keeping its other options', () => {
        expect(startNewAltRepeat(alt('KC_NO', 'KC_NO', AltRepeatKeyOptions.BIDIRECTIONAL), alt('KC_A', 'KC_NO', AltRepeatKeyOptions.BIDIRECTIONAL)).options)
            .toBe(AltRepeatKeyOptions.ENABLED | AltRepeatKeyOptions.BIDIRECTIONAL);
        expect(startNewAltRepeat(alt('KC_NO'), alt('KC_NO', 'KC_B')).options).toBe(AltRepeatKeyOptions.ENABLED);
    });
    it('leaves an alt-repeat key that had keys as it was', () => {
        expect(startNewAltRepeat(alt('KC_A', 'KC_B'), alt('KC_A', 'KC_C')).options).toBe(0);
    });
});
