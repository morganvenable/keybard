import { render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { keyView } from '@/utils/key-view';
import { keyLabel } from '@/utils/key-text';
import { keyService } from '@/services/key.service';
import { typicalSvalboardInfo } from '../fixtures/keyboard-info.fixture';
import CombosPanel from '@/layout/SecondarySidebar/Panels/CombosPanel';
import TapdancePanel from '@/layout/SecondarySidebar/Panels/TapdancePanel';
import OverridesPanel from '@/layout/SecondarySidebar/Panels/OverridesPanel';
import LeadersPanel from '@/layout/SecondarySidebar/Panels/LeadersPanel';
import AltRepeatPanel from '@/layout/SecondarySidebar/Panels/AltRepeatPanel';
import MacrosPanel from '@/layout/SecondarySidebar/Panels/MacrosPanel';
import { PrintableKeymap } from '@/components/PrintableKeymap';
import { ComboLine } from '@/components/combo/KeyInspector';
import { SVALBOARD_LAYOUT } from '@/constants/svalboard-layout';

// Every list tile, inspector chip and printed key names a keycode the way the
// keyboard view does: tiles get keyView()'s keycode, label and contents, and
// text gets keyLabel(), both in the chosen key legends layout.
const state = vi.hoisted(() => ({ board: {} as any, layout: { layoutMode: 'sidebar', internationalLayout: 'us', keyVariant: 'default' } }));
vi.mock('@/contexts/KeyboardContext', () => ({ useKeyboard: () => ({ keyboard: state.board, setKeyboard: vi.fn(), isConnected: false }) }));
vi.mock('@/contexts/LayoutSettingsContext', () => ({ useLayoutSettings: () => state.layout, useOptionalLayoutSettings: () => state.layout }));
vi.mock('@/contexts/LayerContext', () => ({ useLayer: () => ({ selectedLayer: 0 }) }));
vi.mock('@/contexts/KeyBindingContext', () => ({ useKeyBinding: () => ({ assignKeycode: vi.fn(), selectedTarget: null }) }));
vi.mock('@/contexts/PanelsContext', () => ({ usePanels: () => new Proxy({}, { get: (_t, k) => (k === 'itemToEdit' ? null : vi.fn()) }) }));
vi.mock('@/contexts/ChangesContext', () => ({ useChanges: () => ({ queue: vi.fn() }) }));
vi.mock('@/contexts/ComboPreviewContext', () => ({ useComboPreview: () => ({ enabled: false, palette: 'default' }) }));
vi.mock('@/components/combo/ComboPreviewRow', () => ({ ComboPreviewRow: ({ children }: { children: React.ReactNode }) => <>{children}</> }));
vi.mock('@/hooks/useBindingChanges', () => ({ useBindingChanges: () => vi.fn() }));
vi.mock('@/components/Key', () => ({
    Key: ({ keycode, label, keyContents }: { keycode: string; label: string; keyContents?: { type?: string } }) => (
        <div data-testid="key" data-keycode={keycode} data-label={label} data-type={keyContents?.type ?? ''} />
    ),
}));

const KEYS = ['KC_BTN1', 'KC_MS_U', 'KC_PGUP', 'KC_CAPS', 'KC_PSCR', 'MO(2)', 'LT1(KC_A)', 'LSFT(KC_1)', 'LCTL_T(KC_A)', 'KC_Z', 'KC_SCLN', 'LCTL(KC_Z)'];
const LAYOUTS = ['us', 'german', 'uk'];
const NO = 'KC_NO';

function board() {
    const kb = structuredClone(typicalSvalboardInfo) as any;
    kb.combos = KEYS.map((k, i) => ({ cmbid: i, keys: [k, 'KC_J', NO, NO], output: k, options: 1 << 15 }));
    kb.tapdances = KEYS.map((k, i) => ({ idx: i, tap: k, hold: k, doubletap: NO, taphold: NO, tapping_term: 200 }));
    kb.key_overrides = KEYS.map((k) => ({ trigger: k, replacement: k, layers: 0xffff, trigger_mods: 0, negative_mod_mask: 0, suppressed_mods: 0, options: 1 << 7 }));
    kb.leaders = KEYS.map((k, i) => ({ ldrid: i, sequence: [k, NO, NO, NO, NO], output: k, options: 1 << 15 }));
    kb.alt_repeat_keys = KEYS.map((k, i) => ({ arkid: i, keycode: k, alt_keycode: k, allowed_mods: 0, options: 1 << 3 }));
    kb.macros = KEYS.map((k, i) => ({ mid: i, actions: [['tap', k]] }));
    kb.cosmetic = {};
    return kb;
}

/** Each drawn tile's props must equal keyView() of a keycode from KEYS. */
function expectTilesMatchKeyboardView(layout: string) {
    const want = new Map(KEYS.map((k) => {
        const v = keyView(state.board, k, layout);
        return [v.keycode, v];
    }));
    const tiles = screen.getAllByTestId('key').filter((t) => want.has(t.getAttribute('data-keycode')!));
    expect(tiles.length).toBeGreaterThan(0);
    const seen = new Set<string>();
    for (const t of tiles) {
        const v = want.get(t.getAttribute('data-keycode')!)!;
        expect({ keycode: v.keycode, label: t.getAttribute('data-label'), type: t.getAttribute('data-type') })
            .toEqual({ keycode: v.keycode, label: v.label, type: v.keyContents?.type ?? '' });
        seen.add(v.keycode);
    }
    return seen;
}

const PANELS = [
    ['Combos', CombosPanel], ['Tap Dances', TapdancePanel], ['Overrides', OverridesPanel],
    ['Leaders', LeadersPanel], ['Alt-Repeat', AltRepeatPanel], ['Macros', MacrosPanel],
] as const;

describe('list tiles draw keys as the keyboard view does', () => {
    beforeEach(() => { state.board = board(); });
    for (const layout of LAYOUTS) {
        it.each(PANELS)(`%s list (${layout})`, (_name, Panel) => {
            state.layout.internationalLayout = layout;
            render(<Panel />);
            const seen = expectTilesMatchKeyboardView(layout);
            // Mouse 1 at least is drawn, with the label the keyboard gives it.
            expect(seen.has('KC_BTN1')).toBe(true);
        });
    }
    it('Mouse 1 is not labeled like the 1 key', () => {
        const mouse = keyView(state.board, 'KC_BTN1', 'us');
        const one = keyView(state.board, 'KC_1', 'us');
        expect(mouse.label).not.toBe(one.label);
        expect(mouse.label.toLowerCase()).toContain('mouse');
    });
});

describe('text names follow the keyboard and the layout', () => {
    beforeEach(() => { state.board = board(); });

    it.each([
        ['KC_BTN1', 'Mouse 1'], ['KC_MS_U', 'Mouse Up'], ['KC_PGUP', 'Page Up'], ['KC_CAPS', 'Caps'],
        ['KC_PSCR', 'Print Screen'], ['MO(2)', 'MO 2'], ['LT1(KC_A)', 'A / L1'], ['LSFT(KC_1)', 'Shift 1'],
        ['LCTL_T(KC_A)', 'A / Ctrl'], ['KC_NO', 'None'], ['KC_TRNS', 'Transparent'],
    ])('%s is "%s"', (k, name) => {
        expect(keyLabel(state.board, k, 'us')).toBe(name);
    });

    it.each([
        ['german', 'KC_Z', 'Y'], ['german', 'KC_SCLN', 'Ö'], ['german', 'KC_MINUS', 'ß'.toUpperCase()],
        ['german', 'LCTL(KC_Z)', 'Ctrl Y'], ['uk', 'KC_NUHS', '#'], ['us', 'KC_SCLN', ';'],
    ])('in %s, %s is "%s", as its key is drawn', (layout, k, name) => {
        expect(keyLabel(state.board, k, layout)).toBe(name);
    });

    it('a letter name matches the keyboard legend in every layout', () => {
        for (const layout of LAYOUTS) for (const k of ['KC_Z', 'KC_Y', 'KC_SCLN', 'KC_QUOT']) {
            const drawn = keyView(state.board, k, layout).label;
            if ([...drawn].length === 1) expect(keyLabel(state.board, k, layout)).toBe(drawn.toUpperCase());
        }
    });

    it.each(LAYOUTS)('inspector combo chips name keys with keyLabel (%s)', (layout) => {
        state.layout.internationalLayout = layout;
        const c = { index: 0, enabled: true, inputs: ['KC_BTN3', 'KC_BTN1', 'KC_Z'], output: 'LT1(KC_A)' };
        const { container } = render(<ul><ComboLine c={c} hue={0} keyboard={state.board} /></ul>);
        const text = container.textContent ?? '';
        for (const k of [...c.inputs, c.output]) expect(text).toContain(keyLabel(state.board, k, layout));
        expect(text).not.toMatch(/Btn\d|Kc_|Lt1\(/);
    });

    it.each(LAYOUTS)('printed keys are named with keyLabel (%s)', (layout) => {
        // Only matrix positions the print view draws (position 11 has no key).
        const positions = Object.keys(SVALBOARD_LAYOUT).map(Number).slice(0, KEYS.length);
        const keymap: number[] = [];
        positions.forEach((p, i) => { keymap[p] = keyService.parse(KEYS[i]) as number; });
        const { container } = render(<PrintableKeymap keyboard={state.board} layers={[{ index: 0, name: 'Base', keymap }]} layoutId={layout} />);
        const printed = [...container.querySelectorAll('.print-key-label')].map((e) => e.textContent);
        for (const code of keymap.filter((c) => c !== undefined)) expect(printed).toContain(keyLabel(state.board, code, layout));
        expect(printed.join(' ')).not.toMatch(/KC_|LT1\(|MO\(/);
    });
});
