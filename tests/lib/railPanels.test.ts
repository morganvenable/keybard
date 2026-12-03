import { describe, expect, it } from 'vitest';

import { SETTINGS, SETTINGS_CATEGORIES } from '../../src/contexts/SettingsContext';
import { panelForLegacyName } from '../../src/lib/railPanels';

describe('the rail\'s binding group', () => {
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
});
