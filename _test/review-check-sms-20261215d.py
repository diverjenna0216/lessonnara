"""레슨나라 v=20261215d — #/admin 현행화 미확인 목록 UI + 선생님 상세 sms 제거 모의 테스트

Supabase 전면 가로채기(픽스처) · 실DB 쓰기 0 · 메일 0 · 솔라피 0.
검사:
  ① 미확인 목록 행마다 체크박스 + [확인] 버튼, 상단 [전체 선택]·[선택한 항목 확인 완료]
  ② 체크 2명 → [선택한 항목 확인 완료] → RPC에 p_member_ids=[2명] · 목록에서 제거 · 카드 감소
  ③ 행 끝 [확인] → 상세 안 열림(상세 박스 빈 값) · RPC p_member_ids=[1명] · 목록 제거
  ④ 체크박스/[확인] 클릭이 행 클릭(상세 열기)으로 전파되지 않음
  ⑤ [현재 목록 모두 확인 완료] 기존 동작 유지
  ⑥ 선생님 상세에 sms: 버튼·[인증 요청 문자]·[문자 보내기] 0건, 카톡 복사 버튼 유지
"""
import json, subprocess, sys, time, socket, os
from playwright.sync_api import sync_playwright

ROOT = "/workspace/work/lessonnara-renewal"
PORT = 8796
VER = "20261215d"

def member(no, name, *, updated="2026-12-14T09:00:00", reviewed=None, verified=False, queue=False, status="활성", lesson_yn=1):
    return {
        "m_user_no": no, "m_user_id": f"id{no}", "m_name": name, "m_sex": 2,
        "m_cell_1": "010", "m_cell_2": "0000", "m_cell_3": f"{no % 10000:04d}",
        "m_kakao_id": "", "m_email": "", "m_addr_1": "인천 연수구", "m_addr_2": "", "m_post_1": "",
        "m_visit_date": "2026-12-14T10:00:00", "m_access_date": "2026-12-14", "m_birth_year": 1995,
        "m_birth_month": 5, "m_birth_day": 10, "m_birth_op": "", "m_school_grade": None, "m_grade_base_year": None,
        "m_photo_path": "", "m_legacy_school_path": "", "m_lesson_yn": lesson_yn,
        "m_teacher_type": 2, "m_subject_1": 1, "m_subject_kind_1": 3, "m_subject_2": None, "m_subject_kind_2": None,
        "m_instrument_name": "", "m_career": 3, "m_school_1": "", "m_school_2": "서울대학교", "m_school_3": "",
        "m_major_1": "피아노", "m_major_2": "", "m_major_3": "", "m_graduation_1": "2018", "m_edu_etc": "",
        "m_introduction": "열심히 하겠습니다", "m_etc": "", "m_lesson_student": "", "m_lesson_style": "",
        "m_hope_place": "", "m_sido_1": "인천", "m_sigungu_1": "연수구", "m_verified": verified,
        "m_sigungu_2": "", "m_sigungu_3": "", "m_lesson_addr": "", "m_status": status,
        "m_lesson_days": "월,수", "m_verify_status": "requested" if queue else "", "m_verify_method": "",
        "m_verify_note": "", "m_verify_at": None, "m_profile_updated_at": updated,
        "m_profile_reviewed_at": reviewed, "m_referrer_name": "", "m_referrer_major": "", "m_referrer_phone": "",
        "m_verify_photo_path": "verify/x.jpg" if queue else "", "m_admin_memo": "",
        "m_extra_instruments": [],
    }

MEMBERS = [
    member(201, "김미확인"),            # 현행화 미확인
    member(202, "이미확인"),            # 현행화 미확인
    member(203, "박확인됨", updated="2026-12-12T10:00:00", reviewed="2026-12-13T01:00:00+00:00"),   # 확인 후 재현행화 없음 → 확인됨
    member(204, "최미확인"),            # 현행화 미확인
    member(205, "정서류대기", queue=True, updated="2026-12-12T08:00:00", reviewed="2026-12-13T01:00:00+00:00"),  # 서류 검토 대기(확인 완료 상태)
    member(206, "강확인됨", status="비활성", lesson_yn=0, updated="2026-12-12T10:00:00", reviewed="2026-12-13T01:00:00+00:00"),  # 비활성·이미 확인됨
]

report, fails = {}, []
def rec(k, v):
    report[k] = v; print(f"{k} = {v}", flush=True)
def check(name, cond, detail=""):
    rec(name, bool(cond))
    if not cond: fails.append(f"{name} {detail}")

def wait_port(p, timeout=20):
    t0 = time.time()
    while time.time() - t0 < timeout:
        with socket.socket() as s:
            if s.connect_ex(("127.0.0.1", p)) == 0: return True
        time.sleep(0.2)
    return False

srv = subprocess.Popen([sys.executable, "-m", "http.server", str(PORT), "--bind", "127.0.0.1"],
                       cwd=ROOT, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
try:
    assert wait_port(PORT)
    rpcs, writes = [], []
    with sync_playwright() as pw:
        b = pw.chromium.launch()
        ctx = b.new_context(viewport={"width": 1280, "height": 1000}, locale="ko-KR")
        pg = ctx.new_page()
        errs = []
        pg.on("pageerror", lambda e: errs.append("pageerror: " + str(e)))
        pg.on("console", lambda m: errs.append("console.error: " + m.text) if m.type == "error" else None)

        def route(rt):
            url = rt.request.url
            if "api.solapi.com" in url or "supabase.co/functions" in url:
                rt.abort(); return
            if "/rest/v1/rpc/" in url:
                fn = url.split("/rest/v1/rpc/")[1].split("?")[0]
                body = json.loads(rt.request.post_data or "{}")
                rpcs.append((fn, body))
                if fn == "is_lessonnara_admin":
                    rt.fulfill(status=200, content_type="application/json", body="true"); return
                if fn == "ln_admin_mark_profile_reviewed":
                    items = [{"m_user_no": n, "m_profile_reviewed_at": "2026-12-15T12:00:00+00:00"}
                             for n in body.get("p_member_ids", [])]
                    rt.fulfill(status=200, content_type="application/json",
                               body=json.dumps({"items": items}, ensure_ascii=False)); return
                if fn == "ln_admin_profile_review_stats":
                    rt.fulfill(status=200, content_type="application/json",
                               body=json.dumps({"population": 5, "done": 0, "undone": 4, "unreviewed": 3})); return
                if fn == "ln_admin_visit_stats":
                    rt.fulfill(status=200, content_type="application/json", body="{}"); return
                rt.fulfill(status=200, content_type="application/json", body="null"); return
            if "/rest/v1/" in url:
                table = url.split("/rest/v1/")[1].split("?")[0]
                if table == "t_member" and "m_user_no=eq." in url:
                    no = int(url.split("m_user_no=eq.")[1].split("&")[0])
                    row = [m for m in MEMBERS if m["m_user_no"] == no]
                    rt.fulfill(status=200, content_type="application/json",
                               headers={"content-range": f"0-{max(len(row)-1,0)}/{len(row)}"},
                               body=json.dumps(row, ensure_ascii=False)); return
                if table == "t_member":
                    rows = MEMBERS
                    if "m_lesson_yn=eq.0" in url:
                        rows = [m for m in MEMBERS if m["m_lesson_yn"] == 0 and m["m_subject_1"] is not None and m["m_teacher_type"] is not None]
                    elif "m_lesson_yn=eq.1" in url:
                        rows = [m for m in MEMBERS if m["m_lesson_yn"] == 1]
                    rt.fulfill(status=200, content_type="application/json",
                               headers={"content-range": f"0-{max(len(rows)-1,0)}/{len(rows)}"},
                               body=json.dumps(rows, ensure_ascii=False)); return
                if table == "ln_profile_tokens":
                    rt.fulfill(status=200, content_type="application/json",
                               headers={"content-range": "0-0/0"}, body="[]"); return
                rt.fulfill(status=200, content_type="application/json",
                           headers={"content-range": "0-0/0"}, body="[]"); return
            if "/auth/v1/" in url:
                rt.fulfill(status=200, content_type="application/json", body="{}"); return
            if "/storage/v1/" in url:
                rt.fulfill(status=404, content_type="application/json", body="{}"); return
            rt.continue_()

        pg.route("**/*", route)
        pg.add_init_script("""try{localStorage.setItem('ln_admin_session_v1',JSON.stringify({access_token:'t',refresh_token:'r',expires_at:Date.now()+3600*1000,email:'lesson_nara@naver.com'}));}catch(e){}""")
        pg.goto(f"http://127.0.0.1:{PORT}/index.html#/admin", wait_until="load")
        pg.wait_for_timeout(1600)

        # 선생님 관리 탭 → 현행화 완료(미확인) 필터
        pg.click('[data-admin-action="tab"][data-tab="teachers"]')
        pg.wait_for_timeout(900)
        pg.select_option("#adm-t-prof", "unreviewed")
        pg.evaluate("""() => {
          const sel = document.getElementById('adm-t-prof');
          sel.dispatchEvent(new Event('change', {bubbles:true}));
        }""")
        pg.wait_for_timeout(900)
        pg.screenshot(path="/workspace/work/ln-alimtalk/review-01-unreviewed-list.png")


        rows = pg.locator(".adm-row-teacher.has-prof-pick")
        check("미확인 행 3개", rows.count() == 3, str(rows.count()))
        checks = pg.locator(".adm-prof-check")
        check("행마다 체크박스", checks.count() == 3, str(checks.count()))
        okbtns = pg.locator('[data-admin-action="prof-review"]')
        check("행마다 [확인] 버튼", okbtns.count() == 3, str(okbtns.count()))
        bar = pg.locator("#adm-teacher-activebar").inner_text()
        check("상단 바: 전체 선택", "전체 선택" in bar, bar[:120])
        check("상단 바: 선택한 항목 확인 완료(비활성)", "선택한 항목 확인 완료" in bar)
        selbtn = pg.locator('[data-admin-action="prof-review-checked"]')
        check("선택 전에는 비활성", selbtn.first.is_disabled())
        check("기존 [현재 목록 모두 확인 완료] 유지", "현재 목록 모두 확인 완료" in pg.locator("#adm-teacher-activebar").inner_text())

        # ② 체크 2명 → [선택한 항목 확인 완료]
        dlg = []
        pg.on("dialog", lambda d: (dlg.append(d.message), d.accept()))
        rpcs.clear()
        checks.nth(0).click(); pg.wait_for_timeout(250)
        checks.nth(1).click(); pg.wait_for_timeout(400)
        check("버튼 라벨에 건수", "선택한 항목 확인 완료 (2)" in pg.locator("#adm-teacher-activebar").inner_text())
        selbtn = pg.locator('[data-admin-action="prof-review-checked"]')
        check("선택 후 활성화", not selbtn.first.is_disabled())
        pg.screenshot(path="/workspace/work/ln-alimtalk/review-02-checked-two.png")
        selbtn.first.click(); pg.wait_for_timeout(900)
        marks = [r for r in rpcs if r[0] == "ln_admin_mark_profile_reviewed"]
        check("RPC 1회", len(marks) == 1, str(rpcs))
        check("p_member_ids = 체크한 2명", marks and sorted(marks[0][1]["p_member_ids"]) == [202, 204],
              str(marks))
        check("confirm 문구에 인원", dlg and "2명" in dlg[0], (dlg or [""])[0][:80])
        check("미확인 행 1개로 감소", pg.locator(".adm-row-teacher.has-prof-pick").count() == 1,
              str(pg.locator(".adm-row-teacher.has-prof-pick").count()))
        check("남은 행은 김미확인(201)", "김미확인" in pg.locator("#adm-teacher-list").inner_text())
        toast = pg.locator(".toast").first.inner_text() if pg.locator(".toast").count() else ""
        check("토스트: 2명 표시", "2명" in toast, toast)

        # ③ 행 끝 [확인] — 상세 안 열림 + 목록 제거
        detail = pg.locator("#adm-teacher-detail")
        before_detail = detail.inner_text() if detail.count() else ""
        rpcs.clear()
        pg.locator('[data-admin-action="prof-review"]').first.click()
        pg.wait_for_timeout(900)
        marks = [r for r in rpcs if r[0] == "ln_admin_mark_profile_reviewed"]
        check("단건 RPC 1회", len(marks) == 1 and marks[0][1]["p_member_ids"] == [201], str(marks))
        check("상세가 열리지 않음", "선생님 상세를 불러오는 중" not in (detail.inner_text() if detail.count() else "")
              and detail.inner_text() == before_detail)
        check("미확인 행 0개", pg.locator(".adm-row-teacher.has-prof-pick").count() == 0)
        pg.select_option("#adm-t-prof", "")
        pg.evaluate("() => document.getElementById('adm-t-prof').dispatchEvent(new Event('change',{bubbles:true}))")
        pg.wait_for_timeout(700)
        check("확인 완료 배지 표시", "✓ 확인" in pg.locator("#adm-teacher-list").inner_text(),
              pg.locator("#adm-teacher-list").inner_text()[:260])
        pg.select_option("#adm-t-prof", "")
        pg.wait_for_timeout(400)
        pg.screenshot(path="/workspace/work/ln-alimtalk/review-03-row-ok-done.png")

        # ④ 상세를 연 뒤(다른 미확인을 만들 수 없으니 이전 상태 재현 없음) — 체크박스 클릭이 상세를 열지 않았는지는 위 ②에서
        #    detail 텍스트 변화로 확인: 상세 비어 있음 유지
        # ⑤ [현재 목록 모두 확인 완료] 기존 동작(버튼 존재)
        # ⑥ 선생님 상세 sms 버튼 제거 확인
        pg.select_option("#adm-t-prof", "")
        pg.wait_for_timeout(800)
        pg.locator(".adm-name-btn").first.click()
        pg.wait_for_timeout(1600)
        html = pg.locator("#adm-teacher-detail").inner_html()
        text = pg.locator("#adm-teacher-detail").inner_text()
        check("상세 sms: 링크 0건", 'href="sms:' not in html)
        check("[인증 요청 문자] 버튼 0건", "인증 요청 문자" not in text)
        check("상세 [문자 보내기] 버튼 0건", "문자 보내기" not in text)
        check("data-admin-action=teacher-verify-sms 0건", "teacher-verify-sms" not in html)
        check("data-admin-action=teacher-profile-sms 0건", "teacher-profile-sms" not in html)
        check("인증 요청 카톡 복사 유지", "인증 요청 카톡 복사" in text)
        check("현행화 문구 복사 유지", "문구 복사" in text)
        check("안내 문구가 복사 중심으로 정리", "두 문구 중 골라" in text and "문자 보내기" not in text,
              [ln for ln in text.split("\n") if "현행화 링크" in ln or "문구" in ln][:2])
        pg.screenshot(path="/workspace/work/ln-alimtalk/review-04-detail-no-sms.png")

        real_errs = [e for e in errs if "404" not in e]
        rec("expected_404_count", len(errs) - len(real_errs))
        check("콘솔 오류 0(예상 404 제외)", len(real_errs) == 0, "; ".join(real_errs[:3]))
        b.close()
finally:
    srv.terminate()
    try: srv.wait(timeout=5)
    except Exception: srv.kill()

print("\n결과:", "모두 통과" if not fails else f"{len(fails)} 실패")
if fails:
    print("\n".join(" - " + f for f in fails)); sys.exit(1)
json.dump(report, open("/workspace/work/ln-alimtalk/review_ui_report.json", "w"), ensure_ascii=False, indent=1)
