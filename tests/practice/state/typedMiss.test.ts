import { describe, expect, it } from 'vitest';
import { resolveKeymap } from '@/features/practice/keymap/resolver';
import { LessonRun } from '@/features/practice/state/lessonRun';
import type { TextInputSettings } from '@/features/practice/vendor/keybr/textinput/index.ts';
import type { IInputEvent, IKeyboardEvent } from '@/features/practice/vendor/keybr/textinput-events/index.ts';
import { typedMarkLabel, typedMarkSpoken } from '@/features/practice/ui/typedMark';
import { svalDefault } from '../fixtures/boards';

// A wrong keystroke with Stop on error on: the run keeps the character the OS produced, so the text
// can show "wanted X, typed Y" on the caret's position until it advances or a backspace.

const cp = (s: string) => s.codePointAt(0)!;
let clock = 0;
const key = (char: string): IInputEvent => ({ type: 'input', timeStamp: (clock += 200), inputType: 'appendChar', codePoint: cp(char), timeToType: 0 });
const enter = (): IInputEvent => ({ type: 'input', timeStamp: (clock += 200), inputType: 'appendLineBreak', codePoint: 0, timeToType: 0 });
const backspace = (): IInputEvent => ({ type: 'input', timeStamp: (clock += 200), inputType: 'clearChar', codePoint: 0, timeToType: 0 });
const clearWord = (): IInputEvent => ({ type: 'input', timeStamp: (clock += 200), inputType: 'clearWord', codePoint: 0, timeToType: 0 });

const board = svalDefault();
const resolution = resolveKeymap({ keymap: board.keymap!, rows: board.rows, cols: board.cols });

function run(text: string, settings: Partial<TextInputSettings> = {}) {
    clock = 0;
    return new LessonRun({
        text,
        textInput: { stopOnError: true, forgiveErrors: false, spaceSkipsWords: false, ...settings },
        resolution,
        cols: board.cols,
    });
}

const label = (r: LessonRun) => (r.typedMiss ? typedMarkLabel(r.typedMiss) : null);

describe('LessonRun.typedMiss (Stop on error)', () => {
    it.each([
        ['a letter', 'abc', 's', 's'],
        ['a digit', 'abc', '7', '7'],
        ['punctuation', 'abc', ';', ';'],
        ['a shifted character', 'abc', 'A', 'A'],
        ['a shifted symbol', 'abc', '!', '!'],
        ['a non-Latin character from the OS layout', 'abc', 'ф', 'ф'],
    ])('keeps %s typed instead of the expected one', (_name, text, typed, shown) => {
        const r = run(text);
        r.onInput(key(typed));
        expect(r.typoPending).toBe(true);
        expect(r.typedMiss).toEqual({ codePoint: cp(typed), lineBreak: false });
        expect(label(r)).toBe(shown);
    });

    it('a letter where a space was wanted', () => {
        const r = run('a b');
        r.onInput(key('a'));
        r.onInput(key('x'));
        expect(label(r)).toBe('x');
    });

    it('a Space where a letter was wanted is a miss only after a typo (keybr ignores a lone stray Space), and shows as ␣', () => {
        const r = run('abc');
        r.onInput(key(' '));
        expect(r.typoPending).toBe(false);
        expect(r.typedMiss).toBeNull();
        r.onInput(key('x'));
        r.onInput(key(' '));
        expect(r.typedMiss).toEqual({ codePoint: 0x20, lineBreak: false });
        expect(label(r)).toBe('␣');
    });

    it('Enter shows as ↵, not as the space the lesson takes it for', () => {
        const r = run('abc');
        r.onInput(key('x'));
        r.onInput(enter());
        expect(r.typedMiss).toEqual({ codePoint: 0x20, lineBreak: true });
        expect(label(r)).toBe('↵');
    });

    it('repeated misses on one position show the latest character', () => {
        const r = run('abc');
        r.onInput(key('x'));
        r.onInput(key('y'));
        expect(label(r)).toBe('y');
    });

    it('clears when the right character is typed, and the position keeps its miss', () => {
        const r = run('abc');
        r.onInput(key('x'));
        r.onInput(key('a'));
        expect(r.typedMiss).toBeNull();
        expect(r.textInput.pos).toBe(1);
        expect(r.events.map((e) => e.kind)).toEqual(['miss', 'hit']);
        // The miss event already records what was typed, for the stats.
        expect(r.events[0].typed).toBe(cp('x'));
    });

    it('clears on a backspace while the typo stays pending', () => {
        const r = run('abc');
        r.onInput(key('x'));
        r.onInput(backspace());
        expect(r.typedMiss).toBeNull();
        expect(r.typoPending).toBe(true);
        r.onInput(key('a'));
        expect(r.textInput.pos).toBe(1);
        expect(r.typedMiss).toBeNull();
    });

    it('clears on a word backspace', () => {
        const r = run('abc');
        r.onInput(key('a'));
        r.onInput(key('x'));
        r.onInput(clearWord());
        expect(r.typedMiss).toBeNull();
    });

    it('clears when Space skips the rest of the word', () => {
        const r = run('abc def', { spaceSkipsWords: true });
        r.onInput(key('a'));
        r.onInput(key('x'));
        expect(label(r)).toBe('x');
        r.onInput(key(' '));
        expect(r.textInput.pos).toBe(4);
        expect(r.typedMiss).toBeNull();
    });

    it('clears when Forgive errors recovers the position', () => {
        const r = run('abcdef', { forgiveErrors: true });
        r.onInput(key('x'));
        expect(label(r)).toBe('x');
        for (const c of 'bcd') r.onInput(key(c));
        expect(r.textInput.pos).toBe(4);
        expect(r.typedMiss).toBeNull();
    });

    it('a stray Space before a word is not a miss and leaves no mark', () => {
        const r = run('ab cd');
        r.onInput(key('a'));
        r.onInput(key('b'));
        r.onInput(key(' '));
        r.onInput(key(' '));
        expect(r.typedMiss).toBeNull();
    });

    it.each([true, false])('Stop on error off (Forgive errors %s): the latest wrong key, and a backspace shows the one before', (forgiveErrors) => {
        const r = run('abc', { stopOnError: false, forgiveErrors });
        for (const c of 'xyz') r.onInput(key(c));
        expect(r.typoPending).toBe(true);
        expect(r.textInput.pos).toBe(0);
        expect(label(r)).toBe('z');
        r.onInput(backspace());
        expect(label(r)).toBe('y');
        r.onInput(backspace());
        r.onInput(backspace());
        expect(r.typedMiss).toBeNull();
    });

    it('Stop on error off, Forgive errors off: the right key refused while wrong ones wait leaves the latest wrong one', () => {
        const r = run('abc', { stopOnError: false, forgiveErrors: false });
        r.onInput(key('x'));
        r.onInput(key('a'));
        expect(r.textInput.pos).toBe(0);
        expect(label(r)).toBe('x');
        r.onInput(backspace());
        expect(label(r)).toBe('x');
        r.onInput(backspace());
        expect(r.typedMiss).toBeNull();
    });

    it.each([true, false])('a replaced-character recovery keeps the wrong key on the passed position (Stop on error %s)', (stopOnError) => {
        const r = run('abcdef', { stopOnError, forgiveErrors: true });
        for (const c of 'xbcd') r.onInput(key(c));
        expect(r.textInput.pos).toBe(4);
        expect(r.typedMiss).toBeNull();
        expect(r.typedAt(0)).toEqual({ codePoint: cp('x'), lineBreak: false });
        expect(r.typedAt(1)).toBeNull();
        // Stats unchanged: the passed position is still one miss with what was typed.
        expect(r.events.filter((e) => e.kind === 'miss').map((e) => e.typed)).toEqual([cp('x')]);
    });

    it('a skipped-character recovery leaves no typed key (nothing was typed there)', () => {
        const r = run('abcdef', { stopOnError: false, forgiveErrors: true });
        for (const c of 'bcd') r.onInput(key(c));
        expect(r.textInput.pos).toBe(4);
        expect(r.typedAt(0)).toBeNull();
    });

    it('a word backspace takes back the passed positions and their typed keys', () => {
        const r = run('abcdef gh', { stopOnError: true, forgiveErrors: true });
        for (const c of 'xbcd') r.onInput(key(c));
        expect(r.typedAt(0)).not.toBeNull();
        r.onInput(clearWord());
        expect(r.textInput.pos).toBe(0);
        expect(r.typedAt(0)).toBeNull();
    });

    it('a keystroke dropped for Caps Lock leaves no mark', () => {
        const r = run('abc');
        r.onKey({ type: 'keydown', timeStamp: 1, code: 'KeyX', key: 'X', modifiers: ['CapsLock'] } as unknown as IKeyboardEvent);
        r.onInput(key('X'));
        expect(r.typedMiss).toBeNull();
        expect(r.typoPending).toBe(false);
    });
});

describe('typedMarkLabel', () => {
    it.each([
        [{ codePoint: cp('e'), lineBreak: false }, 'e'],
        [{ codePoint: cp('É'), lineBreak: false }, 'É'],
        [{ codePoint: 0x20, lineBreak: false }, '␣'],
        [{ codePoint: 0xa0, lineBreak: false }, '␣'],
        [{ codePoint: 0x09, lineBreak: false }, '⇥'],
        [{ codePoint: 0x20, lineBreak: true }, '↵'],
        [{ codePoint: 0x200b, lineBreak: false }, 'U+200B'],
        [{ codePoint: 0x07, lineBreak: false }, 'U+0007'],
        [{ codePoint: 0x1f600, lineBreak: false }, '😀'],
    ])('%o shows as %s', (miss, shown) => {
        expect(typedMarkLabel(miss)).toBe(shown);
    });
});

describe('typedMarkSpoken', () => {
    it.each([
        [{ codePoint: 0x20, lineBreak: false }, 'Space'],
        [{ codePoint: 0xa0, lineBreak: false }, 'Space'],
        [{ codePoint: 0x09, lineBreak: false }, 'Tab'],
        [{ codePoint: 0x20, lineBreak: true }, 'Enter'],
        [{ codePoint: cp('q'), lineBreak: false }, 'q'],
    ])('%o is read as %s', (miss, spoken) => {
        expect(typedMarkSpoken(miss)).toBe(spoken);
    });
});
