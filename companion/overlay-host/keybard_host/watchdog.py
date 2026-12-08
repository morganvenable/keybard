"""Explain a hang: when the Qt thread stops answering, write every thread's stack to the log.

The Qt thread runs the overlay window, the tray and every timer. If something there blocks
(a device or system call that never returns), the window stops responding while the web
server, on its own thread, still answers, and nothing says why. A timer on the Qt thread
beats every BEAT_MS; a thread of its own checks the beat. When the beat is more than STALL
seconds old, the stack of every Python thread, by name, goes to overlay.log, again every
REPEAT seconds while it stays blocked (at most MAX_DUMPS times), and one line when it answers
again. The Qt thread's (MainThread's) stack ends at the call that blocks.

This needs the Qt thread to have let go of Python's lock (the GIL) while it waits, as device,
system and Qt calls do. A hang that kept the GIL would stop the web server too.

A computer asleep stops both threads: a check that comes far later than it should is a
sleep, not a hang, and is never reported as one.
"""
import sys
import threading
import time
import traceback

from . import log as log_module

BEAT_MS = 500
STALL = 5.0
REPEAT = 60.0
MAX_DUMPS = 3
CHECK = 1.0
# A check this much later than CHECK means the whole process was stopped: the computer slept.
ASLEEP = 3.0


class Watchdog:
    """Pure timing: beat() from the watched thread, check() from the watching one. Returns what to
    report so the caller can write it; the clock is passed in (tests drive it)."""

    def __init__(self, now, stall=STALL, repeat=REPEAT, max_dumps=MAX_DUMPS, asleep=ASLEEP):
        self.stall, self.repeat, self.max_dumps, self.asleep = stall, repeat, max_dumps, asleep
        self.beat_at = now
        self.checked_at = now
        self.blocked_since = None
        self.dumps = 0
        self.dumped_at = None
        self.lock = threading.Lock()

    def beat(self, now):
        with self.lock:
            self.beat_at = now

    def check(self, now):
        """None, ('blocked', seconds) to write the stacks, or ('answered', seconds) once a
        blocked thread whose stacks were written answers again."""
        with self.lock:
            slept = now - self.checked_at > self.asleep
            self.checked_at = now
            if slept:
                # Asleep: neither thread ran. Count again from now.
                self.beat_at = now
                return self._recovered(now)
            late = now - self.beat_at
            if late <= self.stall:
                return self._recovered(now)
            if self.blocked_since is None: self.blocked_since = self.beat_at
            if self.dumps >= self.max_dumps: return None
            if self.dumped_at is not None and now - self.dumped_at < self.repeat: return None
            self.dumps += 1
            self.dumped_at = now
            return ('blocked', late)

    def _recovered(self, now):
        if self.blocked_since is None: return None
        seconds = now - self.blocked_since
        dumped = self.dumps
        self.blocked_since, self.dumps, self.dumped_at = None, 0, None
        return ('answered', seconds) if dumped else None


def stacks(skip=None, only=None):
    """Every Python thread's stack (or only the one of that name), most recent call last, under its name."""
    names = {t.ident: t.name for t in threading.enumerate()}
    out = []
    for ident, frame in sys._current_frames().items():
        if ident == skip or (only is not None and names.get(ident) != only): continue
        out.append(f'Thread "{names.get(ident, ident)}":')
        for entry in traceback.format_stack(frame):
            out.extend('  ' + line for line in entry.rstrip().splitlines())
    return '\n'.join(out)


def report_line(kind, seconds):
    if kind == 'blocked':
        return (f'Keybard Overlay is not responding: its window thread (MainThread) has been blocked for '
                f'{seconds:.0f} s. Every thread\'s stack:\n{stacks(skip=threading.get_ident())}')
    return f'Keybard Overlay responds again, after {seconds:.0f} s blocked'


def start(timer_parent):
    """Watch the Qt thread from now on: a QTimer on it beats, a daemon thread checks."""
    from PySide6.QtCore import QTimer
    dog = Watchdog(time.monotonic())
    timer = QTimer(timer_parent)
    timer.timeout.connect(lambda: dog.beat(time.monotonic()))
    timer.start(BEAT_MS)

    def watch():
        while True:
            time.sleep(CHECK)
            report = dog.check(time.monotonic())
            if report is not None: log_module.log(report_line(*report))
    threading.Thread(target=watch, name='watchdog', daemon=True).start()
    return dog, timer
