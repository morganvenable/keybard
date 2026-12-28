"""Control a running Keybard Overlay from a desktop shortcut."""
import argparse
import sys

from keybard_host.control_socket import send_new_window, send_toggle


def main(argv=None):
    parser = argparse.ArgumentParser(description='Control a running Keybard Overlay from a desktop shortcut.')
    parser.add_argument('--toggle', action='store_true', help='show or hide the overlay (the default)')
    parser.add_argument('--new-window', action='store_true',
                        help='open one more overlay window as a normal window; repeat for more')
    args = parser.parse_args(argv)
    try:
        if args.new_window:
            send_new_window()
        else:
            send_toggle()
    except (OSError, RuntimeError) as error:
        action = 'open a Keybard Overlay window' if args.new_window else 'toggle Keybard Overlay'
        print(f'Could not {action}: {error}', file=sys.stderr)
        raise SystemExit(1)


if __name__ == '__main__':
    main()
