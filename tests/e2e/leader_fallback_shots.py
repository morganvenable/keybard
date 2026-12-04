"""
Screenshots of Leader's fallback on the simulated Svalboard (?fakeBoard=leader).

  python tests/e2e/leader_fallback_shots.py OUT_DIR [URL]

URL defaults to http://localhost:5391/keybard/ (a running dev server). Saves, for
light and dark and for the sidebar and the bottom bar:
  layout-set       Leader on the layout with comma as its fallback (shown inside)
  leaders-set      the Leaders panel: Leader, the timeout and the fallback
  edit-sequence    editing Leader 0 with the key picker
  edit-fallback    editing the fallback with the key picker, asking for a key
  edit-fallback-refused  the same after F5, with why it wasn't taken
  layout-unset     the layout after clearing the fallback (plain Leader)
  leaders-unset    the Leaders panel with no fallback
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


def back_to_leaders(page: Page):
    """Leave the binding editor with its back arrow, back to the Leaders panel."""
    page.locator("[data-binding-editor-back]").filter(visible=True).first.click()
    page.wait_for_timeout(500)


def run(browser, scheme: str, position: str):
    tag = f"{scheme}-{position}"
    context = browser.new_context(viewport={"width": 1600, "height": 1000}, device_scale_factor=2, color_scheme=scheme, reduced_motion="reduce")
    page = context.new_page()
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.goto(f"{URL}?fakeBoard=leader&theme={scheme}&panelPosition={position}")
    wait_connected(page)

    # Leader on the layout shows the fallback inside.
    lead_keys = page.locator('[data-lead-fallback="set"]')
    expect(lead_keys.first).to_be_visible(timeout=15000)
    shot(page, f"layout-set-{tag}")

    open_panel(page, "Leaders")
    setting = page.locator("[data-leader-fallback-setting]")
    expect(setting).to_be_visible(timeout=15000)
    expect(setting).to_contain_text("Fallback character")
    shot(page, f"leaders-set-{tag}")

    # Editing a sequence: the editor with the key picker.
    page.locator('[data-binding-row="0"] [data-keycap]').filter(visible=True).first.click()
    expect(page.get_by_text("Editing Leader 0").filter(visible=True).first).to_be_visible(timeout=8000)
    page.mouse.move(1590, 600)
    page.wait_for_timeout(600)
    shot(page, f"edit-sequence-{tag}")
    back_to_leaders(page)

    # The fallback slot: the editor with the picker, asking for a key.
    setting.locator("[data-keycap]").first.click()
    expect(page.get_by_text("Editing Leader Fallback").filter(visible=True).first).to_be_visible(timeout=8000)
    hint = page.locator("[data-leader-fallback-editor] [data-leader-fallback-hint]").filter(visible=True).first
    expect(hint).to_have_attribute("data-leader-fallback-hint", "waiting", timeout=5000)
    expect(hint).to_contain_text("Press a key")
    page.mouse.move(1590, 600)
    page.wait_for_timeout(400)
    shot(page, f"edit-fallback-{tag}")
    page.keyboard.press("F5")
    expect(hint).to_have_attribute("data-leader-fallback-hint", "refused", timeout=5000)
    expect(hint).to_contain_text("Pick a letter, number or symbol.")
    shot(page, f"edit-fallback-refused-{tag}")
    page.keyboard.press("Period")
    apply_all(page)
    expect(hint).to_have_attribute("data-leader-fallback-hint", "set", timeout=8000)
    page.wait_for_function("(() => { const l = window.keybardFakeBoard.device.state.leader; const o = 255 * 14; return (l[o + 10] | (l[o + 11] << 8)) === 0x37 && (l[o + 13] & 0x80) !== 0; })()", timeout=8000)
    back_to_leaders(page)

    # Clear the fallback: Leader is plain again, and the entry is off.
    setting = page.locator("[data-leader-fallback-setting]")
    setting.hover()
    setting.get_by_role("button").first.click()
    apply_all(page)
    page.wait_for_function("(() => { const l = window.keybardFakeBoard.device.state.leader; const o = 255 * 14; return (l[o + 13] & 0x80) === 0; })()", timeout=8000)
    expect(page.locator('[data-lead-fallback="set"]')).to_have_count(0, timeout=8000)
    page.mouse.move(1590, 600)
    page.wait_for_timeout(600)
    shot(page, f"leaders-unset-{tag}")
    shot(page, f"layout-unset-{tag}")

    # Typing into the panel's slot, with the setting's own prompt: Esc cancels, a comma sets it.
    setting.locator("[data-keycap]").first.click()
    hint = page.locator("[data-leader-fallback-hint]").filter(visible=True).first
    expect(hint).to_have_attribute("data-leader-fallback-hint", "waiting", timeout=5000)
    page.keyboard.press("Escape")
    page.wait_for_timeout(300)
    if page.locator("[data-binding-editor-back]").filter(visible=True).count():
        back_to_leaders(page)
    setting.locator("[data-keycap]").first.click()
    page.keyboard.press("Comma")
    apply_all(page)
    expect(page.locator('[data-lead-fallback="set"]').filter(visible=True).first).to_be_visible(timeout=8000)
    if page.locator("[data-binding-editor-back]").filter(visible=True).count():
        back_to_leaders(page)

    # Combos: Leader is refused as an input, with its reason, and taken as the output.
    open_panel(page, "Combos")
    page.get_by_text("Quick escape", exact=True).first.click()
    page.wait_for_timeout(600)
    slots = page.locator("[data-editor-slot]")
    expect(slots.first).to_be_visible(timeout=8000)
    slots.nth(2).locator("[data-keycap]").click()  # Key 3, empty
    open_panel(page, "Special Keys")
    page.get_by_label("Leader", exact=True).first.click()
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
