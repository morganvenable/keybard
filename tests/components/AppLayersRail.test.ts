import { describe, expect, it } from "vitest";

import { featureItemsFor, featureSidebarItems, footerItems, layoutSidebarItems } from "@/layout/Sidebar";
import { getPanelTitle } from "@/layout/PanelContent";

describe("the rail's groups", () => {
    it("has Combos, Leaders, Overrides, Alt-Repeat and App Layers in the binding group, and no More, Tap Dance or Macros", () => {
        expect(featureSidebarItems.map((i) => [i.title, i.url])).toEqual([
            ["Combos", "combos"], ["Leaders", "leaders"], ["Overrides", "overrides"], ["Alt-Repeat", "altrepeat"], ["App Layers", "app-layers"],
        ]);
    });

    it("has Layouts alone in its group", () => {
        expect(layoutSidebarItems.map((i) => i.title)).toEqual(["Layouts"]);
    });

    it("has Overlay in the footer, after Manual, with Settings last", () => {
        expect(footerItems.map((i) => [i.title, i.url])).toEqual([["Quick Start", "quickstart"], ["Manual", "manual"], ["Overlay", "trainer"], ["Settings", "settings"]]);
    });
});

describe("App Layers on the rail", () => {
    it("is listed only on firmware with app rules, last", () => {
        expect(featureItemsFor(false).map((t) => t.url)).toEqual(["combos", "leaders", "overrides", "altrepeat"]);
        expect(featureItemsFor(true).map((t) => t.url)).toEqual(["combos", "leaders", "overrides", "altrepeat", "app-layers"]);
    });

    it("opens a panel titled App Layers", () => {
        expect(getPanelTitle("app-layers")).toBe("App Layers");
    });
});
