import { useEffect, useMemo, useState } from 'react';

import { PointingDevice } from '@/components/pointing-viz/PointingDevice';
import { pillColorsFromTokens, velocityColorsFromTokens } from '@/components/pointing-viz/PointingLayer';
import { BALL_GLOSS, BALL_SPARKLE, DEFAULT_BALL } from '@/components/pointing-viz/webgl/materials';
import { ReportFeed } from '@/hooks/usePointingDevices';
import { placeDevice, type KeyRect } from '@/utils/pointing-geometry';
import { pillLabels, sameFactors, type PointingFactors } from '@/utils/pointing-multiplier';
import { hostPointingConfig, hostPointingEvent, hostPointingLook, type HostPointingConfig, type HostPointingLook } from './host-pointing';

export type HandKind = 'trackball' | 'touchpad' | null;
/** The overlay's Hands setting: which hands' keys it shows. */
export type OverlayHands = 'Both' | 'Left' | 'Right';

interface Props {
    /** The overlay's keys, in key units (as OverlaySurface draws them). */
    keys: KeyRect[];
    /** Which hands the overlay shows: a hidden hand's device and pills are not drawn. */
    hands?: OverlayHands;
    /**
     * Every key of the board, both hands, in the same key units as `keys`. A device
     * is placed among these, so with one hand shown it sits where it does with both.
     */
    boardKeys?: KeyRect[];
    /** Each hand's module, from the Host's profile. */
    pointing?: { left?: string | null; right?: string | null } | null;
    config: unknown;
    look?: unknown;
    /** Not read: the pills show only the factors the board reports, never ones taken from the keymap. */
    keymap?: number[][];
    /** For the review demo: a feed, modes and factors that don't come from the Host. */
    feed?: ReportFeed;
    modes?: { sniper: boolean; boost: boolean };
    factors?: PointingFactors | null;
}

/**
 * The Overlay draws its trackballs and touchpads at most this many frames a
 * second, and the ball or pad itself at 1 device px per CSS px (the pills stay
 * sharp). The Overlay is a transparent window over everything: on Windows each
 * frame it shows costs CPU in Qt and Chromium, and a rolling ball at 60 fps
 * and full resolution kept about half a core busy. Keybard's own view is not
 * affected.
 */
export const OVERLAY_POINTING_FPS = 30;
export const OVERLAY_POINTING_PIXEL_RATIO = 1;

const kindOf = (v: unknown): HandKind => (v === 'trackball' || v === 'touchpad' ? v : null);

/** Where the OverlaySurface SVG puts key unit (0, 0) and how big a unit is, in window px. */
function surfaceFrame(keys: KeyRect[], w: number, h: number) {
    const minX = Math.min(...keys.map(k => k.x)), minY = Math.min(...keys.map(k => k.y));
    const width = Math.max(...keys.map(k => k.x + k.w)) - minX, height = Math.max(...keys.map(k => k.y + k.h)) - minY;
    const vbW = width * 40 + 8, vbH = height * 40 + 8;
    const s = Math.min(w / vbW, h / vbH);
    return { minX, minY, unitPx: 40 * s, x: (w - vbW * s) / 2 + 4 * s, y: (h - vbH * s) / 2 + 4 * s };
}

/**
 * The pointing devices in the Keybard Host overlay. With "Show pointing devices"
 * on, the same renderer as Keybard draws each hand's module where it sits; with
 * it off, only the sniper and boost pills show, centered where the device would
 * be. Motion arrives from the Host as keybard-host-pointing events.
 */
export function PointingOverlayLayer({ keys, hands = 'Both', boardKeys, pointing, config, look, feed: demoFeed, modes: demoModes, factors: demoFactors }: Props) {
    const cfg: HostPointingConfig = hostPointingConfig(config);
    const balls: HostPointingLook = hostPointingLook(look);
    const [size, setSize] = useState(() => ({ w: typeof window !== 'undefined' ? window.innerWidth : 1000, h: typeof window !== 'undefined' ? window.innerHeight : 300 }));
    const ownFeed = useMemo(() => new ReportFeed(), []);
    const feed = demoFeed ?? ownFeed;
    const [modes, setModes] = useState({ sniper: false, boost: false });
    const [factors, setFactors] = useState<PointingFactors | null>(null);
    // The hand that moved last carries Velocity Scroll; null until one moves.
    // Sniper and boost are the board's, not a hand's: both devices show them.
    const [moving, setMoving] = useState<'left' | 'right' | null>(null);

    useEffect(() => {
        const onResize = () => setSize({ w: window.innerWidth, h: window.innerHeight });
        window.addEventListener('resize', onResize);
        return () => window.removeEventListener('resize', onResize);
    }, []);
    useEffect(() => {
        if (demoFeed) return;
        const on = (event: Event) => {
            const r = hostPointingEvent((event as CustomEvent).detail);
            if (!r) return;
            ownFeed.push(r, r.elapsedMs);
            setModes(m => (m.sniper === r.sniper && m.boost === r.boost ? m : { sniper: r.sniper, boost: r.boost }));
            setFactors(f => (sameFactors(f, r.factors) ? f : r.factors ?? null));
        };
        window.addEventListener('keybard-host-pointing', on);
        return () => window.removeEventListener('keybard-host-pointing', on);
    }, [demoFeed, ownFeed]);

    const kinds = { left: kindOf(pointing?.left), right: kindOf(pointing?.right) };
    // Only the hands on show: with Left or Right, the other hand's device and pills are hidden like its keys.
    const shown = (['left', 'right'] as const).filter(side => hands === 'Both' || hands.toLowerCase() === side);
    const frame = useMemo(() => (keys.length ? surfaceFrame(keys, size.w, size.h) : null), [keys, size.w, size.h]);
    // Placed among the whole board's keys (when given), relative to the drawn keys' origin.
    const placeAmong = boardKeys?.length ? boardKeys : keys;
    const rel = useMemo(() => (frame ? placeAmong.map(k => ({ x: k.x - frame.minX, y: k.y - frame.minY, w: k.w, h: k.h })) : []), [placeAmong, frame]);
    // The factors the board reports (through the Host); without them the pills show no number.
    const labels = pillLabels(demoFeed ? demoFactors : factors);
    const pillColors = useMemo(() => pillColorsFromTokens(true), []);
    const velocityColors = useMemo(() => velocityColorsFromTokens(true), []);
    const m = demoModes ?? modes;

    if (!frame || !shown.some(side => kinds[side]) || (!cfg.showPointing && !cfg.pointingPills)) return null;
    const ghost = !cfg.showPointing;
    // Velocity Scroll follows the hands on show only: a hidden hand's device neither takes it
    // nor counts as the other hand, and a hand that moved before it was hidden lets it go.
    const onShow = { left: shown.includes('left') ? kinds.left : null, right: shown.includes('right') ? kinds.right : null };
    const mover = moving && onShow[moving] ? moving : null;
    const velocityAt = (side: 'left' | 'right') => mover === null || mover === side;
    const otherKindOf = (side: 'left' | 'right') => {
        const other = onShow[side === 'left' ? 'right' : 'left'];
        return other === 'trackball' ? 'ball' : other ? 'pad' : null;
    };
    return (
        <div className="pointer-events-none" data-host-pointing={ghost ? 'pills' : 'devices'} style={{ position: 'fixed', inset: 0 }}>
            {shown.map(side => {
                const kind = kinds[side];
                if (!kind) return null;
                const ball = balls[side] ?? DEFAULT_BALL;
                const pl = placeDevice(rel, side, kind === 'trackball' ? 'ball' : 'pad', ball);
                if (!pl) return null;
                return (
                    <PointingDevice
                        key={side}
                        placement={pl}
                        unitPx={frame.unitPx}
                        originPx={{ x: frame.x, y: frame.y }}
                        ball={ball}
                        gloss={balls.gloss ?? BALL_GLOSS}
                        sparkle={balls.sparkle ?? BALL_SPARKLE}
                        theme="dark"
                        feed={feed}
                        sniper={cfg.pointingPills && m.sniper}
                        boost={cfg.pointingPills && m.boost}
                        velocityHand={velocityAt(side)}
                        labels={labels}
                        pillColors={pillColors}
                        velocityColors={velocityColors}
                        velocityPill={cfg.pointingPills}
                        otherKind={otherKindOf(side)}
                        ghost={ghost}
                        host
                        maxFps={OVERLAY_POINTING_FPS}
                        maxPixelRatio={OVERLAY_POINTING_PIXEL_RATIO}
                        onMoved={s => setMoving(v => (v === s ? v : s))}
                    />
                );
            })}
        </div>
    );
}
