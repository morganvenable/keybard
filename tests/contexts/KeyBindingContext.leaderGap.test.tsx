// A blank key picked into a Leader sequence slot leaves no gap. The firmware
// reads an entry whose first sequence word is 0 as having no sequence.
import { describe, it, expect, vi } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import { KeyBindingProvider, useKeyBinding } from '../../src/contexts/KeyBindingContext';
import { KeyboardProvider, useKeyboard } from '../../src/contexts/KeyboardContext';
import { ChangesProvider } from '../../src/contexts/ChangesContext';
import { SettingsProvider } from '../../src/contexts/SettingsContext';
import { LeaderOptions, type KeyboardInfo, type LeaderEntry } from '../../src/types/keyboard.types';
import { leaderHasSequence, SVIL_FLAG5_LEADER_FALLBACK } from '../../src/constants/leader-fallback';

vi.mock('../../src/services/file.service', () => ({ fileService: { loadFile: vi.fn() } }));
vi.mock('../../src/services/keyboard.service', () => ({
    keyboardService: { init: vi.fn(), load: vi.fn(), updateKey: vi.fn(), updateLeader: vi.fn(), updateAltRepeatKey: vi.fn(), updateCombo: vi.fn(), saveSvil: vi.fn() },
    KeyboardService: { isWebHIDSupported: vi.fn(() => true) },
}));
vi.mock('../../src/services/qmk.service', () => ({ qmkService: { get: vi.fn() } }));
vi.mock('../../src/services/usb.service', () => ({ usbInstance: { open: vi.fn(), close: vi.fn(), getDeviceName: vi.fn() } }));

const ON = LeaderOptions.ENABLED;
const NO5 = ['KC_NO', 'KC_NO', 'KC_NO', 'KC_NO', 'KC_NO'];
const entry = (ldrid: number, sequence: string[], output = 'KC_NO', options = 0): LeaderEntry => ({ ldrid, sequence, output, options });
const wrapper = ({ children }: { children: React.ReactNode }) => (
    <SettingsProvider><ChangesProvider><KeyboardProvider><KeyBindingProvider>{children}</KeyBindingProvider></KeyboardProvider></ChangesProvider></SettingsProvider>
);
const board = { rows: 1, cols: 1, layers: 1, keymap: [['KC_NO']], settings: {}, feature_flags5: SVIL_FLAG5_LEADER_FALLBACK } as unknown as KeyboardInfo;

describe('L1: a blank key in a Leader sequence slot', () => {
    it('L1 blank key picked into slot 0 of an enabled entry leaves no gap', () => {
        const { result: r } = renderHook(() => ({ kb: useKeyboard(), bind: useKeyBinding() }), { wrapper });
        act(() => {
            r.current.kb.setKeyboard({
                ...board,
                leaders: [entry(0, [...NO5]), entry(1, ['KC_A', 'KC_C', 'KC_NO', 'KC_NO', 'KC_NO'], 'KC_B', ON)],
            } as KeyboardInfo);
        });
        act(() => { r.current.bind.selectLeaderKey(1, 'sequence', 0); });
        act(() => { r.current.bind.assignKeycode('KC_NO'); });
        const e = r.current.kb.keyboard!.leaders![1];
        expect(e.sequence[0]).toBe('KC_C');
        expect(e.options & ON).toBe(ON);
        expect(leaderHasSequence(e)).toBe(true);
    });

});
