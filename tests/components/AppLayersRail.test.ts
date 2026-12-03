import { describe, expect, it } from "vitest";

import { behaviorItemsFor, behaviorSidebarItems, footerItems, layoutSidebarItems } from "@/layout/Sidebar";
import { getPanelTitle } from "@/layout/PanelContent";

describe("the rail's groups", () => {
    it("has Combos, Leaders, Overrides, Alt-Repeat and App Layers in Behaviors, and no Tap Dance or Macros", () => {
        expect(behaviorSidebarItems.map((i) => [i.title, i.url])).toEqual([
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

describe("App Layers in Behaviors", () => {
    it("is listed only on firmware with app rules, last", () => {
        expect(behaviorItemsFor(false).map((t) => t.url)).toEqual(["combos", "leaders", "overrides", "altrepeat"]);
        expect(behaviorItemsFor(true).map((t) => t.url)).toEqual(["combos", "leaders", "overrides", "altrepeat", "app-layers"]);
    });

    it("opens a panel titled App Layers", () => {
        expect(getPanelTitle("app-layers")).toBe("App Layers");
    });
});
