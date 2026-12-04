import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, renderHook } from '@testing-library/react';
import { KeyBindingProvider, useKeyBinding } from '../../src/contexts/KeyBindingContext';
import {
    FALLBACK_MODIFIER_REFUSAL, FALLBACK_NOT_CHARACTER, LEADER_FALLBACK_REFUSED_EVENT,
} from '../../src/constants/leader-fallback';

// The Leaders panel's fallback slot: one typed character sets it, whatever
// "Typing Binds a Key" says; Esc cancels; Ctrl, Alt, GUI and non-character keys are refused.
const blank = (ldrid: number) => ({ ldrid, sequence: [], output: 'KC_NO', options: 0 });
const mocks = vi.hoisted(() => ({ setKeyboard: vi.fn(), queue: vi.fn(), typing: true }));
vi.mock('@/contexts/KeyboardContext', () => ({
    useKeyboard: () => ({
        keyboard: { rows: 1, cols: 1, layers: 1, keymap: [[0]], feature_flags5: 0x04, leaders: [0, 1, 2, 3].map(blank) },
        setKeyboard: mocks.setKeyboard,
    }),
}));
vi.mock('@/contexts/ChangesContext', () => ({ useChanges: () => ({ queue: mocks.queue }) }));
vi.mock('@/contexts/SettingsContext', () => ({
    useSettings: () => ({ getSetting: (key: string) => (key === 'typing-binds-key' ? mocks.typing : 'none') }),
}));
const wrapper = ({ children }: { children: React.ReactNode }) => <KeyBindingProvider>{children}</KeyBindingProvider>;

function select() {
    const hook = renderHook(() => useKeyBinding(), { wrapper });
    act(() => hook.result.current.selectLeaderFallback());
    return hook;
}
const written = () => mocks.setKeyboard.mock.calls.at(-1)?.[0].leaders[3];

describe('Leader fallback slot: typing a key', () => {
    let refusals: string[] = [];
    const onRefused = (e: Event) => refusals.push((e as CustomEvent).detail.reason);
    beforeEach(() => {
        window.removeEventListener(LEADER_FALLBACK_REFUSED_EVENT, onRefused);
        vi.clearAllMocks();
        mocks.typing = true;
        refusals = [];
        window.addEventListener(LEADER_FALLBACK_REFUSED_EVENT, onRefused);
    });

    it.each([true, false])('sets the fallback from a typed comma (Typing Binds a Key %s)', (typing) => {
        mocks.typing = typing;
        const { result } = select();
        fireEvent.keyDown(window, { key: ',', code: 'Comma' });
        expect(mocks.setKeyboard).toHaveBeenCalledOnce();
        expect(written()).toMatchObject({ sequence: [], output: 'KC_COMM', options: 0x8000 });
        expect(result.current.selectedTarget).toBeNull();
    });

    it('keeps Shift: Shift and comma set LSFT(KC_COMM)', () => {
        select();
        fireEvent.keyDown(window, { key: 'Shift', code: 'ShiftLeft', shiftKey: true });
        fireEvent.keyDown(window, { key: '<', code: 'Comma', shiftKey: true });
        expect(mocks.setKeyboard).toHaveBeenCalledOnce();
        expect(written().output).toMatch(/^LSFT\(KC_COMM(A)?\)$/);
    });

    it('Esc cancels and sets nothing', () => {
        const { result } = select();
        fireEvent.keyDown(window, { key: 'Escape', code: 'Escape' });
        expect(result.current.selectedTarget).toBeNull();
        expect(mocks.setKeyboard).not.toHaveBeenCalled();
    });

    it('waits through a lone modifier', () => {
        const { result } = select();
        fireEvent.keyDown(window, { key: 'Control', code: 'ControlLeft', ctrlKey: true });
        expect(result.current.selectedTarget?.type).toBe('leaderFallback');
        expect(refusals).toEqual([]);
    });

    it('refuses Ctrl, Alt or GUI with a key, and stays selected', () => {
        const { result } = select();
        fireEvent.keyDown(window, { key: 'a', code: 'KeyA', ctrlKey: true });
        expect(mocks.setKeyboard).not.toHaveBeenCalled();
        expect(refusals).toEqual([FALLBACK_MODIFIER_REFUSAL]);
        expect(result.current.selectedTarget?.type).toBe('leaderFallback');
    });

    it.each([['F5', 'F5'], ['Enter', 'Enter'], ['ArrowLeft', 'ArrowLeft']])('refuses %s, a key that types no character', (key, code) => {
        const { result } = select();
        fireEvent.keyDown(window, { key, code });
        expect(mocks.setKeyboard).not.toHaveBeenCalled();
        expect(refusals).toEqual([FALLBACK_NOT_CHARACTER]);
        expect(result.current.selectedTarget?.type).toBe('leaderFallback');
    });

    it('takes a key picked in a picker the same way', () => {
        const { result } = select();
        act(() => result.current.assignKeycode('KC_DOT'));
        expect(written()).toMatchObject({ output: 'KC_DOT', options: 0x8000 });
        const again = select();
        act(() => again.result.current.assignKeycode('KC_F1'));
        expect(refusals).toEqual([FALLBACK_NOT_CHARACTER]);
    });
});
