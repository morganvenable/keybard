// Leader has no fallback unless someone set one. A layout from firmware before Sval
// Leader may hold an enabled entry with an output and no sequence (Keybard once turned
// an entry on as soon as it had an output); that firmware skipped it, so it must not
// become Leader's fallback on import, a restore after an update, or a backup.
import { afterEach, describe, expect, it } from 'vitest';
import { fileService } from '../../src/services/file.service';
import { prepareImport } from '../../src/services/import-preflight';
import { LeaderOptions, type KeyboardInfo, type LeaderEntry } from '../../src/types/keyboard.types';
import { leaderFallbackIndex, SVIL_FLAG5_LEADER_FALLBACK, SVIL_LEADER_FALLBACK_KEY, turnOffEmptyLeaders } from '../../src/constants/leader-fallback';
import { FakeSvalboardDevice } from '../../src/dev/fake-board/device';
import { LEADER_SIZE, TABLE_ENTRIES } from '../../src/dev/fake-board/board';
import { wipeFakeBoard } from '../../src/dev/fake-board/board';

const ON = LeaderOptions.ENABLED;
const entry = (ldrid: number, sequence: string[], output = 'KC_NO', options = 0): LeaderEntry => ({ ldrid, sequence, output, options });

/** A .svil with these Leader entries, with or without the fallback marker. */
const svil = (leader: object[], marker?: boolean) => JSON.stringify({
    version: 1, uid: 12345, layout: [[['KC_A']]], macro: [], combo: [], tap_dance: [], key_override: [], leader,
    ...(marker === undefined ? {} : { [SVIL_LEADER_FALLBACK_KEY]: marker }),
});
const strayEntry = { on: true, sequence: [], output: 'KC_COMMA', options: ON };
const sequenceEntry = { on: true, sequence: ['KC_A', 'KC_B'], output: 'KC_X', options: ON };

/** A connected board with four Leader slots, on Sval Leader firmware unless flags5 says otherwise. */
const board = (flags5 = SVIL_FLAG5_LEADER_FALLBACK): KeyboardInfo => ({
    rows: 1, cols: 1, layers: 1, keymap: [[4]], feature_flags5: flags5, leader_count: 4,
    leaders: [0, 1, 2, 3].map((i) => entry(i, [])),
} as unknown as KeyboardInfo);

describe('an older layout with an enabled empty Leader entry', () => {
    it('loads with that entry off and says so', () => {
        const kb = fileService.parseContent(svil([sequenceEntry, strayEntry]));
        expect(kb.leaders![1].options & ON).toBe(0);
        expect(kb.leaders![1].output).toBe('KC_COMMA'); // kept, so it can be made the fallback by hand
        expect(kb.leaders![0].options & ON).toBe(ON);
        expect(kb.leader_entries_turned_off).toEqual([1]);
        expect(kb.leader_fallback_file).toBeUndefined();
    });

    it('imports onto Sval Leader firmware without a fallback, with a warning', () => {
        const review = prepareImport(fileService.parseContent(svil([sequenceEntry, strayEntry])), board());
        expect(review.errors).toEqual([]);
        expect(leaderFallbackIndex(review.keyboard)).toBe(-1);
        expect(review.keyboard.leaders![0].options & ON).toBe(ON);
        expect(review.warnings.join(' ')).toMatch(/Leader entry 1 has an output but no sequence/);
    });

    it('imports with no warning when it has no such entry', () => {
        const review = prepareImport(fileService.parseContent(svil([sequenceEntry])), board());
        expect(review.warnings.join(' ')).not.toMatch(/Leader/);
    });
});

describe('a layout from Sval Leader firmware', () => {
    it('is marked, and its fallback comes back on import', () => {
        const source = { ...board(), kbid: '3039', leaders: [entry(0, ['KC_A'], 'KC_X', ON), entry(1, []), entry(2, []), entry(3, [], 'KC_COMMA', ON)] } as KeyboardInfo;
        const text = fileService.kbinfoToSvil(structuredClone(source));
        expect(JSON.parse(text)[SVIL_LEADER_FALLBACK_KEY]).toBe(true);
        const loaded = fileService.parseContent(text);
        expect(loaded.leader_entries_turned_off).toBeUndefined();
        expect(loaded.leader_fallback_file).toBe(true);
        const review = prepareImport(loaded, board());
        expect(leaderFallbackIndex(review.keyboard)).toBe(3);
        // Exported again with no board, it stays marked.
        expect(JSON.parse(fileService.kbinfoToSvil(structuredClone(loaded)))[SVIL_LEADER_FALLBACK_KEY]).toBe(true);
    });

    it('is not marked from older firmware', () => {
        const source = { ...board(0), kbid: '3039' } as KeyboardInfo;
        expect(JSON.parse(fileService.kbinfoToSvil(structuredClone(source)))[SVIL_LEADER_FALLBACK_KEY]).toBeUndefined();
    });
});

describe('turnOffEmptyLeaders', () => {
    it('turns off only enabled entries with an output and no sequence', () => {
        const leaders = [entry(0, ['KC_A'], 'KC_B', ON), entry(1, [], 'KC_DOT', ON), entry(2, [], 'KC_NO', ON), entry(3, [], 'KC_SCLN')];
        const r = turnOffEmptyLeaders(leaders);
        expect(r.turnedOff).toEqual([1]);
        expect(r.leaders[1]).toEqual(entry(1, [], 'KC_DOT'));
        expect(r.leaders[0]).toBe(leaders[0]);
        expect(r.leaders[3]).toBe(leaders[3]);
    });
});

describe('the simulated board', () => {
    afterEach(() => wipeFakeBoard());
    const enabledEntries = (device: FakeSvalboardDevice) => {
        const on: number[] = [];
        for (let i = 0; i < TABLE_ENTRIES; i++) {
            const o = i * LEADER_SIZE;
            if ((device.state.leader[o + 12] | (device.state.leader[o + 13] << 8)) & ON) on.push(i);
        }
        return on;
    };

    it('plain ?fakeBoard has no Leader fallback (no enabled Leader entry at all)', () => {
        expect(enabledEntries(new FakeSvalboardDevice({ persist: false }))).toEqual([]);
    });

    it('?fakeBoard=leader has exactly one, in the last slot', () => {
        const device = new FakeSvalboardDevice({ seedLeader: true });
        const on = enabledEntries(device);
        const empty = on.filter((i) => device.state.leader.subarray(i * LEADER_SIZE, i * LEADER_SIZE + 10).every((b) => b === 0));
        expect(empty).toEqual([TABLE_ENTRIES - 1]);
    });
});
