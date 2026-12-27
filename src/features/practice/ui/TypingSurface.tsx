import { usePracticePresentation } from "../presentation";
import { forwardRef, useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from "react";

import { PILL_INK } from "@/components/shared/pills";
import { cn } from "@/lib/utils";
import type { KeymapResolution } from "../keymap/resolver";
import type { LessonRun } from "../state/lessonRun";
import { Attr, type Char } from "../vendor/keybr/textinput/index.ts";
import { InputHandler, type IInputEvent, type IKeyboardEvent } from "../vendor/keybr/textinput-events/index.ts";
import { typedMarkLabel } from "./typedMark";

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
/** What was typed instead (stop on error): a small red tag over the line above, or under the first line. */
const TYPED_MARK = "pointer-events-none absolute left-1/2 z-10 -translate-x-1/2 whitespace-pre min-w-[1.25em] rounded px-1 py-[3px] text-center font-semibold no-underline bg-kb-red text-white shadow-sm";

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
    /** The caret is on the first line of the text, where a tag above it would be clipped. */
    const [firstLine, setFirstLine] = useState(true);
    const lineHeight = compact ? 32 : 40;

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
    const words = useMemo(() => tokens(chars), [chars, version]);
    const typo = run.typoPending;
    const typedMiss = run.typedMiss;
    const typedMark = typo && typedMiss ? typedMarkLabel(typedMiss) : null;
    const pos = run.textInput.pos;
    const length = run.textInput.length;

    // Keep the caret's line on line 2 once line 1 is done (keybr's scrolling).
    useLayoutEffect(() => {
        const cursor = innerRef.current?.querySelector<HTMLElement>("[data-cursor]");
        if (!cursor) { setOffset(0); setFirstLine(true); return; }
        const line = Math.floor(cursor.offsetTop / lineHeight);
        setOffset(Math.max(0, line - 1) * lineHeight);
        setFirstLine(line === 0);
    }, [version, run, lineHeight, words]);

    // The tag is centered on its character; near the card's edges it slides inward so it isn't clipped.
    useLayoutEffect(() => {
        const mark = innerRef.current?.querySelector<HTMLElement>("[data-typed-mark]");
        const clip = innerRef.current?.parentElement;
        if (!mark || !clip) return;
        mark.style.marginLeft = "";
        const box = clip.getBoundingClientRect();
        const rect = mark.getBoundingClientRect();
        const shift = rect.left < box.left ? box.left - rect.left : rect.right > box.right ? box.right - rect.right : 0;
        if (shift) mark.style.marginLeft = `${shift}px`;
    }, [typedMark, version, offset, firstLine]);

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

    const renderGlyph = ({ char, index, cursor }: Glyph): ReactNode => {
        const isSpace = char.codePoint === 0x20;
        const typed = (char.attrs & Attr.Hit) !== 0;
        // Garbage: a wrong character keybr keeps in the text when Stop on error is off. It gets
        // the missed style too, so every error has its non-color cue (§5.12).
        const garbage = (char.attrs & Attr.Garbage) !== 0;
        const missed = garbage || (char.attrs & Attr.Miss) !== 0;
        const pending = !typed && !missed;
        const layer = pending && layerUnderlines && resolution ? resolution.primary(char.codePoint)?.layer ?? defaultLayer : defaultLayer;
        const underline = pending && layer !== defaultLayer;
        // A wrongly typed space shows as a dot, or its underline would be all there is to see.
        const text = isSpace ? (showSpaces || garbage ? "·" : " ") : String.fromCodePoint(char.codePoint);
        return (
            <span
                key={index}
                data-cursor={cursor || undefined}
                data-glyph={garbage ? "garbage" : missed ? "missed" : typed ? "typed" : "pending"}
                className={cn(
                    cursor && "relative",
                    typed && "text-kb-ink",
                    missed && MISSED,
                    pending && (isSpace && showSpaces ? "text-muted-foreground/50" : "text-muted-foreground"),
                    cursor && typo && cn(MISSED, MISSED_CURRENT),
                    underline && "underline decoration-[3px] underline-offset-[6px]",
                )}
                style={underline ? { textDecorationColor: layerHex(layer) } : undefined}
            >
                {cursor && <span aria-hidden="true" data-caret className="absolute left-0 top-1/2 -translate-y-1/2 h-8 w-0.5 bg-kb-ink motion-safe:transition-transform duration-75" />}
                {text}
                {cursor && typedMark != null && (
                    <span
                        aria-hidden="true"
                        data-typed-mark
                        className={cn(TYPED_MARK, compact ? "text-[13px]" : "text-[15px]", "leading-none", firstLine ? "top-full" : "bottom-full")}
                    >
                        {typedMark}
                    </span>
                )}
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
            <span data-typed-announce className="sr-only" aria-live="polite">{typedMark != null ? `Typed ${typedMark}` : ""}</span>
            <div
                aria-hidden="true"
                className={cn("overflow-hidden font-medium tabular-nums transition-[filter,opacity]", compact ? "text-[22px] leading-[32px]" : "text-[28px] leading-[40px]", showPaused && "blur-[3px] opacity-60")}
                style={{ height: lineHeight * (standalone ? 2 : 3) }}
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
