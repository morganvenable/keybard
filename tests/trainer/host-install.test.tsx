import { render, screen } from '@testing-library/react';
import { expect, it } from 'vitest';
import { HostVersion, HOST_DOWNLOAD, HOST_RELEASE, HOST_RELEASE_TAG, hostZipName, releaseNumbers, releaseOlder } from '@/features/trainer/HostInstall';
it('offers a versioned download', () => {
    expect(HOST_DOWNLOAD).toBe(`https://github.com/svalboard/keybard/releases/download/${HOST_RELEASE_TAG}/${hostZipName(HOST_RELEASE_TAG)}`);
});

it('uses the ZIP name each release has: the old name before the rename, the new one after', () => {
    expect(hostZipName('vLaunch2.3')).toBe('KeybardHost-Windows.zip');
    expect(hostZipName('keybard-host-v0.1.0-preview.6')).toBe('KeybardHost-Windows.zip');
    expect(hostZipName('x3')).toBe('KeybardOverlay-Windows.zip');
    expect(hostZipName('v3.1')).toBe('KeybardOverlay-Windows.zip');
});

it('says which Keybard Overlay is connected and points older ones at the current release', () => {
    const { rerender } = render(<HostVersion build={{ version: HOST_RELEASE_TAG, keybardCommit: '5954334' }} />);
    expect(screen.getByText(new RegExp(`Connected to Keybard Overlay ${HOST_RELEASE_TAG} · Keybard 5954334`))).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'download it' })).toBeNull();
    rerender(<HostVersion build={{ version: 'unknown', keybardCommit: null }} />);
    expect(screen.getByText(/Connected to an older Keybard Overlay\./)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'download it' })).toHaveAttribute('href', HOST_RELEASE);
    rerender(<HostVersion build={{ version: 'altgr-rc4', keybardCommit: 'abc1234', testBuild: true }} />);
    expect(screen.getByText(/Keybard Overlay altgr-rc4 · Keybard abc1234 · test build\./)).toBeInTheDocument();
    rerender(<HostVersion build={{ version: 'dev', keybardCommit: 'abc1234' }} />);
    expect(screen.getByText(/Keybard Overlay dev · Keybard abc1234/)).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'download it' })).toBeNull();
});

it('compares release numbers, with v and x tags in one sequence', () => {
    expect(releaseNumbers('v4.3.6')).toEqual([4, 3, 6]);
    expect(releaseNumbers('x4.6.9')).toEqual([4, 6, 9]);
    expect(releaseNumbers('dev')).toBeNull();
    expect(releaseNumbers('altgr-rc4')).toBeNull();
    expect(releaseOlder([4, 3, 6], [4, 6, 9])).toBe(true);
    expect(releaseOlder([4, 6, 9], [4, 3, 6])).toBe(false);
    expect(releaseOlder([4, 6], [4, 6, 0])).toBe(false);
    expect(releaseOlder([4, 6, 9], [4, 6, 9])).toBe(false);
});

it('never offers an older Overlay to a newer one, or to a test build', () => {
    const { rerender } = render(<HostVersion build={{ version: 'x99.0', keybardCommit: 'abc1234' }} />);
    expect(screen.queryByRole('link', { name: 'download it' })).toBeNull();
    rerender(<HostVersion build={{ version: 'altgr-rc4', keybardCommit: 'abc1234', testBuild: true }} />);
    expect(screen.queryByRole('link', { name: 'download it' })).toBeNull();
    rerender(<HostVersion build={{ version: 'v0.1', keybardCommit: 'abc1234' }} />);
    expect(screen.getByRole('link', { name: 'download it' })).toHaveAttribute('href', HOST_RELEASE);
});
