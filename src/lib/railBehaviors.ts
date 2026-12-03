/**
 * The rail's Behaviors group: Combos, Leaders, Overrides, Alt-Repeat and, on firmware
 * with app rules, App Layers. Each is its own rail item, marked as itself while open.
 * The group's header folds the list; folded, the rail still shows the open item.
 * This only places the editors: their entries on the board, in backups and in
 * import/export are kept and written exactly as before.
 */
export const OVERRIDES_PANEL = "overrides";
export const ALT_REPEAT_PANEL = "altrepeat";
export const APP_LAYERS_PANEL = "app-layers";

/** The old More panel, gone: links and state that name it open Overrides, the first editor it listed. */
export const LEGACY_MORE_PANEL = "more";

/** The panel to open for a name that may be the old More panel. */
export const panelForLegacyName = <T extends string | null | undefined>(panel: T): T | typeof OVERRIDES_PANEL =>
    panel === LEGACY_MORE_PANEL ? OVERRIDES_PANEL : panel;

/** Per browser: whether the Behaviors group is folded. Storage can be missing or blocked. */
export const BEHAVIORS_COLLAPSED_KEY = "keybard.rail.behaviors-collapsed";

export function readBehaviorsCollapsed(): boolean {
    try {
        return window.localStorage.getItem(BEHAVIORS_COLLAPSED_KEY) === "1";
    } catch {
        return false;
    }
}

export function writeBehaviorsCollapsed(collapsed: boolean): void {
    try {
        if (collapsed) window.localStorage.setItem(BEHAVIORS_COLLAPSED_KEY, "1");
        else window.localStorage.removeItem(BEHAVIORS_COLLAPSED_KEY);
    } catch {
        // Not remembered in this browser; the rail still folds for this visit.
    }
}
