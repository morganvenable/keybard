import { afterEach, describe, expect, it, vi } from 'vitest';

import { SETTINGS, SETTINGS_CATEGORIES } from '../../src/contexts/SettingsContext';
import { BEHAVIORS_COLLAPSED_KEY, panelForLegacyName, readBehaviorsCollapsed, writeBehaviorsCollapsed } from '../../src/lib/railBehaviors';

afterEach(() => { vi.restoreAllMocks(); window.localStorage.clear(); });

describe('the rail\'s Behaviors group', () => {
    it('has no Alt-Repeat Settings switch', () => {
        expect(SETTINGS.find(s => s.name === 'show-alt-repeat')).toBeUndefined();
        for (const category of SETTINGS_CATEGORIES) expect(category.settings).not.toContain('show-alt-repeat');
    });

    it('sends the old More panel to Overrides and leaves other panels alone', () => {
        expect(panelForLegacyName('more')).toBe('overrides');
        for (const panel of ['overrides', 'altrepeat', 'app-layers', 'combos', 'leaders', 'settings']) expect(panelForLegacyName(panel)).toBe(panel);
        expect(panelForLegacyName(null)).toBeNull();
        expect(panelForLegacyName(undefined)).toBeUndefined();
    });

    it('remembers whether it is folded in this browser', () => {
        expect(readBehaviorsCollapsed()).toBe(false);
        writeBehaviorsCollapsed(true);
        expect(window.localStorage.getItem(BEHAVIORS_COLLAPSED_KEY)).toBe('1');
        expect(readBehaviorsCollapsed()).toBe(true);
        writeBehaviorsCollapsed(false);
        expect(window.localStorage.getItem(BEHAVIORS_COLLAPSED_KEY)).toBeNull();
        expect(readBehaviorsCollapsed()).toBe(false);
    });

    it('folds for the visit when storage is blocked', () => {
        vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('blocked'); });
        vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('blocked'); });
        expect(readBehaviorsCollapsed()).toBe(false);
        expect(() => writeBehaviorsCollapsed(true)).not.toThrow();
    });
});
