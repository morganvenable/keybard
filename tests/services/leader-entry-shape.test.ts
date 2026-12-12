// Leader entries Keybard writes must mean on the board what Keybard shows.
// The firmware reads an enabled entry with an empty sequence as the fallback,
// and takes the first one, as Keybard does.
import { afterEach, describe, it, expect, vi } from 'vitest';
import { LeaderOptions, type KeyboardInfo, type LeaderEntry } from '../../src/types/keyboard.types';
import {
    fallbackEntryIndex, leaderFallbackIndex, leaderHasSequence, setLeaderFallback,
    SVIL_FLAG5_LEADER_FALLBACK, turnOffEmptyLeaders,
} from '../../src/constants/leader-fallback';
import { prepareImport } from '../../src/services/import-preflight';
import { installFakeBoard } from '../../src/dev/fake-board/install';
import { wipeFakeBoard } from '../../src/dev/fake-board/board';
import { getKeyContents } from '../../src/utils/keys';
import { SvilUSB } from '../../src/services/usb.service';
import { keyService } from '../../src/services/key.service';
import { KeyboardService } from '../../src/services/keyboard.service';

const ON = LeaderOptions.ENABLED;
const entry = (ldrid: number, sequence: string[], output = 'KC_NO', options = 0): LeaderEntry => ({ ldrid, sequence, output, options });

/** A connected board with six Leader slots, on Sval Leader firmware unless flags5 says otherwise. */
const board = (flags5 = SVIL_FLAG5_LEADER_FALLBACK, leaders?: LeaderEntry[]): KeyboardInfo => ({
    rows: 1, cols: 1, layers: 1, keymap: [[4]], feature_flags5: flags5, leader_count: 6,
    leaders: leaders ?? [0, 1, 2, 3, 4, 5].map((i) => entry(i, [])),
    settings: { 28: 1000 },
} as unknown as KeyboardInfo);

describe('L1: a blank key in a sequence slot', () => {
    it('L1 a sequence with a gap is written without it', async () => {
        const usb = { sendSvil: vi.fn(async (cmd: number) => new Uint8Array([cmd, 0])) };
        const service = new KeyboardService(usb as any);
        const kb = board(SVIL_FLAG5_LEADER_FALLBACK, [entry(0, ['KC_NO', 'KC_B', '', 'KC_C'], 'KC_Q', ON)]);
        await service.updateLeader(kb, 0);
        const args: number[] = usb.sendSvil.mock.calls[0][1];
        expect(usb.sendSvil.mock.calls[0][0]).toBe(SvilUSB.CMD_SVIL_LEADER_SET);
        const words = Array.from({ length: 7 }, (_, i) => args[args.length - 14 + i * 2] | (args[args.length - 13 + i * 2] << 8));
        expect(words.slice(0, 5)).toEqual([keyService.parse('KC_B'), keyService.parse('KC_C'), 0, 0, 0]);
        expect(words[5]).toBe(keyService.parse('KC_Q'));
    });
});

describe('L2: an enabled empty entry with no output', () => {
    it('L2 turnOffEmptyLeaders turns it off without listing it', () => {
        const leaders = [entry(0, ['KC_A'], 'KC_B', ON), entry(1, [], 'KC_NO', ON), entry(2, [], 'KC_DOT', ON)];
        const r = turnOffEmptyLeaders(leaders);
        expect(r.leaders[1].options & ON).toBe(0);
        expect(r.turnedOff).toEqual([2]);
    });

    it('L2 import turns it off and keeps the fallback', () => {
        const file = board(SVIL_FLAG5_LEADER_FALLBACK, [entry(0, ['KC_A'], 'KC_X', ON), entry(1, []), entry(2, [], 'KC_COMMA', ON), entry(3, []), entry(4, []), entry(5, [], 'KC_NO', ON)]);
        const review = prepareImport(file, board());
        expect(review.keyboard.leaders![5].options & ON).toBe(0);
        expect(leaderFallbackIndex(review.keyboard)).toBe(2);
    });

    it('L2 setting the fallback turns it off', () => {
        const leaders = [entry(0, ['KC_A'], 'KC_X', ON), entry(1, [], 'KC_NO', ON), entry(2, []), entry(3, [])];
        const r = setLeaderFallback(leaders, 'KC_COMMA')!;
        expect(r.leaders[3]).toEqual(entry(3, [], 'KC_COMMA', ON));
        expect(r.leaders[1].options & ON).toBe(0);
        expect(r.changed).toEqual([1, 3]);
    });
});

describe('L3: two fallbacks, the first wins (as on the board)', () => {
    const two = () => [entry(0, ['KC_A'], 'KC_X', ON), entry(1, []), entry(2, [], 'KC_COMMA', ON), entry(3, []), entry(4, []), entry(5, [], 'KC_DOT', ON)];
    it('L3 leaderFallbackIndex and fallbackEntryIndex take the first', () => {
        expect(leaderFallbackIndex(board(SVIL_FLAG5_LEADER_FALLBACK, two()))).toBe(2);
        expect(fallbackEntryIndex(two())).toBe(2);
    });
    it('L3 the Leader legend shows the first', () => {
        const kb = { ...board(SVIL_FLAG5_LEADER_FALLBACK, [entry(0, [], 'KC_A', ON), entry(1, [], 'KC_B', ON)]), custom_keycodes: [] } as KeyboardInfo;
        expect(getKeyContents(kb, 'QK_LEADER')?.str?.toLowerCase()).toBe('a');
    });
    it('L3 import keeps the first and turns off the rest', () => {
        const review = prepareImport(board(SVIL_FLAG5_LEADER_FALLBACK, two()), board());
        expect(review.keyboard.leaders![2].options & ON).toBe(ON);
        expect(review.keyboard.leaders![5].options & ON).toBe(0);
    });
});

describe('L4 and L5: the Leader timeout on import', () => {
    it('L4 a timeout above 5000 ms is held at 5000', () => {
        const review = prepareImport({ ...board(), settings: { 28: 40000 } } as KeyboardInfo, board());
        expect(review.keyboard.settings![28]).toBe(5000);
    });
    it('L5 a timeout of 0 becomes 1000 ms on Sval Leader firmware', () => {
        const review = prepareImport({ ...board(), settings: { 28: 0 } } as KeyboardInfo, board());
        expect(review.keyboard.settings![28]).toBe(1000);
    });
    it('L5 a timeout of 0 becomes 300 ms on older firmware', () => {
        const review = prepareImport({ ...board(0), settings: { 28: 0 } } as KeyboardInfo, board(0));
        expect(review.keyboard.settings![28]).toBe(300);
    });
});

describe('K1: simulated boards report Sval Leader only on current firmware', () => {
    afterEach(() => wipeFakeBoard());
    it('K1 old and touchpad-434 boards have no Leader fallback', () => {
        for (const choice of ['old', 'touchpad-434'] as const) {
            const dev = installFakeBoard(choice) as any;
            expect(dev.firmware.leaderFallback).toBe(false);
            wipeFakeBoard();
        }
        expect((installFakeBoard('leader') as any).firmware.leaderFallback).toBe(true);
    });
});
