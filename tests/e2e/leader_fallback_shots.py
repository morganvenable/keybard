"""
Screenshots of Leader with fallback on the simulated Svalboard (?fakeBoard=leader).

  python tests/e2e/leader_fallback_shots.py OUT_DIR [URL]

URL defaults to http://localhost:5391/keybard/ (a running dev server). Saves, for
light and dark and for the sidebar and the bottom bar:
  layout-set       the layout with Leader with fallback on comma, comma set
  leaders-set      the Leaders panel: Leader, Leader with fallback, the timeout and the fallback
  layout-unset     the same after clearing the fallback (the key shows a dash)
  leaders-unset    the Leaders panel with no fallback
  leaders-waiting  the fallback slot selected, asking for a key
  leaders-refused  the same after F5, with why it wasn't taken
  picker           Special Keys > Other, Leader with fallback next to Leader
  combo-refused    a combo refusing Leader as an input, with its reason
  combo-output     the same combo taking Leader as its output
Exits 1 when a check fails.
"""
import os
import re
import sys

from playwright.sync_api import Page, expect, sync_playwright

OUT = sys.argv[1]
URL = sys.argv[2] if len(sys.argv) > 2 else "http://localhost:5391/keybard/"


def wait_connected(page: Page):
    page.wait_for_function("() => !!document.querySelector('[data-keycap]') && !!window.keybardFakeBoard", timeout=30000)
    page.wait_for_timeout(1500)


def shot(page: Page, name: str):
    path = os.path.join(OUT, f"{name}.png")
    page.screenshot(path=path)
    print("saved", path)


def open_panel(page: Page, name: str):
    page.get_by_role("button", name=name, exact=True).first.click()
    page.wait_for_timeout(500)


def apply_all(page: Page):
    button = page.get_by_role("button", name=re.compile(r"^Apply \d+ Changes?"))
    if button.count():
        button.first.click()
        page.wait_for_timeout(500)


def run(browser, scheme: str, position: str):
    tag = f"{scheme}-{position}"
    context = browser.new_context(viewport={"width": 1600, "height": 1000}, device_scale_factor=2, color_scheme=scheme, reduced_motion="reduce")
    page = context.new_page()
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.goto(f"{URL}?fakeBoard=leader&theme={scheme}&panelPosition={position}")
    wait_connected(page)

    lead_keys = page.locator('[data-lead-fallback="set"]')
    expect(lead_keys.first).to_be_visible(timeout=15000)
    shot(page, f"layout-set-{tag}")

    open_panel(page, "Leaders")
    setting = page.locator("[data-leader-fallback-setting]")
    expect(setting).to_be_visible(timeout=15000)
    expect(setting).to_contain_text("Fallback character")
    shot(page, f"leaders-set-{tag}")

    # Clear the fallback: the key's trash button in the setting.
    setting.hover()
    setting.get_by_role("button").first.click()
    apply_all(page)
    expect(page.locator('[data-lead-fallback="unset"]').first).to_be_visible(timeout=8000)
    page.wait_for_function("(() => { const l = window.keybardFakeBoard.device.state.leader; const o = 255 * 14; return (l[o + 13] & 0x80) === 0; })()", timeout=8000)
    page.mouse.move(1590, 600)
    page.wait_for_timeout(600)
    shot(page, f"leaders-unset-{tag}")
    shot(page, f"layout-unset-{tag}")

    # Select the slot: it asks for a key. A key that types no character is
    # refused with its reason, Esc cancels, and a typed comma sets it.
    hint = page.locator("[data-leader-fallback-hint]")
    slot = setting.locator('[data-keycap]').first
    slot.click()
    expect(hint).to_have_attribute("data-leader-fallback-hint", "waiting", timeout=5000)
    expect(hint).to_contain_text("Press a key")
    page.mouse.move(1590, 600)
    page.wait_for_timeout(300)
    shot(page, f"leaders-waiting-{tag}")
    page.keyboard.press("F5")
    expect(hint).to_have_attribute("data-leader-fallback-hint", "refused", timeout=5000)
    expect(hint).to_contain_text("Pick a letter, number or symbol.")
    shot(page, f"leaders-refused-{tag}")
    page.keyboard.press("Escape")
    expect(hint).to_have_attribute("data-leader-fallback-hint", "unset", timeout=5000)
    slot.click()
    page.keyboard.press("Comma")
    apply_all(page)
    expect(page.locator('[data-lead-fallback="set"]').first).to_be_visible(timeout=8000)
    expect(hint).to_have_attribute("data-leader-fallback-hint", "set", timeout=5000)

    open_panel(page, "Special Keys") if page.get_by_role("button", name="Special Keys", exact=True).count() else open_panel(page, "Special")
    tile = page.get_by_label("Leader with fallback").first
    expect(tile).to_be_visible(timeout=8000)
    tile.scroll_into_view_if_needed()
    page.mouse.move(1590, 600)
    page.wait_for_timeout(600)
    shot(page, f"picker-{tag}")

    # Combos: Leader is refused as an input, with its reason, and taken as the output.
    open_panel(page, "Combos")
    page.get_by_text("Quick escape", exact=True).first.click()
    page.wait_for_timeout(600)
    slots = page.locator("[data-editor-slot]")
    expect(slots.first).to_be_visible(timeout=8000)
    slots.nth(2).locator("[data-keycap]").click()  # Key 3, empty
    open_panel(page, "Special Keys")
    page.get_by_label("Leader with fallback").first.click()
    note = page.get_by_role("status").filter(has_text="Leader keys can't trigger combos.")
    expect(note).to_be_visible(timeout=5000)
    combo3 = page.evaluate("(() => { const c = window.keybardFakeBoard.device.state.combo; return c[4] | (c[5] << 8); })()")
    assert combo3 == 0, f"combo 0 key 3 was written: {combo3:#x}"
    page.mouse.move(1590, 600)
    page.wait_for_timeout(600)
    shot(page, f"combo-refused-{tag}")
    slots.nth(4).locator("[data-keycap]").click()  # Output
    page.get_by_label("Leader", exact=True).first.click()
    apply_all(page)
    page.wait_for_timeout(800)
    page.mouse.move(1590, 600)
    page.wait_for_timeout(600)
    shot(page, f"combo-output-{tag}")

    assert not errors, errors
    context.close()


def main():
    os.makedirs(OUT, exist_ok=True)
    with sync_playwright() as p:
        browser = p.chromium.launch()
        for scheme in ("light", "dark"):
            for position in ("sidebar", "bottombar"):
                run(browser, scheme, position)
        browser.close()


if __name__ == "__main__":
    main()
