"""GNOME on Wayland: the front window from Keybard Overlay's GNOME extension (keybard_host/gnome.py)."""
import json
from pathlib import Path
import re
import tempfile
import threading
import unittest
from unittest import mock
from urllib.error import HTTPError
from urllib.request import Request, urlopen
import zipfile

from keybard_host import foreground, gnome
from keybard_host.atspi import BusError
from keybard_host.server import make_server
from keybard_host.state import HostState

GNOME_WAYLAND = dict(XDG_CURRENT_DESKTOP='ubuntu:GNOME', WAYLAND_DISPLAY='wayland-0', DISPLAY=':0')
EDITOR = {'wm_class': ('s', 'org.gnome.TextEditor'), 'app_id': ('s', 'org.gnome.TextEditor.desktop'),
          'app_name': ('s', 'Text Editor'), 'title': ('s', 'notes.txt'), 'pid': ('u', 41), 'window': ('t', 7)}
FIREFOX = {'wm_class': ('s', 'firefox'), 'app_id': ('s', 'firefox.desktop'), 'app_name': ('s', 'Firefox'),
           'title': ('s', 'Onshape - Mozilla Firefox'), 'pid': ('u', 52), 'window': ('t', 9)}


class FakeLink:
    """A session bus with or without the extension on it: get_focus answers while it is there,
    and signals wait in `pending` until the next events() call."""

    def __init__(self, focus=None, present=True):
        self.focus, self.present, self.pending = gnome.plain(focus or {}), present, []
        self.calls, self.closed, self.fail = 0, False, False

    def has_owner(self):
        if self.fail: raise BusError('gone')
        return self.present

    def get_focus(self):
        self.calls += 1
        if self.fail or not self.present: raise BusError('no such name')
        return self.focus

    def events(self):
        out, self.pending = self.pending, []
        return out

    def signal(self, focus):
        self.focus = gnome.plain(focus); self.pending.append(('focus', self.focus))

    def owner(self, present):
        self.present = present; self.pending.append(('owner', present))

    def close(self): self.closed = True


class Clock:
    def __init__(self): self.now = 100.0
    def __call__(self): return self.now


class ExtensionFilesTests(unittest.TestCase):
    def read(self, variant, name):
        return (gnome.SOURCES / variant / gnome.UUID / name).read_text(encoding='utf-8')

    def test_both_copies_share_one_focus_class(self):
        shared = re.compile(r'^// ---- shared with .*?\n(.*)^// ---- shared$', re.S | re.M)
        new, old = (shared.search(self.read(v, 'extension.js')).group(1) for v in ('45', '42'))
        self.assertEqual(new, old)
        self.assertIn("const NAME = 'com.svalboard.KeybardOverlay.Focus';", new)
        self.assertIn("const PATH = '/com/svalboard/KeybardOverlay/Focus';", new)
        self.assertIn('export default class', self.read('45', 'extension.js'))
        self.assertIn('function init()', self.read('42', 'extension.js'))
        self.assertNotIn('import ', self.read('42', 'extension.js'))

    def test_it_does_nothing_else(self):
        for variant in ('45', '42'):
            code = self.read(variant, 'extension.js')
            # No network, no files, no processes, no keyboard, no window contents.
            for word in ('Soup', 'GLib.spawn', 'Gio.File', 'Gio.Subprocess', 'Clutter', 'get_frame_rect',
                         'key-press', 'settings', 'St.'):
                self.assertNotIn(word, code, (variant, word))

    def test_metadata(self):
        versions = []
        for variant in ('45', '42'):
            meta = json.loads(self.read(variant, 'metadata.json'))
            self.assertEqual(meta['uuid'], gnome.UUID)
            self.assertEqual(meta['version'], gnome.bundled_version())
            self.assertIn('Privacy:', meta['description'])
            versions.append(set(meta['shell-version']))
        self.assertFalse(versions[0] & versions[1])
        self.assertIn('46', versions[0]); self.assertEqual(versions[1], {'42', '43', '44'})

    def test_pack_makes_an_installable_zip(self):
        with tempfile.TemporaryDirectory() as folder:
            for variant in ('45', '42'):
                path = gnome.pack(variant, folder)
                self.assertEqual(path.name, f'{gnome.UUID}.shell-extension.zip')
                with zipfile.ZipFile(path) as z:
                    self.assertEqual(sorted(z.namelist()), ['extension.js', 'metadata.json'])
                    self.assertEqual(z.read('extension.js').decode(), self.read(variant, 'extension.js'))


class KeyTests(unittest.TestCase):
    def test_the_key_is_the_wayland_app_id_as_on_other_linux_desktops(self):
        self.assertEqual(gnome.key_of(EDITOR), ('org.gnome.TextEditor', 'Text Editor'))
        # The same ID the board stores for a rule made on sway, Hyprland or X11.
        self.assertEqual(foreground.app_id(gnome.key_of(FIREFOX)[0]), foreground.app_id('firefox'))
        self.assertEqual(foreground.app_id(gnome.key_of(FIREFOX)[0]), foreground.app_id('Firefox'))

    def test_falls_back_to_the_desktop_id(self):
        self.assertEqual(gnome.key_of({'wm_class': ('s', ''), 'app_id': ('s', 'org.example.App.desktop')}),
                         ('org.example.App', 'org.example.App'))
        self.assertIsNone(gnome.key_of({'wm_class': ('s', ''), 'app_id': ('s', 'window:12')}))
        self.assertIsNone(gnome.key_of({}))
        self.assertIsNone(gnome.key_of(None))


class FocusTests(unittest.TestCase):
    def make(self, link):
        self.clock = Clock()
        return gnome.GnomeFocus(connect=lambda: link, clock=self.clock)

    def test_present(self):
        link = FakeLink(EDITOR)
        focus = self.make(link)
        self.assertTrue(focus.knows_windows())
        self.assertEqual(focus.foreground(), ('org.gnome.TextEditor', 'Text Editor'))
        self.assertEqual(focus.foreground_window(), (7, ('org.gnome.TextEditor', 'Text Editor'), 'notes.txt'))
        self.assertEqual(focus.running(), [('org.gnome.TextEditor', 'Text Editor')])
        # Later reads come from the last answer: no call per read.
        for _ in range(5): focus.foreground()
        self.assertEqual(link.calls, 1)

    def test_signals_drive_updates(self):
        link = FakeLink(EDITOR)
        focus = self.make(link)
        focus.foreground()
        link.signal(FIREFOX)
        self.assertEqual(focus.foreground_window(), (9, ('firefox', 'Firefox'), 'Onshape - Mozilla Firefox'))
        link.signal({**FIREFOX, 'title': ('s', 'Docs - Mozilla Firefox')})  # a tab change
        self.assertEqual(focus.foreground_window()[2], 'Docs - Mozilla Firefox')
        link.signal({})  # no window in front
        self.assertEqual(focus.foreground_window(), (None, None, None))
        self.assertTrue(focus.knows_windows())
        self.assertEqual(link.calls, 1)

    def test_absent_then_turned_on(self):
        link = FakeLink(EDITOR, present=False)
        focus = self.make(link)
        self.assertIsNone(focus.foreground())
        self.assertEqual(focus.foreground_window(), (None, None, None))
        self.assertEqual(focus.running(), [])
        self.assertFalse(focus.knows_windows())
        self.assertEqual(link.calls, 0)
        link.owner(True)
        self.assertEqual(focus.foreground(), ('org.gnome.TextEditor', 'Text Editor'))

    def test_disabled_while_running(self):
        link = FakeLink(EDITOR)
        focus = self.make(link)
        self.assertTrue(focus.knows_windows())
        link.owner(False)
        self.assertIsNone(focus.foreground())
        self.assertFalse(focus.knows_windows())

    def test_a_failed_call_asks_again_next_time(self):
        link = FakeLink(EDITOR)
        focus = self.make(link)
        focus.foreground()
        link.signal(FIREFOX); link.pending.clear()  # the signal lost; the next call fails once
        link.fail = True
        focus.present, focus.current = None, None
        self.assertIsNone(focus.foreground())
        self.assertTrue(link.closed)  # has_owner failed with no answer: the connection is dropped
        link.fail, link.closed = False, False
        self.assertIsNone(focus.foreground())  # waits before connecting again
        self.clock.now += gnome.RETRY
        self.assertEqual(focus.foreground(), ('firefox', 'Firefox'))

    def test_no_session_bus(self):
        tries = []
        def connect():
            tries.append(1); raise BusError('no session bus')
        clock = Clock()
        focus = gnome.GnomeFocus(connect=connect, clock=clock)
        self.assertIsNone(focus.foreground()); self.assertIsNone(focus.foreground())
        self.assertEqual(len(tries), 1)
        clock.now += gnome.RETRY
        focus.foreground()
        self.assertEqual(len(tries), 2)

    def test_a_window_without_a_number_stands_for_its_program(self):
        link = FakeLink({**EDITOR, 'window': ('t', 0)})
        window, app, _ = self.make(link).foreground_window()
        self.assertEqual(window, foreground.program_window('org.gnome.TextEditor'))


class SourceTests(unittest.TestCase):
    def test_gnome_on_wayland_uses_the_extension(self):
        has = lambda name: '/usr/bin/' + name
        self.assertIsInstance(foreground.linux_source(GNOME_WAYLAND, has), gnome.GnomeFocus)
        self.assertIsInstance(foreground.linux_source(dict(XDG_CURRENT_DESKTOP='GNOME', XDG_SESSION_TYPE='wayland'), has), gnome.GnomeFocus)
        # Not GNOME, or not Wayland: as before.
        self.assertIsInstance(foreground.linux_source(dict(XDG_CURRENT_DESKTOP='XFCE', WAYLAND_DISPLAY='w'), has), foreground._Nothing)
        self.assertFalse(gnome.is_gnome_wayland(dict(XDG_CURRENT_DESKTOP='GNOME', DISPLAY=':0')))
        self.assertFalse(gnome.is_gnome_wayland(dict(XDG_CURRENT_DESKTOP='GNOME-Flashback:GNOME', DISPLAY=':0')))
        self.assertTrue(gnome.is_gnome_wayland(dict(XDG_CURRENT_DESKTOP='ubuntu:GNOME', WAYLAND_DISPLAY='wayland-0')))

    def test_module_interface(self):
        focus = gnome.GnomeFocus(connect=lambda: FakeLink(FIREFOX), clock=Clock())
        self.assertEqual(foreground.foreground_app(focus), ('firefox', 'Firefox'))
        self.assertEqual(foreground.foreground_window(focus)[0], 9)
        self.assertTrue(foreground.knows_windows(focus))

    def test_website_rules_say_how_to_turn_it_on(self):
        foreground._sites = None
        absent = gnome.GnomeFocus(connect=lambda: FakeLink(present=False), clock=Clock())
        with mock.patch.object(gnome, 'shell_info', lambda: ('46.0', {})), mock.patch.object(gnome, 'installed_version', lambda environ=None: None):
            state, reason = foreground.linux_sites(absent, check=lambda knows: self.fail('no AT-SPI check'), clock=lambda: 1e9)
        self.assertEqual(state, 'off'); self.assertEqual(reason, gnome.LINES['missing'])
        self.assertIn('--install-gnome-extension', reason)
        foreground._sites = None
        present = gnome.GnomeFocus(connect=lambda: FakeLink(FIREFOX), clock=Clock())
        seen = []
        foreground.linux_sites(present, check=lambda knows: seen.append(knows) or ('ready', None), clock=lambda: 2e9)
        self.assertEqual(seen, [True])
        foreground._sites = None

    def test_apps_snapshot_says_whether_it_runs(self):
        focus = gnome.GnomeFocus(connect=lambda: FakeLink(FIREFOX), clock=Clock())
        out = foreground.apps_snapshot(focus, 'linux', sites=lambda src: ('ready', None))
        self.assertEqual(out['gnome'], 'active')
        self.assertEqual(out['foreground'], dict(key='firefox', name='Firefox'))
        absent = gnome.GnomeFocus(connect=lambda: FakeLink(present=False), clock=Clock())
        with mock.patch.object(gnome, 'shell_info', lambda: ('46.0', {})), mock.patch.object(gnome, 'installed_version', lambda environ=None: 1):
            self.assertEqual(foreground.apps_snapshot(absent, 'linux', sites=lambda src: ('off', 'x'))['gnome'], 'needs-login')
        # Other desktops say nothing about GNOME.
        self.assertNotIn('gnome', foreground.apps_snapshot(foreground._Nothing(), 'linux', sites=lambda src: ('off', 'x')))


class StatusTests(unittest.TestCase):
    def test_states(self):
        absent = gnome.GnomeFocus(connect=lambda: FakeLink(present=False), clock=Clock())
        present = gnome.GnomeFocus(connect=lambda: FakeLink(EDITOR), clock=Clock())
        with tempfile.TemporaryDirectory() as home:
            env = dict(XDG_DATA_HOME=home)
            self.assertEqual(gnome.status(present, {}, env), 'active')
            self.assertEqual(gnome.status(absent, {}, env), 'missing')
            folder = Path(home) / 'gnome-shell' / 'extensions' / gnome.UUID
            folder.mkdir(parents=True)
            (folder / 'metadata.json').write_text(json.dumps(dict(uuid=gnome.UUID, version=1)))
            self.assertEqual(gnome.installed_version(env), 1)
            self.assertEqual(gnome.status(absent, {}, env), 'needs-login')  # installed after this login
            self.assertEqual(gnome.status(absent, {'state': ('d', 2.0)}, env), 'off')  # disabled
            self.assertEqual(gnome.status(absent, {'state': ('d', 3.0)}, env), 'off')  # error
            self.assertEqual(gnome.status(absent, {'state': ('d', 1.0)}, env), 'active')

    def test_variant(self):
        self.assertEqual(gnome.variant_for('46.0'), '45')
        self.assertEqual(gnome.variant_for('45.beta'), '45')
        self.assertEqual(gnome.variant_for('44.3'), '42')
        self.assertEqual(gnome.variant_for('42.9'), '42')
        self.assertIsNone(gnome.variant_for('41.1'))
        self.assertEqual(gnome.variant_for(None), '45')


class Run:
    def __init__(self, codes=None):
        self.commands, self.codes, self.zips = [], list(codes or []), []

    def __call__(self, command):
        self.commands.append(command)
        if command[1] == 'install':
            with zipfile.ZipFile(command[-1]) as z: self.zips.append(json.loads(z.read('metadata.json')))
        code = self.codes.pop(0) if self.codes else 0
        return mock.Mock(returncode=code, stdout='', stderr='Extension "x" does not exist\n' if code else '')


class InstallTests(unittest.TestCase):
    has = staticmethod(lambda name: '/usr/bin/' + name)

    def test_only_install_and_enable(self):
        run = Run()
        ok, message = gnome.install(run, self.has, info=lambda: ('46.0', {}))
        self.assertTrue(ok); self.assertEqual(message, gnome.DONE_LOGIN)
        self.assertEqual([c[:3] for c in run.commands], [['gnome-extensions', 'install', '--force'], ['gnome-extensions', 'enable', gnome.UUID]])
        self.assertEqual(len(run.commands[0]), 4)
        self.assertEqual(run.zips[0]['shell-version'][0], '45')
        self.assertFalse(Path(run.commands[0][3]).exists())  # the zip was a temporary copy

    def test_the_older_format_for_gnome_42_to_44(self):
        run = Run()
        gnome.install(run, self.has, info=lambda: ('43.9', {}))
        self.assertEqual(run.zips[0]['shell-version'], ['42', '43', '44'])

    def test_active_at_once_when_gnome_had_it_loaded(self):
        ok, message = gnome.install(Run(), self.has, info=lambda: ('46.0', {'state': ('d', 1.0)}))
        self.assertEqual((ok, message), (True, gnome.DONE_ACTIVE))
        focus = gnome.GnomeFocus(connect=lambda: FakeLink(EDITOR), clock=Clock())
        self.assertEqual(gnome.install(Run(), self.has, info=lambda: ('46.0', {}), focus=focus), (True, gnome.DONE_ACTIVE))

    def test_failures(self):
        self.assertFalse(gnome.install(Run(), lambda name: None, info=lambda: ('46.0', {}))[0])
        ok, message = gnome.install(Run(), self.has, info=lambda: ('40.0', {}))
        self.assertFalse(ok); self.assertIn('GNOME 42', message)
        run = Run(codes=[0, 2])
        ok, message = gnome.install(run, self.has, info=lambda: ('46.0', {}))
        self.assertFalse(ok); self.assertEqual(message, 'gnome-extensions enable failed: Extension "x" does not exist')

    def test_update_an_older_copy_only(self):
        with tempfile.TemporaryDirectory() as home:
            env = dict(GNOME_WAYLAND, XDG_DATA_HOME=home)
            run = Run()
            self.assertIsNone(gnome.update_installed(run, self.has, lambda: ('46.0', {}), env))  # not installed: never unasked
            folder = Path(home) / 'gnome-shell' / 'extensions' / gnome.UUID
            folder.mkdir(parents=True)
            (folder / 'metadata.json').write_text(json.dumps(dict(uuid=gnome.UUID, version=gnome.bundled_version())))
            self.assertIsNone(gnome.update_installed(run, self.has, lambda: ('46.0', {}), env))  # up to date
            self.assertEqual(run.commands, [])
            (folder / 'metadata.json').write_text(json.dumps(dict(uuid=gnome.UUID, version=0)))
            line = gnome.update_installed(run, self.has, lambda: ('46.0', {}), env)
            self.assertIn('next login', line)
            self.assertEqual([c[:3] for c in run.commands], [['gnome-extensions', 'install', '--force']])
            # Not GNOME on Wayland: nothing.
            self.assertIsNone(gnome.update_installed(Run(), self.has, lambda: ('46.0', {}), dict(XDG_DATA_HOME=home)))


class EndpointTests(unittest.TestCase):
    PROD = 'https://keybard.svalboard.com'

    def start(self, gnome_install):
        self.temp = tempfile.TemporaryDirectory(); root = Path(self.temp.name)
        (root / 'index.html').write_text('<html lang="en"><body>Keybard</body></html>')
        self.state = HostState(root / 'prefs.json')
        self.server = make_server(self.state, root, lambda c: None, apps=lambda: dict(platform='linux', gnome='needs-login'),
                                  gnome_install=gnome_install)
        thread = threading.Thread(target=self.server.serve_forever); thread.start()
        self.addCleanup(lambda: (self.server.shutdown(), self.server.server_close(), thread.join(), self.temp.cleanup()))

    def post(self, headers):
        return urlopen(Request(f'http://127.0.0.1:{self.server.server_port}/api/host/gnome-extension', data=b'{}', method='POST',
                               headers={'Content-Type': 'application/json', **headers}))

    def test_turn_on_from_keybard(self):
        calls = []
        self.start(lambda: calls.append(1) or (True, gnome.DONE_LOGIN))
        with self.post({'X-Keybard-Token': self.state.token, 'Origin': self.PROD}) as r:
            self.assertEqual(json.load(r), dict(ok=True, message=gnome.DONE_LOGIN, gnome='needs-login'))
        for headers in ({}, {'X-Keybard-Token': self.state.token, 'Origin': 'https://evil.example'}):
            with self.assertRaises(HTTPError) as error: self.post(headers)
            self.assertEqual(error.exception.code, 403)
        self.assertEqual(calls, [1])

    def test_not_offered_elsewhere(self):
        self.start(None)
        with self.assertRaises(HTTPError) as error: self.post({'X-Keybard-Token': self.state.token})
        self.assertEqual(error.exception.code, 404)


if __name__ == '__main__':
    unittest.main()
