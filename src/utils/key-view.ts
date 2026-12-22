import type { KeyboardInfo, KeyContent } from "@/types/keyboard.types";
import { keyService } from "@/services/key.service";
import { getLabelForKeycode } from "@/components/Keyboards/layouts";
import { getKeyLabel } from "@/utils/layers";
import { getKeyContents } from "@/utils/keys";
import { keyLabel } from "@/utils/key-inspect";

/** What a `<Key>` needs to draw a keycode: its name, label and contents. */
export interface KeyView {
    keycode: string;
    label: string;
    keyContents: KeyContent | undefined;
    /** The key's full name ("Mouse 1", "Esc"), for its tooltip and accessible name. */
    name: string;
}

/**
 * The keycode, label and contents the keyboard view draws a key with. Every
 * other place that draws a key (editor slots, list rows) uses this too, so a
 * key looks the same wherever it appears: Mouse 1 keeps its mouse icon, a
 * layer key its band, an international layout its legend.
 */
export function keyView(keyboard: KeyboardInfo, keycode: number | string | undefined | null, layoutId: string | undefined): KeyView {
    let code: number;
    if (typeof keycode === "number") {
        code = keycode;
    } else if (!keycode) {
        code = 0;
    } else {
        try {
            code = keyService.parse(keycode);
        } catch {
            code = NaN;
        }
        if (!Number.isFinite(code)) {
            const keyContents = getKeyContents(keyboard, keycode) as KeyContent | undefined;
            return { keycode, label: keycode, keyContents, name: keycode };
        }
    }
    const { label: defaultLabel, keyContents } = getKeyLabel(keyboard, code);
    const name = keyService.stringify(code);
    const label = getLabelForKeycode(name, layoutId ?? "us") || defaultLabel;
    return { keycode: name, label, keyContents: keyContents as KeyContent | undefined, name: keyLabel(keyboard, code, layoutId ?? "us") };
}
