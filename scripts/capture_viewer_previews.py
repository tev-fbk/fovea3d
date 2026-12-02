"""Capture the default saved result from the actual viewer, with Playwright.

Serve this repository first, then pass the local URL. Preview images are
rendered from the same point cloud, mask, camera and colours as the live view.
"""
import argparse
from pathlib import Path

from playwright.sync_api import sync_playwright


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--url", default="http://localhost:8000/")
    parser.add_argument("--browser", help="Optional Chromium executable path")
    args = parser.parse_args()
    out = Path(__file__).resolve().parents[1] / "static/img/viewer"
    out.mkdir(parents=True, exist_ok=True)
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(executable_path=args.browser,
            args=["--use-angle=swiftshader", "--enable-unsafe-swiftshader"])
        for width, name in [(1400, "office-chairs.jpg"), (390, "office-chairs-mobile.jpg")]:
            page = browser.new_page(viewport={"width": width, "height": 1000},
                                    device_scale_factor=2, color_scheme="light")
            page.goto(args.url, wait_until="domcontentloaded")
            page.locator("#viewer-stage").scroll_into_view_if_needed()
            page.wait_for_selector("#viewer-stage.is-ready")
            page.locator("#viewer-stage").screenshot(path=str(out / name), type="jpeg", quality=90)
            page.close()
            print(f"Rendered {name}")
        browser.close()


if __name__ == "__main__":
    main()
