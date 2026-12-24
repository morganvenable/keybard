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

    // One edit as the editor makes it: settle against the entry before, then the
    // board gets comboForBoard of the result.
    const edit = (before: ComboEntry, change: (c: ComboEntry) => void): ComboEntry => {
        const after = { ...before, keys: [...before.keys] };
        change(after);
        return settleCombo(before, after);
    };
    const onBoard = (c: ComboEntry) => (comboForBoard(c).options & ON) !== 0;
    const wants = (c: ComboEntry) => (c.options & ON) !== 0;
    const COMPLETE = ['KC_J', 'KC_K', 'KC_NO', 'KC_NO'];

    it('turns a new combo on, and the board gets it only once it is complete', () => {
        // Mouse 1 into the first slot of a blank combo: it must not go live.
        let c = edit(blank(), (x) => { x.keys[0] = 'KC_BTN1'; });
        expect([wants(c), onBoard(c)]).toEqual([true, false]);
        c = edit(c, (x) => { x.keys[1] = 'KC_BTN3'; });
        expect([wants(c), onBoard(c)]).toEqual([true, false]);
        c = edit(c, (x) => { x.output = 'KC_PSCR'; });
        expect([wants(c), onBoard(c)]).toEqual([true, true]);
        // The output first works the same way.
        c = edit(blank(), (x) => { x.output = 'KC_ESC'; });
        expect([wants(c), onBoard(c)]).toEqual([true, false]);
    });

    it('keeps a new combo the user switched off, off once it is complete', () => {
        let c = edit(blank(), (x) => { x.keys[0] = 'KC_J'; });
        c = { ...c, options: c.options & ~ON };
        c = edit(c, (x) => { x.keys[1] = 'KC_K'; });
        c = edit(c, (x) => { x.output = 'KC_ESC'; });
        expect([wants(c), onBoard(c)]).toEqual([false, false]);
    });

    it('keeps a complete combo that is off, off: trash a key, then pick another', () => {
        const off = combo(COMPLETE, 'KC_ESC', 80);
        let c = edit(off, (x) => { x.keys[1] = 'KC_NO'; });
        expect([wants(c), onBoard(c)]).toEqual([false, false]);
        c = edit(c, (x) => { x.keys[1] = 'KC_L'; });
        expect(c.options).toBe(80);
        expect(onBoard(c)).toBe(false);
    });

    it('keeps a complete combo that is off, off: clear the output, then pick another', () => {
        let c = edit(combo(COMPLETE, 'KC_ESC', 0), (x) => { x.output = 'KC_NO'; });
        c = edit(c, (x) => { x.output = 'KC_TAB'; });
        expect([wants(c), onBoard(c)]).toEqual([false, false]);
    });

    it('keeps a complete combo that is off, off: drag a key out, then another in', () => {
        // Dragging a key off the slot clears it; dropping one in sets it.
        let c = edit(combo(COMPLETE, 'KC_ESC', 0), (x) => { x.keys[0] = 'KC_NO'; });
        c = edit(c, (x) => { x.keys[3] = 'KC_M'; });
        expect([wants(c), onBoard(c)]).toEqual([false, false]);
        // Swapping a key with the output keeps it off too.
        c = edit(c, (x) => { [x.keys[1], x.output] = [x.output, x.keys[1]]; });
        expect([wants(c), onBoard(c)]).toEqual([false, false]);
    });

    it('writes a complete combo that is on off while a key is missing, and on again once it is back', () => {
        let c = edit(combo(COMPLETE, 'KC_ESC', ON | 50), (x) => { x.keys[0] = 'KC_NO'; });
        expect([wants(c), onBoard(c)]).toEqual([true, false]);
        expect(comboForBoard(c).options).toBe(50);
        c = edit(c, (x) => { x.output = 'KC_NO'; });
        expect(onBoard(c)).toBe(false);
        c = edit(c, (x) => { x.keys[0] = 'KC_H'; });
        expect(onBoard(c)).toBe(false); // still no output
        c = edit(c, (x) => { x.output = 'KC_ENT'; });
        expect([wants(c), onBoard(c), c.options]).toEqual([true, true, ON | 50]);
    });

    it('leaves a complete combo that stays complete as it was, off or on', () => {
        const before = combo(['KC_J', 'KC_K', 'KC_NO', 'KC_NO'], 'KC_ESC', 0);
        expect(settleCombo(before, combo(['KC_J', 'KC_L', 'KC_NO', 'KC_NO'], 'KC_ESC', 0)).options).toBe(0);
        expect(settleCombo(before, combo(['KC_J', 'KC_L', 'KC_NO', 'KC_NO'], 'KC_ESC', ON)).options).toBe(ON);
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
