"""The watchdog that writes every thread's stack to the log when the Qt thread stops answering."""
import tempfile
import threading
import unittest
from pathlib import Path

from keybard_host import log as log_module
from keybard_host import watchdog
from keybard_host.watchdog import Watchdog


def run(dog, start, end, beat_until=None, step=1.0):
    """Check once a second from start to end; the watched thread beats until beat_until."""
    reports, t = [], start
    while t <= end:
        if beat_until is None or t <= beat_until: dog.beat(t)
        report = dog.check(t)
        if report: reports.append((t, report[0], round(report[1])))
        t += step
    return reports


class WatchdogTests(unittest.TestCase):
    def test_a_thread_that_beats_is_never_reported(self):
        self.assertEqual(run(Watchdog(0.0), 1, 600), [])

    def test_a_blocked_thread_is_reported_then_now_and_then_and_its_recovery_once(self):
        dog = Watchdog(0.0, stall=5, repeat=60, max_dumps=3)
        reports = run(dog, 1, 300, beat_until=10)
        self.assertEqual(reports[0], (16, 'blocked', 6))        # more than 5 s without a beat
        self.assertEqual([r[0] for r in reports], [16, 76, 136])   # again each minute, three at most
        for t in range(301, 304): dog.beat(t)
        self.assertEqual(dog.check(303), ('answered', 293))
        self.assertIsNone(dog.check(304))

    def test_a_short_hold_up_is_not_a_hang(self):
        dog = Watchdog(0.0, stall=5)
        self.assertEqual(run(dog, 1, 4, beat_until=0), [])
        dog.beat(4.5)
        self.assertEqual(run(dog, 5, 30), [])

    def test_a_computer_asleep_is_not_a_hang(self):
        dog = Watchdog(0.0, stall=5)
        run(dog, 1, 10)
        # Both threads stopped for an hour: the first check after waking comes an hour late.
        self.assertIsNone(dog.check(3610))
        self.assertEqual(run(dog, 3611, 3700), [])

    def test_the_log_gets_every_thread_by_name_with_the_call_that_blocks(self):
        started, release = threading.Event(), threading.Event()

        def blocked_in_a_device_call():
            started.set(); release.wait(5)
        thread = threading.Thread(target=blocked_in_a_device_call, name='MainThread-stand-in', daemon=True)
        thread.start(); started.wait(5)
        with tempfile.TemporaryDirectory() as folder:
            path = Path(folder) / 'overlay.log'
            log_module.set_file(path)
            try:
                log_module.log(watchdog.report_line('blocked', 7.2))
                log_module.log(watchdog.report_line('answered', 9))
            finally:
                log_module.set_file(None)
                release.set(); thread.join(5)
            text = path.read_text(encoding='utf-8')
        self.assertIn('has been blocked for 7 s', text)
        self.assertIn('Thread "MainThread-stand-in":', text)
        self.assertIn('blocked_in_a_device_call', text)
        self.assertIn('responds again, after 9 s blocked', text)


if __name__ == '__main__':
    unittest.main()
