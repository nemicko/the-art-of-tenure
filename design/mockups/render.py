# Renders the four mockup scenes in both views (isometric, flat 2D) to PNG. Run from the repository root:
#   uv run --with playwright python design/mockups/render.py . design/mockups
# Set CHROMIUM_PATH if Playwright should use an existing Chromium build.
import os, subprocess, sys, time, socket
from playwright.sync_api import sync_playwright
root, out = sys.argv[1], sys.argv[2]
s = socket.socket(); s.bind(('127.0.0.1', 0)); port = s.getsockname()[1]; s.close()
srv = subprocess.Popen([sys.executable, '-m', 'http.server', str(port), '--bind', '127.0.0.1', '-d', root], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
time.sleep(0.8)
try:
    with sync_playwright() as p:
        b = p.chromium.launch(**({"executable_path": os.environ["CHROMIUM_PATH"]} if os.environ.get("CHROMIUM_PATH") else {}), args=['--no-sandbox'])
        for scene, view in [(s, v) for v in ('iso', 'flat') for s in ('fight', 'tell', 'server', 'outcome')]:
            pg = b.new_page(viewport={'width': 1280, 'height': 840}, device_scale_factor=2)
            errs = []
            pg.on('console', lambda m: errs.append(m.text) if m.type == 'error' else None)
            pg.on('pageerror', lambda e: errs.append(str(e)))
            pg.goto(f'http://127.0.0.1:{port}/design/mockups/mockup.html?scene={scene}&view={view}')
            pg.wait_for_selector('body[data-ready="1"]', timeout=10000)
            pg.evaluate('document.fonts.ready'); pg.wait_for_timeout(300)
            pg.screenshot(path=f'{out}/{scene}{"" if view == "iso" else "-flat"}.png', full_page=True)
            print(scene, view, 'errors:', errs or 'none')
        b.close()
finally:
    srv.terminate()
