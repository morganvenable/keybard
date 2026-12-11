import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { render } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

// The Overlay with Hands set to Left or Right draws only that hand's pointing
// device and pills, and puts it where it sits with both hands shown. Before,
// it drew both hands' devices among the one hand's keys: two trackballs on top
// of each other, each with its own pills.

// Each device drawn: its hand and where it is in window px.
const drawn = vi.hoisted(() => [] as { side: string; x: number; y: number }[]);
vi.mock("@/components/pointing-viz/PointingDevice", () => ({
    PointingDevice: (p: { placement: { side: string; cx: number; cy: number }; unitPx: number; originPx: { x: number; y: number } }) => {
        drawn.push({ side: p.placement.side, x: p.originPx.x + p.placement.cx * p.unitPx, y: p.originPx.y + p.placement.cy * p.unitPx });
        return null;
    },
}));

import { geometry } from "@/features/trainer/core";
import { PointingOverlayLayer, type OverlayHands } from "@/features/trainer/PointingOverlayLayer";
import { fileService } from "@/services/file.service";

const board = fileService.parseContent(readFileSync(resolve(process.cwd(), "src/default-layouts/sval-default.svil"), "utf8"));
const all = geometry(board);
const config = { showPointing: true, pointingPills: true };
const twoBalls = { left: "trackball", right: "trackball" };

function draw(hands: OverlayHands, pointing: { left?: string | null; right?: string | null } = twoBalls, withBoard = true) {
    drawn.length = 0;
    const keys = all.filter((k) => hands === "Both" || k.hand === hands);
    const { unmount } = render(<PointingOverlayLayer keys={keys} hands={hands} {...(withBoard ? { boardKeys: all } : {})} pointing={pointing} config={config} />);
    const out = [...drawn];
    unmount();
    return out;
}

/** A device's position relative to its hand's keys, in key units (the window fits the keys shown). */
function relative(hands: OverlayHands, d: { side: string; x: number; y: number }) {
    const keys = all.filter((k) => hands === "Both" || k.hand === hands);
    const minX = Math.min(...keys.map((k) => k.x)), maxX = Math.max(...keys.map((k) => k.x + k.w));
    const minY = Math.min(...keys.map((k) => k.y)), maxY = Math.max(...keys.map((k) => k.y + k.h));
    const unit = Math.min(innerWidth / ((maxX - minX) * 40 + 8), innerHeight / ((maxY - minY) * 40 + 8)) * 40;
    const ox = (innerWidth - ((maxX - minX) * 40 + 8) * (unit / 40)) / 2 + 4 * (unit / 40);
    const oy = (innerHeight - ((maxY - minY) * 40 + 8) * (unit / 40)) / 2 + 4 * (unit / 40);
    const hand = all.filter((k) => k.hand === (d.side === "left" ? "Left" : "Right"));
    return { x: (d.x - ox) / unit + minX - Math.min(...hand.map((k) => k.x)), y: (d.y - oy) / unit + minY - Math.min(...hand.map((k) => k.y)) };
}

describe("Overlay with one hand shown", () => {
    it("both hands: a device for each hand", () => {
        expect(draw("Both").map((d) => d.side)).toEqual(["left", "right"]);
    });

    for (const hands of ["Left", "Right"] as const) {
        const side = hands.toLowerCase();
        it(`${hands}: only the ${side} hand's device, so one ball and one set of pills`, () => {
            expect(draw(hands).map((d) => d.side)).toEqual([side]);
        });

        it(`${hands}: the device sits where it does with both hands shown`, () => {
            const [one] = draw(hands);
            const [both] = draw("Both").filter((d) => d.side === side);
            const a = relative(hands, one), b = relative("Both", both);
            expect(a.x).toBeCloseTo(b.x, 3);
            expect(a.y).toBeCloseTo(b.y, 3);
        });

        it(`${hands}: nothing when only the hidden hand has a device`, () => {
            const other = side === "left" ? { right: "trackball" } : { left: "touchpad" };
            expect(draw(hands, other)).toEqual([]);
        });
    }
});
