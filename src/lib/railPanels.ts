/**
 * The rail's binding group: Combos, Leaders, Overrides, Alt-Repeat and, on firmware
 * with app rules, App Layers. Each is its own rail item, marked as itself while open.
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
