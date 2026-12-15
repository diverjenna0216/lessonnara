"""레슨나라 #/admin — [알림톡 발송] 버튼 UI 모의 테스트 (Playwright)

실제 솔라피·Supabase 함수는 부르지 않습니다. 브라우저 요청을 가로채서
 - Supabase REST/RPC 는 픽스처로 응답
 - Edge Function(/functions/v1/send-alimtalk) 호출은 시나리오별 가짜 응답
 - api.solapi.com 으로 나가는 요청은 있으면 즉시 실패 처리(0건 확인)

검사: 확인창 내용(선생님 이름·연락처 끝자리·레슨번호·9개 변수 미리보기),
      요청 payload(lesson_no·candidate_id·dryRun), 성공/검수중/실패 토스트.
"""
import json, subprocess, sys, time, os, socket
from playwright.sync_api import sync_playwright

ROOT = "/workspace/work/lessonnara-renewal"
PORT = 8793
LESSON = json.load(open("_test/fixtures-20261215d/lesson_full_3198.json", encoding="utf-8"))
FIX = json.load(open("_test/fixtures-20261215d/lessons_fixture.json", encoding="utf-8"))

CAND = {"id": 9001, "teacher_no": 102758, "name": "김하늘", "masked": "김*늘", "registered": True,
        "phone": "010-1234-5678", "token": "tok-abc123", "apply_source": "admin", "selected": False,
        "response": None, "deposit_status": None, "subject_1": 2, "kind_1": 7, "career": 3,
        "school": "한국예술종합학교", "area": "서울 서대문구", "verified": True, "status": "활성"}
PREVIEW = """김하늘 선생님, 레슨나라입니다.
새 레슨 매칭 안내드립니다.

- 레슨번호: #3198
- 과목: 바이올린 (초등학교 저학년)
- 지역: 서울 서대문구
- 희망 요일·시간: 수 오후 3시 ~ 오후 6시
- 레슨시간·예상 레슨비: 주 1회 40분 12만원~ (월 4회 기준)
- 시작 예정: 상담 후 결정

▶ 레슨 내용 자세히보기 : https://lessonnara.com/#/lesson/3198
▶ 가능 여부 응답하기: https://lessonnara.com/#/respond?token=tok-abc123

위 링크에서 자세한 레슨 내용 확인 후 가능여부와 기타 요구사항을 입력해 주세요."""

report, fails = {}, []
def rec(k, v):
    report[k] = v
    print(f"{k} = {v}", flush=True)
def check(name, cond, detail=""):
    rec(name, bool(cond) if not isinstance(cond, str) else cond)
    if not cond:
        fails.append(f"{name} {detail}")

def wait_port(p, timeout=20):
    t0 = time.time()
    while time.time() - t0 < timeout:
        with socket.socket() as s:
            if s.connect_ex(("127.0.0.1", p)) == 0:
                return True
        time.sleep(0.2)
    return False

srv = subprocess.Popen([sys.executable, "-m", "http.server", str(PORT), "--bind", "127.0.0.1"],
                       cwd=ROOT, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
try:
    assert wait_port(PORT), "로컬 서버가 뜨지 않음"
    fn_calls, solapi_hits = [], []

    with sync_playwright() as pw:
        browser = pw.chromium.launch()
        ctx = browser.new_context(viewport={"width": 1280, "height": 1100}, locale="ko-KR")
        pg = ctx.new_page()
        errors = []
        pg.on("pageerror", lambda e: errors.append("pageerror: " + str(e)))
        pg.on("console", lambda m: errors.append("console.error: " + m.text) if m.type == "error" else None)

        scenario = {"mode": "approve"}

        def route(rt):
            url = rt.request.url
            method = rt.request.method
            if "api.solapi.com" in url:
                solapi_hits.append(url)
                rt.abort()
                return
            if "/functions/v1/send-alimtalk" in url:
                body = json.loads(rt.request.post_data or "{}")
                fn_calls.append({"body": body, "auth": rt.request.headers.get("authorization", ""),
                                 "apikey": rt.request.headers.get("apikey", "")})
                if scenario["mode"] == "approve":
                    if body.get("dryRun"):
                        payload = {"ok": True, "dryRun": True, "lessonNo": 3198, "candidateId": 9001,
                                   "teacher": "김하늘", "toMasked": "010-****-5678",
                                   "templateStatus": "INSPECTING", "templateStatusText": "검수 중",
                                   "willBlock": False, "blockedReason": None,
                                   "variables": {"#{선생님이름}": "김하늘"}, "preview": PREVIEW}
                    else:
                        payload = {"ok": True, "lessonNo": 3198, "candidateId": 9001, "teacher": "김하늘",
                                   "toMasked": "010-****-5678", "statusCode": "2000", "groupId": "G-1"}
                    rt.fulfill(status=200, content_type="application/json; charset=utf-8",
                               body=json.dumps(payload, ensure_ascii=False))
                elif scenario["mode"] == "inspecting":
                    rt.fulfill(status=200, content_type="application/json; charset=utf-8", body=json.dumps({
                        "ok": True, "dryRun": True, "lessonNo": 3198, "candidateId": 9001, "teacher": "김하늘",
                        "toMasked": "010-****-5678", "templateStatus": "INSPECTING", "templateStatusText": "검수 중",
                        "willBlock": True,
                        "blockedReason": "카카오 알림톡 템플릿이 아직 '검수 중' 상태입니다. 검수가 완료(등록 완료)되면 발송할 수 있습니다.",
                        "variables": {}, "preview": PREVIEW}, ensure_ascii=False))
                elif scenario["mode"] == "fail":
                    if body.get("dryRun"):
                        rt.fulfill(status=200, content_type="application/json; charset=utf-8", body=json.dumps({
                            "ok": True, "dryRun": True, "willBlock": False, "preview": PREVIEW,
                            "templateStatus": "APPROVED", "templateStatusText": "검수 완료"}, ensure_ascii=False))
                    else:
                        rt.fulfill(status=502, content_type="application/json; charset=utf-8", body=json.dumps({
                            "ok": False, "error": "잔액이 부족합니다.", "errorCode": "NotEnoughBalance",
                            "statusCode": "3000"}, ensure_ascii=False))
                elif scenario["mode"] == "blocked409":
                    if body.get("dryRun"):
                        rt.fulfill(status=200, content_type="application/json; charset=utf-8", body=json.dumps({
                            "ok": True, "dryRun": True, "willBlock": False, "preview": PREVIEW,
                            "templateStatus": "APPROVED", "templateStatusText": "검수 완료"}, ensure_ascii=False))
                    else:
                        rt.fulfill(status=409, content_type="application/json; charset=utf-8", body=json.dumps({
                            "ok": False, "blocked": True, "templateStatus": "INSPECTING", "templateStatusText": "검수 중",
                            "error": "카카오 알림톡 템플릿이 아직 '검수 중' 상태입니다. 검수가 완료(등록 완료)되면 발송할 수 있습니다."},
                            ensure_ascii=False))
                return
            if "/rest/v1/rpc/" in url:
                fn = url.split("/rest/v1/rpc/")[1].split("?")[0]
                if fn == "is_lessonnara_admin":
                    rt.fulfill(status=200, content_type="application/json", body="true"); return
                if fn == "ln_admin_match_state":
                    rt.fulfill(status=200, content_type="application/json", body=json.dumps(
                        {"lesson": dict(FIX["3198"], no=3198, sido="서울", sigungu="서대문구"), "candidates": [CAND],
                         "settings": {}}, ensure_ascii=False)); return
                if fn in ("ln_admin_profile_review_stats", "ln_admin_visit_stats"):
                    rt.fulfill(status=200, content_type="application/json",
                               body=json.dumps({"total": 0, "unreviewed": 0, "today": 0, "week": 0})); return
                if fn in ("ln_admin_settings_get", "ln_admin_sales_month", "ln_admin_settle_calc"):
                    rt.fulfill(status=200, content_type="application/json", body="{}"); return
                rt.fulfill(status=200, content_type="application/json", body="null"); return
            if "/rest/v1/" in url:
                table = url.split("/rest/v1/")[1].split("?")[0]
                if table == "t_bbs_type_formail":
                    if "bd_idx=eq.3198" in url:
                        rt.fulfill(status=200, content_type="application/json", body=json.dumps([LESSON], ensure_ascii=False))
                    else:
                        rt.fulfill(status=200, content_type="application/json",
                                   headers={"content-range": "0-0/1"},
                                   body=json.dumps([LESSON], ensure_ascii=False))
                    return
                rt.fulfill(status=200, content_type="application/json",
                           headers={"content-range": "0-0/0"}, body="[]"); return
            if "/auth/v1/" in url:
                rt.fulfill(status=200, content_type="application/json", body="{}"); return
            rt.continue_()

        pg.route("**/*", route)

        # 관리자 세션을 미리 심어 로그인 화면을 건너뛴다(테스트 전용 가짜 토큰).
        pg.add_init_script("""
          try { localStorage.setItem('ln_admin_session_v1', JSON.stringify({
            access_token: 'test-admin-token', refresh_token: 'test-refresh',
            expires_at: Date.now() + 3600*1000, email: 'lesson_nara@naver.com' })); } catch (e) {}
        """)
        pg.goto(f"http://127.0.0.1:{PORT}/index.html#/admin", wait_until="load")
        pg.wait_for_timeout(1500)
        if os.environ.get("DEBUG_UI"):
            pg.screenshot(path="/workspace/work/ln-alimtalk/ui-debug.png", full_page=True)
            txt = pg.inner_text("body")
            open("/workspace/work/ln-alimtalk/ui-debug.txt", "w").write(txt)
            print("---- BODY ----")
            print(txt[:1500])
            print("---- ERRORS ----")
            print("\n".join(errors[:10]))

        # 1) 알림톡 버튼이 후보 행에 보이는지
        row_btn = pg.locator('[data-admin-action="match-alimtalk"]')
        if row_btn.count() == 0:
            # 목록에서 레슨 상세를 연다(신청자 이름 버튼 → openLesson)
            try:
                pg.locator('.adm-name-btn').first.click(timeout=5000)
            except Exception:
                pass
            pg.wait_for_timeout(2000)
        check("후보 행에 [알림톡 발송] 버튼", pg.locator('[data-admin-action="match-alimtalk"]').count() >= 1,
              str(pg.locator('[data-admin-action="match-alimtalk"]').count()))
        check("[섭외 문구 복사] 버튼도 유지", pg.locator('[data-admin-action="match-copy-kakao"]').count() >= 1)

        def click_alimtalk():
            pg.locator('[data-admin-action="match-alimtalk"]').first.click()
            pg.wait_for_timeout(900)

        # 2) 검수 완료(APPROVED) 가정 — 확인창 → 발송
        scenario["mode"] = "approve"
        dialogs = []
        def on_dialog(d):
            dialogs.append(d.message)
            d.accept()
        pg.on("dialog", on_dialog)
        fn_calls.clear()
        click_alimtalk()
        check("확인창이 뜸", len(dialogs) == 1, str(len(dialogs)))
        msg = dialogs[0] if dialogs else ""
        check("확인창: 선생님 이름", "김하늘" in msg)
        check("확인창: 연락처 끝자리", "010-****-5678" in msg)
        check("확인창: 레슨번호", "#3198" in msg)
        check("확인창: 본문 미리보기(치환된 문구)", "새 레슨 매칭 안내드립니다" in msg and "#{선생님이름}" not in msg)
        check("확인창: 발송 여부 질문", "위 내용으로" in msg)
        check("미리보기(dryRun) 호출 1건", len(fn_calls) >= 1 and fn_calls[0]["body"].get("dryRun") is True,
              json.dumps(fn_calls[:1], ensure_ascii=False)[:200])
        check("첫 호출 payload: lesson_no=3198·candidate_id=9001",
              fn_calls and fn_calls[0]["body"].get("lesson_no") == 3198 and fn_calls[0]["body"].get("candidate_id") == 9001)
        check("호출에 관리자 토큰·apikey 헤더", fn_calls and fn_calls[0]["auth"] == "Bearer test-admin-token" and fn_calls[0]["apikey"],
              json.dumps(fn_calls[:1])[:200])
        check("발송 호출 2번째(dryRun 없음)", len(fn_calls) == 2 and fn_calls[1]["body"].get("dryRun") is None,
              str(len(fn_calls)))
        check("발송 호출 payload 동일(lesson/candidate)", len(fn_calls) == 2 and
              fn_calls[1]["body"].get("lesson_no") == 3198 and fn_calls[1]["body"].get("candidate_id") == 9001)
        toast = pg.locator(".toast").first.inner_text() if pg.locator(".toast").count() else ""
        check("성공 토스트", "알림톡을 보냈습니다" in toast, toast)
        pg.screenshot(path="/workspace/work/ln-alimtalk/ui-approve-toast.png")

        # 3) 검수 중(INSPECTING) — 확인해도 발송 호출은 하지 않음
        scenario["mode"] = "inspecting"
        dialogs.clear(); fn_calls.clear()
        click_alimtalk()
        msg2 = dialogs[0] if dialogs else ""
        check("검수 중: 확인창에 상태 안내", "검수 중" in msg2 and "실제 발송을 하지 않습니다" in msg2, msg2[-120:])
        check("검수 중: 실제 발송 호출 0건(미리보기만)", len(fn_calls) == 1, str(len(fn_calls)))
        toast = pg.locator(".toast").first.inner_text() if pg.locator(".toast").count() else ""
        check("검수 중 토스트", "검수 완료 후" in toast or "검수 중" in toast, toast)
        pg.screenshot(path="/workspace/work/ln-alimtalk/ui-inspecting-toast.png")

        # 4) 발송 실패(잔액 부족) — 서버 에러 메시지를 그대로 안내
        scenario["mode"] = "fail"
        dialogs.clear(); fn_calls.clear()
        click_alimtalk()
        pg.wait_for_timeout(600)
        toast = pg.locator(".toast").first.inner_text() if pg.locator(".toast").count() else ""
        check("실패 토스트에 솔라피 사유 표시", "잔액이 부족합니다" in toast, toast)
        check("실패 시 발송 호출까지 감(2건)", len(fn_calls) == 2, str(len(fn_calls)))

        # 5) 서버가 검수 중이라 409로 거부
        scenario["mode"] = "blocked409"
        dialogs.clear(); fn_calls.clear()
        click_alimtalk()
        pg.wait_for_timeout(600)
        toast = pg.locator(".toast").first.inner_text() if pg.locator(".toast").count() else ""
        check("409 차단 토스트", "발송되지 않았습니다" in toast and "검수 중" in toast, toast)

        # 6) 브라우저에서 솔라피로 직접 나가는 요청 0건
        check("브라우저 → api.solapi.com 요청 0건", len(solapi_hits) == 0, str(solapi_hits[:2]))

        # 7) 콘솔 오류 (가짜 픽스처 때문에 생기는 무관한 오류는 제외하고 보고만)
        rec("console_errors", len(errors))
        for e in errors[:6]:
            print("   ·", e[:160], flush=True)

        browser.close()
finally:
    srv.terminate()
    try:
        srv.wait(timeout=5)
    except Exception:
        srv.kill()

print("\n결과:", "모두 통과" if not fails else f"{len(fails)} 실패")
if fails:
    print("\n".join(" - " + f for f in fails))
    sys.exit(1)
json.dump(report, open("/workspace/work/ln-alimtalk/ui_test_report.json", "w"), ensure_ascii=False, indent=1)
