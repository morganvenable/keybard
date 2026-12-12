import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { act, render } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

// With Hands set to Left or Right, Velocity Scroll follows the hand on show only.
// Before, the hidden hand still counted: its trackball as the other hand's
// (so a shown touchpad never showed Velocity Scroll), and a hidden hand that
// moved last kept it away from the shown one.

type Drawn = {
    side: "left" | "right";
    kind: "ball" | "pad";
    velocityHand: boolean;
    otherKind: "ball" | "pad" | null;
    onMoved?: (side: "left" | "right") => void;
};
const drawn = vi.hoisted(() => new Map<string, Drawn>());
vi.mock("@/components/pointing-viz/PointingDevice", () => ({
    PointingDevice: (p: { placement: { side: "left" | "right"; kind: "ball" | "pad" }; velocityHand: boolean; otherKind?: "ball" | "pad" | null; onMoved?: (side: "left" | "right") => void }) => {
        drawn.set(p.placement.side, { side: p.placement.side, kind: p.placement.kind, velocityHand: p.velocityHand, otherKind: p.otherKind ?? null, onMoved: p.onMoved });
        return null;
    },
}));

import { velocityHere } from "@/components/pointing-viz/velocity-draw";
import { geometry } from "@/features/trainer/core";
import { PointingOverlayLayer, type OverlayHands } from "@/features/trainer/PointingOverlayLayer";
import { fileService } from "@/services/file.service";

const board = fileService.parseContent(readFileSync(resolve(process.cwd(), "src/default-layouts/sval-default.svil"), "utf8"));
const all = geometry(board);
const config = { showPointing: true, pointingPills: true };
// Velocity Scroll held, no pad finger setting the offset.
const held = { held: true, padHand: null } as unknown as Parameters<typeof velocityHere>[1];

type Pointing = { left?: string | null; right?: string | null };
const layer = (hands: OverlayHands, pointing: Pointing) => (
    <PointingOverlayLayer keys={all.filter((k) => hands === "Both" || k.hand === hands)} hands={hands} boardKeys={all} pointing={pointing} config={config} />
);

/** The hands that show Velocity Scroll, as the device decides from its props. */
function showing() {
    return [...drawn.values()].filter((d) => velocityHere({ placement: d, velocityHand: d.velocityHand, otherKind: d.otherKind }, held)).map((d) => d.side);
}

describe("Velocity Scroll with one hand shown", () => {
    it("both hands with trackballs: the hand that moved last shows it", () => {
        drawn.clear();
        const { unmount } = render(layer("Both", { left: "trackball", right: "trackball" }));
        expect(showing()).toEqual(["left", "right"]);
        act(() => drawn.get("right")!.onMoved?.("right"));
        expect(showing()).toEqual(["right"]);
        unmount();
    });

    it("a shown touchpad shows it while the hidden hand has a trackball", () => {
        drawn.clear();
        const { unmount } = render(layer("Left", { left: "touchpad", right: "trackball" }));
        const left = drawn.get("left")!;
        expect([...drawn.keys()]).toEqual(["left"]);
        expect(left.otherKind).toBeNull();
        expect(left.velocityHand).toBe(true);
        expect(showing()).toEqual(["left"]);
        unmount();
    });

    for (const hands of ["Left", "Right"] as const) {
        const side = hands.toLowerCase() as "left" | "right";
        const other = side === "left" ? "right" : "left";
        it(`${hands}: the shown trackball takes it back from a hand that moved before it was hidden`, () => {
            drawn.clear();
            const pointing = { left: "trackball", right: "trackball" };
            const { rerender, unmount } = render(layer("Both", pointing));
            act(() => drawn.get(other)!.onMoved?.(other));
            expect(showing()).toEqual([other]);
            drawn.clear();
            rerender(layer(hands, pointing));
            const shown = drawn.get(side)!;
            expect([...drawn.keys()]).toEqual([side]);
            expect(shown.velocityHand).toBe(true);
            expect(shown.otherKind).toBeNull();
            expect(showing()).toEqual([side]);
            unmount();
        });
    }
});
