"""GNOME on Wayland: which window is in front, from Keybard Overlay's own small GNOME Shell extension.

GNOME on Wayland tells other programs nothing about the window in front, so App Layers had no way
to follow it there. The extension (assets/gnome-shell/, uuid keybard-overlay-focus@svalboard.com)
shares the front window's app ID, title, process ID and a window number on the session bus:

    name and interface  com.svalboard.KeybardOverlay.Focus
    path                /com/svalboard/KeybardOverlay/Focus
    GetFocus() -> a{sv}       wm_class, app_id, app_name, title, pid, window ({} with no window)
    signal FocusChanged(a{sv}) when another window comes to the front, or its title or app ID changes
    property InterfaceVersion (u)

Keybard Overlay installs it for the person (install(): the bundled copy, `gnome-extensions install
--force` and `gnome-extensions enable`, nothing else) and updates a copy it finds older than the
bundled one (update_installed()). GNOME on Wayland loads a newly installed extension only at the
next login. An older copy keeps working until then: the interface only ever gains keys.

D-Bus is spoken through jeepney, as for AT-SPI (atspi.py). Titles stay in memory; nothing here
logs or keeps them.
"""
import json
import os
import queue
import shutil
import subprocess
import tempfile
import threading
import time
import zipfile
from pathlib import Path

from .atspi import BusError, JeepneyBus, session_address

UUID = 'keybard-overlay-focus@svalboard.com'
NAME = 'com.svalboard.KeybardOverlay.Focus'
PATH = '/com/svalboard/KeybardOverlay/Focus'
INTERFACE = NAME
SOURCES = Path(__file__).resolve().parent / 'assets' / 'gnome-shell'
CALL_TIMEOUT = 0.25
RETRY = 5.0  # seconds between attempts to reach the session bus when it wasn't there
BACKLOG = 32  # signals kept between reads; nothing reads them while App Layers is off

# GNOME Shell's extension states (org.gnome.Shell.Extensions GetExtensionInfo 'state').
STATE_ACTIVE = 1

MENU_ITEM = 'Turn on App Layers for GNOME'
# One short line each, for the log, --diagnose and the Turn on result.
HOW = f'choose "{MENU_ITEM}" in Keybard Overlay\'s menu, or run keybard-overlay --install-gnome-extension'
LINES = {
    'missing': f"GNOME on Wayland needs Keybard Overlay's GNOME extension for App Layers: {HOW}",
    'off': f"Keybard Overlay's GNOME extension is off: {HOW}",
    'needs-login': "Keybard Overlay's GNOME extension is installed: log out and back in once to start it",
    'active': "Keybard Overlay's GNOME extension says which window is in front",
}
DONE_ACTIVE = 'App Layers works on GNOME now.'
DONE_LOGIN = 'Installed. Log out and back in once: GNOME on Wayland starts new extensions at login.'


def is_gnome_wayland(environ=None):
    environ = os.environ if environ is None else environ
    desktops = (environ.get('XDG_CURRENT_DESKTOP') or '').split(':')
    wayland = bool(environ.get('WAYLAND_DISPLAY')) or environ.get('XDG_SESSION_TYPE') == 'wayland'
    return wayland and any(d.strip().upper() == 'GNOME' for d in desktops)


# ---------------------------------------------------------------- the front window

def unvariant(value):
    """jeepney gives a{sv} values as (signature, value) pairs."""
    return value[1] if isinstance(value, tuple) and len(value) == 2 and isinstance(value[0], str) else value


def plain(focus):
    """The extension's a{sv} as a plain dict, {} for anything else."""
    if not isinstance(focus, dict): return {}
    return {str(k): unvariant(v) for k, v in focus.items()}


def key_of(focus):
    """(key, display name) for app rules: the Wayland app_id or XWayland WM_CLASS class, as the other
    Linux sources give it (so a rule made on sway or X11 matches here too), else the .desktop ID."""
    focus = plain(focus)
    key = str(focus.get('wm_class') or '').strip()
    if not key:
        desktop = str(focus.get('app_id') or '').strip()
        if desktop and not desktop.startswith('window:'):  # GNOME's stand-in for an app it doesn't know
            key = desktop[:-len('.desktop')] if desktop.endswith('.desktop') else desktop
    if not key: return None
    return key, str(focus.get('app_name') or '').strip() or key


class NewestQueue(queue.Queue):
    """A queue that keeps only the newest `limit` items. Only the latest focus matters, and the
    queue goes unread while no board has App Layers on."""

    def __init__(self, limit=BACKLOG):
        super().__init__()
        self.limit = limit

    def _put(self, item):
        super()._put(item)
        while len(self.queue) > self.limit: self.queue.popleft()


class FocusLink:
    """A session bus connection that follows the extension: FocusChanged signals, and its bus name
    coming and going, land in a queue (jeepney's router thread receives them)."""

    def __init__(self, address=None, timeout=CALL_TIMEOUT):
        try:
            import jeepney
            from jeepney.bus_messages import message_bus
            from jeepney.io.threading import DBusRouter, open_dbus_connection
        except ImportError as e: raise BusError('jeepney is not installed') from e
        address = address or session_address()
        if not address: raise BusError('no session bus')
        self.jeepney, self.message_bus, self.timeout = jeepney, message_bus, timeout
        try: self.router = DBusRouter(open_dbus_connection(address))
        except Exception as e: raise BusError(str(e)) from e  # noqa: BLE001 - socket, auth or address errors
        self.queue, self.owner = NewestQueue(), None
        # The bus delivers FocusChanged only from the extension's name. Signals carry the sender's
        # unique name, so the local filter has no sender; events() checks it against the owner.
        focus = dict(type='signal', interface=INTERFACE, member='FocusChanged', path=PATH)
        owner = jeepney.MatchRule(type='signal', sender='org.freedesktop.DBus', interface='org.freedesktop.DBus',
                                  member='NameOwnerChanged', path='/org/freedesktop/DBus')
        owner.add_arg_condition(0, NAME)
        try:
            self.filters = [self.router.filter(rule, queue=self.queue) for rule in (jeepney.MatchRule(**focus), owner)]
            for rule in (jeepney.MatchRule(sender=NAME, **focus), owner): self.call(message_bus.AddMatch(rule))
        except BusError:
            self.close(); raise

    def call(self, message):
        try: reply = self.router.send_and_get_reply(message, timeout=self.timeout)
        except Exception as e: raise BusError(str(e)) from e  # noqa: BLE001 - TimeoutError, OSError, ReceiveStopped
        if reply.header.message_type == self.jeepney.MessageType.error: raise BusError(str(reply.body))
        return reply.body

    def has_owner(self):
        return bool(self.call(self.message_bus.NameHasOwner(NAME))[0])

    def get_focus(self):
        j = self.jeepney
        return plain(self.call(j.new_method_call(j.DBusAddress(PATH, bus_name=NAME, interface=INTERFACE), 'GetFocus'))[0])

    def name_owner(self):
        """The extension's unique bus name, or None when it isn't on the bus."""
        try: return str(self.call(self.message_bus.GetNameOwner(NAME))[0]) or None
        except BusError: return None

    def events(self):
        """('focus', dict) and ('owner', bool) since the last call, oldest first. A FocusChanged
        from anyone but the extension is dropped."""
        out, asked = [], False
        fields = self.jeepney.HeaderFields
        while True:
            try: msg = self.queue.get_nowait()
            except queue.Empty: return out
            if msg.header.fields.get(fields.member) == 'NameOwnerChanged':
                self.owner = str(msg.body[2]) or None
                out.append(('owner', bool(msg.body[2])))
            elif msg.body:
                sender = msg.header.fields.get(fields.sender)
                if sender != self.owner and not asked:  # first signal, or a missed owner change
                    self.owner, asked = self.name_owner(), True
                if sender and sender == self.owner: out.append(('focus', plain(msg.body[0])))

    def close(self):
        try: self.router.close()
        except Exception: pass  # noqa: BLE001


class GnomeFocus:
    """A foreground.py source for GNOME on Wayland. It answers from the extension's last
    FocusChanged, so a read costs no D-Bus call; with no extension running it answers nothing
    (as before), and notices when one starts."""

    def __init__(self, connect=FocusLink, clock=time.monotonic):
        self.connect, self.clock = connect, clock
        self.link, self.retry_at = None, 0.0
        self.present, self.current = False, None
        self.lock = threading.Lock()

    def _drop(self):
        if self.link is not None: self.link.close()
        self.link, self.present, self.current = None, False, None
        self.retry_at = self.clock() + RETRY

    def update(self):
        """The focus the extension last gave ({} when no window is in front), or None without it."""
        with self.lock:
            try:
                if self.link is None:
                    if self.clock() < self.retry_at: return None
                    self.link, self.present = self.connect(), None
                for kind, value in self.link.events():
                    if kind == 'owner': self.present, self.current = value, None
                    else: self.present, self.current = True, value
                if self.present is None: self.present, self.current = self.link.has_owner(), None
                if self.present and self.current is None: self.current = self.link.get_focus()
            except BusError:
                if self.link is not None and self.present is not None:
                    # A failed call (the extension turning off, a slow moment): ask the bus again next time.
                    self.present, self.current = None, None
                    return None
                self._drop()
                return None
            return self.current if self.present else None

    def knows_windows(self):
        return self.update() is not None

    def foreground(self):
        focus = self.update()
        return key_of(focus) if focus else None

    def foreground_window(self):
        """(window number, app, title): the number is GNOME's own for the window, stable while it's open."""
        focus = self.update()
        app = key_of(focus) if focus else None
        if not app: return None, None, None
        try: window = int(focus.get('window') or 0) or None
        except (TypeError, ValueError): window = None
        if window is None:
            from .foreground import program_window
            window = program_window(app[0])
        return window, app, str(focus.get('title') or '')

    def running(self):
        # The extension names the window in front only: it is offered alone, as on KDE.
        front = self.foreground()
        return [front] if front else []

    def close(self):
        with self.lock:
            if self.link is not None: self.link.close(); self.link = None


# ---------------------------------------------------------------- installed or not

def shell_info(bus=None):
    """(GNOME Shell version, the extension's info from GNOME Shell) through org.gnome.Shell.Extensions:
    the version is None when GNOME Shell doesn't answer; the info is {} when it doesn't know the extension."""
    own = bus is None
    try: bus = bus or JeepneyBus(session_address() or '', CALL_TIMEOUT)
    except BusError: return None, {}
    try:
        try: version = str(bus.get('org.gnome.Shell', '/org/gnome/Shell', 'org.gnome.Shell.Extensions', 'ShellVersion'))
        except BusError: return None, {}
        try: info, = bus.call('org.gnome.Shell', '/org/gnome/Shell', 'org.gnome.Shell.Extensions', 'GetExtensionInfo', 's', (UUID,))
        except BusError: info = {}
        return version, plain(info)
    finally:
        if own: bus.close()


def user_dir(environ=None):
    environ = os.environ if environ is None else environ
    data = environ.get('XDG_DATA_HOME') or (str(Path(environ['HOME']) / '.local' / 'share') if environ.get('HOME') else None)
    return Path(data) / 'gnome-shell' / 'extensions' / UUID if data else None


def metadata_version(folder):
    try: value = json.loads((Path(folder) / 'metadata.json').read_text(encoding='utf-8')).get('version')
    except (OSError, ValueError, AttributeError, TypeError): return None
    return value if type(value) is int else None


def bundled_version():
    return metadata_version(SOURCES / '45' / UUID)


def installed_version(environ=None):
    folder = user_dir(environ)
    return metadata_version(folder) if folder else None


def variant_for(shell_version):
    """'45' (the GNOME 45+ module format) or '42' (42 to 44); None for GNOME older than 42."""
    try: major = int(str(shell_version).split('.')[0])
    except (TypeError, ValueError): return '45'  # unknown: today's GNOME
    return '45' if major >= 45 else '42' if major >= 42 else None


def status(focus=None, info=None, environ=None):
    """'active', 'needs-login' (installed after this login), 'off' (GNOME knows it, it isn't running)
    or 'missing'."""
    if focus is not None and focus.knows_windows(): return 'active'
    if info is None: _, info = shell_info()
    info = plain(info)
    if info:
        try: state = int(float(info.get('state') or 0))
        except (TypeError, ValueError): state = 0
        return 'active' if state == STATE_ACTIVE else 'off'
    return 'needs-login' if installed_version(environ) is not None else 'missing'


# ---------------------------------------------------------------- installing

def pack(variant, folder):
    """The bundled extension for GNOME `variant` as a zip in `folder`, as `gnome-extensions pack` makes it."""
    source = SOURCES / variant / UUID
    out = Path(folder) / f'{UUID}.shell-extension.zip'
    with zipfile.ZipFile(out, 'w', zipfile.ZIP_DEFLATED) as z:
        for name in ('metadata.json', 'extension.js'):
            info = zipfile.ZipInfo(name, date_time=(2026, 1, 1, 0, 0, 0))
            info.external_attr = 0o644 << 16
            z.writestr(info, (source / name).read_bytes())
    return out


def _run(command):
    return subprocess.run(command, capture_output=True, text=True, timeout=30)


def _install_zip(variant, commands, run):
    with tempfile.TemporaryDirectory(prefix='keybard-overlay-') as folder:
        zipped = str(pack(variant, folder))
        for command in commands(zipped):
            try: result = run(command)
            except (OSError, subprocess.SubprocessError) as e: return f'{" ".join(command[:2])} failed: {e}'
            if result.returncode != 0:
                said = ((result.stderr or '') + (result.stdout or '')).strip().splitlines()
                return f'{" ".join(command[:2])} failed' + (f': {said[-1][:200]}' if said else '')
    return None


def install(run=_run, which=shutil.which, info=shell_info, focus=None):
    """Turn on App Layers for GNOME: the bundled extension through `gnome-extensions install --force`
    and `gnome-extensions enable`, as the person (no root). Nothing else is run or changed.
    Returns (ok, one line for the person)."""
    if not which('gnome-extensions'): return False, 'gnome-extensions was not found; it comes with GNOME Shell.'
    if not _install_lock.acquire(blocking=False): return False, 'Already turning it on.'
    try: return _install(run, info, focus)
    finally: _install_lock.release()


_install_lock = threading.Lock()


def _install(run, info, focus):
    version, _ = info()
    variant = variant_for(version)
    if variant is None: return False, f'GNOME {version} is too old for App Layers; it needs GNOME 42 or later.'
    problem = _install_zip(variant, lambda z: (['gnome-extensions', 'install', '--force', z],
                                               ['gnome-extensions', 'enable', UUID]), run)
    if problem: return False, problem
    if focus is not None:
        for _ in range(10):  # an extension GNOME already loaded starts at once
            if focus.knows_windows(): return True, DONE_ACTIVE
            time.sleep(0.1)
    after = plain(info()[1])
    try: active = int(float(after.get('state') or 0)) == STATE_ACTIVE
    except (TypeError, ValueError): active = False
    return True, DONE_ACTIVE if active else DONE_LOGIN


def update_installed(run=_run, which=shutil.which, info=shell_info, environ=None):
    """At start: when the person's copy of the extension is older than the bundled one, install the
    bundled one over it (`gnome-extensions install --force` only; whether it is on stays as the
    person left it). GNOME runs the new copy from the next login. Returns a line for the log, or None."""
    if not is_gnome_wayland(environ) or not which('gnome-extensions'): return None
    have, bundled = installed_version(environ), bundled_version()
    if have is None or bundled is None or have >= bundled: return None
    version, _ = info()
    variant = variant_for(version)
    if variant is None: return None
    problem = _install_zip(variant, lambda z: (['gnome-extensions', 'install', '--force', z],), run)
    if problem: return f'could not update the GNOME extension: {problem}'
    return f'updated the GNOME extension from version {have} to {bundled}; GNOME starts it at the next login'
