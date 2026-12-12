import { describe, expect, it } from "vitest";
import { getBackdropLayerFromElements } from "../../src/utils/layer-drop-target";

describe("getBackdropLayerFromElements", () => {
    it("ignores key hits and returns the first backdrop plane in hit order", () => {
        const hitOrder = [
            { dataset: { keycode: "KC_A" } },
            { dataset: { layerBackdrop: "true", layerIndex: "2" } },
            { dataset: { layerBackdrop: "true", layerIndex: "1" } },
        ];

        expect(getBackdropLayerFromElements(hitOrder)).toBe(2);
    });

    it("returns null when no backdrop plane is present", () => {
        const hitOrder = [
            { dataset: { keycode: "KC_B" } },
            { dataset: {} },
        ];

        expect(getBackdropLayerFromElements(hitOrder)).toBeNull();
    });
});
