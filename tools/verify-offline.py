import argparse
from pathlib import Path
import re

from playwright.sync_api import expect, sync_playwright

parser = argparse.ArgumentParser(description="Check both standalone TALOS exports in Chrome.", allow_abbrev=False)
parser.add_argument("output", type=Path, help="Screenshot directory whose parent contains the HTML exports")
parser.add_argument("--smoke", choices=("dashboard", "review"),
                    help="Check only the selected export's initial desktop view, without screenshots")
args = parser.parse_args()
out = args.output.resolve()
if not args.smoke:
    out.mkdir(parents=True, exist_ok=True)
errors = []
network = []

with sync_playwright() as harness:
    browser = harness.chromium.launch(channel="chrome", headless=True, args=[
        "--enable-unsafe-swiftshader", "--use-angle=swiftshader", "--disable-background-networking"
    ])
    page = browser.new_page(viewport={"width": 1440, "height": 950}, reduced_motion="no-preference")
    page.set_default_timeout(9500)
    page.route("**/*", lambda route: route.continue_()
               if route.request.url.startswith(("file:", "data:", "blob:")) else route.abort())
    page.on("pageerror", lambda error: errors.append(str(error)[:220]))
    page.on("request", lambda request: network.append(request.url[:90])
            if request.url.startswith(("http:", "https:")) else None)
    page.on("websocket", lambda socket: network.append(socket.url[:90]))
    page.on("console", lambda event: errors.append(event.text[:200]) if event.type == "error" else None)
    page.add_init_script("document.addEventListener('securitypolicyviolation',event=>console.error('CSP: '+event.violatedDirective))")

    def button(name):
        return page.get_by_role("button", name=name, exact=True)

    def show(name, full=True):
        page.screenshot(path=str(out / (name + ".png")), full_page=full, animations="disabled")

    def tab(name):
        selector = page.locator("#tab-" + name)
        selector.click()
        expect(selector).to_have_attribute("aria-selected", "true")
        expect(page.locator("#view-" + name)).to_be_visible()
        check_upright()

    def model():
        canvas = page.locator(".pose-model[data-render-state=ready] .pose-model__canvas:visible")
        expect(canvas).to_have_attribute("data-cad-parts", "13")
        expect(canvas).to_have_attribute("data-camera-view", re.compile("iso|front|side"))
        return canvas

    def check_upright():
        slanted = page.evaluate("""()=> Array.from(document.querySelectorAll('#root *'))
          .filter(element => element.getClientRects().length && getComputedStyle(element).fontStyle !== 'normal')
          .map(element => element.nodeName + ' ' + element.textContent.slice(0, 60))""")
        assert not slanted, slanted[:5]

    def open_file(name):
        page.goto((out.parent / name).as_uri())
        model()
        page.evaluate("document.fonts.ready")
        assert page.evaluate("document.fonts.size === 1 && [...document.fonts].every(font=>font.family.includes('DM Sans') && font.status==='loaded')")
        assert page.evaluate("[...document.fonts].every(font=>font.style==='normal')")
        check_upright()
        assert page.locator("script[src],link[rel=stylesheet]").count() == 0
        assert page.evaluate("typeof window.__WEBMCP__") == "undefined"
        assert "connect-src data: blob:" in page.locator("meta[http-equiv=Content-Security-Policy]").get_attribute("content")
        assert not errors and not network, (errors, network)

    def layout_check():
        check_upright()
        assert page.evaluate("document.documentElement.scrollWidth<=innerWidth+1")
        assert not re.search(r"\b(?:undefined|NaN|Infinity)\b", page.locator("body").inner_text())

    def press_surface(reduced):
        target = button("Hold current")
        box = target.bounding_box()
        controls = page.locator(".motion-actions button, .drive-pad button, .drive-config, .cutoff button")
        assert controls.count() == 10
        assert controls.evaluate_all("""nodes => nodes.every(node => {
            const surface = getComputedStyle(node, '::before');
            const label = getComputedStyle(node);
            return parseFloat(surface.borderRadius) >= 14 && surface.pointerEvents === 'none' &&
                surface.backdropFilter.includes('blur(24px)') && surface.boxShadow === 'none' &&
                surface.backgroundImage === 'none' && label.filter === 'none' && label.boxShadow === 'none';
        })""")
        page.mouse.move(box["x"] + box["width"] / 2, box["y"] + box["height"] / 2)
        page.mouse.down()
        try:
            if reduced:
                assert target.evaluate("node => getComputedStyle(node, '::before').transform === 'none'")
            else:
                page.wait_for_function("""node => new DOMMatrixReadOnly(
                    getComputedStyle(node, '::before').transform).a < .99""", arg=target.element_handle())
            assert target.bounding_box() == box
        finally:
            page.mouse.move(1, 1)
            page.mouse.up()
        page.wait_for_function("node => getComputedStyle(node, '::before').transform === 'none'", arg=target.element_handle())
        expect(target).to_be_enabled()

    def angles(left, right):
        model()
        page.wait_for_function("""([left,right])=>{
            const data=document.querySelector('.pose-model[data-render-state=ready] .pose-model__canvas').dataset;
            return Math.abs(Number(data.leftBend)-left)<.1 && Math.abs(Number(data.rightBend)-right)<.1;
        }""", arg=[left, right])

    def open_dashboard():
        open_file("TALOS-Dashboard.html")
        expect(page.locator(".pose-model")).to_have_attribute("data-pose-source", "demo")
        angles(32, 30)
        expect(button("Hold current")).to_be_disabled()
        expect(button("Balance on")).to_be_disabled()

    def open_review():
        open_file("TALOS-Review.html")
        expect(page.locator(".pose-model")).to_have_attribute("data-pose-source", "simulation")
        expect(page.locator(".trial-picker option")).to_have_count(5)
        expect(button("Play trial")).to_be_enabled()

    if args.smoke:
        if args.smoke == "dashboard":
            open_dashboard()
        else:
            open_review()
        layout_check()
        assert not errors and not network, (errors, network)
        browser.close()
        print(f"PASS {args.smoke} smoke only (initial desktop view, no interaction tests or screenshots)")
        raise SystemExit(0)

    open_dashboard()
    support = page.locator(".op-check input:visible")
    cutoff = page.locator(".demo-bar button")
    choose = page.get_by_label("Demo scenario")
    show("Dashboard-demo")
    for label, view in [("Side", "side"), ("Front", "front"), ("3D", "iso")]:
        button(label).click()
        expect(model()).to_have_attribute("data-camera-view", view)
    tabs = page.locator(".workspace-tabs")
    assert tabs.evaluate("node=>getComputedStyle(node,'::before').height") == "2px"
    page.locator("#tab-control").press("ArrowRight")
    expect(page.locator("#tab-posture")).to_be_focused()
    assert tabs.evaluate("node=>node.style.getPropertyValue('--active-tab')") == "1"
    expect(page.locator(".joint-field small")).to_have_text(["Measured 32.0°", "Measured 30.0°"])
    page.locator("#tab-posture").press("Home")
    expect(page.locator("#tab-control")).to_be_focused()
    expect(page.locator(".command-notice")).to_have_count(0)
    expect(page.locator(".op-metrics")).not_to_be_visible()
    expect(page.locator("#wheel-speed")).not_to_be_visible()
    page.locator(".sensor-details summary").click()
    expect(page.locator(".op-metrics:visible")).to_contain_text("500 Hz")
    page.locator(".sensor-details summary").click()
    expect(button("Balance on")).to_be_disabled()
    expect(button("Hold current")).to_be_disabled()
    support.check()
    expect(button("Hold current")).to_be_enabled()
    expect(button("Stand · 90%")).to_be_enabled()
    expect(button("Balance on")).to_be_disabled()
    press_surface(False)
    show("Dashboard-ready", False)
    button("Stand · 90%").click()
    expect(button("Balance on")).to_be_disabled()
    expect(page.get_by_role("progressbar")).to_be_visible()
    expect(page.locator(".command-notice")).to_have_count(0)
    angles(5, 5)
    expect(button("Balance on")).to_be_enabled()
    expect(page.get_by_role("progressbar")).not_to_be_visible()
    show("Demo-ready-to-balance", False)
    button("Balance on").click()
    expect(button("Balancing")).to_be_disabled()
    expect(button("Forward")).to_be_enabled()
    button("Forward").click()
    drive = page.locator(".drive-card .op-pill")
    expect(drive).to_have_text("forward")
    expect(drive).to_have_text("stop")
    button("Left").click()
    button("Stop drive").click()
    expect(drive).to_have_text("stop")
    expect(button("Balancing")).to_be_visible()
    expect(button("Stand · 90%")).to_be_disabled()
    cutoff.click()
    expect(support).not_to_be_checked()
    expect(button("Balance on")).to_be_disabled()
    print("PASS demo path: 13 CAD parts, 3 cameras, keyboard navigation, settle gate, balance, drive timeout and All off")

    page.emulate_media(reduced_motion="reduce")
    support.check()
    press_surface(True)
    support.uncheck()
    print("PASS ten frosted controls: clear labels, no bevel, animated press, stable tap area, drag-out cancellation and reduced motion")
    button("Drive settings").click()
    assert page.locator("#wheel-speed").bounding_box()["y"] < button("Forward").bounding_box()["y"]
    button("Balance only").click()
    support.check()
    button("Hold current").click()
    expect(button("Balance on")).to_be_enabled()
    button("Balance on").click()
    expect(button("Manual drive")).to_be_disabled()
    expect(button("Forward")).to_be_disabled()
    expect(button("Stop drive")).to_be_enabled()
    expect(page.locator("#drive-help")).to_contain_text("Manual drive is off")
    cutoff.click()
    button("Manual drive").click()
    page.locator("#wheel-speed").press("Home")
    button("Apply drive limit").click()
    expect(page.locator("#drive-help")).to_contain_text("0%")
    support.check()
    button("Hold current").click()
    expect(button("Balance on")).to_be_enabled()
    button("Balance on").click()
    expect(button("Forward")).to_be_disabled()
    expect(button("Stop drive")).to_be_enabled()
    cutoff.click()
    page.locator("#wheel-speed").press("ArrowRight")
    button("Apply drive limit").click()
    button("Drive settings").click()
    expect(page.locator("#wheel-speed")).not_to_be_visible()
    print("PASS compact controls: hidden readings and settings, balance-only mode and zero drive limit")
    support.check()
    button("Hold current").click()
    tab("posture")
    expect(page.locator("#leg-position")).to_have_value("90")
    expect(button("Apply coordinated height")).to_be_disabled()
    page.locator("#leg-position").press("Home")
    expect(button("Apply coordinated height")).to_be_enabled()
    angles(5, 5)
    support.uncheck()
    expect(page.locator("#leg-position")).to_have_value("90")
    expect(button("Apply coordinated height")).to_be_disabled()
    support.check()
    page.locator("#leg-speed").press("Home")
    page.locator("#leg-position").press("Home")
    button("Apply coordinated height").click()
    angles(5, 5)
    page.locator("#leg-speed").press("ArrowRight")
    page.locator("#leg-position").press("Home")
    extension = float(page.locator("#leg-position").input_value())
    button("Apply coordinated height").click()
    angles((100 - extension) / 2, (100 - extension) / 2)
    cutoff.click()
    expect(page.locator("#leg-position")).to_be_disabled()
    expect(button("Apply coordinated height")).to_be_disabled()
    support.check()
    page.locator(".joint-disclosure summary").click()
    page.once("dialog", lambda dialog: dialog.accept())
    button("Enable leg-only hold").click()
    expect(button("Apply coordinated height")).to_be_disabled()
    expect(button("Apply leg angles")).to_be_disabled()
    expect(page.locator("#left-bend")).to_have_value("50")
    expect(page.locator("#right-bend")).to_have_value("50")
    page.locator("#left-bend").fill("")
    expect(button("Apply leg angles")).to_be_disabled()
    page.locator("#left-bend").fill("65")
    expect(button("Apply leg angles")).to_be_disabled()
    page.locator("#left-bend").fill("21")
    expect(page.locator("#right-bend")).to_have_value("21")
    page.locator(".joint-link input").uncheck()
    page.locator("#left-bend").fill("12")
    page.locator("#right-bend").fill("40")
    button("Apply leg angles").click()
    angles(12, 40)
    expect(page.locator(".joint-field small")).to_have_text(["Measured 12.0°", "Measured 40.0°"])
    expect(button("Apply leg angles")).to_be_disabled()
    page.evaluate("window.scrollTo({top:0,behavior:'instant'})")
    show("Demo-independent-hips")
    tab("control")
    expect(button("Balance on")).to_be_disabled()
    cutoff.click()
    tab("telemetry")
    expect(page.locator(".trace-caption")).to_contain_text("DEMO")
    expect(page.locator(".trace-caption")).to_contain_text("Collecting")
    with page.expect_download() as download:
        button("CSV").click()
    assert download.value.suggested_filename.startswith("talos-demo-")
    entries = download.value.path().read_text().splitlines()[1:]
    assert entries and all(row.split(",")[1] == "demo" for row in entries)
    tab("connections")
    expect(button("Open viewer")).to_be_disabled()
    assert not page.locator(".saved-network__actions button:enabled").count()
    tab("tuning")
    layout_check()
    print("PASS demo posture: linked height, independent angles, bench isolation, measured readouts, demo-only CSV")

    page.locator("button.theme-toggle").click()
    for scenario in ["weak", "imu", "legacy", "offline", "ready"]:
        choose.select_option(scenario)
        model()
        layout_check()
        expect(button("Balance on")).to_be_disabled()
        expect(button("Stand · 90%")).to_be_disabled()
        if scenario == "weak":
            expect(page.locator("#command-guide")).to_contain_text("Left hip: weak field")
            expect(page.locator(".pose-model__badge")).to_contain_text("one hip held")
            expect(model()).to_have_attribute("data-left-bend", "reference")
            tab("posture")
            page.locator(".joint-disclosure summary").click()
            expect(page.locator(".joint-field small")).to_have_text(["Measured —", "Measured 30.0°"])
            expect(button("Apply leg angles")).to_be_disabled()
            tab("control")
        if scenario == "imu":
            expect(page.locator(".monitor .op-pill").first).to_have_text("Sensor fault")
        if scenario == "legacy":
            expect(page.locator(".motion-card")).to_contain_text("monitoring and All off only")
        if scenario == "offline":
            expect(page.locator("#command-guide")).to_contain_text("Unknown motor state")
        if scenario != "ready":
            expect(support).to_be_disabled()
        else:
            expect(support).to_be_enabled()
    for width, height in [(1366, 768), (820, 940), (390, 844), (320, 720)]:
        page.set_viewport_size({"width": width, "height": height})
        page.evaluate("scrollTo(0,0)")
        model()
        picker = page.locator(".monitor .view-picker").bounding_box()
        assert picker["y"] + picker["height"] <= model().bounding_box()["y"] + 1, (width, picker)
        assert page.locator(".drive-pad button").evaluate_all("""nodes => nodes.every(node => {
            const box = node.getBoundingClientRect();
            return box.width >= 44 && box.height >= 44 && node.scrollWidth <= node.clientWidth + 1;
        })""")
        layout_check()
        if width in [1366, 390]:
            show("Demo-night-" + str(width), False)
        if width <= 390:
            if width == 390:
                page.locator("button.theme-toggle").click()
                show("Dashboard-phone", False)
                support.check()
                button("Stand · 90%").click()
                expect(button("Balance on")).to_be_enabled()
                button("Balance on").click()
                expect(button("Forward")).to_be_in_viewport()
                expect(button("Stop drive")).to_be_in_viewport()
                show("Dashboard-phone-active", False)
                cutoff.click()
                page.locator("button.theme-toggle").click()
            expect(support).to_be_in_viewport()
            expect(button("Hold current")).to_be_in_viewport()
            expect(button("Balance on")).to_be_in_viewport()
            page.locator(".monitor-jump").click()
            expect(page.locator("#robot-monitor")).to_be_focused()
            expect(page.locator(".monitor .pose-stage")).to_be_in_viewport()
            expect(cutoff).to_be_in_viewport()
            page.locator(".motion-jump").click()
            expect(page.locator("#motion-control")).to_be_focused()
            expect(cutoff).to_be_in_viewport()
            expect(support).to_be_in_viewport()
            assert cutoff.bounding_box()["y"] < page.locator("#motion-control").bounding_box()["y"]
    print("PASS demo restrictions: weak magnet, IMU fault, V17, disconnected, mobile navigation and persistent cutoff")

    page.set_viewport_size({"width": 1440, "height": 950})
    open_review()
    show("Offline-review")
    button("Play trial").click()
    expect(page.get_by_label("Simulation time", exact=True)).to_have_value(re.compile("^(?:[5-9]|[1-9][0-9]+)$"))
    button("Pause trial").click()
    assert int(page.get_by_label("Simulation time", exact=True).input_value()) >= 5
    page.locator(".trial-picker").select_option(index=4)
    button("Play trial").click()
    expect(button("Next frame")).to_be_disabled()
    expect(model()).to_have_attribute("data-pitch", "38.66")
    page.locator(".lab-details summary").click()
    expect(page.locator(".lab-details tbody tr")).to_have_count(8)
    button("CAD explorer").click()
    button("Side").click()
    for label in ["Left hip", "Right hip"]:
        page.get_by_role("slider", name=label, exact=True).press("Home")
    angles(0, 0)
    expect(page.locator(".replay-hips b")).to_have_text(["235.7 mm", "235.0 mm"])
    for label, key in [("Right hip", "End"), ("Pitch", "End"), ("Roll", "Home")]:
        page.get_by_role("slider", name=label, exact=True).press(key)
    angles(0, 50)
    expect(model()).to_have_attribute("data-cad-pitch", "-25.00")
    expect(model()).to_have_attribute("data-roll", "-20.00")
    button("Reset").click()
    button("Front").click()
    button("Switch to dark mode").click()
    button("Leg test").click()
    button("Next sample").click()
    expect(page.locator(".play-caption b")).to_have_text("Left bent")
    page.wait_for_function("() => Number(document.querySelector('.pose-model__canvas').dataset.leftBend) > 4")
    show("Recorded-hips")
    for width in [820, 390, 320]:
        page.set_viewport_size({"width": width, "height": 820})
        for mode in ["MuJoCo", "CAD explorer", "Leg test"]:
            button(mode).click()
            model()
            layout_check()
    assert not errors and not network, (errors, network)
    print("PASS offline lab: 8 batches, trial playback, CAD heights, pitch and roll, encoder replay, mobile layouts")
    print("PASS upright typography on all offline screens")
    print("PASS both standalone HTML files: local fonts + CAD, zero HTTP(S) requests, zero WebSockets, zero JS/CSP errors")
    browser.close()
