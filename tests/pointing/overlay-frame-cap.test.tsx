import { act, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// The Overlay draws its trackballs at most OVERLAY_POINTING_FPS frames a second
// and at 1 device px per CSS px, Keybard's own view at every display frame and
// full resolution. Neither draws while nothing moves. While the shader compiles,
// the stand-in shows and the device draws again on its own once it is ready.

const gl = vi.hoisted(() => ({ draws: [] as { px: number; t: number }[], pending: false }));
vi.mock("@/components/pointing-viz/webgl/renderer", async (orig) => {
    const real = await orig<typeof import("@/components/pointing-viz/webgl/renderer")>();
    return {
        ...real,
        drawDevice: (_c: unknown, px: number) => { gl.draws.push({ px, t: clock }); return !gl.pending; },
        shaderPending: () => gl.pending,
    };
});
vi.mock("@/components/pointing-viz/overlay-draw", () => ({ drawContact: () => {}, drawPadReticle: () => {}, drawPills: () => {}, drawReticle: () => {} }));

import { PointingDevice, type PointingFeed } from "@/components/pointing-viz/PointingDevice";
import { OVERLAY_POINTING_FPS, OVERLAY_POINTING_PIXEL_RATIO } from "@/features/trainer/PointingOverlayLayer";
import type { DevicePlacement } from "@/utils/pointing-geometry";
import type { PointingMotionHalf, PointingMotionReport } from "@/utils/pointing-motion";

const ball: DevicePlacement = { kind: "ball", side: "right", cx: 18, cy: 5, dU: 3.8, sizeU: 4.7, view: 1.24 };
const half = (dx = 0): PointingMotionHalf => ({
    valid: true, scrolling: false, saturated: false, autoMouse: false, touchValid: false, fingers: 0,
    dx, dy: 0, h: 0, v: 0, buttons: 0, touchX: 0, touchY: 0,
});
const rolling: PointingMotionReport = {
    sniper: false, boost: false, autoMouseLayer: false, axisLockEnabled: false, naturalScroll: false, scrollKey: false,
    elapsedMs: 8, axisLock: "free", left: half(), right: half(12),
};

let frames: FrameRequestCallback[] = [];
/** Display frames asked for: each one costs the Overlay's window work, drawn or not. */
let asked = 0;
let clock = 0;
let overlayWidth = 0;
/** Time passing: the clock moves and timers due run, 1 ms at a time. */
function tick(ms: number) {
    for (let i = 0; i < Math.round(ms * 3); i++) { clock += 1 / 3; vi.advanceTimersByTime(1 / 3); }
}
/** One 60 Hz display frame, with a board report every 8 ms (as the Host forwards them). */
function displayFrames(n: number, send?: () => void) {
    for (let i = 0; i < n; i++) {
        if (send) { send(); tick(8); send(); tick(8.67); } else tick(16.67);
        const queue = frames; frames = [];
        for (const f of queue) f(clock);
    }
}

/** Time passing with no display frame. */
function wait(ms: number) { act(() => { tick(ms); }); }

beforeEach(() => {
    frames = []; clock = 1000; gl.draws = []; gl.pending = false; overlayWidth = 0;
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    vi.stubGlobal("requestAnimationFrame", (f: FrameRequestCallback) => { asked++; frames.push(f); return frames.length; });
    vi.stubGlobal("cancelAnimationFrame", () => {});
    vi.stubGlobal("devicePixelRatio", 1.5);
    vi.spyOn(performance, "now").mockImplementation(() => clock);
    const ctx = new Proxy({}, { get: (_t, k) => (k === "canvas" ? undefined : () => ({ addColorStop() {} })), set: () => true });
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(ctx as never);
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

function mount(overlay: boolean) {
    let send: (r: PointingMotionReport) => void = () => {};
    const feed: PointingFeed = { subscribe: (l) => { send = (r) => l(r, 8); return () => {}; } };
    const { container } = render(<PointingDevice placement={ball} unitPx={40} ball="silver" gloss={0.25} sparkle={0.75} theme="dark" feed={feed}
        sniper={false} boost={false} velocityHand={false} labels={{ sniper: "", boost: "" }} pillColors={{ bg: "#000", fg: "#fff" }}
        {...(overlay ? { host: true, maxFps: OVERLAY_POINTING_FPS, maxPixelRatio: OVERLAY_POINTING_PIXEL_RATIO } : {})} />);
    displayFrames(1);
    const cv = container.querySelector("[data-pointing-overlay]") as HTMLCanvasElement;
    overlayWidth = cv.width;
    return () => act(() => send(rolling));
}

describe("pointing devices' frame rate and resolution", () => {
    it("the Overlay draws a rolling ball at 30 fps, every display frame elsewhere", () => {
        for (const [overlay, want] of [[true, OVERLAY_POINTING_FPS], [false, 60]] as const) {
            gl.draws = [];
            const roll = mount(overlay);
            gl.draws = []; asked = 0;
            displayFrames(60, roll); // one second of rolling at 60 Hz
            expect(asked).toBeLessThanOrEqual(want + 1);
            expect(gl.draws.length).toBeGreaterThanOrEqual(want - 1);
            expect(gl.draws.length).toBeLessThanOrEqual(want + 1);
            document.body.innerHTML = "";
        }
    });

    it("the Overlay's ball canvas is 1x, its pills keep the display's ratio", () => {
        mount(true);
        expect(gl.draws[0].px).toBeCloseTo(4.7 * 40 * 1);
        expect(overlayWidth).toBe(Math.round(((3.8 * 40 * 2.1) + 240) * 1.5));
        document.body.innerHTML = "";
        gl.draws = [];
        mount(false);
        expect(gl.draws[0].px).toBeCloseTo(4.7 * 40 * 1.5);
    });

    it("draws nothing while nothing moves", () => {
        const roll = mount(true);
        displayFrames(10, roll);
        displayFrames(5);
        const before = gl.draws.length;
        displayFrames(120);
        expect(gl.draws.length).toBe(before);
        expect(frames.length).toBe(0); // no frame loop left running
        expect(vi.getTimerCount()).toBe(0); // and no frame timer
    });

    it("draws the physical ball once the shader is ready, with no motion and no state change", () => {
        gl.pending = true;
        mount(true);
        expect(gl.draws.length).toBe(1); // the stand-in
        wait(100);
        displayFrames(1);
        expect(gl.draws.length).toBe(2); // still compiling: the stand-in again
        gl.pending = false;
        wait(100);
        displayFrames(3);
        expect(gl.draws.length).toBe(3); // the physical render, and then nothing
        wait(1000);
        displayFrames(10);
        expect(gl.draws.length).toBe(3);
    });
});
