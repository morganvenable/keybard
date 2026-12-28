import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import LessonsPage from '@/features/practice/ui/LessonsPage';
import { NOTICE_TEXT } from '@/features/practice/state/controller';
import { keyService } from '@/services/key.service';
import { rebind, svalDefault } from '../fixtures/boards';
import { keyboardState, layoutState, practice, Providers, resetHarness, startController, typeChar } from './harness';

// P1 Lessons (docs/practice/spec.md §5.2, §5.3, §5.11, §9.9 UI): states, typing through the hidden
// textarea, pause and resume, the status slot, the board, and the panel focus rules of §4.1.

vi.mock('@/hooks/use-mobile', () => ({ useIsMobile: () => false }));
vi.mock('@/contexts/KeyboardContext', async () => { const h = await import('./harness'); return { useKeyboard: () => h.keyboardState }; });
vi.mock('@/contexts/LayoutSettingsContext', async () => { const h = await import('./harness'); return { useLayoutSettings: () => h.layoutState }; });
vi.mock('@/hooks/useKeyDrag', () => ({
    useKeyDrag: ({ variant }: { variant: string }) => ({
        isDragHover: false, isDragSource: false, currentUnitSize: variant === 'small' ? 30 : variant === 'medium' ? 45 : 60,
        handleMouseEnter: () => {}, handleMouseLeave: () => {}, handleMouseDown: () => {}, handleMouseUp: () => {},
    }),
}));
vi.mock('@/features/practice/PracticeProvider', async () => { const h = await import('./harness'); return { usePractice: h.useHarnessPractice }; });

const textarea = () => screen.getByLabelText('Practice text') as HTMLTextAreaElement;
const card = () => document.querySelector('[data-practice-text-card]') as HTMLElement;
const typedCount = () => document.querySelectorAll('[data-glyph="typed"]').length;
const paused = () => !!document.querySelector('[data-practice-paused]');

function renderPage() {
    return render(<Providers><LessonsPage /></Providers>);
}

/** Focuses the surface and resumes, as a click on the text card does. */
function clickCard() {
    act(() => { fireEvent.mouseDown(card()); });
}

function typeNext(n = 1) {
    for (let i = 0; i < n; i++) {
        const c = practice.controller!.run!.expected!;
        act(() => typeChar(textarea(), String.fromCodePoint(c)));
    }
}

beforeEach(() => {
    vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: 1440 });
    resetHarness();
});

afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    resetHarness();
    for (const name of ['primary-nav', 'details-panel']) document.cookie = `${name}:state=; path=/; max-age=0`;
});

describe('Lessons states (§5.3)', () => {
    it('Loading: skeleton strip, metrics and text card', async () => {
        practice.controller = null;
        renderPage();
        expect(document.querySelector('[data-practice-skeleton]')).not.toBeNull();
        expect(document.querySelectorAll('[data-stat-skeleton]')).toHaveLength(5);
        expect(screen.getByRole('heading', { name: 'Practice' })).toBeInTheDocument();
    });

    it('First run: Start replaces strip, metrics and text card; the type row is hidden; Start starts a lesson', async () => {
        const c = await startController({ firstRun: true });
        c.setActive(true);
        renderPage();
        expect(screen.getByRole('heading', { name: 'Start practicing' })).toBeInTheDocument();
        expect(screen.queryByRole('radiogroup', { name: 'Lesson type' })).toBeNull();
        expect(screen.queryByLabelText('Practice text')).toBeNull();
        const start = screen.getByRole('button', { name: 'Start' });
        expect(start).toBeDisabled();
        fireEvent.click(screen.getByRole('button', { name: /Coming from QWERTY/ }));
        expect(screen.getByText('35 wpm')).toBeInTheDocument();
        // The board previews the preset: every letter lit for QWERTY.
        expect(document.querySelectorAll('[data-practice-key][data-state="locked"]')).toHaveLength(0);
        await act(async () => { fireEvent.click(start); });
        await vi.waitFor(() => expect(screen.getByLabelText('Practice text')).toBeInTheDocument());
        expect(c.settings).toMatchObject({ alphabetSize: 1, hints: 'next', targetSpeed: 175 });
        expect(screen.getByRole('radiogroup', { name: 'Lesson type' })).toBeInTheDocument();
    });

    it('Content error: the well with Retry, and the board in the no-lesson look', async () => {
        await startController({ contentFails: true });
        renderPage();
        expect(screen.getByRole('heading', { name: "Practice words didn't load" })).toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'Retry' })).toBeInTheDocument();
        expect(document.querySelectorAll('[data-practice-key][data-state="included"]')).toHaveLength(0);
        expect(document.querySelector('[data-ring]')).toBeNull();
    });

    it('No letters: the well with QWERTY example and Layouts', async () => {
        let board = svalDefault();
        for (let layer = 0; layer < board.keymap!.length; layer++) {
            for (let i = 0; i < board.keymap![layer].length; i++) board = rebind(board, layer, i, keyService.parse('KC_NO'));
        }
        keyboardState.keyboard = board;
        await startController({ keymap: { board }, firstRun: true });
        renderPage();
        expect(screen.getByRole('heading', { name: 'No letters to practice on this keymap' })).toBeInTheDocument();
        fireEvent.click(screen.getByRole('button', { name: 'Layouts' }));
        expect(screen.getByTestId('workspace').textContent).toBe('editor');
        expect(screen.getByTestId('active').textContent).toBe('layouts');
    });

    it('Ready and Paused: the lesson starts paused until the card is clicked; Resume and Enter resume', async () => {
        const c = await startController();
        c.setActive(true);
        renderPage();
        expect(paused()).toBe(true);
        expect(screen.getByRole('button', { name: /Paused/ })).toBeInTheDocument();
        clickCard();
        expect(document.activeElement).toBe(textarea());
        expect(paused()).toBe(false);
        expect(screen.getByRole('button', { name: /Keymap only/ })).toBeInTheDocument();
        // Esc pauses, Enter resumes (and is not typed).
        act(() => { fireEvent.keyDown(textarea(), { key: 'Escape' }); });
        expect(paused()).toBe(true);
        act(() => { fireEvent.keyDown(textarea(), { key: 'Enter' }); });
        expect(paused()).toBe(false);
        expect(typedCount()).toBe(0);
    });
});

describe('Typing (§5.11)', () => {
    it('synthetic input events on the textarea advance the lesson', async () => {
        await startController();
        renderPage();
        clickCard();
        typeNext(5);
        expect(typedCount()).toBe(5);
        expect(practice.controller!.run!.textInput.pos).toBe(5);
    });

    it('a miss shows the current character red on a tint with the typed character below (stop on error)', async () => {
        await startController();
        renderPage();
        clickCard();
        const expected = practice.controller!.run!.expected!;
        act(() => typeChar(textarea(), expected === 0x71 ? 'z' : 'q'));
        const cursor = document.querySelector('[data-cursor]') as HTMLElement;
        expect(cursor.className).toContain('text-kb-red');
        expect(cursor.className).toContain('bg-kb-red/15');
        // The typed character below is the non-color cue; the wavy line returns when no mark shows (see below).
        expect(cursor.querySelector('[data-typed-mark]')).not.toBeNull();
        expect(cursor.className).not.toContain('decoration-wavy');
    });

    it('leaving the textarea (Tab) pauses, and keystrokes are ignored while paused', async () => {
        await startController();
        renderPage();
        clickCard();
        typeNext(2);
        act(() => { textarea().blur(); });
        expect(paused()).toBe(true);
        act(() => typeChar(textarea(), 'a'));
        expect(typedCount()).toBe(2);
    });

    it('a lesson-shaping setting regenerates the text at once; a display setting keeps it', async () => {
        const c = await startController();
        renderPage();
        const first = c.run;
        act(() => c.update({ showSpaces: true }));
        expect(c.run).toBe(first);
        expect(document.querySelector('[data-glyph="pending"]')?.parentElement?.textContent).toBeTruthy();
        act(() => c.update({ naturalWords: false }));
        expect(c.run).not.toBe(first);
    });

    it('Caps Lock: keystrokes are dropped and the notice shows in the status slot', async () => {
        await startController();
        renderPage();
        clickCard();
        act(() => { fireEvent.keyDown(textarea(), { key: 'A', code: 'KeyA', modifierCapsLock: true } as never); });
        // jsdom's getModifierState ignores the init flag; drive the controller with keybr's mapped event.
        act(() => practice.controller!.onKey({ type: 'keydown', timeStamp: 1, code: 'KeyA', key: 'A', modifiers: ['CapsLock'] }));
        act(() => typeChar(textarea(), 'A'));
        expect(typedCount()).toBe(0);
        expect(within(document.querySelector('[data-status-slot]') as HTMLElement).getByText(NOTICE_TEXT['caps-lock'])).toBeInTheDocument();
    });
});

describe('Status slot (§5.2, N-4)', () => {
    it('is always present, and the text card does not move or remount when a notice appears', async () => {
        const c = await startController();
        renderPage();
        const slot = document.querySelector('[data-status-slot]') as HTMLElement;
        const before = card();
        expect(slot.className).toContain('h-12');
        expect(slot.childElementCount).toBe(0);
        act(() => c.setKeymap({ ...c.keymap!, unsentChanges: true, connected: true, source: 'connected' }));
        expect(slot.textContent).toBe(NOTICE_TEXT['unsent-changes']);
        expect(document.querySelector('[data-status-slot]')).toBe(slot);
        expect(card()).toBe(before);
        expect(slot.className).toContain('h-12');
    });

    it('announces a completed lesson and shows the New key banner, cleared by the next keystroke', async () => {
        const c = await startController({ settings: { targetSpeed: 75 } });
        renderPage();
        clickCard();
        const run = c.run!;
        let t = performance.now();
        await act(async () => {
            for (let guard = 0; guard < 3000 && !run.textInput.completed; guard++) {
                c.onInput({ type: 'input', timeStamp: (t += 100), inputType: 'appendChar', codePoint: run.expected!, timeToType: 0 });
            }
        });
        await vi.waitFor(() => expect(c.run).not.toBe(run));
        expect(document.querySelector('[data-practice-announce]')?.textContent).toMatch(/^Lesson complete\./);
        expect(document.querySelector('[data-status="new-key"]')).not.toBeNull();
        expect(screen.getByText('New key')).toBeInTheDocument();
        typeNext(1);
        expect(document.querySelector('[data-status="new-key"]')).toBeNull();
    });
});

describe('Board (§5.2, §5.11)', () => {
    it('is aria-hidden, has no focusable keys, and a click on it focuses the typing surface', async () => {
        await startController();
        renderPage();
        const board = document.querySelector('[data-practice-board]') as HTMLElement;
        expect(board).toHaveAttribute('aria-hidden', 'true');
        expect(board.querySelectorAll('button, [tabindex]')).toHaveLength(0);
        act(() => { fireEvent.mouseDown(board.querySelector('[data-practice-key]')!); });
        expect(document.activeElement).toBe(textarea());
        expect(paused()).toBe(false);
    });

    it('rings the next key', async () => {
        const c = await startController();
        renderPage();
        const index = c.session!.resolution.primary(c.run!.expected!)!.index;
        expect(document.querySelector(`[data-practice-key="${index}"]`)).toHaveAttribute('data-ring', 'true');
    });
});

describe('Key strip (§5.2)', () => {
    it('lists the alphabet in unlock order, included first; each cap is a named button that opens P5', async () => {
        const c = await startController();
        renderPage();
        const caps = [...document.querySelectorAll('[data-strip-key]')].map((el) => el.getAttribute('data-strip-key'));
        expect(caps).toHaveLength(c.session!.lesson.letters.length);
        expect(new Set(caps.slice(0, 6))).toEqual(new Set('adfkls'));
        const a = screen.getByRole('button', { name: /^a, no speed yet, no accuracy yet, left pinky center$/ });
        expect(a.querySelector('[data-cap-look="uncalibrated"]')).not.toBeNull();
        expect(document.querySelector('[data-strip-key="e"] [data-cap-look="locked"]')).not.toBeNull();
        fireEvent.click(a);
        const pop = await screen.findByRole('dialog', { name: 'Key a' });
        expect(within(pop).getByText('No samples yet')).toBeInTheDocument();
        expect(document.querySelector('[data-practice-focus]')).toHaveTextContent('Focus');
    });
});

describe('Type row (§5.2)', () => {
    it('offers Guided, Drill, Words and Custom (M3); the scope button opens the Lesson panel; Enter moves focus to the surface', async () => {
        await startController();
        renderPage();
        const group = screen.getByRole('radiogroup', { name: 'Lesson type' });
        expect(within(group).getAllByRole('radio').map((r) => r.textContent)).toEqual(['Guided', 'Drill', 'Words', 'Custom']);
        fireEvent.click(screen.getByRole('button', { name: /Center first/ }));
        expect(screen.getByTestId('active').textContent).toBe('practice');
        expect(practice.controller!.panelSection).toBe('guided');
        act(() => { fireEvent.keyDown(within(group).getByRole('radio', { checked: true }), { key: 'Enter' }); });
        expect(document.activeElement).toBe(textarea());
    });
});

describe('Panel focus rules (§4.1)', () => {
    it('points the panel\'s return focus at the typing surface', async () => {
        await startController();
        let captured: HTMLElement | null = null;
        const { usePanels } = await import('@/contexts/PanelsContext');
        function Capture() { const p = usePanels(); captured = p.returnFocusOverride.current; return null; }
        const { rerender } = render(<Providers><LessonsPage /><Capture /></Providers>);
        rerender(<Providers><LessonsPage /><Capture /></Providers>);
        expect(captured).toBe(textarea());
    });

    it('side layout at 900–1099 px: focusing the surface closes the panel', async () => {
        Object.defineProperty(window, 'innerWidth', { configurable: true, value: 1000 });
        await startController();
        renderPage();
        fireEvent.click(screen.getByRole('button', { name: /Center first/ }));
        expect(screen.getByTestId('open').textContent).toBe('true');
        clickCard();
        expect(screen.getByTestId('open').textContent).toBe('false');
        expect(paused()).toBe(false);
    });

    it('at 1100 px and wider the panel stays open while typing continues', async () => {
        await startController();
        renderPage();
        fireEvent.click(screen.getByRole('button', { name: /Center first/ }));
        clickCard();
        expect(screen.getByTestId('open').textContent).toBe('true');
        typeNext(2);
        expect(typedCount()).toBe(2);
    });

    it('bottom-bar layout: focusing the surface scrolls the text card into view and keeps the panel', async () => {
        layoutState.layoutMode = 'bottombar';
        Object.defineProperty(window, 'innerWidth', { configurable: true, value: 860 });
        const scroll = vi.fn();
        Element.prototype.scrollIntoView = scroll;
        await startController();
        renderPage();
        fireEvent.click(screen.getByRole('button', { name: /Center first/ }));
        clickCard();
        expect(scroll).toHaveBeenCalledWith({ block: 'nearest' });
        expect(screen.getByTestId('open').textContent).toBe('true');
    });
});

describe('Input status (§5.6)', () => {
    it('Keymap only with Connect board when WebHID exists and nothing is connected', async () => {
        await startController();
        renderPage();
        fireEvent.click(screen.getByRole('button', { name: /Paused|Keymap only/ }));
        const dialog = await screen.findByRole('dialog', { name: 'Input' });
        expect(within(dialog).getByText('Not shown · connect the board')).toBeInTheDocument();
        expect(within(dialog).getByText('From keymap')).toBeInTheDocument();
        expect(within(dialog).getByText('QWERTY example')).toBeInTheDocument();
        fireEvent.click(within(dialog).getByRole('button', { name: /Connect board/ }));
        expect(keyboardState.connect).toHaveBeenCalled();
    });

    it('needs Chrome or Edge without WebHID, and draws no disabled button', async () => {
        await startController({ keymap: { hidSupported: false } });
        renderPage();
        fireEvent.click(screen.getByRole('button', { name: /Paused|Keymap only/ }));
        const dialog = await screen.findByRole('dialog', { name: 'Input' });
        expect(within(dialog).getByText('Not shown · needs Chrome or Edge')).toBeInTheDocument();
        expect(within(dialog).queryAllByRole('button')).toHaveLength(0);
    });
});

describe('Review fixes (M1b review R2, R3, R10, R13)', () => {
    it('Stop on error off: a wrongly typed character is not inserted; the expected one turns red with it underneath', async () => {
        await startController({ settings: { stopOnError: false, forgiveErrors: false } });
        renderPage();
        clickCard();
        typeNext(1);
        const before = document.querySelector('[data-practice-text-card] [aria-hidden="true"].overflow-hidden')!.textContent;
        const expected = practice.controller!.run!.expected!;
        act(() => typeChar(textarea(), expected === 0x71 ? 'z' : 'q'));
        expect(document.querySelector('[data-glyph="garbage"]')).toBeNull();
        const cursor = document.querySelector('[data-cursor]') as HTMLElement;
        expect(cursor.className).toContain('text-kb-red');
        expect(cursor.className).not.toContain('text-muted-foreground');
        expect(cursor.querySelector('[data-typed-mark]')!.textContent).toBe(expected === 0x71 ? 'z' : 'q');
        // The text itself is unchanged: only the mark is added under it.
        const after = document.querySelector('[data-practice-text-card] [aria-hidden="true"].overflow-hidden')!.cloneNode(true) as HTMLElement;
        after.querySelectorAll('[data-typed-mark]').forEach((m) => m.remove());
        expect(after.textContent).toBe(before);
    });

    it('Enter on the scope button is left to the button; Enter on the type control moves to the surface', async () => {
        await startController();
        renderPage();
        const scope = screen.getByRole('button', { name: /Center first/ });
        scope.focus();
        // fireEvent returns false when a handler called preventDefault, which would stop the button's click.
        let notPrevented = true;
        act(() => { notPrevented = fireEvent.keyDown(scope, { key: 'Enter' }); });
        expect(notPrevented).toBe(true);
        expect(document.activeElement).toBe(scope);
        const radio = within(screen.getByRole('radiogroup', { name: 'Lesson type' })).getByRole('radio', { checked: true });
        act(() => { notPrevented = fireEvent.keyDown(radio, { key: 'Enter' }); });
        expect(notPrevented).toBe(false);
        expect(document.activeElement).toBe(textarea());
    });

    it('the status pill shows on Start too (§5.1)', async () => {
        await startController({ firstRun: true });
        renderPage();
        expect(screen.getByRole('heading', { name: 'Start practicing' })).toBeInTheDocument();
        expect(document.querySelector('[data-practice-input-pill]')).not.toBeNull();
    });

    it('the Keymap row carries the keymap fingerprint as a focusable diagnostic', async () => {
        const c = await startController();
        renderPage();
        fireEvent.click(screen.getByRole('button', { name: /Paused|Keymap only/ }));
        const dialog = await screen.findByRole('dialog', { name: 'Input' });
        const value = within(dialog).getByText('QWERTY example');
        expect(value).toHaveAttribute('tabindex', '0');
        expect(value.getAttribute('data-diagnostic')).toBe(`Keymap fingerprint ${c.session!.fingerprint.slice(0, 12)}`);
    });
});

describe('Status slot notices (§5.3, §9.9)', () => {
    const slot = () => document.querySelector('[data-status-slot]') as HTMLElement;

    it('Storage off: a compact notice card in the slot', async () => {
        await startController({ persistent: false });
        renderPage();
        const notice = within(slot()).getByRole('status');
        expect(notice).toHaveAttribute('data-status', 'storage-off');
        expect(notice).toHaveTextContent(NOTICE_TEXT['storage-off']);
        expect(notice.className).toContain('py-2');
        expect(notice.className).toContain('text-amber-800');
    });

    it('Newer schema', async () => {
        const { MemoryPracticeStore } = await import('@/features/practice/store/memory');
        const store = new MemoryPracticeStore();
        await store.addResult({ schema: 99, profileId: 'me' } as never);
        await startController({ store });
        renderPage();
        expect(within(slot()).getByRole('status')).toHaveTextContent(NOTICE_TEXT['newer-schema']);
    });

    it('Unsent changes', async () => {
        await startController({ keymap: { unsentChanges: true, connected: true, source: 'connected' } });
        renderPage();
        expect(within(slot()).getByRole('status')).toHaveAttribute('data-status', 'unsent-changes');
        expect(slot()).toHaveTextContent(NOTICE_TEXT['unsent-changes']);
    });
});

describe('Tool buttons (§5.2)', () => {
    it('Restart lesson regenerates the text and focuses the surface', async () => {
        const c = await startController();
        renderPage();
        clickCard();
        typeNext(3);
        const before = c.run;
        act(() => { textarea().blur(); });
        fireEvent.click(screen.getByRole('button', { name: 'Restart lesson' }));
        expect(c.run).not.toBe(before);
        expect(c.run!.textInput.pos).toBe(0);
        expect(document.activeElement).toBe(textarea());
        expect(paused()).toBe(false);
    });

    it('Hints cycles next key and cluster, next key, cluster only, off, and keeps the lesson', async () => {
        const c = await startController({ settings: { hints: 'next-cluster' } });
        renderPage();
        const run = c.run;
        fireEvent.click(screen.getByRole('button', { name: 'Hints: next key and cluster' }));
        expect(c.settings.hints).toBe('next');
        fireEvent.click(screen.getByRole('button', { name: 'Hints: next key' }));
        expect(c.settings.hints).toBe('cluster');
        expect(document.querySelector('[data-ring]')).toBeNull();
        fireEvent.click(screen.getByRole('button', { name: 'Hints: cluster only' }));
        expect(c.settings.hints).toBe('off');
        expect(document.querySelector('[data-ring]')).toBeNull();
        fireEvent.click(screen.getByRole('button', { name: 'Hints: off' }));
        expect(c.settings.hints).toBe('next-cluster');
        expect(c.run).toBe(run);
    });
});

describe('Typed character on a miss (Stop on error)', () => {
    const mark = () => document.querySelector('[data-typed-mark]') as HTMLElement | null;
    const announce = () => document.querySelector('[data-typed-announce]')!.textContent;
    /** A character that is not the expected one. */
    const wrongFor = (expected: number, pick: string) => (pick.codePointAt(0) === expected ? 'z' : pick);
    const backspace = () => act(() => { textarea().dispatchEvent(new InputEvent('input', { inputType: 'deleteContentBackward', bubbles: true })); });

    it.each([
        ['a letter', 'q', 'q'],
        ['a digit', '5', '5'],
        ['punctuation', ';', ';'],
        ['a shifted character', 'Q', 'Q'],
        ['a shifted symbol', '?', '?'],
    ])('shows %s typed instead, below the current character in red', async (_name, pick, shown) => {
        await startController();
        renderPage();
        clickCard();
        typeNext(1);
        expect(mark()).toBeNull();
        const expected = practice.controller!.run!.expected!;
        const typed = wrongFor(expected, pick);
        act(() => typeChar(textarea(), typed));
        const tag = mark();
        expect(tag).not.toBeNull();
        expect(tag!.textContent).toBe(typed === pick ? shown : 'z');
        // On the current character (the caret's glyph), which keeps its expected character.
        const glyph = tag!.parentElement!;
        expect(glyph.hasAttribute('data-cursor')).toBe(true);
        // The mark replaces the wavy underline on the current character (it would cross it); the red text and tint stay.
        expect(glyph.className).not.toContain('decoration-wavy');
        expect(glyph.className).toContain('text-kb-red');
        expect(glyph.className).toContain('bg-kb-red/15');
        expect(glyph.firstChild?.nextSibling?.textContent).toBe(String.fromCodePoint(expected));
        // Monkeytype's "indicate typos: below": plain red text under the character, no badge.
        expect(tag!.className).toContain('text-kb-red');
        expect(tag!.className).toContain('dark:text-red-400');
        expect(tag!.className).not.toMatch(/(^|\s)(bg-|rounded|shadow)/);
        expect(tag!.className).toContain('absolute');
        expect(tag!.className).toContain('top-full');
        expect(announce()).toBe(`Typed ${tag!.textContent}`);
    });

    it('shows ␣ for a space typed where a letter was wanted (a miss after a typo; a lone stray Space is ignored)', async () => {
        await startController();
        renderPage();
        clickCard();
        typeNext(1);
        if (practice.controller!.run!.expected === 0x20) typeNext(1);
        act(() => typeChar(textarea(), ' '));
        expect(mark()).toBeNull();
        act(() => typeChar(textarea(), wrongFor(practice.controller!.run!.expected!, 'q')));
        act(() => typeChar(textarea(), ' '));
        // A space draws as a ␣ bracket (the glyph is a speck at mark size).
        expect(mark()?.querySelector('[data-space-glyph]')).not.toBeNull();
        expect(announce()).toBe('Typed Space');
    });

    it('shows ↵ for Enter', async () => {
        await startController();
        renderPage();
        clickCard();
        typeNext(1);
        if (practice.controller!.run!.expected === 0x20) typeNext(1);
        act(() => typeChar(textarea(), wrongFor(practice.controller!.run!.expected!, 'q')));
        act(() => { textarea().dispatchEvent(new InputEvent('input', { inputType: 'insertLineBreak', bubbles: true })); });
        expect(mark()?.textContent).toBe('↵');
        expect(announce()).toBe('Typed Enter');
    });

    it('shows the latest character on repeated misses, and clears on backspace and the right character', async () => {
        await startController();
        renderPage();
        clickCard();
        typeNext(1);
        const expected = practice.controller!.run!.expected!;
        act(() => typeChar(textarea(), wrongFor(expected, 'q')));
        act(() => typeChar(textarea(), wrongFor(expected, 'j')));
        expect(mark()?.textContent).toBe(wrongFor(expected, 'j'));
        backspace();
        expect(mark()).toBeNull();
        // Still a pending typo, without a mark: the current character keeps its wavy underline.
        expect((document.querySelector('[data-cursor]') as HTMLElement).className).toContain('decoration-wavy');
        act(() => typeChar(textarea(), wrongFor(expected, 'q')));
        expect(mark()).not.toBeNull();
        const typedBefore = typedCount();
        typeNext(1);
        expect(mark()).toBeNull();
        expect(announce()).toBe('');
        // The corrected position keeps its missed style.
        expect(document.querySelectorAll('[data-glyph="missed"]').length).toBe(1);
        expect(typedCount()).toBe(typedBefore);
    });

    it('sits under the character, in room each line keeps below its text', async () => {
        await startController();
        renderPage();
        clickCard();
        typeNext(1);
        const expected = practice.controller!.run!.expected!;
        act(() => typeChar(textarea(), wrongFor(expected, 'q')));
        expect(mark()!.className).toContain('top-full');
        expect(mark()!.className).not.toContain('bottom-full');
        // 52 px lines for 28 px text: the 18 px mark fits below its line without meeting the next.
        const lines = mark()!.closest('[aria-hidden="true"].overflow-hidden') as HTMLElement;
        expect(lines.className).toContain('leading-[52px]');
        expect(mark()!.className).toContain('text-[18px]');
    });

    it.each([
        ['left', 90, 140, '10px'],
        ['right', 480, 530, '-30px'],
        ['middle', 200, 250, ''],
    ])('slides inward at the %s edge of the text so it is not clipped', async (_edge, left, right, margin) => {
        const rect = (l: number, r: number) => ({ left: l, right: r, top: 0, bottom: 20, width: r - l, height: 20, x: l, y: 0, toJSON: () => ({}) }) as DOMRect;
        const spy = vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
            return this.hasAttribute('data-typed-mark') ? rect(left, right) : rect(100, 500);
        });
        try {
            await startController();
            renderPage();
            clickCard();
            typeNext(1);
            act(() => typeChar(textarea(), wrongFor(practice.controller!.run!.expected!, 'q')));
            expect(mark()!.style.marginLeft).toBe(margin);
        } finally {
            spy.mockRestore();
        }
    });

    it.each([
        ['Forgive errors on (the default)', true],
        ['Forgive errors off', false],
    ])("Stop on error off, %s: several wrong keys show the latest under the expected letter, never inline (the reported screen)", async (_name, forgiveErrors) => {
        await startController({ settings: { stopOnError: false, forgiveErrors } });
        renderPage();
        clickCard();
        const lines = () => document.querySelector('[data-practice-text-card] [aria-hidden="true"].overflow-hidden') as HTMLElement;
        const textOnly = () => { const c = lines().cloneNode(true) as HTMLElement; c.querySelectorAll('[data-typed-mark]').forEach((m) => m.remove()); return c.textContent; };
        const before = textOnly();
        const expected = practice.controller!.run!.expected!;
        const keys = ['a', 's', 'd'].map((k) => wrongFor(expected, k));
        for (const k of keys) act(() => typeChar(textarea(), k));
        // Nothing inserted: the reported screen had "asd" in red before the expected "t".
        expect(document.querySelector('[data-glyph="garbage"]')).toBeNull();
        expect(textOnly()).toBe(before);
        const cursor = document.querySelector('[data-cursor]') as HTMLElement;
        expect(cursor.textContent!.startsWith(String.fromCodePoint(expected))).toBe(true);
        expect(cursor.className).toContain('text-kb-red');
        expect(mark()!.textContent).toBe(keys[2]);
        expect(document.querySelectorAll('[data-typed-mark]')).toHaveLength(1);
        // Backspace removes the last wrong key; the one before it shows again, then none.
        backspace();
        expect(mark()!.textContent).toBe(keys[1]);
        backspace();
        backspace();
        expect(mark()).toBeNull();
        typeNext(1);
        expect(practice.controller!.run!.textInput.pos).toBe(1);
    });

    it('a Forgive errors recovery that passes a wrong letter keeps it under that letter', async () => {
        await startController();
        renderPage();
        clickCard();
        const run = practice.controller!.run!;
        const text = run.textInput.chars.map((c) => String.fromCodePoint(c.codePoint)).join('');
        act(() => typeChar(textarea(), wrongFor(text.codePointAt(0)!, 'q')));
        // The next three characters right: keybr takes the first position as replaced.
        for (const c of text.slice(1, 4)) act(() => typeChar(textarea(), c));
        expect(run.textInput.pos).toBe(4);
        const passed = document.querySelector('[data-typed-mark="passed"]') as HTMLElement;
        expect(passed.textContent).toBe(wrongFor(text.codePointAt(0)!, 'q'));
        expect(passed.parentElement!.getAttribute('data-glyph')).toBe('missed');
        expect(passed.parentElement!.className).not.toContain('decoration-wavy');
        expect(document.querySelector('[data-typed-mark="current"]')).toBeNull();
    });
});
