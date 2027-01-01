"""Run python3 tests/composer_escape.py with Playwright and Chromium installed.

Serve web/ on localhost:8765 or set BOARD_ORIGIN to the deployed site.
All posts stay in a new, disposable ?demo browser context.
"""
import os
import re
from base64 import b64decode
from shutil import which

from playwright.sync_api import expect, sync_playwright


ORIGIN = os.environ.get("BOARD_ORIGIN", "http://localhost:8765").rstrip("/")
if ORIGIN != "https://class-board-fawn.vercel.app" and not re.fullmatch(
    r"http://(?:localhost|127\.0\.0\.1)(?::\d+)?", ORIGIN
):
    raise ValueError("Expected localhost or the deployed 우리 보드 origin")
ENTRY = ORIGIN + "/?demo"


def only_demo(route):
    request = route.request
    if request.url.startswith(ORIGIN + "/") and request.method == "GET" and (
        request.resource_type != "document" or request.url == ENTRY
    ):
        return route.continue_()
    return route.abort()


def check(browser, width, height):
    page = browser.new_page(
        viewport={"width": width, "height": height}, locale="ko-KR",
        is_mobile=width == 360, has_touch=width == 360, service_workers="block",
    )
    page.route("**/*", only_demo)
    page.goto(ENTRY)
    page.locator(".demo-banner").wait_for()
    page.evaluate("""async () => {
        const {createApi, forcedDemo} = await import('./js/api.js');
        const api = createApi();
        if (!forcedDemo || api.mode !== 'demo') throw Error('Demo required');
        const board = await api.createBoard({layout: 'columns', title: '글쓰기 검사'});
        await api.createPost(board.slug, 'demo', {title: '분류 전 자료'}, board.admin_key);
        location.hash = '/b/' + board.slug;
    }""")
    page.locator(".fab").click()
    title, body, publish = map(page.locator, ["#cp-title", "#cp-body", "#cp-go"])
    expect(publish).to_be_disabled()
    for field in (title, body):
        field.fill("테스트")
        expect(publish).to_be_enabled()
        field.fill("")
        expect(publish).to_be_disabled()

    # A file alone is enough to publish. Removing it restores the empty state.
    page.locator("#cp-file").set_input_files({
        "name": "pixel.gif", "mimeType": "image/gif",
        "buffer": b64decode("R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw=="),
    })
    expect(page.locator("#cp-att img")).to_be_visible()
    expect(publish).to_be_enabled()
    page.locator("#cp-att-x").click()
    expect(publish).to_be_disabled()

    title.fill("실험 기록")
    body.fill("기록이 남아 있어요.")
    section = page.locator("#cp-section")
    selected, = section.select_option(index=1)
    palette = page.locator(".cp-palette summary")
    palette.click()
    page.locator('#cp-colors [data-c="red"]').click()
    if page.locator("#cp-colors").is_visible():
        palette.click()

    opener = page.locator('.cp-quick [popovertarget="cp-all-tools"]')
    tools = page.locator("#cp-all-tools")
    link = page.locator("#cp-link")
    for mode in ("pointer", "keyboard"):
        if mode == "pointer":
            if width == 360:
                opener.tap()
            else:
                opener.click()
            expect(tools).to_be_visible()
            link.fill("https://example.com/draft")
            page.keyboard.press("Escape")
        else:
            opener.press("Enter")
            expect(tools).to_be_visible()
            expect(link).to_have_value("https://example.com/draft")
            tools.locator("button").first.press("Escape")
        expect(tools).to_be_hidden()
        expect(opener).to_be_focused()
        expect(title).to_have_value("실험 기록")
        expect(body).to_have_value("기록이 남아 있어요.")
        expect(section).to_have_value(selected)
        expect(page.locator("#cp-colors .on")).to_have_attribute("data-c", "red")

    publish.click()
    expect(page.locator(".composer")).to_be_hidden()
    card = page.locator(".column").nth(1).locator(".post.c-red")
    expect(card.locator(".post-title")).to_have_text("실험 기록")
    expect(card.locator(".post-body")).to_have_text("기록이 남아 있어요.")

    if width == 1568:
        # Opening in a column with no section ID must not select the first one.
        loose = page.locator('.column[data-section=""]')
        loose.dblclick(position={"x": 30, "y": 395})
        expect(section).to_have_value("")
        title.fill("분류 전 자료 2")
        opener.click()
        page.keyboard.press("Escape")
        expect(section).to_have_value("")
        publish.click()
        expect(loose.locator(".post")).to_have_count(2)
    page.close()
    print(f"PASS {width}×{height}")


if __name__ == "__main__":
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(executable_path=which("chromium"))
        for viewport in [(1568, 698), (360, 800), (1920, 1080)]:
            check(browser, *viewport)
        browser.close()
