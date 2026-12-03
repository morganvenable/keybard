import type { HostBuild } from './host';

/** The Keybard Overlay release this Keybard offers; a connected host on another release is told about it. */
export const HOST_RELEASE_TAG = 'v4.3.6';
export const HOST_RELEASE = `https://github.com/svalboard/keybard/releases/tag/${HOST_RELEASE_TAG}`;
/** The Windows ZIP's name in a release. Releases before the rename only have the old name. */
export const hostZipName = (tag: string) => /^(vLaunch|keybard-host-)/.test(tag) ? 'KeybardHost-Windows.zip' : 'KeybardOverlay-Windows.zip';
export const HOST_DOWNLOAD = HOST_RELEASE.replace('/tag/', '/download/') + '/' + hostZipName(HOST_RELEASE_TAG);

/** A release tag's numbers ("v4.3.6" or "x4.6.9" -> [4, 3, 6]); null for anything else (dev, test names). */
export const releaseNumbers = (tag: string): number[] | null => /^[vx]\d+(\.\d+)*$/.test(tag) ? tag.slice(1).split('.').map(Number) : null;

/** True when release `a` is older than release `b`, comparing numbers only (v and x share one sequence). */
export function releaseOlder(a: number[], b: number[]): boolean {
    for (let i = 0; i < Math.max(a.length, b.length); i++) {
        const d = (a[i] ?? 0) - (b[i] ?? 0);
        if (d) return d < 0;
    }
    return false;
}

/** Which Keybard Overlay is connected, and a pointer to the current release when it's an older one. */
export function HostVersion({ build }: { build: HostBuild | null }) {
    if (!build) return null;
    const running = releaseNumbers(build.version), offered = releaseNumbers(HOST_RELEASE_TAG);
    // Only an Overlay older than the one offered is told about it: never a newer release or a test or dev build.
    const outdated = build.version === 'unknown' || (running !== null && offered !== null && releaseOlder(running, offered));
    const name = build.version === 'unknown' ? 'an older Keybard Overlay' : `Keybard Overlay ${build.version}`;
    return <p className="text-xs text-muted-foreground">
        Connected to {name}{build.keybardCommit ? ` · Keybard ${build.keybardCommit}` : ''}{build.testBuild ? ' · test build' : ''}.
        {outdated && <> Keybard Overlay {HOST_RELEASE_TAG} is available: <a className="underline" href={HOST_RELEASE} target="_blank" rel="noreferrer">download it</a>.</>}
    </p>;
}
