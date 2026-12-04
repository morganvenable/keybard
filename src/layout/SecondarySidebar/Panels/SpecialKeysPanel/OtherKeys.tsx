import { Key } from "@/components/Key";
import { useKeyBinding } from "@/contexts/KeyBindingContext";
import { useLayer } from "@/contexts/LayerContext";
import { useLayoutSettings } from "@/contexts/LayoutSettingsContext";
import { useKeyboard } from "@/contexts/KeyboardContext";
import { keyService } from "@/services/key.service";
import { getKeyContents } from "@/utils/keys";
import { LEAD_FALLBACK, boardHasLeadFallbackKey } from "@/constants/leader-fallback";

import { hoverBackgroundClasses, hoverBorderClasses, hoverHeaderClasses } from "@/utils/colors";

interface Props {
    compact?: boolean;
    variant?: "small" | "medium" | "default";
}

const OtherKeys = ({ compact, variant: variantOverride }: Props) => {
    const { assignKeycode } = useKeyBinding();
    const { keyboard } = useKeyboard();
    const { selectedLayer } = useLayer();
    const { keyVariant } = useLayoutSettings();

    const layerColorName = keyboard?.cosmetic?.layer_colors?.[selectedLayer] || "primary";
    const hoverBorderColor = hoverBorderClasses[layerColorName] || hoverBorderClasses["primary"];
    const hoverBackgroundColor = hoverBackgroundClasses[layerColorName] || hoverBackgroundClasses["primary"];
    const hoverHeaderClass = hoverHeaderClasses[layerColorName] || hoverHeaderClasses["primary"];
    const effectiveVariant = variantOverride || (compact ? "small" : keyVariant);
    const keySizeClass = effectiveVariant === 'small' ? 'h-[30px] w-[30px]' : effectiveVariant === 'medium' ? 'h-[45px] w-[45px]' : 'h-[60px] w-[60px]';

    const keys = [
        { keycode: "QK_REPEAT_KEY", label: "Repeat", name: "Repeat" },
        { keycode: "QK_ALT_REPEAT_KEY", label: "Alt-Rep", name: "Alt Repeat" },
        { keycode: "QK_LAYER_LOCK", label: "Lyr Lock", name: "Layer Lock" },
        { keycode: "QK_LEADER", label: "Leader", name: "Leader" },
        // Leader with fallback sits next to Leader; it draws its fallback inside.
        ...(boardHasLeadFallbackKey(keyboard) ? [{ keycode: LEAD_FALLBACK, label: "Leader", name: "Leader with fallback" }] : []),
    ];

    return (
        <div className="flex flex-col gap-1">
            <span className={compact ? "text-[9px] font-bold text-slate-500 dark:text-neutral-400 uppercase" : "font-semibold text-lg text-kb-ink"}>
                Other
            </span>
            <div className="flex flex-wrap gap-1">
                {keys.map((k) => {
                    const displayLabel = keyService.define(k.keycode)?.str || k.label;
                    return (
                        <Key
                            key={k.keycode}
                            x={0}
                            y={0}
                            w={1}
                            h={1}
                            row={0}
                            col={0}
                            keycode={k.keycode}
                            label={displayLabel}
                            fullName={k.name}
                            keyContents={k.keycode === LEAD_FALLBACK && keyboard ? getKeyContents(keyboard, k.keycode) : undefined}
                            layerColor="sidebar"
                            headerClassName={`bg-kb-sidebar-dark ${hoverHeaderClass}`}
                            isRelative
                            variant={effectiveVariant}
                            className={keySizeClass}
                            hoverBorderColor={hoverBorderColor}
                            hoverBackgroundColor={hoverBackgroundColor}
                            hoverLayerColor={layerColorName}
                            onClick={() => assignKeycode(k.keycode)}
                            disableTooltip={true}
                        />
                    );
                })}
            </div>
        </div>
    );
};

export default OtherKeys;
