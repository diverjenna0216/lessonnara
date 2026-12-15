"""레슨나라 v=20261215d 라이브 확인 — 세 주소에서 자산 버전·새 기능·콘솔 오류·가로 넘침

실제 관리자 로그인·발송은 하지 않습니다(읽기 전용). 솔라피·Edge Function 호출 0건.
"""
import json
import sys
import urllib.request
from playwright.sync_api import sync_playwright

URLS = {
    "lessonnara.com": "https://lessonnara.com/?v=20261215d",
    "github.io/lessonnara": "https://diverjenna0216.github.io/lessonnara/?v=20261215d",
    "github.io/jenna-office/lessonnara": "https://diverjenna0216.github.io/jenna-office/lessonnara/?v=20261215d",
}
VER = "20261215d"
report, fails = {}, []


def rec(k, v):
    report[k] = v
    print(f"{k} = {v}", flush=True)


def check(name, cond, detail=""):
    rec(name, bool(cond))
    if not cond:
        fails.append(f"{name} {detail}")


for name, url in URLS.items():
    try:
        with sync_playwright() as pw:
            b = pw.chromium.launch()
            ctx = b.new_context(viewport={"width": 390, "height": 844}, is_mobile=True, has_touch=True, locale="ko-KR")
            pg = ctx.new_page()
            errs, fns = [], []
            pg.on("pageerror", lambda e: errs.append("pageerror: " + str(e)))
            pg.on("console", lambda m: errs.append("console.error: " + m.text) if m.type == "error" else None)
            pg.on("request", lambda r: fns.append(r.url) if "/functions/v1/" in r.url else None)
            pg.goto(url, wait_until="load")
            pg.wait_for_timeout(1800)
            assets = pg.eval_on_selector_all(
                "link[rel=stylesheet],script[src]", "els=>els.map(e=>e.getAttribute('href')||e.getAttribute('src'))")
            vers = sorted({a.split('?v=')[1] for a in assets if '?v=' in a})
            check(f"{name}_assets", len(assets) >= 7, str(len(assets)))
            check(f"{name}_version", vers == [VER], ",".join(vers))
            check(f"{name}_no_old_version", all("20261215c" not in a for a in assets))
            check(f"{name}_title", "레슨나라" in pg.title())
            # 관리자 화면(로그인 전) — 새 스크립트가 실제로 내려왔는지
            js = pg.evaluate("""async () => {
                const r = await fetch('assets/js/admin.js?v=' + '"""+VER+"""', {cache:'no-store'});
                return await r.text();
            }""")
            check(f"{name}_admin_has_alimtalk", "send-alimtalk" in js and "match-alimtalk" in js)
            check(f"{name}_admin_btn_label", "알림톡 발송" in js)
            # 가로 넘침(모바일 390)
            ov = pg.evaluate("() => document.documentElement.scrollWidth - document.documentElement.clientWidth")
            check(f"{name}_no_hscroll", ov <= 1, str(ov))
            check(f"{name}_console_ok", len(errs) == 0, "; ".join(errs[:3]))
            check(f"{name}_no_fn_call", len(fns) == 0, str(fns[:2]))
            pg.screenshot(path=f"/workspace/work/ln-alimtalk/live-{name.replace('/','_')}.png")
            b.close()
    except Exception as e:
        check(f"{name}_load", False, str(e)[:200])

# 관리자 로그인 화면(데스크톱) — 세 주소 중 하나만 확인
try:
    with sync_playwright() as pw:
        b = pw.chromium.launch()
        pg = b.new_context(viewport={"width": 1280, "height": 900}, locale="ko-KR").new_page()
        errs = []
        pg.on("pageerror", lambda e: errs.append(str(e)))
        pg.goto(URLS["lessonnara.com"].split("?")[0] + "#/admin", wait_until="load")
        pg.wait_for_timeout(1500)
        check("admin_login_screen", pg.locator("#adm-pw, input[type=password]").count() >= 1,
              str(pg.locator("input[type=password]").count()))
        pg.screenshot(path="/workspace/work/ln-alimtalk/live-admin-login.png")
        b.close()
except Exception as e:
    check("admin_login_screen", False, str(e)[:200])

print("\n결과:", "모두 통과" if not fails else f"{len(fails)} 실패")
if fails:
    print("\n".join(" - " + f for f in fails))
json.dump(report, open("/workspace/work/ln-alimtalk/live_report.json", "w"), ensure_ascii=False, indent=1)
sys.exit(1 if fails else 0)
