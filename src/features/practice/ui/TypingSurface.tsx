import { usePracticePresentation } from "../presentation";
import { forwardRef, useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from "react";

import { PILL_INK } from "@/components/shared/pills";
import { cn } from "@/lib/utils";
import type { KeymapResolution } from "../keymap/resolver";
import type { LessonRun } from "../state/lessonRun";
import { Attr, type Char } from "../vendor/keybr/textinput/index.ts";
import { InputHandler, type IInputEvent, type IKeyboardEvent } from "../vendor/keybr/textinput-events/index.ts";
import { typedMarkLabel, typedMarkSpoken } from "./typedMark";

// N-5 Typing surface (docs/practice/spec.md §5.2 "Text card", §5.11, §5.12): a visually hidden, focused
// textarea takes the keystrokes through keybr's input handler; the card shows the lesson text three lines
// at a time, the current line staying on line 2 once the first is done.

export interface TypingSurfaceHandle {
    focus: () => void;
    textarea: HTMLTextAreaElement | null;
    card: HTMLDivElement | null;
}

interface TypingSurfaceProps {
    run: LessonRun;
    /** Changes on every keystroke, so the text re-renders. */
    version: number;
    paused: boolean;
    showSpaces: boolean;
    layerUnderlines: boolean;
    resolution: KeymapResolution | null;
    defaultLayer: number;
    layerHex: (layer: number) => string;
    /** Under 480 px the text is 22 px (M-13). */
    compact?: boolean;
    onKey: (event: IKeyboardEvent) => void;
    onInput: (event: IInputEvent) => void;
    onFocusChange: (focused: boolean) => void;
    onTogglePause: () => void;
    onResume: () => void;
}

const MISSED = "text-kb-red underline decoration-wavy decoration-2 decoration-kb-red underline-offset-[6px]";
/** The current character after a miss (stop on error): the missed style on a light red tint. */
const MISSED_CURRENT = "bg-kb-red/15 rounded-sm";
/**
 * What was typed instead (stop on error), as Monkeytype's "indicate typos: below": small red text
 * centered under the expected character, in the room each line keeps below its text. Red text on
 * the card: kb-red is 4.7:1 on the light card; dark uses red-400 (5.8:1), as kb-red is 3.6:1 there.
 */
const TYPED_MARK = "pointer-events-none absolute left-1/2 top-full -translate-x-1/2 whitespace-pre text-center font-medium no-underline text-kb-red dark:text-red-400";

interface Glyph {
    char: Char;
    index: number;
    cursor: boolean;
}

/** Splits the text into words and spaces, so lines break only between words. */
function tokens(chars: readonly Char[]): Glyph[][] {
    const list: Glyph[][] = [];
    let word: Glyph[] = [];
    chars.forEach((char, index) => {
        const glyph = { char, index, cursor: (char.attrs & Attr.Cursor) !== 0 };
        if (char.codePoint === 0x20) {
            if (word.length) list.push(word);
            list.push([glyph]);
            word = [];
        } else {
            word.push(glyph);
        }
    });
    if (word.length) list.push(word);
    return list;
}

export const TypingSurface = forwardRef<TypingSurfaceHandle, TypingSurfaceProps>(function TypingSurface(props, ref) {
    const { run, version, paused, showSpaces, layerUnderlines, resolution, defaultLayer, layerHex, compact = false } = props;
    const textareaRef = useRef<HTMLTextAreaElement | null>(null);
    const cardRef = useRef<HTMLDivElement | null>(null);
    const innerRef = useRef<HTMLDivElement | null>(null);
    const { standalone } = usePracticePresentation();
    const ready = standalone && !run.started;
    const showPaused = paused && !ready;
    const callbacks = useRef(props);
    callbacks.current = props;
    const [offset, setOffset] = useState(0);
    // Each line keeps room below its text for a typed-instead mark, so a mark never meets the next
    // line; the window is a few px taller than its lines so a mark on the last one isn't clipped.
    const lineHeight = compact ? 42 : 52;
    const markRoom = compact ? 6 : 8;

    useImperativeHandle(ref, () => ({
        focus: () => textareaRef.current?.focus({ preventScroll: true }),
        get textarea() { return textareaRef.current; },
        get card() { return cardRef.current; },
    }), []);

    // keybr's input handler on the hidden textarea. Attaching it doesn't take focus (§4.1).
    useEffect(() => {
        const textarea = textareaRef.current;
        if (!textarea) return;
        const handler = new InputHandler();
        handler.setCallbacks({
            onFocus: () => callbacks.current.onFocusChange(true),
            onBlur: () => callbacks.current.onFocusChange(false),
            onKeyDown: (event) => callbacks.current.onKey(event),
            onKeyUp: (event) => callbacks.current.onKey(event),
            onInput: (event) => callbacks.current.onInput(event),
        });
        handler.setInput(textarea, { focus: false });
        return () => handler.setInput(null);
    }, []);

    // A standalone lesson accepts typing anywhere in its workspace. Focus before
    // the browser inserts text so the first character still uses keybr's handler.
    useEffect(() => {
        if (!standalone) return;
        const startTyping = (event: globalThis.KeyboardEvent) => {
            const textarea = textareaRef.current;
            if (!textarea || event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey || event.isComposing) return;
            if (event.key.length !== 1) return;
            if (textarea.closest('[inert]') || document.querySelector('[role="dialog"], [role="alertdialog"], [role="menu"], [role="listbox"]')) return;
            const target = event.target instanceof HTMLElement ? event.target : null;
            if (target !== textarea && target?.closest('input, textarea, select, [contenteditable]:not([contenteditable="false"]), [role="textbox"], [role="slider"], [role="combobox"]')) return;
            // Space still activates a keyboard-focused control.
            if (event.key === ' ' && target?.closest('button, a, summary, [role="button"], [role="radio"], [role="checkbox"], [role="switch"]')) return;
            textarea.focus({ preventScroll: true });
            callbacks.current.onResume();
        };
        document.addEventListener('keydown', startTyping, true);
        return () => document.removeEventListener('keydown', startTyping, true);
    }, [standalone]);

    const chars = run.textInput.chars;
    // Wrong characters are never drawn in the text (Monkeytype's "below"): keybr keeps them after the
    // typed ones when Stop on error is off, and the expected character shows them underneath instead.
    const words = useMemo(() => tokens(chars.filter((char) => (char.attrs & Attr.Garbage) === 0)), [chars, version]);
    const typo = run.typoPending;
    const typedMiss = run.typedMiss;
    const typedMark = typo && typedMiss ? typedMarkLabel(typedMiss) : null;
    const typedSpoken = typo && typedMiss ? typedMarkSpoken(typedMiss) : null;
    const pos = run.textInput.pos;
    const length = run.textInput.length;

    // Keep the caret's line on line 2 once line 1 is done (keybr's scrolling).
    useLayoutEffect(() => {
        const cursor = innerRef.current?.querySelector<HTMLElement>("[data-cursor]");
        if (!cursor) { setOffset(0); return; }
        const line = Math.floor(cursor.offsetTop / lineHeight);
        setOffset(Math.max(0, line - 1) * lineHeight);
    }, [version, run, lineHeight, words]);

    // The mark is centered on its character; near the card's edges it slides inward so it isn't clipped.
    useLayoutEffect(() => {
        const clip = innerRef.current?.parentElement;
        if (!clip) return;
        const box = clip.getBoundingClientRect();
        for (const mark of innerRef.current!.querySelectorAll<HTMLElement>("[data-typed-mark]")) {
            mark.style.marginLeft = "";
            const rect = mark.getBoundingClientRect();
            const shift = rect.left < box.left ? box.left - rect.left : rect.right > box.right ? box.right - rect.right : 0;
            if (shift) mark.style.marginLeft = `${shift}px`;
        }
    }, [typedMark, version, offset]);

    const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
        if (event.key === "Escape") {
            event.preventDefault();
            props.onTogglePause();
        } else if (event.key === "Enter" && paused) {
            // Enter resumes a paused lesson; it is not typed (§5.11).
            event.preventDefault();
            props.onResume();
        }
    };

    const currentWord = useMemo(() => {
        const text = run.textInput.text;
        const flat = typeof text === "string" ? text : run.textInput.chars.map((c) => String.fromCodePoint(c.codePoint)).join("");
        const start = flat.lastIndexOf(" ", Math.max(0, pos - 1)) + 1;
        const end = flat.indexOf(" ", pos);
        return flat.slice(start, end < 0 ? undefined : end);
    }, [run, pos, version]);

    const renderMark = (label: string, which: "current" | "passed") => (
        <span
            aria-hidden="true"
            data-typed-mark={which}
            className={cn(TYPED_MARK, compact ? "-mt-[3px] text-[14px]" : "-mt-[4px] text-[18px]", "leading-none")}
        >
            {label === "␣"
                // The ␣ glyph is a speck at mark size: draw the same bracket from the mark's own color.
                ? <span data-space-glyph className="inline-block h-[0.35em] w-[0.8em] border-2 border-t-0 border-current" />
                : label}
        </span>
    );

    const renderGlyph = ({ char, index, cursor }: Glyph): ReactNode => {
        const isSpace = char.codePoint === 0x20;
        const typed = (char.attrs & Attr.Hit) !== 0;
        const missed = (char.attrs & Attr.Miss) !== 0;
        const pending = !typed && !missed;
        // A position a recovery passed with a wrong character on it keeps that character underneath.
        const passed = missed ? run.typedAt(index) : null;
        const passedMark = passed ? typedMarkLabel(passed) : null;
        const layer = pending && layerUnderlines && resolution ? resolution.primary(char.codePoint)?.layer ?? defaultLayer : defaultLayer;
        const underline = pending && layer !== defaultLayer;
        const text = isSpace ? (showSpaces ? "·" : " ") : String.fromCodePoint(char.codePoint);
        return (
            <span
                key={index}
                data-cursor={cursor || undefined}
                data-glyph={missed ? "missed" : typed ? "typed" : "pending"}
                className={cn(
                    (cursor || passedMark != null) && "relative",
                    typed && "text-kb-ink",
                    // With the typed character shown below, a character drops the wavy line, which the mark would cross.
                    missed && (passedMark != null ? "text-kb-red" : MISSED),
                    pending && (isSpace && showSpaces ? "text-muted-foreground/50" : "text-muted-foreground"),
                    cursor && typo && cn(typedMark != null ? "text-kb-red" : MISSED, MISSED_CURRENT),
                    underline && "underline decoration-[3px] underline-offset-[6px]",
                )}
                style={underline ? { textDecorationColor: layerHex(layer) } : undefined}
            >
                {cursor && <span aria-hidden="true" data-caret className="absolute left-0 top-1/2 -translate-y-1/2 h-8 w-0.5 bg-kb-ink motion-safe:transition-transform duration-75" />}
                {text}
                {cursor && typedMark != null && renderMark(typedMark, "current")}
                {passedMark != null && renderMark(passedMark, "passed")}
            </span>
        );
    };

    return (
        <div
            ref={cardRef}
            data-practice-text-card
            className="relative bg-kb-surface text-kb-ink rounded-2xl shadow-lg border border-gray-200 dark:border-neutral-700 px-6 py-6 sm:px-10 sm:py-8 cursor-text"
            onMouseDown={(event) => {
                // Keep focus in the textarea; a click on the card focuses it and resumes (§4.1).
                event.preventDefault();
                textareaRef.current?.focus({ preventScroll: true });
                props.onResume();
            }}
        >
            <textarea
                ref={textareaRef}
                aria-label="Practice text"
                aria-describedby="practice-current-word"
                autoComplete="off"
                autoCorrect="off"
                autoCapitalize="off"
                spellCheck={false}
                onKeyDown={onKeyDown}
                className="absolute left-0 top-0 h-px w-px opacity-0 resize-none overflow-hidden pointer-events-none"
            />
            <span id="practice-current-word" className="sr-only">{currentWord}</span>
            <span data-typed-announce className="sr-only" aria-live="polite">{typedSpoken != null ? `Typed ${typedSpoken}` : ""}</span>
            <div
                aria-hidden="true"
                className={cn("overflow-hidden font-medium tabular-nums transition-[filter,opacity]", compact ? "text-[22px] leading-[42px]" : "text-[28px] leading-[52px]", showPaused && "blur-[3px] opacity-60")}
                style={{ height: lineHeight * (standalone ? 2 : 3) + markRoom }}
            >
                <div ref={innerRef} className="relative break-words" style={{ transform: offset ? `translateY(-${offset}px)` : undefined }}>
                    {words.map((word, i) => (
                        word.length === 1 && word[0].char.codePoint === 0x20
                            ? renderGlyph(word[0])
                            : <span key={`w${i}`} className="whitespace-nowrap">{word.map(renderGlyph)}</span>
                    ))}
                </div>
            </div>
            {ready && paused && <button type="button" className="absolute bottom-4 left-6 sm:left-10 text-sm text-muted-foreground cursor-pointer" onClick={() => { textareaRef.current?.focus({ preventScroll: true }); props.onResume(); }}>Start typing</button>}
            {showPaused && (
                <div data-practice-paused className="absolute inset-0 flex flex-col items-center justify-center gap-3">
                    <span className="text-lg font-semibold text-kb-ink">Paused</span>
                    <button
                        type="button"
                        className={PILL_INK}
                        onMouseDown={(event) => event.stopPropagation()}
                        onClick={() => {
                            textareaRef.current?.focus({ preventScroll: true });
                            props.onResume();
                        }}
                    >
                        Resume
                    </button>
                </div>
            )}
            <div aria-hidden="true" className="absolute left-6 right-6 bottom-2 h-0.5 rounded-full bg-kb-ink/15 overflow-hidden sm:left-10 sm:right-10">
                <div data-practice-progress className="h-full bg-kb-ink/40" style={{ width: `${length ? (pos / length) * 100 : 0}%` }} />
            </div>
        </div>
    );
});

export default TypingSurface;
