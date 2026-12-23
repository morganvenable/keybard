import { render } from '@testing-library/react';
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { DragProvider } from '@/contexts/DragContext';
import { Key } from '@/components/Key';
import EditorKey from '@/layout/SecondarySidebar/components/BindingEditor/EditorKey';
import { keyView } from '@/utils/key-view';
import { keyService } from '@/services/key.service';
import { typicalSvalboardInfo } from '../fixtures/keyboard-info.fixture';
import { SVIL_FLAG5_LEADER_FALLBACK } from '@/constants/leader-fallback';
import { LeaderOptions } from '@/types/keyboard.types';

// An editor slot (combo, tap dance, override, leader, macro, alt-repeat) must draw a
// key exactly as the keyboard view draws the same keycode: same legend, same icons.
const layout = vi.hoisted(() => ({ internationalLayout: 'us', layoutMode: 'sidebar', keyVariant: 'default' }));
vi.mock('@/contexts/LayoutSettingsContext', () => ({ useLayoutSettings: () => layout }));
vi.mock('@/contexts/KeyboardContext', () => ({ useKeyboard: () => ({ keyboard: typicalSvalboardInfo }) }));
vi.mock('@/contexts/LayerContext', () => ({ useLayer: () => ({ selectedLayer: 0 }) }));
vi.mock('@/hooks/useKeyDrag', () => ({
    useKeyDrag: ({ unitSize }: { unitSize?: number }) => ({
        isDragSource: false, isDragHover: false, currentUnitSize: unitSize ?? 60,
        handleMouseEnter: () => {}, handleMouseLeave: () => {}, handleMouseDown: () => {}, handleMouseUp: () => {},
    }),
}));

/** The parts of a key a person reads: its text and which icons it shows. */
function legendOf(root: HTMLElement) {
    const key = root.querySelector('[data-keycode], .key, div') as HTMLElement;
    // Each icon by its drawing, so two different icons never compare equal.
    const icons = Array.from(root.querySelectorAll('svg')).map((s) => s.innerHTML).sort();
    return { text: (key?.textContent ?? '').replace(/\s+/g, ' ').trim(), icons };
}

/** The key as Keyboard.tsx draws it: keyView() for the keycode, fed to <Key>. */
function keyboardViewLegend(keycode: string) {
    const view = keyView(typicalSvalboardInfo, keyService.parse(keycode), layout.internationalLayout);
    const { container } = render(
        <DragProvider>
            <div style={{ position: 'relative' }}>
                <Key isRelative x={0} y={0} w={1} h={1} row={-1} col={-1} keycode={view.keycode} label={view.label} keyContents={view.keyContents} variant="default" />
            </div>
        </DragProvider>,
    );
    return legendOf(container);
}

function editorSlotLegend(keycode: string) {
    const { container } = render(
        <DragProvider>
            <EditorKey keycode={keycode} onClick={() => {}} variant="default" />
        </DragProvider>,
    );
    return legendOf(container);
}

const KEYCODES = [
    'KC_BTN1', 'KC_BTN3',            // mouse buttons: mouse icon over the number
    'KC_1', 'KC_A',                  // plain keys
    'MO(1)', 'TG(2)', 'LT1(KC_ENTER)', // layer keys
    'LCTL_T(KC_A)', 'LSFT_T(KC_BTN1)', // mod-taps
    'LSFT(KC_1)', 'LCTL(KC_C)',      // modmasks, shifted and not
    'KC_MS_U', 'KC_WH_D',            // mouse movement and wheel
];

describe('an editor slot draws a key the way the keyboard view does', () => {
    beforeEach(() => { layout.internationalLayout = 'us'; });

    it.each(KEYCODES)('%s', (keycode) => {
        expect(editorSlotLegend(keycode)).toEqual(keyboardViewLegend(keycode));
    });

    it('keeps the mouse icon on Mouse 1 and Mouse 3', () => {
        for (const [kc, n] of [['KC_BTN1', '1'], ['KC_BTN3', '3']]) {
            const legend = editorSlotLegend(kc);
            expect(legend.icons).toHaveLength(1);
            expect(legend.text).toBe(n);
        }
        // The number key has no icon, so the two can't be confused.
        expect(editorSlotLegend('KC_1').icons).toHaveLength(0);
    });

    it.each(['german', 'uk', 'french'])('matches with the %s layout', (id) => {
        layout.internationalLayout = id;
        for (const kc of ['KC_Y', 'KC_3', 'LSFT(KC_3)', 'KC_MINUS', 'KC_BTN1']) {
            expect(editorSlotLegend(kc)).toEqual(keyboardViewLegend(kc));
        }
    });

    it('German Ctrl+Z and GUI-tap Z show the layout letter, as the plain Z key does', () => {
        layout.internationalLayout = 'german';
        const plain = keyboardViewLegend('KC_Z').text.toLowerCase();
        expect(plain).toBe('y');
        for (const kc of ['LCTL(KC_Z)', 'LGUI_T(KC_Z)']) {
            const drawn = keyboardViewLegend(kc).text.toLowerCase();
            expect(drawn).toContain('y');
            expect(drawn).not.toMatch(/\bz\b/);
            expect(editorSlotLegend(kc)).toEqual(keyboardViewLegend(kc));
        }
    });

    it('draws the Leader fallback character in the chosen layout (German ";" key is "ö")', () => {
        const kb = { ...typicalSvalboardInfo, feature_flags5: SVIL_FLAG5_LEADER_FALLBACK, leaders: [{ ldrid: 0, sequence: [], output: 'KC_SCLN', options: LeaderOptions.ENABLED }] } as any;
        const draw = () => {
            const view = keyView(kb, 'QK_LEADER', layout.internationalLayout);
            const { container } = render(
                <DragProvider>
                    <Key isRelative x={0} y={0} w={1} h={1} row={-1} col={-1} keycode={view.keycode} label={view.label} keyContents={view.keyContents} variant="default" />
                </DragProvider>,
            );
            return legendOf(container).text;
        };
        layout.internationalLayout = 'us';
        expect(draw()).toContain(';');
        layout.internationalLayout = 'german';
        expect(draw().toLowerCase()).toContain('ö');
    });
});

