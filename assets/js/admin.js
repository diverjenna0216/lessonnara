/* =========================================================
   레슨나라 — 관리자 모드(#/admin)
   - 이 파일에는 비밀 키(service_role)를 절대 넣지 않습니다.
   - 로그인은 Supabase Auth(이메일+비밀번호)로 받고, 받은 액세스 토큰으로
     RLS 정책(is_lessonnara_admin)이 허용한 테이블만 조회·수정합니다.
   ========================================================= */
window.LNAdmin = (function () {
  'use strict';

  const API = window.LNApi;
  const KEY = 'ln_admin_session_v1';
  const PAGE = 20;
  /* 2026-12-06: 방문상담 예치금 폐지 — 매칭 확정(연락처 연결)이 곧 ‘방문상담 예정’이라
     ‘예치금 대기’ 단계를 파이프라인에서 뺐다. (기존 데이터 호환: 남아 있는 값은 ‘방문상담 예정’으로 표기) */
  const STAGES = ['신규문의', '상담완료', '선생님 응답대기', '학부모 선택대기', '방문상담 예정', '첫수업/정산대기', '완료'];
  /* 2026-12-09 제이(@jei338) 요청: 화면에 보이는 이름만 짧게 — ‘선생님 응답대기’→‘응답대기’, ‘학부모 선택대기’→‘선택대기’.
     DB(t_board.bd_stage)의 값·CHECK 제약·RPC(ln_lesson_apply·ln_respond·ln_admin_stage)는 원문 그대로 두고,
     렌더링할 때만 stageText()가 줄인다. 저장·필터·자동 전환·<option value>는 모두 원문 문자열을 쓴다. */
  const STAGE_SHORT = { '선생님 응답대기': '응답대기', '학부모 선택대기': '선택대기' };
  const stageText = (s) => STAGE_SHORT[s] || (s === '예치금 대기' ? '방문상담 예정' : s);
  /* 2026-12-06 예치금 폐지 — 옛 데이터의 ‘예치금 대기’는 ‘방문상담 예정’으로 읽는다 */
  const stageKey = (s) => (s === '예치금 대기' ? '방문상담 예정' : s);
  /* 파이프라인 순서(STAGES)와 별개로, 목록·상세에서 고를 수 있는 상태에는 ‘취소’를 더한다.
     (매칭 자동 전환의 ‘다음 단계’는 STAGES 순서만 쓰므로 취소가 끼어들지 않는다) */
  const CANCEL = '취소';
  const STATUS = STAGES.concat([CANCEL]);
  const MEMBER_DETAIL_SELECT = 'm_user_no,m_user_id,m_name,m_sex,m_cell_1,m_cell_2,m_cell_3,m_kakao_id,m_email,m_addr_1,m_addr_2,m_post_1,m_visit_date,m_access_date,m_birth_year,m_birth_month,m_birth_day,m_birth_op,m_school_grade,m_grade_base_year,m_photo_path,m_legacy_school_path,m_lesson_yn,m_teacher_type,m_subject_1,m_subject_kind_1,m_subject_2,m_subject_kind_2,m_instrument_name,m_career,m_school_1,m_school_2,m_school_3,m_major_1,m_major_2,m_major_3,m_graduation_1,m_edu_etc,m_introduction,m_etc,m_lesson_student,m_lesson_style,m_hope_place,m_sido_1,m_sigungu_1,m_verified,m_sigungu_2,m_sigungu_3,m_lesson_addr,m_status,m_lesson_days,m_verify_status,m_verify_method,m_verify_note,m_verify_at,m_profile_updated_at,m_profile_reviewed_at,m_referrer_name,m_referrer_major,m_referrer_phone,m_verify_photo_path,m_admin_memo,m_extra_instruments';
  const STATUS_CLASS = {
    '신규문의': 'wait', '상담완료': 'ing', '선생님 응답대기': 'ing', '학부모 선택대기': 'ing',
    '방문상담 예정': 'hold', '첫수업/정산대기': 'done', '완료': 'done',
    '취소': 'cancel',
  };

  const esc = (s) => String(s == null ? '' : s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  const num = (n) => Number(n || 0).toLocaleString('ko-KR');
  const dash = (v) => (v == null || String(v).trim() === '' ? '-' : String(v));
  /* 학력 표기: ‘없음·x·-·.’ 같은 이관 빈값은 ‘-’로 */
  const cleanDash = (v) => {
    const s = (API.eduClean ? API.eduClean(v) : String(v == null ? '' : v).trim());
    return s ? s : '-';
  };
  const dateOf = (v) => (v ? String(v).slice(0, 10) : '-');
  /* 본인확인 잠금 안내용 — 한국 시간 월.일 시:분 */
  const kstDateTime = (v) => {
    if (!v) return '-';
    const d = new Date(v);
    if (isNaN(d.getTime())) return String(v).slice(0, 16);
    try {
      return d.toLocaleString('ko-KR', { timeZone: 'Asia/Seoul', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false });
    } catch (e) { return String(v).slice(0, 16); }
  };
  const clean = (v) => String(v == null ? '' : v).replace(/[(),*"\\%]/g, ' ').replace(/\s+/g, ' ').trim();
  const enc = (v) => encodeURIComponent(v);

  /* ---------- 생년월일 · 나이 (관리자 화면 전용 표기) ----------
     생년월일은 선생님 본인·관리자만 보고, 공개 화면·학부모 전달 문구에는 내보내지 않는다.
     - 연·월·일이 모두 있으면 생일이 지났는지까지 반영한 만 나이
     - 월까지만 있으면 그 달 안에서 생일이 지날 수 있어 범위(예: 만 32~33세)
     - 연도만 있는 이관 선생님도 연도 기준 범위로 자연스럽게 표기 */
  function kstToday() {
    const n = new Date();
    const k = new Date(n.getTime() + (n.getTimezoneOffset() + 540) * 60000);
    return { y: k.getFullYear(), m: k.getMonth() + 1, d: k.getDate() };
  }
  const birthNum = (v) => {
    const n = Number(String(v == null ? '' : v).replace(/[^0-9]/g, ''));
    return n > 0 ? n : 0;
  };
  function birthInfo(y0, m0, d0) {
    const y = birthNum(y0), m = birthNum(m0), d = birthNum(d0);
    if (!y) return { date: '', age: null, text: '', full: false };
    const t = kstToday();
    if (m >= 1 && m <= 12 && d >= 1 && d <= 31) {
      const passed = (t.m > m) || (t.m === m && t.d >= d);
      const age = Math.max(t.y - y - (passed ? 0 : 1), 0);
      return {
        date: y + '-' + ('0' + m).slice(-2) + '-' + ('0' + d).slice(-2),
        age: age, text: '만 ' + age + '세', full: true,
      };
    }
    const hi = Math.max(t.y - y, 0);
    const lo = Math.max(hi - 1, 0);
    return {
      date: m ? (y + '-' + ('0' + m).slice(-2)) : (y + '년생'),
      age: null, text: '만 ' + lo + '~' + hi + '세', full: false,
    };
  }
  /* m_birth_* 컬럼이 있는 행 */
  function birthOf(r) { return birthInfo(r && r.m_birth_year, r && r.m_birth_month, r && r.m_birth_day); }
  /* RPC 후보 객체(birth_year …) */
  function birthOfCand(c) { return birthInfo(c && c.birth_year, c && c.birth_month, c && c.birth_day); }
  const birthLine = (b) => (b && b.date ? b.date + ' (' + b.text + ')' : '');
  function birthYearOptions() {
    const t = kstToday();
    const out = [];
    for (let y = t.y; y >= 1930; y--) out.push(y);
    return out;
  }
  const dayOptionsHtml = (max, cur) => '<option value="">일</option>' +
    Array.from({ length: max }, (_, i) => '<option value="' + (i + 1) + '"' + (Number(cur) === i + 1 ? ' selected' : '') + '>' + (i + 1) + '일</option>').join('');

  /* ---------- session ---------- */
  function readSession() {
    try {
      const s = JSON.parse(localStorage.getItem(KEY) || 'null');
      return (s && s.access_token) ? s : null;
    } catch (e) { return null; }
  }
  function writeSession(s) { try { localStorage.setItem(KEY, JSON.stringify(s)); } catch (e) { /* ignore */ } }
  function clearSession() { try { localStorage.removeItem(KEY); } catch (e) { /* ignore */ } }
  let session = readSession();

  /* ---------- 세션 변경 알림 (2026-12-18, v=20261218h) ----------
     푸터(app.js)의 [로그아웃] 버튼은 관리자 세션이 있을 때만 보인다.
     로그인·로그아웃·세션 만료 때마다 app.js에 알려 푸터를 즉시 다시 그린다. */
  const sessionListeners = [];
  function notifySessionChange() {
    sessionListeners.forEach((fn) => { try { fn(!!session); } catch (e) { /* ignore */ } });
  }
  /* 관리자 로그아웃 — 세션을 지우고, #/admin 화면이 열려 있으면 로그인 화면으로 되돌린다.
     푸터 [로그아웃] 버튼과 #/admin 상단 [로그아웃] 버튼이 함께 쓴다. 로그인 상태였으면 true. */
  function logoutAdmin() {
    const was = !!session;
    session = null;
    clearSession();
    state.error = '';
    const root = document.getElementById('admin-root');
    if (root) renderRoot();          /* #/admin 이면 로그인 화면으로 전환 */
    notifySessionChange();           /* 푸터 [로그아웃] 버튼 숨김 등 즉시 동기화 */
    return was;
  }

  /* ---------- 로그인 아이디 저장 ----------
     ‘아이디 저장’을 체크한 경우에만 관리자 이메일을 브라우저에 남긴다.
     비밀번호는 어떤 경우에도 저장하지 않는다. */
  const SAVED_ID_KEY = 'ln_admin_saved_email_v1';
  function savedEmail() {
    try { return String(localStorage.getItem(SAVED_ID_KEY) || ''); } catch (e) { return ''; }
  }
  function setSavedEmail(v) {
    try {
      if (v) localStorage.setItem(SAVED_ID_KEY, String(v));
      else localStorage.removeItem(SAVED_ID_KEY);
    } catch (e) { /* 사생활 보호 모드 등 저장이 막힌 경우에도 로그인은 그대로 진행 */ }
  }

  const blankLesson = () => ({ q: '', status: '', sex: '', subject: '', kind: '', sido: '', sigungu: '', page: 1, all: null, rows: [], total: 0, open: null, row: null, comments: null, loading: false });
  const blankTeacher = (all) => ({ q: '', status: '', verified: '', prof: '', sex: '', subject: '', kind: '', sido: '', sigungu: '', dong: '', includeBroad: false, career: '', edu: '', target: '', page: 1, all: all || null, rows: [], total: 0, open: null, loading: false });

  const state = {
    tab: 'lessons',
    counts: null,
    lesson: blankLesson(),
    teacher: blankTeacher(),
    member: { q: '', page: 1, rows: [], total: 0, open: null, loading: false },
    sales: null,
    atlog: null,   /* 2027-01-02 알림톡 발송 내역 탭 */
    cal: null,
    pwd: false,
    error: '',
    loginEmail: '', /* 로그인 실패 후 다시 그릴 때 방금 입력한 아이디 유지 */
  };
  /* 비활성(미공개) 선생님 수 — 서버 실제 카운트로 안내 문구를 채운다 */
  let inactiveCount = null;
  function inactiveText() {
    return inactiveCount == null ? '비활성' : '비활성 ' + num(inactiveCount) + '명';
  }
  function paintInactiveHints() {
    document.querySelectorAll('.adm-inactive-n').forEach((el) => { el.textContent = inactiveText(); });
  }

  /* ---------- 상세 뒤로가기(히스토리) — 2026-12-09 ----------
     상세(선생님·레슨 신청·회원)를 열면 지금 주소(#/admin) 그대로 히스토리 항목을 하나 쌓아 둔다.
     휴대폰·브라우저 뒤로가기가 그 항목을 되돌리면(popstate) 상세만 닫고,
     목록은 다시 그리지 않은 채 검색·필터·페이지를 그대로 두고 스크롤 위치까지 되돌린다.
       · 내부 갱신(저장 후 다시 그리기)은 replaceState로 표시만 바꿔 항목을 더 쌓지 않는다.
       · 상세의 ✕ 버튼은 history.back()으로 쌓아 둔 항목을 소비해, 뒤로가기 한 번에 목록으로 간다.
       · 해시가 바뀌는 이동(#/home ↔ #/admin)은 app.js의 hashchange가 화면을 다시 그리므로 손대지 않는다. */
  const DETAIL_FOR_TAB = { teachers: 'teacher', lessons: 'lesson', members: 'member', notices: 'notice' };
  const DETAIL_BOX = { teacher: 'adm-teacher-detail', lesson: 'adm-lesson-detail', member: 'adm-member-detail', notice: 'adm-notice-detail' };
  const DETAIL_KINDS = ['teacher', 'lesson', 'member', 'notice'];
  let detailHist = null;   /* 지금 열려 있는 상세가 쌓아 둔 항목 — { kind, id, scrollY } */
  let viewHref = location.href;  /* 지금 화면이 그려진 주소 — popstate가 해시 이동인지 구분하는 기준 */

  function pageScrollY() {
    return window.pageYOffset || window.scrollY || document.documentElement.scrollTop || 0;
  }
  function histSupported() {
    return !!(window.history && window.history.pushState && window.history.replaceState);
  }
  function detailState(kind, id, scrollY) {
    return Object.assign({}, (window.history && window.history.state) || {},
      { lnAdminDetail: { kind: kind, id: Number(id), scroll: Math.max(0, Math.round(scrollY || 0)) } });
  }
  function markDetailOpen(kind, id, opt) {
    if (!histSupported()) return;
    const no = Number(id);
    const internal = !!(opt && opt.history === false);  /* 저장 후 다시 그리기 등 내부 갱신 */
    if (detailHist) {
      /* 이미 열린 상세가 있으면 항목을 더 쌓지 않고 표시만 바꾼다(뒤로가기를 두 번 눌러야 하는 일 방지) */
      detailHist.kind = kind;
      detailHist.id = no;
      if (!internal) detailHist.scrollY = pageScrollY();
      try { window.history.replaceState(detailState(kind, no, detailHist.scrollY), '', location.href); } catch (e) { /* 히스토리를 못 쓰는 환경이면 그대로 둔다 */ }
      return;
    }
    if (internal) return;
    const scrollY = pageScrollY();  /* 목록에서 상세를 누르기 직전의 스크롤 위치 */
    try {
      window.history.pushState(detailState(kind, no, scrollY), '', location.href);
    } catch (e) { return; }
    detailHist = { kind: kind, id: no, scrollY: scrollY };
  }
  function clearDetailBox(kind) {
    const box = document.getElementById(DETAIL_BOX[kind] || '');
    if (box) box.innerHTML = '';
    if (state[kind]) state[kind].open = null;
    /* 선생님 상세를 닫으면 감춰 두었던 목록 영역을 그대로 다시 보여 준다(다시 그리지 않으므로 검색·필터·페이지 유지) */
    if (kind === 'teacher') setTeacherDetailMode(false);
    if (kind === 'lesson') setLessonDetailMode(false);
    if (kind === 'notice') markNoticeRowOpen();
  }
  function clearAllDetails() {
    DETAIL_KINDS.forEach(clearDetailBox);
  }
  /* 뒤로가기로 상세 항목을 되돌렸을 때 — 상세만 닫고 목록 스크롤을 원래 자리로 */
  function closeDetailFromHistory() {
    const scrollY = detailHist ? detailHist.scrollY : null;
    detailHist = null;
    clearAllDetails();
    if (scrollY != null) {
      /* html에 scroll-behavior:smooth가 걸려 있어 그냥 scrollTo하면 목록까지 천천히 내려간다 — 이 복귀만 즉시(jump) 처리한다 */
      const html = document.documentElement;
      const prev = html.style.scrollBehavior;
      html.style.scrollBehavior = 'auto';
      window.scrollTo(0, scrollY);
      html.style.scrollBehavior = prev;
    }
  }
  /* 앞으로가기로 상세 항목에 다시 닿았을 때 — 상세를 다시 연다 */
  function reopenDetail(kind, id) {
    if (kind === 'teacher') openTeacher(id, { history: false });
    else if (kind === 'lesson') openLesson(id, { history: false });
    else if (kind === 'member') openMember(id, { history: false });
    else if (kind === 'notice') openAdminNotice(id, { history: false });
  }
  /* ---------- 선생님 상세 전용 화면 — 2026-12-11 ----------
     ‘선생님 관리’에서 선생님을 누르면 목록 영역(검색·크기·필터·요약·목록·페이저)을 감추고 상세만 보여 준다.
     감추기는 hidden 속성만 바꾸므로 목록 DOM은 그대로 살아 있고, 닫으면 그대로 다시 나온다.
     닫는 길은 상세 상단 ✕(detail-close)와 브라우저 Ө로가기(popstate → clearDetailBox) 두 가지다. */
  function setTeacherDetailMode(on) {
    const wrap = document.getElementById('adm-teacher-listwrap');
    if (wrap) wrap.hidden = !!on;
    const root = document.getElementById('admin-root');
    if (root) root.classList.toggle('adm-teacher-detail-mode', !!on);
  }
  /* 레슨 신청 탭도 같은 방식 — 상세를 열면 검색·필터·요약·목록·페이저를 감추고 상세만 */
  function setLessonDetailMode(on) {
    const wrap = document.getElementById('adm-lesson-listwrap');
    if (wrap) wrap.hidden = !!on;
    const root = document.getElementById('admin-root');
    if (root) root.classList.toggle('adm-lesson-detail-mode', !!on);
  }
  window.addEventListener('popstate', (ev) => {
    if (!document.getElementById('admin-root')) return;  /* 관리자 화면이 아니면 관여하지 않는다 */
    if (viewHref !== location.href) { detailHist = null; return; }  /* 해시가 바뀐 이동은 hashchange가 그린다 */
    const st = ev && ev.state && ev.state.lnAdminDetail;
    if (st && st.kind && DETAIL_BOX[st.kind]) {
      detailHist = { kind: st.kind, id: Number(st.id), scrollY: Number(st.scroll) || 0 };
      reopenDetail(st.kind, st.id);
      return;
    }
    if (detailHist) closeDetailFromHistory();
  });
  window.addEventListener('hashchange', () => {
    viewHref = location.href;
    /* 해시가 바뀌면 app.js가 #/admin 전체를 다시 그린다 — 그 화면에 없는 상세 히스토리 표시는 버린다 */
    detailHist = null;
    DETAIL_KINDS.forEach((k) => { if (state[k]) state[k].open = null; });
  });

  /* 탭을 옮기거나 상세의 항목을 지우면 열려 있던 상세는 화면에서 사라진다 —
     쌓아 둔 히스토리 표시와 감춘 목록도 함께 정리해, 다른 탭에서 뒤로가기를 눌렀을 때
     없는 상세가 되살아나거나 엉뚱한 자리로 스크롤되지 않게 한다. */
  function dropDetailHistory() {
    setTeacherDetailMode(false);
    setLessonDetailMode(false);
    state.teacher.open = null;
    if (state.notice) state.notice.open = null;
    if (detailHist) {
      try {
        const st = Object.assign({}, (window.history && window.history.state) || {});
        delete st.lnAdminDetail;
        window.history.replaceState(st, '', location.href);
      } catch (e) { /* 히스토리를 못 쓰는 환경이면 그대로 둔다 */ }
    }
    detailHist = null;
  }

  /* ---------- auth fetch ---------- */
  async function tokenFetch(path, opts) {
    opts = opts || {};
    const headers = Object.assign({
      apikey: API.KEY,
      Authorization: 'Bearer ' + session.access_token,
    }, opts.headers || {});
    return fetch(API.BASE + path, Object.assign({}, opts, { headers: headers }));
  }
  async function refreshToken() {
    if (!session || !session.refresh_token) return false;
    const res = await fetch(API.BASE + '/auth/v1/token?grant_type=refresh_token', {
      method: 'POST',
      headers: { apikey: API.KEY, 'Content-Type': 'application/json' },
      body: JSON.stringify({ refresh_token: session.refresh_token }),
    });
    if (!res.ok) return false;
    const d = await res.json();
    session = {
      access_token: d.access_token,
      refresh_token: d.refresh_token,
      expires_at: Date.now() + ((d.expires_in || 3600) * 1000),
      email: (d.user && d.user.email) || session.email,
    };
    writeSession(session);
    return true;
  }
  async function authFetch(path, opts, noRetry) {
    if (session && session.expires_at && Date.now() > session.expires_at - 60000) await refreshToken();
    let res = await tokenFetch(path, opts);
    if ((res.status === 401 || res.status === 403) && !noRetry) {
      if (await refreshToken()) res = await tokenFetch(path, opts);
    }
    return res;
  }
  async function apiGet(table, params) {
    const res = await authFetch('/rest/v1/' + table + (params.length ? '?' + params.join('&') : ''), { headers: { Prefer: 'count=exact' } });
    if (!res.ok) {
      if (res.status === 401) sessionExpired();
      throw new Error('조회 실패 (HTTP ' + res.status + ')');
    }
    const rows = await res.json();
    const cr = res.headers.get('content-range') || '';
    const m = cr.match(/\/(\d+|\*)$/);
    return { rows: rows, total: (m && m[1] !== '*') ? parseInt(m[1], 10) : rows.length };
  }
  async function apiGetAll(table, params) {
    const step = 1000;
    const out = [];
    let from = 0;
    for (let guard = 0; guard < 12; guard++) {
      const res = await authFetch('/rest/v1/' + table + '?' + params.concat(['limit=' + step, 'offset=' + from]).join('&'), { headers: { Prefer: 'count=exact' } });
      if (!res.ok) {
        if (res.status === 401) sessionExpired();
        throw new Error('조회 실패 (HTTP ' + res.status + ')');
      }
      const rows = await res.json();
      out.push.apply(out, rows);
      const cr = res.headers.get('content-range') || '';
      const m = cr.match(/\/(\d+|\*)$/);
      const total = (m && m[1] !== '*') ? parseInt(m[1], 10) : null;
      if (!rows.length || rows.length < step) break;
      if (total != null && out.length >= total) break;
      from += step;
    }
    return out;
  }
  async function apiPatch(table, filter, body) {
    const res = await authFetch('/rest/v1/' + table + '?' + filter, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Prefer: 'return=representation' },
      body: JSON.stringify(body),
    });
    if (!res.ok) {
      if (res.status === 401) sessionExpired();
      throw new Error('저장 실패 (HTTP ' + res.status + ')');
    }
    return res.json();
  }
  /* 행 삭제 (관리자 토큰) — 2026-12-15 후보 제외에 쓴다.
     ln_match_candidates 는 RLS 정책 ln_admin_candidates(for all, is_lessonnara_admin())로
     관리자에게 DELETE 권한이 열려 있다(ln_match_20261205_s2.sql). */
  async function apiDelete(table, filter) {
    const res = await authFetch('/rest/v1/' + table + '?' + filter, {
      method: 'DELETE',
      headers: { Prefer: 'return=minimal' },
    });
    if (!res.ok) {
      if (res.status === 401) sessionExpired();
      const t = await res.text().catch(() => '');
      throw new Error('삭제 실패 (HTTP ' + res.status + ')' + (t ? ' ' + String(t).slice(0, 100) : ''));
    }
    return true;
  }
  /* 공지사항 쓰기 — api.js 의 관리자 함수를 로그인 토큰으로 부르고,
     토큰 만료(401)면 갱신해 한 번만 다시 시도한다. */
  async function noticeWrite(fn, args) {
    const token = (session && session.access_token) || '';
    try {
      return await fn.apply(null, [token].concat(args || []));
    } catch (err) {
      if (err && err.status === 401 && await refreshToken()) {
        return fn.apply(null, [session.access_token].concat(args || []));
      }
      throw err;
    }
  }

  function sessionExpired() {
    session = null;
    clearSession();
    state.error = '로그인 세션이 만료되었습니다. 다시 로그인해 주세요.';
    renderRoot();
    notifySessionChange();
  }
  async function apiRpc(fn, args) {
    const res = await authFetch('/rest/v1/rpc/' + fn, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(args || {}),
    });
    const text = await res.text();
    if (!res.ok) throw new Error('HTTP ' + res.status + ' ' + text.slice(0, 120));
    try { return JSON.parse(text); } catch (e) { return text; }
  }

  /* ---------- login ---------- */
  async function login(email, password) {
    const res = await fetch(API.BASE + '/auth/v1/token?grant_type=password', {
      method: 'POST',
      headers: { apikey: API.KEY, 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: email.trim(), password: password }),
    });
    const data = await res.json().catch(() => null);
    if (!res.ok) {
      const msg = (data && (data.error_description || data.msg || data.message)) || '';
      if (/invalid/i.test(msg) || res.status === 400) throw new Error('이메일 또는 비밀번호가 맞지 않습니다.');
      throw new Error(msg || '로그인에 실패했습니다. (HTTP ' + res.status + ')');
    }
    session = {
      access_token: data.access_token,
      refresh_token: data.refresh_token,
      expires_at: Date.now() + ((data.expires_in || 3600) * 1000),
      email: (data.user && data.user.email) || email,
    };
    let isAdmin = false;
    try { isAdmin = await apiRpc('is_lessonnara_admin') === true; } catch (e) { isAdmin = false; }
    if (!isAdmin) {
      session = null;
      clearSession();
      throw new Error('이 계정은 관리자 권한이 없습니다.');
    }
    writeSession(session);
    state.error = '';
  }

  async function changePassword(pw1, pw2) {
    if (!pw1 || pw1.length < 8) throw new Error('비밀번호는 8자 이상으로 정해주세요.');
    if (pw1 !== pw2) throw new Error('새 비밀번호가 서로 다릅니다.');
    const res = await authFetch('/auth/v1/user', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ password: pw1 }),
    });
    if (!res.ok) {
      const d = await res.json().catch(() => null);
      const code = (d && d.error_code) || '';
      if (code === 'same_password') throw new Error('이전과 다른 새 비밀번호를 입력해 주세요.');
      if (code === 'weak_password') throw new Error('더 강한 비밀번호를 사용해 주세요. (8자 이상, 영문·숫자 조합 권장)');
      throw new Error((d && (d.msg || d.message)) || '비밀번호를 바꾸지 못했습니다. (HTTP ' + res.status + ')');
    }
  }

  /* ---------- filters ---------- */
  function searchGroup(cols, value) {
    const c = clean(value);
    if (!c) return null;
    const items = cols.map((col) => col + '.ilike.*' + c + '*');
    const digits = c.replace(/[^0-9]/g, '');
    if (digits.length >= 3) {
      cols.filter((x) => /_digits$/.test(x)).forEach((col) => items.push(col + '.ilike.*' + digits + '*'));
    }
    return 'or=(' + enc(items.join(',')) + ')';
  }

  /* ---------- 선생님·레슨 조건 필터 (전체 행을 한 번 받아 정확히 대조) ---------- */
  const TEACHER_LIST_SELECT = 'm_user_no,m_name,m_sex,m_cell_1,m_cell_2,m_cell_3,m_cell_digits,m_kakao_id,m_email,m_addr_1,m_addr_2,m_post_1,m_visit_date,m_access_date,m_school_grade,m_grade_base_year,m_photo_path,m_subject_1,m_subject_kind_1,m_subject_2,m_subject_kind_2,m_instrument_name,m_career,m_teacher_type,m_school_1,m_school_2,m_school_3,m_major_1,m_major_2,m_major_3,m_graduation_1,m_edu_etc,m_introduction,m_etc,m_verified,m_lesson_student,m_lesson_style,m_hope_place,m_sido_1,m_sigungu_1,m_sigungu_2,m_sigungu_3,m_lesson_addr,m_lesson_yn,m_status,m_lesson_days,m_verify_status,m_verify_method,m_verify_note,m_verify_at,m_profile_updated_at,m_profile_reviewed_at,m_referrer_name,m_referrer_major,m_verify_photo_path,m_legacy_school_path,m_birth_year,m_birth_month,m_birth_day,m_birth_op,m_extra_instruments';
  /* 2026-12-22(v=20261222c) — 레슨 신청 유입 경로(관리자 전용).
     t_bbs_type_formail.bd_referral_source 컬럼은 마이그레이션(ln_referral_source_20261222c.sql)로 추가한다.
     컬럼이 아직 없는 DB에서도 목록이 깨지지 않게: 컬럼 포함 조회가 실패하면(400) 컴럼 없이 다시 받는다.
     이 값은 #/admin 안에서만 쓰고 공개 화면(#/lessons·상세·#/respond 등)에는 절대 내보내지 않는다. */
  const LESSON_LIST_SELECT_BASE = 'bd_idx,bd_writer,bd_cell,bd_cell_digits,bd_kakao_id,bd_email,bd_addr_1,bd_addr_2,bd_post_1,bd_subject_1,bd_subject_kind_1,bd_subject_2,bd_subject_kind_2,bd_etc,bd_etc_data,bd_reg_date,bd_hope_day,bd_lesson_cnt,bd_lesson_min,bd_scholarship,bd_hope_place,bd_lesson_form,bd_sex,bd_hidden,bd_stage,bd_inst_owned,bd_start_when,bd_selected_teacher,bd_companion_yn,bd_companion_note,bd_admin_memo';
  /* 2027-01-02 — 신청 완료 화면 ‘추가 상담 정보’(bd_extra_info)는 목록·상세에서만 읽는다.
     컬럼이 아직 없는 DB에서도 목록이 깨지지 않게: 컬럼 포함 조회가 실패하면(400) 컴럼 없이 다시 받는다. */
  const LESSON_LIST_SELECT = LESSON_LIST_SELECT_BASE + ',bd_referral_source,bd_extra_info';
  let lessonReferralCol = null;   /* null=아직 모름 · true=있음 · false=없음(마이그레이션 전) */
  const REFERRAL_CHANNELS = ['네이버 검색', '네이버 블로그', '인스타그램', '당근마켓', '지인 추천', '구글 검색', '카페·커뮤니티', '기타'];
  function referralChannelOf(v) {
    const s = String(v == null ? '' : v).trim();
    if (!s) return '';
    const i = s.indexOf(':');
    return (i > 0 ? s.slice(0, i) : s).trim();
  }
  function referralLabelOf(v) {
    const s = String(v == null ? '' : v).trim();
    return s || '';
  }

  /* ---------- 신청 완료 화면 추가 상담 정보 (2027-01-02) ----------
     t_bbs_type_formail.bd_extra_info(jsonb) — 완료 화면 1탭 질문 5개 + 선택 메모.
     저장된 항목만 보여 주고, 하나도 없으면 ‘미입력’으로 표시한다. */
  const EXTRA_KEYS = [
    ['experience', '악기 경험'], ['timing', '희망 시작 시기'], ['owned', '악기 보유'],
    ['gender', '선생님 성별 선호'], ['place', '방문 여부'], ['memo', '레슨 목적·메모'],
  ];
  function extraInfoOf(v) {
    let o = v;
    if (typeof o === 'string') { try { o = JSON.parse(o); } catch (e) { return {}; } }
    if (!o || typeof o !== 'object' || Array.isArray(o)) return {};
    const out = {};
    EXTRA_KEYS.forEach((k) => {
      const t = String(o[k[0]] == null ? '' : o[k[0]]).trim();
      if (t) out[k[0]] = t;
    });
    return out;
  }
  function extraSummaryText(x) {
    return EXTRA_KEYS.filter((k) => x && x[k[0]]).map((k) => k[1] + ': ' + x[k[0]]).join(' · ');
  }
  function extraInfoFieldsHtml(r) {
    const x = extraInfoOf(r && r.bd_extra_info);
    if (!Object.keys(x).length) return field('추가 상담 정보', '<span class="adm-dim">미입력</span>');
    return EXTRA_KEYS.filter((k) => x[k[0]]).map((k) => field(k[1], esc(x[k[0]]))).join('');
  }

  /* ---------- 레슨별 선생님 지원(댓글·홈페이지 직접 지원) 집계 ----------
     목록 카드에 ‘지원 N’ 배지를 바로 띄우기 위해, 댓글은 글번호만 한 번에 받아 세고
     상세 내역(작성자·내용·일시)은 카드를 펼칠 때 그때 한 건씩 불러온다.
     집계는 state 밖에 두어 필터를 초기화해도 다시 받지 않는다. */
  let lessonSupport = null;          /* { comments: {글번호: 개수}, web: {글번호: 개수} } */
  let lessonSupportPromise = null;
  const lessonActCache = {};         /* 글번호 → { c: [댓글], w: [웹 지원] } */
  const lessonActOpen = {};          /* 글번호 → true (펼친 카드) */

  function loadLessonSupport() {
    if (lessonSupport) return Promise.resolve(lessonSupport);
    if (lessonSupportPromise) return lessonSupportPromise;
    lessonSupportPromise = Promise.all([
      apiGetAll('t_bbs_comment', ['select=bd_idx', 'bm_bbs_code=eq.8', 'order=bc_idx.asc']),
      apiGetAll('ln_match_candidates', ['select=lesson_no', 'apply_source=eq.web', 'order=id.asc']),
    ]).then((parts) => {
      const comments = {};
      const web = {};
      (parts[0] || []).forEach((c) => { const k = String(c.bd_idx); comments[k] = (comments[k] || 0) + 1; });
      (parts[1] || []).forEach((c) => { const k = String(c.lesson_no); web[k] = (web[k] || 0) + 1; });
      lessonSupport = { comments: comments, web: web };
      return lessonSupport;
    }).catch((err) => {
      lessonSupportPromise = null;   /* 다음 새로고침 때 다시 시도 */
      throw err;
    });
    return lessonSupportPromise;
  }

  /* 지원 개수 — 공개 레슨 목록의 ‘선생님 지원 N명’과 같은 기준(레거시 댓글 + 웹 지원) */
  function supportOf(id) {
    if (!lessonSupport) return null;
    const k = String(id);
    const c = lessonSupport.comments[k] || 0;
    const w = lessonSupport.web[k] || 0;
    return { c: c, w: w, n: c + w };
  }

  const SIDO = [
    { key: '서울', aliases: ['서울'] }, { key: '부산', aliases: ['부산'] }, { key: '대구', aliases: ['대구'] },
    { key: '인천', aliases: ['인천'] }, { key: '광주', aliases: ['광주광역시'] }, { key: '대전', aliases: ['대전'] },
    { key: '울산', aliases: ['울산'] }, { key: '세종', aliases: ['세종'] }, { key: '경기', aliases: ['경기'] },
    { key: '강원', aliases: ['강원'] }, { key: '충북', aliases: ['충북', '충청북'] }, { key: '충남', aliases: ['충남', '충청남'] },
    { key: '전북', aliases: ['전북', '전라북'] }, { key: '전남', aliases: ['전남', '전라남'] }, { key: '경북', aliases: ['경북', '경상북'] },
    { key: '경남', aliases: ['경남', '경상남'] }, { key: '제주', aliases: ['제주'] },
  ];
  const BROAD_RE = /전지역|전체|전국|협의|무관|상관\s*없|어디든|어디나|전부/;
  const GENERIC_BROAD_RE = /지역\s*협의|협의\s*가능|전국|어디든|어디나|상관\s*없|지역\s*무관/;
  const nz = (v) => String(v == null ? '' : v).toLowerCase().replace(/[\s·.\-_,/()\[\]]/g, '');

  /* ---------- 2026 표준 시·군·구 (관리자 #/admin 구·군 필터) 매칭 ----------
     2026-12-22 제이(@jei338) 요청 — 구·군 드롭다운을 data.js 의 2026년 표준 목록(LN.stdDistricts)으로 바꾸고,
     기존 DB의 약칭·옛 지명·동네 이름이 새 구명으로도 검색되게 매핑한다.
     · 시·도를 먼저 구분한다: 선생님은 m_sido_1(없으면 본문), 레슨은 주소 본문의 시·도 토큰.
       시·도 토큰 뒤에 이어지는 지역 문자열만 그 시·도의 구·군 후보로 본다 → 타 시·도 '중구/서구/동구' 오매칭 방지.
     · 2026 개편: 인천 옛 중구(내륙)→제물포구 / 옛 중구(영종)→영종구, 옛 동구→제물포구,
       옛 서구(남부)→서해구 / 옛 서구(북부)→검단구. 옛 중구·서구만 적힌 기록은 두 구 모두에 매칭한다.
       화성시는 옛 '화성시'만 적힌 기록을 만세·효행·병점·동탄 4개 구 모두에 매칭한다. */
  const STD_DISTRICTS = (window.LN && window.LN.stdDistricts) || {};
  const SIGUNGU_NO_BASE = ['동안', '수정', '단원', '상당', '서원', '청원', '동남', '서북'];
  const SIGUNGU_TOKEN_BLOCK_NEXT = { '장안': ['면', '읍'] };
  const SIGUNGU_ALIAS_CFG = {
    인천: {
      '미추홀구': { tokens: ['남구'] },
      '제물포구': { tokens: ['제물포', '신포', '연안', '신흥', '도원', '율목', '동인천', '개항', '만석', '화수', '화평', '송현', '송림', '금창', '북성', '월미'], old: ['동구'], sharedOld: ['중구'], pair: '인천-중구' },
      '영종구': { tokens: ['영종', '운서', '용유', '무의', '을왕', '인천공항', '공항신도시'], sharedOld: ['중구'], pair: '인천-중구' },
      '서해구': { tokens: ['서해', '검암', '경서', '연희동', '청라', '가정동', '신현', '원창', '석남', '가좌'], sharedOld: ['서구'], pair: '인천-서구' },
      '검단구': { tokens: ['검단', '불로', '대곡', '원당', '당하', '오류', '왕길', '마전', '아라'], sharedOld: ['서구'], pair: '인천-서구' },
    },
    경기: {
      '화성시 만세구': { tokens: ['만세', '향남', '우정', '마도', '송산', '서신', '팔탄', '양감', '새솔', '남양읍', '장안면'] },
      '화성시 효행구': { tokens: ['효행', '봉담', '매송', '비봉', '정남', '기배'] },
      '화성시 병점구': { tokens: ['병점'] },
      '화성시 동탄구': { tokens: ['동탄'] },
      '성남시 분당구': { tokens: ['분당'] },
      '성남시 수정구': { tokens: ['수정구'] },
      '고양시 일산동구': { tokens: ['일산동'] },
      '고양시 일산서구': { tokens: ['일산서'] },
    },
    경남: {
      '창원시 마산합포구': { tokens: ['마산합포'], sharedOld: ['마산'], pair: '창원-마산' },
      '창원시 마산회원구': { tokens: ['마산회원'], sharedOld: ['마산'], pair: '창원-마산' },
    },
  };
  const SIGUNGU_RULES = (function buildSigunguRules() {
    const out = {};
    Object.keys(STD_DISTRICTS).forEach((sido) => {
      const map = {};
      (STD_DISTRICTS[sido] || []).forEach((opt) => {
        const m = /^(\S+시)\s+(\S+구)$/.exec(opt);
        const city = m ? m[1] : '';
        const gu = m ? m[2] : opt;
        const base = gu.replace(/(구|군|시)$/, '');
        const tokens = [opt, gu];
        if (base.length >= 2 && SIGUNGU_NO_BASE.indexOf(base) < 0) tokens.push(base);
        map[opt] = { opt: opt, sido: sido, city: city, gu: gu, base: base, tokens: tokens, sharedOld: [], pair: '' };
      });
      const cfg = SIGUNGU_ALIAS_CFG[sido] || {};
      Object.keys(cfg).forEach((opt) => {
        const r = map[opt];
        if (!r) return;
        const c = cfg[opt];
        (c.tokens || []).forEach((t) => { if (r.tokens.indexOf(t) < 0) r.tokens.push(t); });
        (c.old || []).forEach((t) => { if (r.tokens.indexOf(t) < 0) r.tokens.push(t); });
        if (c.sharedOld) r.sharedOld = c.sharedOld.slice();
        if (c.pair) r.pair = c.pair;
      });
      out[sido] = map;
    });
    return out;
  })();

  function flatArea(v) {
    return String(v == null ? '' : v).toLowerCase().replace(/[^0-9a-z가-힣]+/g, ' ').replace(/\s+/g, ' ').trim();
  }
  let ATTACHED_HEADS = null;
  function attachedHeadOk(head) {
    if (!head) return false;
    if (!ATTACHED_HEADS) {
      ATTACHED_HEADS = {};
      SIDO.forEach((d) => { ATTACHED_HEADS[d.key] = 1; (d.aliases || []).forEach((a) => { ATTACHED_HEADS[a] = 1; }); });
      Object.keys(STD_DISTRICTS).forEach((sido) => {
        (STD_DISTRICTS[sido] || []).forEach((o) => {
          const m = /^(\S+시)\s+/.exec(o);
          const c = m ? m[1] : o;
          ATTACHED_HEADS[c] = 1;
          ATTACHED_HEADS[c.replace(/(시|군|구)$/, '')] = 1;
        });
      });
    }
    return !!ATTACHED_HEADS[head];
  }
  /* 한 토큰이 붙어 있는 다른 지명의 꼬리인지 확인 — '강남구'의 '남구', '강북구'의 '북구', '남동구'의 '동구',
     '달서구'의 '서구', '일산동구'의 '동구'처럼 다른 이름에 붙은 2자 구명은 매칭하지 않는다.
     '인천서구'·'포항남구'처럼 시·도/시 이름에 바로 붙은 표기는 허용한다. */
  function tokenBlocked(flat, tok, i) {
    const prev = i > 0 ? flat[i - 1] : '';
    const next = flat[i + tok.length] || '';
    const hangul = (ch) => !!ch && /[가-힣]/.test(ch);
    if (tok.length <= 2 && /(구|군|시)$/.test(tok) && hangul(prev)) {
      let j = i - 1;
      while (j > 0 && hangul(flat[j - 1])) j--;
      const head = flat.slice(j, i);
      if (!attachedHeadOk(head)) return true;
    }
    const bn = SIGUNGU_TOKEN_BLOCK_NEXT[tok];
    if (bn && next && bn.indexOf(next) >= 0) return true;
    return false;
  }
  function tokenHit(flat, tok) {
    if (!tok) return false;
    let from = 0, i;
    while ((i = flat.indexOf(tok, from)) >= 0) {
      if (!tokenBlocked(flat, tok, i)) return true;
      from = i + 1;
    }
    return false;
  }
  /* 본문에서 시·도 토큰이 나오는 위치 — '광주'는 경기 '광주시'와 구분(광주(?!시)), 전남광주통합특별시는 전남으로 */
  function sidoRefs(raw) {
    const s = String(raw == null ? '' : raw);
    const lower = s.toLowerCase();
    const hits = [];
    SIDO.forEach((d) => {
      if (d.key === '광주') {
        const re = /(?<!전남)광주(?!\s*시)/g;
        let m;
        while ((m = re.exec(s))) hits.push({ key: '광주', idx: m.index, len: m[0].length });
        return;
      }
      const seen = {};
      (d.aliases || [d.key]).forEach((a) => {
        if (!a || seen[a]) return;
        seen[a] = 1;
        let from = 0, i;
        while ((i = lower.indexOf(a, from)) >= 0) { hits.push({ key: d.key, idx: i, len: a.length }); from = i + a.length; }
      });
    });
    hits.sort((a, b) => a.idx - b.idx || b.len - a.len || (a.key < b.key ? -1 : 1));
    const out = [];
    hits.forEach((h) => {
      const last = out[out.length - 1];
      if (last && h.idx < last.idx + last.len) return;
      out.push(h);
    });
    return out;
  }
  function splitAreaChunks(raw) {
    return String(raw == null ? '' : raw).split(/[|,/\n;·]+/).map((s) => s.trim()).filter(Boolean);
  }
  function attributeChunks(chunks, defaultSido) {
    const map = {};
    const push = (k, txt) => { if (!k || !String(txt || '').trim()) return; (map[k] = map[k] || []).push(txt); };
    let last = '';
    chunks.forEach((ch) => {
      const refs = sidoRefs(ch);
      if (!refs.length) { push(defaultSido || last, ch); return; }
      const head = ch.slice(0, refs[0].idx).trim();
      if (head) push(defaultSido || last, head);
      refs.forEach((r, i) => {
        const end = i + 1 < refs.length ? refs[i + 1].idx : ch.length;
        push(r.key, ch.slice(r.idx, end));
        last = r.key;
      });
    });
    return map;
  }
  function teacherOwnSido(x) {
    const raw = String((x && x.m_sido_1) || '').trim();
    if (!raw) return '';
    const refs = sidoRefs(raw);
    return refs.length ? refs[0].key : '';
  }
  function teacherSidoText(x, sidoKey) {
    if (!sidoKey) return '';
    const own = teacherOwnSido(x);
    const map = {};
    const push = (k, txt) => { if (!k || !String(txt || '').trim()) return; (map[k] = map[k] || []).push(txt); };
    const guRaw = [x.m_sigungu_1, x.m_sigungu_2, x.m_sigungu_3].map((v) => String(v == null ? '' : v).trim()).filter(Boolean).join(' , ');
    if (own && guRaw) push(own, guRaw);
    const restRaw = [x.m_lesson_addr, x.m_addr_1, x.m_addr_2, x.m_introduction, x.m_etc].map((v) => String(v == null ? '' : v).trim()).filter(Boolean).join(' | ');
    const parsed = attributeChunks(splitAreaChunks(restRaw), own);
    Object.keys(parsed).forEach((k) => push(k, parsed[k].join(' | ')));
    return (map[sidoKey] || []).join(' | ');
  }
  function lessonSidoText(x, sidoKey) {
    if (!sidoKey) return '';
    const raw = [x.bd_addr_1, x.bd_addr_2].map((v) => String(v == null ? '' : v).trim()).filter(Boolean).join(' | ');
    const parsed = attributeChunks(splitAreaChunks(raw), '');
    return (parsed[sidoKey] || []).join(' | ');
  }
  function sigunguRule(sido, val) {
    const map = SIGUNGU_RULES[sido];
    return map ? map[val] || null : null;
  }
  function citySiblings(rule) {
    if (!rule || !rule.city) return [];
    const map = SIGUNGU_RULES[rule.sido] || {};
    return Object.keys(map).map((k) => map[k]).filter((r) => r !== rule && r.city === rule.city);
  }
  function pairSiblings(rule) {
    if (!rule || !rule.pair) return [];
    const map = SIGUNGU_RULES[rule.sido] || {};
    return Object.keys(map).map((k) => map[k]).filter((r) => r !== rule && r.pair === rule.pair);
  }
  function sigunguOptionHit(sido, val, flat) {
    if (!val) return true;
    if (!flat) return false;
    const rule = sigunguRule(sido, val);
    if (!rule) {
      const n = nz(val);
      return !!n && flat.replace(/\s+/g, '').indexOf(n) >= 0;
    }
    const hitTokens = (r) => r.tokens.some((t) => tokenHit(flat, flatArea(t)));
    if (hitTokens(rule)) return true;
    /* 옛 이름이 두 구로 나뉜 경우(인천 중구→제물포/영종, 서구→서해/검단, 창원 마산→합포/회원):
       옛 이름만 있으면 두 구 모두에, 동네 이름으로 한쪽이 분명하면 그 구에만 매칭 */
    if (rule.sharedOld.length && rule.sharedOld.some((t) => tokenHit(flat, flatArea(t)))) {
      if (!pairSiblings(rule).some(hitTokens)) return true;
    }
    /* 일반구가 있는 시: '화성시'처럼 시 이름만 적힌 기록은 그 시의 모든 구 옵션에 매칭 */
    if (rule.city && tokenHit(flat, flatArea(rule.city))) {
      if (!citySiblings(rule).some(hitTokens)) return true;
    }
    return false;
  }

  function sidoDef(key) {
    for (let i = 0; i < SIDO.length; i++) if (SIDO[i].key === key) return SIDO[i];
    return { key: key, aliases: [key] };
  }
  function sidoTextHit(text, key) {
    const raw = String(text || '');
    if (key === '광주') return /광주(?!\s*시)/.test(raw);
    return sidoDef(key).aliases.some((a) => raw.indexOf(a) >= 0);
  }
  function residentSido(x, key) {
    const row = nz(x.m_sido_1);
    if (!row) return false;
    if (row === nz(key)) return true;
    return key !== '광주' && row.indexOf(nz(key)) === 0;
  }
  function teacherAreaText(x) {
    return [x.m_sido_1, x.m_sigungu_1, x.m_sigungu_2, x.m_sigungu_3, x.m_addr_1, x.m_addr_2, x.m_lesson_addr, x.m_introduction, x.m_etc]
      .map((v) => (v == null ? '' : String(v).trim())).filter(Boolean).join(' | ');
  }
  function prepareTeacher(x) {
    x._areaRaw = teacherAreaText(x);
    x._areaNorm = nz(x._areaRaw);
    x._qNorm = nz([x.m_name, x.m_user_id, x.m_kakao_id, x.m_email, x.m_cell_digits, x.m_addr_1, x.m_addr_2, x.m_sido_1, x.m_sigungu_1, x.m_instrument_name, x.m_major_1, x.m_major_2, x.m_major_3, x.m_school_1, x.m_school_2, x.m_school_3, teacherSubject(x), extraInstrumentsOf(x).join(' ')].filter(Boolean).join(' '));
    return x;
  }
  /* 레슨 가능한 추가 악기(선택·중복 선택) — t_member.m_extra_instruments(text[]) */
  function extraInstrumentsOf(x) {
    const v = x && x.m_extra_instruments;
    return Array.isArray(v) ? v.filter(Boolean) : [];
  }
  /* 최근 24시간 내 새로 등록한 선생님 (가입일 m_access_date 기준) */
  function isNewTeacher(x) {
    const raw = x && x.m_access_date ? String(x.m_access_date).replace(' ', 'T') : '';
    if (!raw) return false;
    const d = new Date(raw);
    if (isNaN(d.getTime())) return false;
    return (Date.now() - d.getTime()) < 24 * 60 * 60 * 1000;
  }
  /* 예시/샘플 글 구분: bd_admin_memo 에 [예시/샘플 글] 이 적혀 있으면 관리자 화면에서만 배지 표시 */
  function isSampleLesson(x) {
    const memo = String((x && x.bd_admin_memo) || '');
    return memo.indexOf('[예시') >= 0 || memo.indexOf('샘플') >= 0;
  }

  function prepareLesson(x) {
    x._areaRaw = [x.bd_addr_1, x.bd_addr_2].filter(Boolean).join(' | ');
    x._areaNorm = nz(x._areaRaw);
    x._qNorm = nz([x.bd_writer, x.bd_cell, x.bd_cell_digits, x.bd_kakao_id, x.bd_email, x.bd_addr_1, x.bd_addr_2, x.bd_etc_data, lessonSubject(x)].filter(Boolean).join(' '));
    return x;
  }

  function sidoHit(x, key) { return residentSido(x, key) || sidoTextHit(x._areaRaw, key); }
  function sigunguHit(x, val, sidoKey, kind) {
    if (!val) return true;
    const lesson = kind === 'lesson';
    let S = sidoKey || '';
    if (!S) S = lesson ? state.lesson.sido : (state.teacher.sido || teacherOwnSido(x));
    if (!S && lesson) { const refs = sidoRefs(String(x.bd_addr_1 || '')); if (refs.length) S = refs[0].key; }
    if (!S) return false;
    const text = lesson ? lessonSidoText(x, S) : teacherSidoText(x, S);
    return sigunguOptionHit(S, val, flatArea(text));
  }
  function dongHit(x, kw) {
    const n = nz(kw);
    return !n || (x._areaNorm || '').indexOf(n) >= 0;
  }
  function regionHitTeacher(x) {
    const s = state.teacher;
    if (!s.sido && !s.sigungu && !s.dong) return true;
    const sidoOk = !s.sido || sidoHit(x, s.sido);
    const broad = !!s.includeBroad && BROAD_RE.test(x._areaRaw || '');
    const generic = broad && GENERIC_BROAD_RE.test(x._areaRaw || '');
    if (!sidoOk && !generic) return false;
    if (!s.sigungu && !s.dong) return sidoOk || generic;
    const precise = sidoOk && (!s.sigungu || sigunguHit(x, s.sigungu, s.sido, 'teacher')) && (!s.dong || dongHit(x, s.dong));
    return precise || broad;
  }
  function codeKindHit(x, val, fromLesson) {
    if (!val) return true;
    const bits = String(val).split(':');
    const s = Number(bits[0]);
    const k = Number(bits[1]);
    const group = KIND_GROUPS[val];
    const s1 = Number(fromLesson ? x.bd_subject_1 : x.m_subject_1);
    const k1 = Number(fromLesson ? x.bd_subject_kind_1 : x.m_subject_kind_1);
    const s2 = Number(fromLesson ? x.bd_subject_2 : x.m_subject_2);
    const k2 = Number(fromLesson ? x.bd_subject_kind_2 : x.m_subject_kind_2);
    if (group) {
      if ((s1 === group.s && group.kinds.indexOf(k1) >= 0) || (s2 === group.s && group.kinds.indexOf(k2) >= 0)) return true;
    } else if ((s1 === s && k1 === k) || (s2 === s && k2 === k)) return true;
    const lbl = API.kindLabel(s, k);
    if (!lbl) return false;
    const names = API.parseNames(x.bd_etc_data);
    const text = fromLesson
      ? [names.subject_name1, names.subject_name2].filter(Boolean).join(' ')
      : [x.m_instrument_name, /^(리코더|오카리나|칼림바|단소|우쿨렐레)$/.test(lbl) ? [x.m_major_2, x.m_major_3, x.m_major_1, x.m_introduction, x.m_etc].filter(Boolean).join(' ') : '', extraInstrumentsOf(x).join(' ')].filter(Boolean).join(' ');
    return nz(text).indexOf(nz(lbl)) >= 0;
  }
  function eduHit(x, v) {
    const t = Number(x.m_teacher_type || 0);
    if (v === 'college') return t >= 2 && t <= 4;
    if (v === 'grad') return t === 3 || t === 4;
    return true;
  }
  function targetHit(x, v) {
    const st = String(x.m_lesson_student || '');
    const style = String(x.m_lesson_style || '');
    if (v === 'kid') return /유아|초/.test(st);
    if (v === 'teen') return /중|고/.test(st);
    if (v === 'adult') return /성인/.test(st);
    if (v === 'exam') return /입시|유학/.test(style);
    return true;
  }
  function isInactive(x) { return Number(x.m_lesson_yn) !== 1; }
  /* ── 전공 인증 ‘서류 검토 대기’ (2026-12-06) ──
     서류 사진(m_verify_photo_path)이 실제로 올라와 있고, 인증 배지가 아직 없는 선생님만.
     카톡·웨메일·영상 링크 신청처럼 사진이 없는 건과 탈퇴회원은 제외합니다. */
  function hasVerifyDoc(x) { return !!String(x && x.m_verify_photo_path ? x.m_verify_photo_path : '').trim(); }
  function isWithdrawn(x) {
    const st = String((x && x.m_status) || '');
    return st === '탈퇴' || st === '탈퇴요청';
  }
  function verifyQueueRow(x) { return hasVerifyDoc(x) && x.m_verified !== true && !isWithdrawn(x); }
  /* ── 프로필 현행화 (2026-12-10) ──
     m_profile_updated_at: 선생님이 현행화 링크에서 저장했거나 관리자가 공개 전환한 시각.
     값이 있으면 ‘현행화 완료’, 그중 인증 배지가 없으면 ‘현행화 완료 · 미인증’. */
  function hasProfileUpdate(x) { return !!String((x && x.m_profile_updated_at) || '').trim(); }
  /* ── 관리자 ‘현행화 확인 완료’ (2026-12-15 제이(@jei338) 요청) ──
     m_profile_reviewed_at: 관리자가 [현행화 확인 완료]를 누른 시각(ln_admin_mark_profile_reviewed).
     · 미확인 = 현행화는 했는데(updated 있음) 확인 시각이 없거나, 확인 뒤에 선생님이 다시 저장해
                m_profile_updated_at 이 더 뒤인 경우 → 확인 버튼을 다시 눌러 정리한다. */
  function hasProfileReviewed(x) { return !!String((x && x.m_profile_reviewed_at) || '').trim(); }
  function profileReviewedTime(x) {
    const d = profDate(x && x.m_profile_reviewed_at);
    return d ? d.getTime() : 0;
  }
  function isProfileUnreviewed(x) {
    if (!hasProfileUpdate(x)) return false;
    if (!hasProfileReviewed(x)) return true;
    return profileTime(x) > profileReviewedTime(x);
  }
  /* timestamptz 문자열(예: 2026-12-10T09:20:00+00:00)을 Date로 — 오프셋이 '+00'·'+0000'·'Z' 어느 표기여도
     같은 순간으로 읽도록 직접 풀어 센다(브라우저마다 처리하는 표기가 달라 Date.parse만 믿지 않는다). */
  function profDate(v) {
    const s = String(v || '').trim();
    if (!s) return null;
    const m = /^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{2}):(\d{2})(?::(\d{2}))?)?\s*(Z|[+-]\d{2}(?::?\d{2})?)?$/.exec(s);
    if (!m) {
      const d = new Date(s);
      return isNaN(d.getTime()) ? null : d;
    }
    let ms = Date.UTC(+m[1], +m[2] - 1, +m[3], +(m[4] || 0), +(m[5] || 0), +(m[6] || 0));
    const tz = m[7] || '';
    if (tz && tz !== 'Z') {
      const body = tz.slice(1).replace(':', '');
      const off = Number(body.slice(0, 2)) * 60 + Number(body.slice(2, 4) || 0);
      ms -= (tz[0] === '-' ? -1 : 1) * off * 60000;
    }
    return new Date(ms);
  }
  function profileTime(x) {
    const d = profDate(x && x.m_profile_updated_at);
    return d ? d.getTime() : 0;
  }
  /* 배지·상세용 한국 날짜 표기 — 2026-12-10 */
  function profDay(v) {
    const d = profDate(v);
    if (!d) return '-';
    const k = new Date(d.getTime() + 9 * 3600 * 1000);
    return k.getUTCFullYear() + '-' + ('0' + (k.getUTCMonth() + 1)).slice(-2) + '-' + ('0' + k.getUTCDate()).slice(-2);
  }
  /* 배지용 짧은 표기 — 올해면 2026-12-10 → 12.10, 해가 다르면 25.12.30 처럼 연도까지 */
  function profShort(v) {
    const day = profDay(v);
    if (day === '-') return '';
    const now = kstToday();
    if (Number(day.slice(0, 4)) === now.y) return day.slice(5).replace('-', '.');
    return day.slice(2).replace(/-/g, '.');
  }
  /* 구 홈페이지 학력·경력 서류 (m_legacy_school_path) — Step 2 인증 서류(m_verify_photo_path)와 별개 */
  function hasLegacyDoc(x) { return !!String((x && x.m_legacy_school_path) || '').trim(); }
  function teacherMatches(x) {
    const s = state.teacher;
    if (s.status === 'active' && isInactive(x)) return false;
    if (s.status === 'inactive' && !isInactive(x)) return false;
    if (s.status && s.status !== 'active' && s.status !== 'inactive' && String(x.m_status || '활성') !== String(s.status)) return false;
    if (s.sex && Number(x.m_sex) !== Number(s.sex)) return false;
    if (s.subject && !(Number(x.m_subject_1) === Number(s.subject) || Number(x.m_subject_2) === Number(s.subject))) return false;
    if (s.kind && !codeKindHit(x, s.kind, false)) return false;
    if (s.verified === 'y' && x.m_verified !== true) return false;
    if (s.verified === 'n' && x.m_verified === true) return false;
    if (s.verified === 'queue' && !verifyQueueRow(x)) return false;
    if (s.prof === 'done' && !hasProfileUpdate(x)) return false;
    /* 2026-12-15 — 현행화 완료 중 관리자가 아직 확인하지 않은(또는 확인 뒤 다시 고친) 선생님만 */
    if (s.prof === 'unreviewed' && !isProfileUnreviewed(x)) return false;
    if (s.prof === 'done_unverified' && !(hasProfileUpdate(x) && x.m_verified !== true)) return false;
    /* 2026-12-13 제이(@jei338) 요청 — 아직 현행화하지 않은 선생님만 (m_profile_updated_at 이 빈값) */
    if (s.prof === 'undone' && hasProfileUpdate(x)) return false;
    if (s.career && Number(x.m_career || 0) < Number(s.career)) return false;
    if (s.edu && !eduHit(x, s.edu)) return false;
    if (s.target && !targetHit(x, s.target)) return false;
    if (s.q) {
      const n = nz(s.q);
      if ((x._qNorm || '').indexOf(n) < 0) {
        const c = API.codesFor(clean(s.q));
        const hit = c && ((Number(x.m_subject_1) === c.s && Number(x.m_subject_kind_1) === c.k) || (Number(x.m_subject_2) === c.s && Number(x.m_subject_kind_2) === c.k));
        if (!hit) return false;
      }
    }
    return regionHitTeacher(x);
  }
  function lessonSigungu(x) {
    const toks = String(x.bd_addr_1 || '').trim().split(/\s+/);
    for (let i = 0; i < toks.length; i++) {
      if (/(시|군|구)$/.test(toks[i]) && toks[i].length <= 8) return toks[i];
    }
    return '';
  }
  function lessonMatches(x) {
    const s = state.lesson;
    if (s.status === '숨김') { if (!x.bd_hidden) return false; }
    else if (s.status && statusOf(x) !== (s.status === '대기' ? '대기' : s.status)) return false;
    if (s.sex && Number(x.bd_sex) !== Number(s.sex)) return false;
    if (s.subject && !(Number(x.bd_subject_1) === Number(s.subject) || Number(x.bd_subject_2) === Number(s.subject))) return false;
    if (s.kind && !codeKindHit(x, s.kind, true)) return false;
    if (s.q && (x._qNorm || '').indexOf(nz(s.q)) < 0) return false;
    if (s.sido && !sidoTextHit(x._areaRaw, s.sido)) return false;
    if (s.sigungu && !sigunguHit(x, s.sigungu, s.sido, 'lesson')) return false;
    return true;
  }
  function teacherFilterActive() {
    const s = state.teacher;
    return !!(s.q || s.status || s.verified || s.prof || s.sex || s.subject || s.kind || s.sido || s.sigungu || s.dong || s.career || s.edu || s.target);
  }
  function lessonFilterActive() {
    const s = state.lesson;
    return !!(s.q || s.status || s.sex || s.subject || s.kind || s.sido || s.sigungu);
  }

  function memberParams() {
    const s = state.member;
    const p = ['select=m_user_no,m_user_id,m_name,m_sex,m_cell_1,m_cell_2,m_cell_3,m_cell_digits,m_kakao_id,m_email,m_addr_1,m_addr_2,m_post_1,m_visit_date,m_access_date,m_lesson_yn,m_birth_year,m_birth_month,m_birth_day,m_teacher_type,m_subject_1,m_subject_kind_1,m_instrument_name'];
    const q = searchGroup(['m_name', 'm_user_id', 'm_cell_digits', 'm_kakao_id', 'm_email', 'm_addr_1'], s.q);
    if (q) p.push(q);
    p.push('order=m_visit_date.desc.nullslast,m_user_no.desc');
    return p;
  }

  /* ---------- formatters ---------- */
  function phoneOf(r, keys) {
    const v = keys.map((k) => String(r[k] == null ? '' : r[k]).trim()).filter(Boolean);
    if (!v.length) return '';
    if (v.length >= 3 && v[0].length <= 3) return v.slice(0, 3).join('-');
    return v.join('-');
  }
  function lessonSubject(r) {
    const names = API.parseNames(r.bd_etc_data);
    const a = names.subject_name1 || API.instrumentLabel(r.bd_subject_1, r.bd_subject_kind_1);
    const b = names.subject_name2 || (r.bd_subject_2 ? API.instrumentLabel(r.bd_subject_2, r.bd_subject_kind_2) : '');
    return [a, b].filter(Boolean).join(' / ') || '과목 미기재';
  }
  function teacherSubject(r) {
    const a = r.m_instrument_name || API.instrumentLabel(r.m_subject_1, r.m_subject_kind_1);
    const b = r.m_subject_2 ? API.kindLabel(r.m_subject_2, r.m_subject_kind_2) : '';
    return [a, b].filter(Boolean).join(' / ') || '과목 미기재';
  }
  /* 레슨 가능 지역(등록 시 입력한 값): 소개글에 저장된 지역 문구 + 시·군·구 + 동네 */
  function lessonAreaOf(r) {
    const one = (v) => String(v == null ? '' : v).replace(/\s+/g, ' ').trim();
    const intro = one(r.m_introduction);
    const parts = [];
    if (intro) {
      parts.push(intro);
    } else {
      const gu = [r.m_sigungu_1, r.m_sigungu_2, r.m_sigungu_3].map(one).filter(Boolean);
      const sido = one(r.m_sido_1);
      if (sido || gu.length) parts.push([sido, gu.join(', ')].filter(Boolean).join(' '));
    }
    const dong = one(r.m_lesson_addr);
    if (dong) parts.push(dong);
    return parts.join(' · ');
  }
  /* 학력 구분 + 출신학교(대학교·대학원) */
  function eduOf(r) {
    const t = Number(r.m_teacher_type || 0);
    const type = (t === 5 && r.m_edu_etc) ? String(r.m_edu_etc).trim() : API.label(API.TEACHER_TYPE, t);
    const clean = (v) => (API.eduClean ? API.eduClean(v) : String(v == null ? '' : v).trim());
    const schools = [r.m_school_2, r.m_school_3].map(clean).filter(Boolean);
    return { type: type || '', schools: schools, grade: schoolGradeText(r) };
  }
  /* 학년 표기: '3학년 (2026년 기준)' — 대학교 재학(1)·휴학(6)에서만 */
  function schoolGradeText(r) {
    const g = Number(r.m_school_grade || 0);
    if (!g) return '';
    const y = Number(r.m_grade_base_year || 0);
    return g + '학년' + (y ? ' (' + y + '년 기준)' : '');
  }
  /* 전공과목: 대학교 전공(m_major_2, 없으면 m_major_1) + 대학원 전공(m_major_3) + 전공 악기 */
  function majorOf(r) {
    const one = (v) => (API.eduClean ? API.eduClean(v) : String(v == null ? '' : v).replace(/\s+/g, ' ').trim());
    const major = one(r.m_major_2) || one(r.m_major_1);
    const grad = one(r.m_major_3);
    const instr = String(r.m_instrument_name || '').trim() || API.instrumentLabel(r.m_subject_1, r.m_subject_kind_1);
    return { major: major, grad: grad, instrument: instr || '' };
  }
  function cell2(main, sub, title) {
    return '<span class="adm-cell2"' + (title ? ' title="' + esc(title) + '"' : '') + '>' +
      '<b>' + esc(main) + '</b>' +
      (sub ? '<span>' + esc(sub) + '</span>' : '') + '</span>';
  }
  function statusOf(r) {
    /* 2026-12-06 예치금 폐지: 예전 데이터의 ‘예치금 대기’는 ‘방문상담 예정’으로 읽는다. */
    if (r && r.bd_stage === '예치금 대기') return '방문상담 예정';
    if (r && r.bd_stage && STATUS_CLASS[r.bd_stage]) return r.bd_stage;
    const v = (r && r.bd_etc && String(r.bd_etc).trim()) || '';
    if (v === '상담중') return '상담완료';
    if (v === '연결완료') return '완료';
    if (v === '보류') return '상담완료';
    return '신규문의';
  }
  function statusChip(s) {
    return '<span class="adm-st adm-' + (STATUS_CLASS[s] || 'wait') + '">' + esc(stageText(s)) + '</span>';
  }
  /* 레슨 목록 행에서 바로 쓰는 상태 변경 셀렉트 — 상세 화면과 같은 ln_admin_stage RPC 를 부른다 */
  /* 예전 데이터(‘예치금 대기’)처럼 지금 목록에 없는 단계가 저장돼 있어도 그 값을 보여 준다. */
  function statusListWith(cur) {
    return (cur && STATUS.indexOf(cur) < 0) ? STATUS.concat([cur]) : STATUS;
  }
  function inlineStatusSelect(cur, id) {
    return '<select class="input adm-inline-status" data-admin-action="status-set" data-id="' + esc(id) + '" aria-label="진행 상태 바로 변경" title="진행 상태 바로 변경">' +
      statusListWith(cur).map((st) => '<option value="' + esc(st) + '"' + (cur === st ? ' selected' : '') + '>' + esc(stageText(st)) + '</option>').join('') +
      '</select>';
  }
  function phoneLinks(phone) {
    if (!phone || phone === '-') return '<span class="adm-dim">-</span>';
    const tel = phone.replace(/[^0-9+]/g, '');
    return '<a class="adm-tel" href="tel:' + esc(tel) + '">' + esc(phone) + '</a>' +
      '<button class="adm-copy" type="button" data-admin-action="copy" data-copy="' + esc(phone) + '" aria-label="전화번호 복사">복사</button>';
  }
  function field(label, value) {
    return '<div class="adm-field"><dt>' + esc(label) + '</dt><dd>' + (value == null || value === '' ? '<span class="adm-dim">-</span>' : value) + '</dd></div>';
  }

  /* ---------- shell ---------- */
  function page() {
    const html =
      '<section class="adm-head"><div class="container">' +
        '<div class="adm-head-row">' +
          '<div><span class="adm-badge">ADMIN</span>' +
            '<h1>레슨나라 관리자 모드</h1>' +
            '<p>레슨 신청·선생님·회원 정보를 확인하고 처리 상태를 관리합니다. 관리자 계정으로 로그인한 경우에만 데이터가 표시됩니다.</p>' +
          '</div>' +
          '<div id="adm-who"></div>' +
        '</div>' +
      '</div></section>' +
      '<div class="page-body"><div class="container"><div id="admin-root"><div class="list-loading">불러오는 중…</div></div></div></div>';
    return { title: '관리자 — 레슨나라', html: html, after: function () { renderRoot(); } };
  }

  function renderRoot() {
    const root = document.getElementById('admin-root');
    if (!root) return;
    if (!session) {
      root.innerHTML = loginHtml();
      const who = document.getElementById('adm-who');
      if (who) who.innerHTML = '';
      /* 저장된 아이디가 있으면 비밀번호칸부터 바로 입력하게 한다 */
      const target = document.getElementById(savedEmail() ? 'adm-pw' : 'adm-email');
      if (target) setTimeout(() => target.focus({ preventScroll: true }), 80);
      return;
    }
    root.innerHTML = dashboardHtml();
    renderWho();
    paintCounts();
    switchTab(state.tab, true);
  }

  function renderWho() {
    const who = document.getElementById('adm-who');
    if (!who) return;
    who.innerHTML =
      '<span class="adm-who-mail">' + esc((session && session.email) || '') + '</span>' +
      '<button class="btn btn-ghost btn-sm adm-pwd-btn" type="button" data-admin-action="pwd-open">비밀번호 변경</button>' +
      /* 2026-12-18(v=20261218h) 제이 님 요청: [로그아웃]을 더 눈에 띄게 — 아이콘 + 크림 솔리드 알약 */
      '<button class="btn adm-logout-btn" type="button" data-admin-action="logout">' +
        '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><path d="m16 17 5-5-5-5"/><path d="M21 12H9"/></svg>' +
        '로그아웃</button>';
  }

  function loginHtml() {
    const saved = savedEmail() || state.loginEmail || '';
    return '<div class="adm-login">' +
      '<div class="adm-login-card">' +
        '<span class="adm-badge">ADMIN</span>' +
        '<h2>관리자 로그인</h2>' +
        '<p class="adm-login-desc">관리자 계정으로만 접속할 수 있습니다. 계정이 없으신가요? 관리자에게 문의해 주세요.</p>' +
        (state.error ? '<div class="adm-alert" role="alert">' + esc(state.error) + '</div>' : '') +
        '<form id="adm-login-form" autocomplete="on">' +
          '<label class="adm-label" for="adm-email">이메일</label>' +
          '<input class="input" id="adm-email" name="email" type="email" autocomplete="username" placeholder="lesson_nara@naver.com" value="' + esc(saved) + '" required />' +
          '<label class="adm-check adm-saveid"><input type="checkbox" id="adm-save-id"' + (savedEmail() ? ' checked' : '') + ' /> <span>아이디 저장</span></label>' +
          '<label class="adm-label" for="adm-pw">비밀번호</label>' +
          '<input class="input" id="adm-pw" name="password" type="password" autocomplete="current-password" placeholder="비밀번호" required />' +
          '<button class="btn btn-primary btn-block adm-login-btn" type="submit" id="adm-login-btn">로그인</button>' +
        '</form>' +
        '<p class="adm-login-foot">비밀번호를 잊으셨다면 관리자 메일로 문의해 주세요.</p>' +
      '</div>' +
    '</div>';
  }

  function dashboardHtml() {
    return '<div class="adm-summary" id="adm-summary">' +
        summaryCard('레슨 신청', 'lesson', 't_bbs_type_formail 총 건수') +
        summaryCard('대기 중', 'wait', '아직 처리하지 않은 신청', null, 'tab-pending') +
        summaryCard('서류 검토 대기', 'verify', '서류 확인 후 인증 승인', null, 'tab-verify-queue', '검토 대기만 보기 →') +
        summaryCard('현행화 완료', 'profile', '확인 안 한 현행화 완료', null, 'tab-profile-done', '미확인만 보기 →') +
        /* 2026-12-19 제이(@jei338) 요청 — 탈퇴요청 선생님 바로가기 */
        summaryCard('탈퇴요청', 'withdraw', '탈퇴 처리 대기 선생님', null, 'tab-withdraw', '탈퇴요청만 보기 →') +
        summaryCard('선생님', 'teacher', '공개 노출 선생님') +
        summaryCard('전체 회원', 'member', '가입 회원 전체') +
        summaryCard('오늘 방문자', 'visit', '누적 –명 · 어제 –명', 'adm-card-visit') +
      '</div>' +
      '<div class="adm-tabs" role="tablist" aria-label="관리자 메뉴">' +
        tabBtn('lessons', '레슨 신청 관리') +
        tabBtn('teachers', '선생님 관리') +
        /* 탈퇴요청 바로가기 탭 — 선생님 관리 탭에 ‘활동 구분: 탈퇴요청’ 필터를 걸어 연다 (2026-12-19) */
        '<button class="adm-tab adm-tab-withdraw" type="button" role="tab" id="adm-tab-withdraw" data-admin-action="tab-withdraw" aria-selected="false" aria-controls="adm-panel" aria-label="탈퇴요청 선생님만 보기">탈퇴요청 <span class="adm-tab-n" id="adm-tab-withdraw-n">(0)</span></button>' +
        tabBtn('match', '매칭·설정') +
        tabBtn('calendar', '📅 일정 캘린더') +
        tabBtn('members', '전체 회원') +
        tabBtn('sales', '💰 월 매출') +
        tabBtn('notices', '📌 공지사항') +
        /* 2027-01-02(v=20270102a) 제이(@jei338) 님 요청 — 알림톡 발송 내역 */
        tabBtn('atlog', '알림톡 발송 내역') +
      '</div>' +
      '<div id="adm-panel"></div>' +
      '<div id="adm-pwd"></div>';
  }

  function summaryCard(label, key, hint, cls, action, goText) {
    const inner = '<span class="adm-card-label">' + esc(label) + '</span>' +
      '<b class="adm-card-value" id="adm-count-' + key + '">–</b>' +
      '<span class="adm-card-hint" id="adm-count-' + key + '-hint">' + esc(hint) + '</span>';
    if (!action) return '<div class="adm-card' + (cls ? ' ' + cls : '') + '">' + inner + '</div>';
    return '<button class="adm-card is-clickable' + (cls ? ' ' + cls : '') + '" type="button" data-admin-action="' + esc(action) + '" aria-label="' + esc(label + ' 건만 보기') + '">' + inner +
      '<span class="adm-card-go" aria-hidden="true">' + esc(goText || '대기 건만 보기 →') + '</span></button>';
  }
  function tabBtn(key, label) {
    return '<button class="adm-tab" type="button" role="tab" data-admin-action="tab" data-tab="' + key + '" aria-selected="false">' + esc(label) + '</button>';
  }

  function paintCounts() {
    apiGet('t_bbs_type_formail', ['select=bd_idx', 'limit=1']).then((r) => setCount('lesson', r.total)).catch(() => {});
    apiGet('t_bbs_type_formail', ['select=bd_idx', 'limit=1', 'bd_stage=eq.' + enc('신규문의')]).then((r) => setCount('wait', r.total)).catch(() => {});
    apiGet('t_member', ['select=m_user_no', 'limit=1', 'm_lesson_yn=eq.1']).then((r) => setCount('teacher', r.total)).catch(() => {});
    apiGet('t_member', ['select=m_user_no', 'limit=1', 'm_lesson_yn=eq.0', 'm_subject_1=not.is.null', 'm_teacher_type=not.is.null']).then((r) => {
      inactiveCount = r.total;
      const el = document.getElementById('adm-count-teacher-hint');
      if (el) el.textContent = '공개 노출 · 비활성 ' + num(r.total) + '명은 관리자에서 조회';
      paintInactiveHints();
    }).catch(() => {});
    apiGet('t_member', ['select=m_user_no', 'limit=1']).then((r) => setCount('member', r.total)).catch(() => {});
    /* 서류 검토 대기: 서류 사진 O · 인증 배지 OFF · 탈퇴 아님 (목록 필터 ‘검토 대기’와 같은 기준) */
    apiGet('t_member', ['select=m_user_no', 'limit=1', 'm_verify_photo_path=not.is.null',
      'm_verified=not.is.true', 'm_status=not.in.' + enc('(탈퇴,탈퇴요청)')])
      .then((r) => setCount('verify', r.total)).catch(() => {});
    /* 탈퇴요청: 상태가 ‘탈퇴요청’인 회원 수 — 메뉴 ‘탈퇴요청 (N)’·요약 카드에 함께 표시 (2026-12-19) */
    apiGet('t_member', ['select=m_user_no', 'limit=1', 'm_status=eq.' + enc('탈퇴요청')])
      .then((r) => paintWithdrawCount(r.total)).catch(() => {});
    /* 현행화 완료 카드 = ‘현행화는 했는데 관리자가 아직 확인하지 않은’ 인원 (2026-12-15 제이 요청)
       선생님 관리 탭 ‘현행화 완료 (미확인)’ 필터와 같은 기준을 RPC(ln_admin_profile_review_stats)가 센다.
       (PostgREST 필터로는 m_profile_updated_at > m_profile_reviewed_at 같은 컬럼 간 비교를 할 수 없어 RPC 사용) */
    apiRpc('ln_admin_profile_review_stats').then((r) => {
      setCount('profile', Number((r && r.unreviewed) || 0));
      const h = document.getElementById('adm-count-profile-hint');
      if (h) h.textContent = '확인 안 한 현행화 완료' + (r && r.done != null ? ' (전체 완료 ' + num(r.done) + '명)' : '');
    }).catch(() => { /* 카운트를 못 불러와도 다른 카드·목록은 그대로 동작 */ });
    paintVisitStats();
  }
  /* 오늘·누적·어제 방문자 — 공개 화면에는 표시하지 않고 관리자 화면에서만 보여 준다 */
  function paintVisitStats() {
    apiRpc('ln_admin_visit_stats').then((r) => {
      const today = Number((r && r.today_count) || 0);
      const yesterday = Number((r && r.yesterday_count) || 0);
      const total = Number((r && r.total_count) || 0);
      const v = document.getElementById('adm-count-visit');
      if (v) v.textContent = num(today) + '명';
      const h = document.getElementById('adm-count-visit-hint');
      if (h) h.textContent = '누적 ' + num(total) + '명 · 어제 ' + num(yesterday) + '명';
    }).catch(() => { /* 방문 통계를 못 불러와도 다른 카드·목록은 그대로 동작 */ });
  }
  function setCount(key, v) {
    const el = document.getElementById('adm-count-' + key);
    if (el) el.textContent = num(v);
  }
  /* 탈퇴요청 건수 — 요약 카드 숫자와 메뉴 ‘탈퇴요청 (N)’ 글자를 함께 갱신 */
  function paintWithdrawCount(v) {
    const n = Number(v) || 0;
    setCount('withdraw', n);
    const tabN = document.getElementById('adm-tab-withdraw-n');
    if (tabN) tabN.textContent = '(' + num(n) + ')';
    const tab = document.getElementById('adm-tab-withdraw');
    if (tab) tab.setAttribute('aria-label', '탈퇴요청 선생님 ' + num(n) + '명만 보기');
  }
  /* ‘탈퇴요청’ 탭과 ‘선생님 관리’ 탭 활성 표시 — 탈퇴요청 필터로 보고 있을 때는 ‘탈퇴요청’만 활성 */
  function syncWithdrawTab() {
    const btn = document.getElementById('adm-tab-withdraw');
    if (!btn) return;
    const on = state.tab === 'teachers' && state.teacher.status === '탈퇴요청';
    btn.classList.toggle('active', on);
    btn.setAttribute('aria-selected', String(on));
    const t = document.querySelector('[data-admin-action="tab"][data-tab="teachers"]');
    if (t) {
      const tOn = state.tab === 'teachers' && !on;
      t.classList.toggle('active', tOn);
      t.setAttribute('aria-selected', String(tOn));
    }
    if (on && btn.parentElement) {
      const rail = btn.parentElement;
      const left = btn.offsetLeft - (rail.clientWidth - btn.offsetWidth) / 2;
      rail.scrollLeft = Math.max(0, left);
    }
  }

  /* ---------- tabs & panels ---------- */
  function switchTab(tab, force) {
    if (tab !== state.tab) dropDetailHistory();
    state.tab = tab;
    document.querySelectorAll('[data-admin-action="tab"]').forEach((b) => {
      const on = b.dataset.tab === tab;
      b.classList.toggle('active', on);
      b.setAttribute('aria-selected', String(on));
      if (on && b.parentElement) {
        const rail = b.parentElement;
        const left = b.offsetLeft - (rail.clientWidth - b.offsetWidth) / 2;
        rail.scrollLeft = Math.max(0, left);
      }
    });
    syncWithdrawTab();
    const panel = document.getElementById('adm-panel');
    if (!panel) return;
    if (!force) paintVisitStats();
    panel.innerHTML = tab === 'lessons' ? lessonsPanel()
      : tab === 'teachers' ? teachersPanel()
      : tab === 'match' ? matchPanel()
      : tab === 'calendar' ? calendarPanel()
      : tab === 'sales' ? salesPanel()
      : tab === 'notices' ? noticesPanel()
      : tab === 'atlog' ? atlogPanel()
      : membersPanel();
    if (tab === 'lessons') { loadLessons(force); }
    else if (tab === 'teachers') { loadTeachers(force); }
    else if (tab === 'match') { loadMatchPanel(); }
    else if (tab === 'calendar') { loadCalendar(force); }
    else if (tab === 'sales') { loadSales(force); }
    else if (tab === 'notices') { loadAdminNotices(); }
    else if (tab === 'atlog') { loadAtlog(force); }
    else { loadMembers(force); }
    paintInactiveHints();
  }

  function toolbar(idPrefix, q, extra) {
    return '<div class="adm-toolbar">' +
      '<div class="field-inline grow adm-search">' +
        '<input class="input" id="' + idPrefix + '-q" type="search" value="' + esc(q) + '" placeholder="' + esc(extra.placeholder) + '" aria-label="' + esc(extra.placeholder) + '" />' +
      '</div>' +
      (extra.select || '') +
      '<button class="btn btn-primary btn-sm" type="button" data-admin-action="' + idPrefix + '-search">검색</button>' +
      (q || extra.dirty ? '<button class="btn btn-ghost btn-sm" type="button" data-admin-action="' + idPrefix + '-reset">초기화</button>' : '') +
    '</div>';
  }

  function optionHtml(value, label, selected) {
    return '<option value="' + esc(value) + '"' + (String(value) === String(selected) ? ' selected' : '') + '>' + esc(label) + '</option>';
  }
  function selectHtml(id, options, value, cls, disabled) {
    return '<select class="input ' + (cls || '') + '" id="' + id + '"' + (disabled ? ' disabled' : '') + '>' +
      options.map((o) => optionHtml(o[0], o[1], value)).join('') + '</select>';
  }
  const PIANO_FILTERS = [
    { code: '1:3', label: '클래식피아노', kinds: [1, 3] },
    { code: '1:4', label: '실용음악피아노 (재즈)', kinds: [4, 5, 6] },
    { code: '1:2', label: '오르간', kinds: [2] },
  ];
  const KIND_GROUPS = {};
  PIANO_FILTERS.forEach((p) => { KIND_GROUPS[p.code] = { s: 1, kinds: p.kinds }; });

  function kindOptionsInner(subject, value) {
    let html = optionHtml('', '악기 전체', value);
    const groups = subject ? [Number(subject)] : [1, 2, 3, 4, 5];
    groups.forEach((s) => {
      html += '<optgroup label="' + esc(API.SUBJECT[s] || '') + '">';
      if (s === 1) {
        PIANO_FILTERS.forEach((p) => { html += optionHtml(p.code, p.label, value); });
      } else {
        Object.keys(API.KIND[s]).forEach((k) => {
          html += optionHtml(s + ':' + k, API.KIND[s][k], value);
        });
      }
      html += '</optgroup>';
    });
    return html;
  }
  function kindSelectHtml(id, subject, value) {
    return '<select class="input adm-finput" id="' + id + '">' + kindOptionsInner(subject, value) + '</select>';
  }
  /* 2026-12-22 제이(@jei338) 요청 — DB 자유입력 값 대신 2026년 표준 시·군·구 목록을 그대로 쓴다.
     (시·도를 고르지 않았을 때는 기존처럼 비활성 ‘시·도 먼저 선택’) */
  function sigunguValues(kind) {
    const s = state[kind];
    if (!s.sido) return [];
    return (STD_DISTRICTS[s.sido] || []).slice();
  }
  function sigunguOptionsInner(kind) {
    const s = state[kind];
    if (!s.sido) return optionHtml('', '시·도 먼저 선택', '');
    let html = optionHtml('', '구·군 전체', s.sigungu);
    sigunguValues(kind).forEach((v) => { html += optionHtml(v, v, s.sigungu); });
    return html;
  }
  function sigunguSelectHtml(id, kind) {
    const disabled = !state[kind].sido;
    return '<select' + (disabled ? ' disabled' : '') + ' class="input adm-finput" id="' + id + '">' + sigunguOptionsInner(kind) + '</select>';
  }
  function fcell(label, inner) {
    return '<label class="adm-f"><span>' + esc(label) + '</span>' + inner + '</label>';
  }
  function statusOptions(value) {
    return [['', '상태 전체']].concat(STATUS.map((st) => [st, stageText(st)])).concat([['숨김', '숨김']]).map((o) => optionHtml(o[0], o[1], value)).join('');
  }

  function lessonsPanel() {
    const s = state.lesson;
    /* 2026-12-11 — 선생님 관리 탭과 같은 방식: 상세를 열면 이 감싸개만 숨기고 상세만 보여 준다.
       (목록 DOM 은 그대로 살아 있어 닫으면 검색·필터·페이지·스크롤이 그대로 돌아온다) */
    return '<div class="adm-listwrap" id="adm-lesson-listwrap">' +
      '<div class="adm-filter-card">' +
      '<div class="adm-toolbar">' +
        '<div class="field-inline grow adm-search"><input class="input" id="adm-lesson-q" type="search" value="' + esc(s.q) + '" placeholder="이름·연락처·지역·악기 검색" aria-label="레슨 신청 검색" /></div>' +
        '<select class="input adm-select" id="adm-lesson-status" aria-label="진행 상태 필터">' + statusOptions(s.status) + '</select>' +
        '<button class="btn btn-primary btn-sm" type="button" data-admin-action="adm-lesson-search">검색</button>' +
        '<button class="btn btn-ghost btn-sm" type="button" data-admin-action="adm-lesson-reset">필터 초기화</button>' +
      '</div>' +
      '<div class="adm-fgrid adm-fgrid-5">' +
        fcell('성별', selectHtml('adm-l-sex', [['', '전체'], ['2', '여자'], ['1', '남자']], s.sex, 'adm-finput')) +
        fcell('과목', selectHtml('adm-l-subject', [['', '전체 과목'], ['1', '피아노'], ['2', '클래식악기'], ['3', '국악'], ['4', '실용음악'], ['5', '음악이론']], s.subject, 'adm-finput')) +
        fcell('세부 악기', kindSelectHtml('adm-l-kind', s.subject, s.kind)) +
        fcell('시·도', selectHtml('adm-l-sido', [['', '전체']].concat(SIDO.map((d) => [d.key, d.key])), s.sido, 'adm-finput')) +
        fcell('구·군', sigunguSelectHtml('adm-l-sigungu', 'lesson')) +
      '</div>' +
    '</div>' +
      '<p class="adm-note">조건에 맞는 레슨 신청 <b id="adm-lesson-total">–</b>건 <span id="adm-lesson-scope" class="adm-dim"></span></p>' +
      '<div class="adm-refsum" id="adm-lesson-refsum" hidden></div>' +
      '<div class="adm-activebar" id="adm-lesson-activebar"></div>' +
      '<div class="adm-list" id="adm-lesson-list"><div class="list-loading">불러오는 중…</div></div>' +
      '<div class="adm-pager" id="adm-lesson-pager"></div>' +
      '</div>' +
      '<div id="adm-lesson-detail"></div>';
  }

  function teachersPanel() {
    const s = state.teacher;
    /* 2026-12-11 — 선생님 상세를 열면 이 감싸개만 숨기고 상세만 보여 준다(목록은 그대로 살아 있어 검색·필터·페이지가 남는다) */
    return '<div class="adm-listwrap" id="adm-teacher-listwrap">' +
      '<div class="adm-filter-card">' +
      '<div class="adm-toolbar">' +
        '<div class="field-inline grow adm-search"><input class="input" id="adm-teacher-q" type="search" value="' + esc(s.q) + '" placeholder="실명·연락처·카톡·전공·과목·지역 검색" aria-label="선생님 검색" /></div>' +
        '<button class="btn btn-primary btn-sm" type="button" data-admin-action="adm-teacher-search">검색</button>' +
        '<button class="btn btn-ghost btn-sm" type="button" data-admin-action="adm-teacher-reset">필터 초기화</button>' +
        '<button class="btn btn-soft btn-sm" type="button" data-admin-action="adm-teacher-refresh">↻ 목록 새로고침</button>' +
        '<button class="btn btn-soft btn-sm" type="button" data-admin-action="teacher-csv" data-status="미확인">미확인 선생님 현행화 링크 CSV</button>' +
        '<button class="btn btn-soft btn-sm" type="button" data-admin-action="teacher-csv" data-status="비활성">비활성 선생님 현행화 링크 CSV</button>' +
        '<button class="btn btn-primary btn-sm adm-prof-batch" type="button" data-admin-action="profile-batch" title="이관·미현행화 선생님 중 최근순 100명에게 ‘선생님 정보 업데이트 안내’ 알림톡을 보냅니다 (확인 창에서 명단·본문 확인 후 발송)">최근순 100명 알림톡 발송</button>' +
      '</div>' +
      /* 2026-12-19 제이(@jei338) 요청 — 필터 칸 순서를 지역 → 과목 → 나머지로 재배치 */
      '<div class="adm-fgrid">' +
        fcell('시·도', selectHtml('adm-t-sido', [['', '전체']].concat(SIDO.map((d) => [d.key, d.key])), s.sido, 'adm-finput')) +
        fcell('구·군', sigunguSelectHtml('adm-t-sigungu', 'teacher')) +
        fcell('동·지역명', '<input class="input adm-finput" id="adm-t-dong" type="search" value="' + esc(s.dong) + '" placeholder="예: 송도, 판교, 잠실" aria-label="동·지역명" />') +
        fcell('과목', selectHtml('adm-t-subject', [['', '전체 과목'], ['1', '피아노'], ['2', '클래식악기'], ['3', '국악'], ['4', '실용음악'], ['5', '음악이론']], s.subject, 'adm-finput')) +
        fcell('세부 악기', kindSelectHtml('adm-t-kind', s.subject, s.kind)) +
        fcell('전공 인증', selectHtml('adm-t-verified', [['', '전체'], ['queue', '검토 대기'], ['y', '인증'], ['n', '미인증']], s.verified, 'adm-finput')) +
        fcell('활동 구분', selectHtml('adm-t-statusf', [['', '전체 (활성+비활성)'], ['active', '활성 (공개)'], ['inactive', '비활성 (미공개)'], ['미확인', '미확인'], ['휴식', '휴식'], ['탈퇴요청', '탈퇴요청']], s.status, 'adm-finput')) +
        fcell('성별', selectHtml('adm-t-sex', [['', '전체'], ['2', '여자'], ['1', '남자']], s.sex, 'adm-finput')) +
        fcell('현행화 여부', selectHtml('adm-t-prof', [['', '전체'], ['unreviewed', '현행화 완료 (미확인)'], ['done', '현행화 완료 (전체)'], ['done_unverified', '현행화 완료 · 미인증'], ['undone', '현행화 미완료']], s.prof, 'adm-finput')) +
        fcell('경력', selectHtml('adm-t-career', [['', '전체'], ['3', '3년 이상'], ['5', '5년 이상']], s.career, 'adm-finput')) +
        fcell('학력·구분', selectHtml('adm-t-edu', [['', '전체'], ['college', '대졸 이상'], ['grad', '대학원']], s.edu, 'adm-finput')) +
        fcell('레슨 대상', selectHtml('adm-t-target', [['', '전체'], ['kid', '유아·초등'], ['teen', '중·고등'], ['adult', '성인·취미'], ['exam', '입시·전공']], s.target, 'adm-finput')) +
      '</div>' +
      '<div class="adm-frow">' +
        '<label class="adm-check"><input type="checkbox" id="adm-t-broad"' + (s.includeBroad ? ' checked' : '') + ' /> <span>‘전체/협의’ 선생님도 포함</span></label>' +
        '<span class="adm-fhint">끄면 선택한 구·동이 명시된 선생님만, 켜면 ‘인천 전체’·‘지역 협의’ 선생님까지 함께 봅니다.</span>' +
      '</div>' +
    '</div>' +
      '<p class="adm-note">조건에 맞는 선생님 <b id="adm-teacher-total">–</b>명 <span id="adm-teacher-scope" class="adm-dim"></span> <span id="adm-teacher-new" class="adm-dim"></span> <span class="adm-dim">· 공개 목록(#/teachers)에는 활성 선생님만 나옵니다.</span></p>' +
      '<div class="adm-activebar" id="adm-teacher-activebar" hidden></div>' +
      '<div id="adm-verify-queue"></div>' +
      '<div class="adm-list" id="adm-teacher-list"><div class="list-loading">불러오는 중…</div></div>' +
      '<div class="adm-pager" id="adm-teacher-pager"></div>' +
      '<div id="adm-verify-req"></div>' +
      '</div>' +
      '<div id="adm-teacher-detail"></div>';
  }

  function membersPanel() {
    const s = state.member;
    return toolbar('adm-member', s.q, { placeholder: '이름·아이디·연락처·이메일 검색' }) +
      '<p class="adm-note">전체 회원 <b id="adm-member-total">–</b>명 · 최근 접속 순</p>' +
      '<div class="adm-list" id="adm-member-list"><div class="list-loading">불러오는 중…</div></div>' +
      '<div class="adm-pager" id="adm-member-pager"></div>' +
      '<div id="adm-member-detail"></div>';
  }

  /* 레슨 목록 조회 — 유입 경로 컬럼이 아직 없는 DB(마이그레이션 전)에서도 목록이 그대로 뜨게 */
  async function fetchAllLessonRows() {
    const order = 'order=bd_reg_date.desc.nullslast,bd_idx.desc';
    if (lessonReferralCol === false) {
      return apiGetAll('t_bbs_type_formail', ['select=' + LESSON_LIST_SELECT_BASE, order]);
    }
    try {
      const rows = await apiGetAll('t_bbs_type_formail', ['select=' + LESSON_LIST_SELECT, order]);
      lessonReferralCol = true;
      return rows;
    } catch (err) {
      if (lessonReferralCol === true) throw err;   /* 컬럼은 있는데 다른 오류(네트워크 등) */
      lessonReferralCol = false;
      return apiGetAll('t_bbs_type_formail', ['select=' + LESSON_LIST_SELECT_BASE, order]);
    }
  }

  /* 유입 경로 집계 — 지금 불러온 레슨 신청 전체(s.all) 기준, 채널별 건수 + 미응답 */
  function lessonReferralStats(rows) {
    const counts = {};
    let none = 0;
    (rows || []).forEach((r) => {
      const ch = referralChannelOf(r.bd_referral_source);
      if (!ch) { none += 1; return; }
      counts[ch] = (counts[ch] || 0) + 1;
    });
    return { counts: counts, none: none, total: (rows || []).length };
  }
  function paintLessonRefSummary() {
    const box = document.getElementById('adm-lesson-refsum');
    if (!box) return;
    if (lessonReferralCol === false) { box.hidden = true; box.innerHTML = ''; return; }
    const all = state.lesson.all || [];
    const st = lessonReferralStats(all);
    const chips = REFERRAL_CHANNELS.map((c) => {
      const n = st.counts[c] || 0;
      return '<span class="adm-refchip' + (n ? '' : ' is-zero') + '" data-channel="' + esc(c) + '">' + esc(c) + ' <b>' + num(n) + '</b></span>';
    }).join('');
    const answered = st.total - st.none;
    const extra = Object.keys(st.counts).filter((c) => REFERRAL_CHANNELS.indexOf(c) < 0)
      .map((c) => '<span class="adm-refchip" data-channel="' + esc(c) + '">' + esc(c) + ' <b>' + num(st.counts[c]) + '</b></span>').join('');
    box.hidden = false;
    box.innerHTML = '<div class="adm-refsum-head"><b>유입 경로별 집계</b>' +
      '<span class="adm-dim">전체 ' + num(st.total) + '건 중 응답 ' + num(answered) + '건 · 미응답 ' + num(st.none) + '건</span></div>' +
      '<div class="adm-refchips">' + chips + extra + '</div>';
  }

  /* ---------- lessons ---------- */
  async function loadLessons(force) {
    const s = state.lesson;
    const list = document.getElementById('adm-lesson-list');
    if (!list) return;
    if (s.all && !force) { applyLessonFilters(); return; }
    list.innerHTML = '<div class="list-loading">불러오는 중…</div>';
    try {
      /* 지원 집계는 목록과 동시에 받는다. 집계가 늦거나 실패해도 목록은 그대로 뜬다. */
      const parts = await Promise.all([
        fetchAllLessonRows(),
        loadLessonSupport().catch(() => null),
      ]);
      const rows = parts[0];
      s.all = rows.map(prepareLesson);
      applyLessonFilters();
    } catch (err) {
      list.innerHTML = '<div class="adm-empty">' + esc(err.message || '목록을 불러오지 못했습니다.') + '</div>';
    }
  }

  function applyLessonFilters(resetPage) {
    const s = state.lesson;
    if (resetPage) s.page = 1;
    const rows = (s.all || []).filter(lessonMatches);
    s.total = rows.length;
    const pages = Math.max(1, Math.ceil(rows.length / PAGE));
    if (s.page > pages) s.page = pages;
    s.rows = rows.slice((s.page - 1) * PAGE, s.page * PAGE);
    paintLessons();
    paintLessonActiveBar();
  }

  /* 지금 어떤 상태로 걸러 보고 있는지 한 줄로 보여 주고, ‘전체 보기’로 바로 빠져나오게 한다. */
  function statusLabel(st) {
    return st === '신규문의' ? '대기 중(신규문의)' : st === '숨김' ? '숨김' : stageText(st);
  }
  function paintLessonActiveBar() {
    const box = document.getElementById('adm-lesson-activebar');
    if (!box) return;
    const s = state.lesson;
    if (!s.status) { box.innerHTML = ''; box.hidden = true; return; }
    box.hidden = false;
    box.innerHTML = '<span class="adm-activebar-chip">' + esc(statusLabel(s.status)) + ' 상태만 보는 중</span>' +
      '<span class="adm-dim">전체 ' + num((s.all || []).length) + '건 중 ' + num(s.total) + '건</span>' +
      '<button class="btn btn-ghost btn-sm" type="button" data-admin-action="adm-lesson-clearbar">전체 보기</button>';
  }

  function paintLessons() {
    const s = state.lesson;
    const list = document.getElementById('adm-lesson-list');
    if (!list) return;
    const totalEl = document.getElementById('adm-lesson-total');
    if (totalEl) totalEl.textContent = num(s.total);
    const scope = document.getElementById('adm-lesson-scope');
    if (scope) scope.textContent = lessonFilterActive() ? '· 전체 ' + num((s.all || []).length) + '건 중' : '· 최신 신청 순';
    if (!s.rows.length) {
      list.innerHTML = '<div class="adm-empty">조건에 맞는 레슨 신청이 없습니다.</div>';
    } else {
      list.innerHTML = '<div class="adm-row adm-row-head adm-row-lesson">' +
          '<span>신청자</span><span>연락처</span><span>과목</span><span>지역</span><span>신청일</span><span>지원</span><span>상태</span><span class="adm-rowselcell-head">상태 변경</span>' +
        '</div>' + s.rows.map((r) => {
        return '<div class="adm-lesson-item">' +
          '<div class="adm-row adm-row-lesson" data-admin-action="lesson-open" data-id="' + r.bd_idx + '">' +
          '<span class="adm-name"><button class="adm-name-btn" type="button" data-admin-action="lesson-open" data-id="' + r.bd_idx + '" aria-label="' + esc(dash(r.bd_writer)) + ' 님 신청 상세 열기">' + esc(dash(r.bd_writer)) + '</button>' +
            (r.bd_referral_source ? '<span class="adm-refsrc" title="레슨나라를 어디서 알게 되셨는지 (관리자 전용)">' + esc(referralLabelOf(r.bd_referral_source)) + '</span>' : '') +
            (Object.keys(extraInfoOf(r.bd_extra_info)).length ? '<span class="adm-refsrc adm-extrasrc" title="신청 완료 화면 추가 상담 정보 — ' + esc(extraSummaryText(extraInfoOf(r.bd_extra_info))) + '">추가상담</span>' : '') + '</span>' +
          '<span class="adm-mono">' + esc(dash(r.bd_cell)) + '</span>' +
          '<span>' + esc(lessonSubject(r)) + '</span>' +
          '<span class="adm-addr">' + esc([r.bd_addr_1, r.bd_addr_2].filter(Boolean).join(' ').slice(0, 26) || '-') + '</span>' +
          '<span class="adm-date">' + esc(dateOf(r.bd_reg_date)) + '</span>' +
          '<span class="adm-actcell">' + actBadgeHtml(r) + '</span>' +
          '<span>' + (r.bd_hidden ? '<span class="adm-st adm-hold">숨김</span> ' : '') + (r.bd_companion_yn ? '<span class="adm-st adm-ref">동반</span> ' : '') + (isSampleLesson(r) ? '<span class="adm-st adm-ref" title="공개 화면에는 표시되지 않는 예시 글입니다">샘플</span> ' : '') + statusChip(statusOf(r)) + '</span>' +
          '<span class="adm-rowselcell">' + inlineStatusSelect(statusOf(r), r.bd_idx) +
            '<button class="adm-rowdel adm-danger" type="button" data-admin-action="lesson-delete-row" data-id="' + esc(r.bd_idx) + '"' +
              ' aria-label="레슨 신청 #' + esc(r.bd_idx) + ' 삭제" title="상세에 들어가지 않고 바로 삭제">삭제</button>' +
          '</span>' +
          '</div>' + actPanelHtml(r.bd_idx) +
        '</div>';
      }).join('');
    }
    paintLessonRefSummary();
    paintPager('lesson', s, () => loadLessons());
    /* 펼쳐 둔 카드 중 아직 내역을 못 받은 건은 다시 불러온다(필터·상태 변경으로 목록을 다시 그린 경우) */
    Object.keys(lessonActOpen).forEach((id) => { if (lessonActOpen[id] && !lessonActCache[id]) loadLessonAct(id); });
  }

  /* ---------- 레슨 카드의 ‘지원’ 배지 · 펼침 패널 ---------- */
  function actBadgeHtml(r) {
    const a = supportOf(r.bd_idx);
    const open = lessonActOpen[String(r.bd_idx)];
    if (!a) {
      return '<span class="adm-actbtn is-none" title="지원 내역을 불러오지 못했습니다">💬 <span class="adm-actbtn-word">지원 </span>–</span>';
    }
    const cls = 'adm-actbtn' + (a.n ? ' has' : ' is-none') + (open ? ' open' : '');
    const title = a.n
      ? '지원 댓글 ' + a.c + '개 · 홈페이지 직접 지원 ' + a.w + '명 — 눌러서 내역 보기'
      : '아직 지원한 선생님이 없습니다 — 눌러서 확인';
    return '<button class="' + cls + '" type="button" data-admin-action="lesson-act" data-id="' + esc(r.bd_idx) + '"' +
      ' aria-expanded="' + (open ? 'true' : 'false') + '" aria-controls="adm-act-' + esc(r.bd_idx) + '" title="' + esc(title) + '">' +
      '💬 <span class="adm-actbtn-word">지원 </span>' + (a.n ? '<b>' + num(a.n) + '</b>' : '<span class="adm-actbtn-none">없음</span>') +
      '<span class="adm-actbtn-caret" aria-hidden="true">▾</span></button>';
  }

  function actPanelHtml(id) {
    const key = String(id);
    if (!lessonActOpen[key]) return '';
    return '<div class="adm-actpanel" id="adm-act-' + esc(key) + '">' + actPanelBody(key) + '</div>';
  }

  function actPanelBody(id) {
    const data = lessonActCache[id];
    if (!data) return '<div class="list-loading">지원 내역을 불러오는 중…</div>';
    const cs = data.c || [];
    const ws = data.w || [];
    let html = '<div class="adm-actpanel-head">' +
      '<b>지원 댓글 ' + num(cs.length) + '개</b>' +
      '<span class="adm-dim">· 홈페이지 직접 지원 ' + num(ws.length) + '명</span>' +
      '<button class="btn btn-ghost btn-sm adm-actpanel-open" type="button" data-admin-action="lesson-open" data-id="' + esc(id) + '">신청 상세 열기 →</button>' +
      '</div>';
    if (!cs.length && !ws.length) {
      return html + '<p class="adm-actpanel-empty">아직 지원한 선생님이 없습니다. 선생님이 레슨 상세에서 지원하면 이 자리에 바로 표시됩니다.</p>';
    }
    if (cs.length) {
      html += '<div class="adm-actlist">' + cs.map((c) =>
        '<div class="adm-comment"><div class="adm-comment-head"><b>' + esc(dash(c.bc_writer)) + '</b>' +
          '<span>' + esc(dateOf(c.bc_reg_date)) + ' · 지원 댓글</span></div>' +
          '<p>' + esc(c.bc_comment || '') + '</p></div>').join('') + '</div>';
    }
    if (ws.length) {
      html += '<div class="adm-actlist">' + ws.map((w) => {
        const meta = [w.apply_phone_display || '', w.apply_days ? '가능 ' + w.apply_days : ''].filter(Boolean).join(' · ');
        return '<div class="adm-comment"><div class="adm-comment-head"><b>' + esc(dash(w.apply_name)) + '</b>' +
          '<span>' + esc(dateOf(w.created_at)) + ' · 홈페이지 직접 지원</span></div>' +
          (meta ? '<p class="adm-actmeta">' + esc(meta) + '</p>' : '') +
          (w.apply_note ? '<p>' + esc(w.apply_note) + '</p>' : '') + '</div>';
      }).join('') + '</div>';
    }
    return html;
  }

  async function loadLessonAct(id) {
    const key = String(id);
    try {
      const res = await Promise.all([
        apiGet('t_bbs_comment', ['select=bc_idx,bc_writer,bc_comment,bc_reg_date', 'bd_idx=eq.' + encodeURIComponent(key), 'bm_bbs_code=eq.8', 'order=bc_reg_date.asc,bc_idx.asc', 'limit=100']),
        apiGet('ln_match_candidates', ['select=id,apply_name,apply_phone_display,apply_days,apply_note,created_at', 'lesson_no=eq.' + encodeURIComponent(key), 'apply_source=eq.web', 'order=created_at.asc', 'limit=50']),
      ]);
      lessonActCache[key] = { c: res[0].rows || [], w: res[1].rows || [] };
    } catch (err) {
      lessonActCache[key] = { c: [], w: [], failed: true };
    }
    const box = document.getElementById('adm-act-' + key);
    if (box) box.innerHTML = lessonActCache[key].failed
      ? '<div class="adm-actpanel-head"><b>지원 내역</b></div><p class="adm-actpanel-empty">지원 내역을 불러오지 못했습니다. 잠시 뒤 다시 펼쳐 주세요.</p>'
      : actPanelBody(key);
    paintLessonActBadge(key);
  }

  /* 상세 내역을 받은 뒤 그 카드의 개수 배지를 실제 값으로 맞춘다(집계 누락 대비) */
  function paintLessonActBadge(key) {
    const data = lessonActCache[key];
    const row = (state.lesson.rows || []).filter((r) => String(r.bd_idx) === key)[0];
    if (!data || data.failed || !row) return;
    const cell = document.querySelector('.adm-actcell [data-admin-action="lesson-act"][data-id="' + key + '"]');
    if (!cell) return;
    const n = (data.c || []).length + (data.w || []).length;
    const b = cell.querySelector('b');
    if (b) b.textContent = num(n);
    else if (n) {
      const none = cell.querySelector('.adm-actbtn-none');
      if (none) none.outerHTML = '<b>' + num(n) + '</b>';
      cell.classList.remove('is-none');
      cell.classList.add('has');
    }
  }

  function toggleLessonAct(id, btn) {
    const key = String(id);
    const host = btn ? btn.closest('.adm-lesson-item') : null;
    if (lessonActOpen[key]) {
      delete lessonActOpen[key];
      const box = document.getElementById('adm-act-' + key);
      if (box) box.remove();
      if (btn) { btn.classList.remove('open'); btn.setAttribute('aria-expanded', 'false'); }
      return;
    }
    lessonActOpen[key] = true;
    if (btn) { btn.classList.add('open'); btn.setAttribute('aria-expanded', 'true'); }
    if (!host) return;
    const div = document.createElement('div');
    div.className = 'adm-actpanel';
    div.id = 'adm-act-' + key;
    div.innerHTML = actPanelBody(key);
    host.appendChild(div);
    if (!lessonActCache[key]) loadLessonAct(key);
  }

  function lessonDetailHtml(r) {
    const names = API.parseNames(r.bd_etc_data);
    const phone = String(r.bd_cell || '').trim();
    const addr = [r.bd_addr_1, r.bd_addr_2].filter(Boolean).join(' ');
    return '<button class="adm-back-link" type="button" data-admin-action="detail-close" data-tab="lessons">← 레슨 신청 목록</button>' +
    '<div class="adm-detail card">' +
      '<div class="adm-detail-head">' +
        '<div><span class="adm-detail-kicker">레슨 신청 #' + esc(r.bd_idx) + '</span>' +
          '<h2>' + esc(dash(r.bd_writer)) + ' 님 <span id="adm-hidden-state">' + (r.bd_hidden ? '<span class="adm-st adm-hold">숨김</span>' : '<span class="adm-st adm-done">공개</span>') + '</span>' +
            (isSampleLesson(r) ? ' <span class="adm-st adm-ref">샘플</span>' : '') + '</h2>' +
          '<p>' + esc(lessonSubject(r)) + ' · ' + esc(dateOf(r.bd_reg_date)) + ' 접수</p></div>' +
        '<button class="adm-close" type="button" data-admin-action="detail-close" data-tab="lessons" aria-label="상세 닫기">✕</button>' +
      '</div>' +
      (isSampleLesson(r) ? '<div style="margin-top:14px;padding:12px 14px;border-radius:12px;background:#fdeaf5;color:#7d1250;font-size:12.5px;line-height:1.65">관리자 전용 표시 — 실제 학부모 신청이 아닌 <b>예시(샘플) 글</b>입니다. 공개 화면(#/lessons·홈·레슨 상세)에는 샘플 표시가 노출되지 않습니다.<br><span style="color:#a1166b">' + esc(String(r.bd_admin_memo || '')) + '</span></div>' : '') +
      '<div class="adm-manage-row">' +
        '<div><b>게시글 관리</b><p>글 수정으로 신청 내용을 고치고, 숨김 처리하면 공개 목록·홈·상세에서 바로 사라집니다. 삭제는 되돌릴 수 없습니다.</p></div>' +
        '<button class="btn btn-ghost btn-sm" type="button" data-admin-action="lesson-edit" data-id="' + esc(r.bd_idx) + '">글 수정</button>' +
        '<button class="btn ' + (r.bd_hidden ? 'btn-primary' : 'btn-ghost') + ' btn-sm" type="button" data-admin-action="lesson-hide" data-id="' + esc(r.bd_idx) + '" data-next="' + (r.bd_hidden ? 'false' : 'true') + '">' +
          (r.bd_hidden ? '다시 공개하기' : '숨김 처리') + '</button>' +
        '<button class="btn btn-ghost btn-sm adm-danger" type="button" data-admin-action="lesson-delete-ask" data-id="' + esc(r.bd_idx) + '">삭제</button>' +
      '</div>' +
      '<div id="adm-delete-confirm"></div>' +
      '<div id="adm-lesson-edit"></div>' +
      '<div class="adm-block adm-match-block" id="adm-match-block"><div class="list-loading">매칭 정보를 불러오는 중…</div></div>' +
      '<dl class="adm-fields">' +
        field('신청자 실명', esc(dash(r.bd_writer))) +
        field('유입 경로', r.bd_referral_source ? esc(r.bd_referral_source) : '<span class="adm-dim">미응답</span>') +
        extraInfoFieldsHtml(r) +
        field('휴대폰', phoneLinks(phone)) +
        field('카카오톡 ID', esc(dash(r.bd_kakao_id))) +
        field('이메일', r.bd_email ? '<a href="mailto:' + esc(r.bd_email) + '">' + esc(r.bd_email) + '</a>' : '') +
        field('상세주소', esc(addr || '-') + (r.bd_post_1 ? ' <span class="adm-dim">(' + esc(r.bd_post_1) + ')</span>' : '')) +
        field('희망 과목', esc(lessonSubject(r)) + (names.subject_name1 ? ' <span class="adm-dim">(' + esc(names.subject_name1) + ')</span>' : '')) +
        field('학년', esc(dash(API.label(API.SCHOLARSHIP, r.bd_scholarship)))) +
        field('동반 신청', r.bd_companion_yn
          ? '<span class="adm-st adm-ref">동반 신청</span>' + (r.bd_companion_note ? ' <span class="adm-dim">' + esc(r.bd_companion_note) + '</span>' : '')
          : '<span class="adm-dim">미신청</span>') +
        field('레슨 목적', esc(dash(API.label(API.PURPOSE, r.bd_purpose)))) +
        field('성별·출생', (r.bd_sex === 1 ? '남' : r.bd_sex === 2 ? '여' : '-') + ' / ' + esc(dash(r.bd_birth_year))) +
        field('레슨 형태', esc(dash(r.bd_lesson_form))) +
        field('횟수·시간', esc(dash(API.label(API.LESSON_CNT, r.bd_lesson_cnt))) + ' / ' + esc(dash(API.label(API.LESSON_MIN, r.bd_lesson_min)))) +
        field('희망 요일', esc(dash(r.bd_hope_day))) +
        field('악기 보유', esc(dash(r.bd_inst_owned))) +
        field('시작 희망', esc(dash(r.bd_start_when))) +
        field('희망 장소', esc(dash(r.bd_hope_place)) + (r.bd_hope_place_etc ? ' <span class="adm-dim">(' + esc(r.bd_hope_place_etc) + ')</span>' : '')) +
        field('수준', esc(dash(API.label(API.STUDY_LEVEL, r.bd_study_level)))) +
        field('연락 가능 시간', esc(dash(r.bd_contact_time))) +
      '</dl>' +
      '<div class="adm-block"><h3>신청 본문</h3><p class="adm-content">' + (r.bd_content ? esc(r.bd_content) : '<span class="adm-dim">작성된 내용이 없습니다.</span>') + '</p></div>' +
      '<div class="adm-block"><h3>지원 댓글</h3><div id="adm-comments"><span class="adm-dim">불러오는 중…</span></div></div>' +
    '</div>';
  }

  async function openLesson(id, opt) {
    const box = document.getElementById('adm-lesson-detail');
    if (!box) return;
    markDetailOpen('lesson', id, opt);
    state.lesson.open = Number(id);
    setLessonDetailMode(true);
    box.innerHTML = '<div class="list-loading">신청 상세를 불러오는 중…</div>';
    try {
      const res = await apiGet('t_bbs_type_formail', ['select=*', 'bd_idx=eq.' + encodeURIComponent(id), 'limit=1']);
      const row = res.rows[0];
      if (!row) throw new Error('해당 신청을 찾을 수 없습니다. (권한이 없거나 삭제된 글)');
      state.lesson.row = row;
      box.innerHTML = lessonDetailHtml(row);
      box.scrollIntoView({ behavior: 'smooth', block: 'start' });
      loadComments(row.bd_idx);
      loadMatch(row.bd_idx);
    } catch (err) {
      box.innerHTML = '<div class="adm-empty">' + esc(err.message || '상세를 불러오지 못했습니다.') + '</div>';
    }
  }

  async function loadComments(bdIdx) {
    const box = document.getElementById('adm-comments');
    if (!box) return;
    try {
      const res = await apiGet('t_bbs_comment', ['select=bc_idx,bc_writer,bc_comment,bc_reg_date,bm_bbs_code', 'bd_idx=eq.' + encodeURIComponent(bdIdx), 'bm_bbs_code=eq.8', 'order=bc_reg_date.asc', 'limit=50']);
      box.innerHTML = res.rows.length
        ? res.rows.map((c) => '<div class="adm-comment"><div class="adm-comment-head"><b>' + esc(dash(c.bc_writer)) + '</b>' +
            '<span>' + esc(dateOf(c.bc_reg_date)) + ' · 지원 댓글</span></div>' +
            '<p>' + esc(c.bc_comment || '') + '</p></div>').join('')
        : '<span class="adm-dim">등록된 지원 댓글이 없습니다.</span>';
    } catch (err) {
      box.innerHTML = '<span class="adm-dim">댓글을 불러오지 못했습니다.</span>';
    }
  }

  async function toggleLessonHidden(id, next, btn) {
    const on = next === 'true';
    if (btn) btn.disabled = true;
    try {
      await apiPatch('t_bbs_type_formail', 'bd_idx=eq.' + encodeURIComponent(id), { bd_hidden: on });
      (state.lesson.all || []).forEach((x) => { if (String(x.bd_idx) === String(id)) x.bd_hidden = on; });
      const st = document.getElementById('adm-hidden-state');
      if (st) st.innerHTML = on ? '<span class="adm-st adm-hold">숨김</span>' : '<span class="adm-st adm-done">공개</span>';
      if (btn) {
        btn.dataset.next = on ? 'false' : 'true';
        btn.textContent = on ? '다시 공개하기' : '숨김 처리';
        btn.className = 'btn ' + (on ? 'btn-primary' : 'btn-ghost') + ' btn-sm';
      }
      toastAdmin(on ? '숨김 처리했습니다. 공개 화면에서 사라집니다.' : '다시 공개했습니다.');
      applyLessonFilters();
    } catch (err) {
      toastAdmin(err.message || '숨김 상태를 저장하지 못했습니다.');
    } finally {
      if (btn) btn.disabled = false;
    }
  }

  /* 2026-12-14 — 목록 행에서 바로 삭제 (상세 화면에 들어가지 않고)
     상세 삭제와 같은 DELETE 호출을 쓰되, 실수 방지를 위해 한 번 더 확인한다. */
  function askDeleteLessonRow(id, btn) {
    const row = (state.lesson.all || []).find((x) => String(x.bd_idx) === String(id));
    const who = row && row.bd_writer ? '‘' + row.bd_writer + '’ 님의 ' : '';
    if (!window.confirm('레슨 신청 #' + id + ' (' + who + '신청)을(를) 완전히 삭제할까요?\n삭제한 글은 되돌릴 수 없습니다. 잠시 감추려면 신청 상세에서 ‘숨김 처리’를 사용하세요.')) return;
    deleteLesson(id, btn);
  }

  function askDeleteLesson(id) {
    const box = document.getElementById('adm-delete-confirm');
    if (!box) return;
    box.innerHTML = '<div class="adm-confirm" role="alertdialog" aria-label="레슨 신청 삭제 확인">' +
      '<b>레슨 신청 #' + esc(id) + '을(를) 완전히 삭제할까요?</b>' +
      '<p>삭제한 글은 되돌릴 수 없습니다. 잠시 감추려면 ‘숨김 처리’를 사용하세요.</p>' +
      '<div class="adm-confirm-actions">' +
        '<button class="btn btn-primary btn-sm adm-danger" type="button" data-admin-action="lesson-delete-ok" data-id="' + esc(id) + '">삭제 확정</button>' +
        '<button class="btn btn-ghost btn-sm" type="button" data-admin-action="lesson-delete-cancel">취소</button>' +
      '</div></div>';
    box.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }

  async function deleteLesson(id, btn) {
    if (btn) btn.disabled = true;
    try {
      const res = await authFetch('/rest/v1/t_bbs_type_formail?bd_idx=eq.' + encodeURIComponent(id), {
        method: 'DELETE',
        headers: { Prefer: 'return=representation' },
      });
      if (!res.ok) throw new Error('삭제하지 못했습니다. (HTTP ' + res.status + ')');
      const rows = await res.json().catch(() => []);
      if (Array.isArray(rows) && rows.length === 0) throw new Error('이미 삭제되었거나 삭제 권한이 없습니다.');
      const s = state.lesson;
      s.all = (s.all || []).filter((x) => String(x.bd_idx) !== String(id));
      delete lessonActOpen[String(id)];
      delete lessonActCache[String(id)];
      /* 지금 열려 있는 상세가 이 글이면 상세를 닫고 목록으로 돌아간다(다른 글의 상세는 그대로 둔다) */
      if (String(s.open) === String(id)) clearDetailBox('lesson');
      applyLessonFilters();
      paintCounts();
      toastAdmin('레슨 신청 #' + id + '을(를) 삭제했습니다.');
    } catch (err) {
      toastAdmin(err.message || '삭제하지 못했습니다.');
      if (btn) btn.disabled = false;
    }
  }

  /* ---------- lesson edit (글 수정) ---------- */
  const DAY_LIST = ['월', '화', '수', '목', '금', '토', '일'];
  const splitMulti = (v) => String(v == null ? '' : v).split(',').map((x) => x.trim()).filter(Boolean);
  const joinMulti = (arr) => arr.join(', ');
  const numOrNull = (v) => { const n = parseInt(v, 10); return isNaN(n) ? null : n; };
  const codeOrNull = (v) => { const s = String(v == null ? '' : v).trim(); return s === '' ? null : s; };
  const editVal = (id) => { const el = document.getElementById(id); return el ? el.value : ''; };

  function ef(label, inner, wide) {
    return '<div class="adm-ef' + (wide ? ' adm-ef-wide' : '') + '"><span>' + esc(label) + '</span>' + inner + '</div>';
  }
  function editSubjectHtml(id, value) {
    let html = optionHtml('', '과목 선택', value);
    [1, 2, 3, 4, 5].forEach((s) => { html += optionHtml(s, API.SUBJECT[s], value); });
    return '<select class="input" id="' + id + '">' + html + '</select>';
  }
  function editKindOptions(subject, kind) {
    const s = Number(subject) || 0;
    if (!s) return '<option value="">과목 먼저 선택</option>';
    let html = '<option value="">악기 선택</option>';
    Object.keys(API.KIND[s]).forEach((k) => {
      html += '<option value="' + s + ':' + k + '"' + (String(kind) === String(k) ? ' selected' : '') + '>' + esc(API.KIND[s][k]) + '</option>';
    });
    return html;
  }
  function editKindHtml(id, subject, kind) {
    const s = Number(subject) || 0;
    return '<select class="input" id="' + id + '"' + (s ? '' : ' disabled') + '>' + editKindOptions(subject, kind) + '</select>';
  }
  function editChipsHtml(name, options, current) {
    const chosen = splitMulti(current);
    const all = options.slice();
    chosen.forEach((v) => { if (all.indexOf(v) < 0) all.push(v); });
    return '<div class="adm-chips">' + all.map((v) =>
      '<label class="adm-chip"><input type="checkbox" data-edit-chip="' + name + '" data-val="' + esc(v) + '"' + (chosen.indexOf(v) >= 0 ? ' checked' : '') + ' />' + esc(v) + '</label>'
    ).join('') + '</div>';
  }
  function editSelectHtml(id, map, value, emptyLabel) {
    return '<select class="input" id="' + id + '">' + optionHtml('', emptyLabel || '선택 안 함', value == null ? '' : value) +
      Object.keys(map).map((k) => optionHtml(k, map[k], value)).join('') + '</select>';
  }
  function chipValues(name) {
    const out = [];
    document.querySelectorAll('[data-edit-chip="' + name + '"]').forEach((el) => { if (el.checked) out.push(el.dataset.val); });
    return out;
  }

  function lessonEditHtml(r) {
    return '<form class="adm-edit" id="adm-lesson-edit-form" data-id="' + esc(r.bd_idx) + '" novalidate>' +
      '<div class="adm-edit-head"><b>글 내용 수정</b>' +
        '<span>신청자 정보·주소·희망 조건·본문을 고칩니다. 저장하면 목록·상세와 공개 화면(마스킹 뷰)에 바로 반영됩니다.</span></div>' +
      '<div class="adm-edit-grid">' +
        ef('신청자 이름', '<input class="input" id="adm-e-name" type="text" maxlength="20" value="' + esc(r.bd_writer || '') + '" required />') +
        ef('성별', '<select class="input" id="adm-e-sex">' + optionHtml('', '선택 안 함', r.bd_sex == null ? '' : r.bd_sex) +
          optionHtml('1', '남자', r.bd_sex) + optionHtml('2', '여자', r.bd_sex) + '</select>') +
        ef('출생연도', '<input class="input" id="adm-e-birth" type="text" inputmode="numeric" maxlength="4" placeholder="예: 2013" value="' + esc(r.bd_birth_year || '') + '" />') +
        ef('휴대폰', '<input class="input" id="adm-e-phone" type="tel" maxlength="20" placeholder="010-0000-0000" value="' + esc(r.bd_cell || '') + '" />') +
        ef('카카오톡 ID', '<input class="input" id="adm-e-kakao" type="text" maxlength="50" value="' + esc(r.bd_kakao_id || '') + '" />') +
        ef('이메일', '<input class="input" id="adm-e-email" type="email" maxlength="100" value="' + esc(r.bd_email || '') + '" />') +
        ef('학년', editSelectHtml('adm-e-scholarship', API.SCHOLARSHIP, r.bd_scholarship)) +
        ef('레슨 목적', editSelectHtml('adm-e-purpose', API.PURPOSE, r.bd_purpose)) +
        ef('우편번호', '<input class="input" id="adm-e-post" type="text" inputmode="numeric" maxlength="10" value="' + esc(r.bd_post_1 || '') + '" />') +
        ef('주소', '<input class="input" id="adm-e-addr1" type="text" maxlength="200" value="' + esc(r.bd_addr_1 || '') + '" />', true) +
        ef('상세주소', '<input class="input" id="adm-e-addr2" type="text" maxlength="100" value="' + esc(r.bd_addr_2 || '') + '" />', true) +
        ef('희망 과목 1', editSubjectHtml('adm-e-subject1', r.bd_subject_1)) +
        ef('세부 악기 1', editKindHtml('adm-e-kind1', r.bd_subject_1, r.bd_subject_kind_1)) +
        ef('희망 과목 2 (없으면 비움)', editSubjectHtml('adm-e-subject2', r.bd_subject_2)) +
        ef('세부 악기 2', editKindHtml('adm-e-kind2', r.bd_subject_2, r.bd_subject_kind_2)) +
        ef('레슨 장소', editChipsHtml('place', API.PLACES, r.bd_hope_place), true) +
        ef('장소 기타', '<input class="input" id="adm-e-place-etc" type="text" maxlength="100" placeholder="예: ○○문화센터" value="' + esc(r.bd_hope_place_etc || '') + '" />', true) +
        ef('레슨 형태', editChipsHtml('form', API.FORMS, r.bd_lesson_form), true) +
        ef('희망 요일', editChipsHtml('day', DAY_LIST, r.bd_hope_day), true) +
        ef('레슨 횟수', editSelectHtml('adm-e-count', API.LESSON_CNT, r.bd_lesson_cnt)) +
        ef('레슨 시간', editSelectHtml('adm-e-min', API.LESSON_MIN, r.bd_lesson_min)) +
        ef('학업 수준', editSelectHtml('adm-e-study', API.STUDY_LEVEL, r.bd_study_level)) +
        ef('연락 가능 시간', '<input class="input" id="adm-e-contact" type="text" maxlength="200" value="' + esc(r.bd_contact_time || '') + '" />') +
        ef('신청 본문', '<textarea class="input" id="adm-e-content" maxlength="4000" rows="8">' + esc(r.bd_content || '') + '</textarea>', true) +
      '</div>' +
      '<div class="adm-edit-err" id="adm-edit-err" role="alert" hidden></div>' +
      '<div class="adm-edit-actions">' +
        '<button class="btn btn-primary btn-sm" type="submit" id="adm-edit-save">저장</button>' +
        '<button class="btn btn-ghost btn-sm" type="button" data-admin-action="lesson-edit-cancel">취소</button>' +
        '<span class="adm-fhint">진행 상태·숨김 설정은 그대로 유지됩니다.</span>' +
      '</div>' +
    '</form>';
  }

  function startLessonEdit(id) {
    const r = state.lesson.row;
    if (!r || String(r.bd_idx) !== String(id)) return;
    const detail = document.querySelector('#adm-lesson-detail .adm-detail');
    const box = document.getElementById('adm-lesson-edit');
    if (!detail || !box) return;
    if (document.getElementById('adm-lesson-edit-form')) {
      box.scrollIntoView({ behavior: 'smooth', block: 'start' });
      const cur = document.getElementById('adm-e-name');
      if (cur) setTimeout(() => cur.focus({ preventScroll: true }), 60);
      return;
    }
    box.innerHTML = lessonEditHtml(r);
    detail.classList.add('adm-editing');
    box.scrollIntoView({ behavior: 'smooth', block: 'start' });
    const first = document.getElementById('adm-e-name');
    if (first) setTimeout(() => first.focus({ preventScroll: true }), 80);
  }

  function cancelLessonEdit() {
    const detail = document.querySelector('#adm-lesson-detail .adm-detail');
    const box = document.getElementById('adm-lesson-edit');
    if (box) box.innerHTML = '';
    if (detail) detail.classList.remove('adm-editing');
  }

  function editError(msg) {
    const el = document.getElementById('adm-edit-err');
    if (!el) { toastAdmin(msg); return; }
    el.textContent = msg;
    el.hidden = false;
    el.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }

  async function saveLessonEdit(form, btn) {
    const r = state.lesson.row || {};
    const id = form.getAttribute('data-id');
    const name = editVal('adm-e-name').trim();
    if (!name) return editError('신청자 이름을 입력해 주세요.');
    if (name.length > 20) return editError('이름은 20자 이내로 입력해 주세요.');
    const phone = editVal('adm-e-phone').trim();
    if (!/^0[0-9]{8,10}$/.test(phone.replace(/[^0-9]/g, ''))) return editError('휴대폰 번호를 확인해 주세요. (예: 010-0000-0000)');
    const email = editVal('adm-e-email').trim();
    if (email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return editError('이메일 형식을 확인해 주세요.');
    const birth = editVal('adm-e-birth').trim();
    if (birth && !/^(19|20)[0-9]{2}$/.test(birth)) return editError('출생연도는 4자리 숫자로 입력해 주세요. (예: 2013)');
    const s1 = editVal('adm-e-subject1');
    if (!s1) return editError('희망 과목 1을 선택해 주세요.');
    if (String(s1) !== String(r.bd_subject_1) && !editVal('adm-e-kind1')) return editError('세부 악기 1을 선택해 주세요.');
    const kindOf = (v) => { const b = String(v || '').split(':'); return b.length === 2 && b[1] !== '' ? parseInt(b[1], 10) : null; };
    const s2 = editVal('adm-e-subject2');
    if (s2 && String(s2) !== String(r.bd_subject_2 == null ? '' : r.bd_subject_2) && !editVal('adm-e-kind2')) return editError('세부 악기 2를 선택해 주세요.');
    const body = {
      bd_writer: name,
      bd_subject: name + ' 님의 레슨신청 입니다.',
      bd_sex: numOrNull(editVal('adm-e-sex')),
      bd_birth_year: codeOrNull(birth),
      bd_cell: phone,
      bd_kakao_id: codeOrNull(editVal('adm-e-kakao')),
      bd_email: codeOrNull(email),
      bd_post_1: codeOrNull(editVal('adm-e-post')),
      bd_addr_1: codeOrNull(editVal('adm-e-addr1')),
      bd_addr_2: codeOrNull(editVal('adm-e-addr2')),
      bd_scholarship: numOrNull(editVal('adm-e-scholarship')),
      bd_purpose: numOrNull(editVal('adm-e-purpose')),
      bd_subject_1: numOrNull(s1),
      bd_subject_kind_1: kindOf(editVal('adm-e-kind1')),
      bd_subject_2: numOrNull(s2),
      bd_subject_kind_2: s2 ? kindOf(editVal('adm-e-kind2')) : null,
      bd_hope_place: joinMulti(chipValues('place')) || null,
      bd_hope_place_etc: codeOrNull(editVal('adm-e-place-etc')),
      bd_lesson_form: joinMulti(chipValues('form')) || null,
      bd_hope_day: joinMulti(chipValues('day')) || null,
      bd_lesson_cnt: numOrNull(editVal('adm-e-count')),
      bd_lesson_min: numOrNull(editVal('adm-e-min')),
      bd_study_level: numOrNull(editVal('adm-e-study')),
      bd_contact_time: codeOrNull(editVal('adm-e-contact')),
      bd_content: codeOrNull(editVal('adm-e-content')),
    };
    if (r.bd_etc_data) {
      const d = API.parseNames(r.bd_etc_data);
      if (body.bd_subject_1) d.subject_name1 = API.instrumentLabel(body.bd_subject_1, body.bd_subject_kind_1); else delete d.subject_name1;
      if (body.bd_subject_2) d.subject_name2 = API.instrumentLabel(body.bd_subject_2, body.bd_subject_kind_2); else delete d.subject_name2;
      body.bd_etc_data = Object.keys(d).length ? JSON.stringify(d) : null;
    }
    if (btn) { btn.disabled = true; btn.textContent = '저장 중…'; }
    try {
      await apiPatch('t_bbs_type_formail', 'bd_idx=eq.' + encodeURIComponent(id), body);
      const s = state.lesson;
      const i = (s.all || []).findIndex((x) => String(x.bd_idx) === String(id));
      if (i >= 0) s.all[i] = prepareLesson(Object.assign({}, s.all[i], body));
      cancelLessonEdit();
      applyLessonFilters();
      await openLesson(id, { history: false });
      toastAdmin('레슨 신청 #' + id + '의 내용을 수정했습니다.');
    } catch (err) {
      editError(err.message || '저장하지 못했습니다.');
      if (btn) { btn.disabled = false; btn.textContent = '저장'; }
    }
  }

  /* ---------- teachers ---------- */
  async function loadTeachers(force) {
    const s = state.teacher;
    const list = document.getElementById('adm-teacher-list');
    if (!list) return;
    if (s.all && !force) { applyTeacherFilters(); return; }
    s.loading = true;
    list.innerHTML = '<div class="list-loading">선생님 목록을 불러오는 중…</div>';
    try {
      /* 활성(공개) 선생님 + 비활성(미공개) 선생님 계정을 함께 불러옵니다.
         비활성은 과목(m_subject_1)·선생님 구분(m_teacher_type)이 있는 예전 선생님 계정만 대상입니다. */
      const order = 'order=m_visit_date.desc.nullslast,m_user_no.desc';
      const active = await apiGetAll('t_member', ['select=' + TEACHER_LIST_SELECT, 'm_lesson_yn=eq.1', order]);
      const inactive = await apiGetAll('t_member', ['select=' + TEACHER_LIST_SELECT, 'm_lesson_yn=eq.0', 'm_subject_1=not.is.null', 'm_teacher_type=not.is.null', order]);
      /* 2026-12-19 — 활동 상태가 ‘탈퇴요청’인 선생님은 위 두 조회에서 빠질 수 있어(비활성+과목 없음 등) 따로 받아 합칩니다.
         메뉴 ‘탈퇴요청 (N)’ 건수와 목록이 같은 기준으로 보이게 하기 위해서입니다. */
      const withdrawn = await apiGetAll('t_member', ['select=' + TEACHER_LIST_SELECT, 'm_status=eq.' + enc('탈퇴요청'), order]).catch(() => []);
      const seenNo = {};
      const all = [];
      active.concat(inactive, withdrawn).forEach((x) => {
        const k = String(x && x.m_user_no);
        if (seenNo[k]) return;
        seenNo[k] = 1;
        all.push(x);
      });
      all.sort((a, b) => {
        const da = a.m_visit_date ? String(a.m_visit_date) : '';
        const db = b.m_visit_date ? String(b.m_visit_date) : '';
        if (da !== db) return da < db ? 1 : -1;
        return Number(b.m_user_no) - Number(a.m_user_no);
      });
      s.all = all.map(prepareTeacher);
      s.loadedAt = Date.now();
      s.fresh = all.filter(isNewTeacher).length;
      applyTeacherFilters();
    } catch (err) {
      list.innerHTML = '<div class="adm-empty">' + esc(err.message || '목록을 불러오지 못했습니다.') + '</div>';
    } finally { s.loading = false; }
  }

  function applyTeacherFilters(resetPage) {
    const s = state.teacher;
    if (resetPage) s.page = 1;
    const rows = (s.all || []).filter(teacherMatches);
    /* 현행화 ‘완료’ 필터를 걸면 현행화 날짜 최신순 — ‘전체’·‘미완료’일 때는 기본 정렬(최근 접속 순) 유지 */
    if (s.prof === 'done' || s.prof === 'done_unverified' || s.prof === 'unreviewed') {
      rows.sort((a, b) => {
        const ta = profileTime(a);
        const tb = profileTime(b);
        if (ta !== tb) return tb - ta;
        return Number(b.m_user_no) - Number(a.m_user_no);
      });
    }
    s.total = rows.length;
    const pages = Math.max(1, Math.ceil(rows.length / PAGE));
    if (s.page > pages) s.page = pages;
    s.rows = rows.slice((s.page - 1) * PAGE, s.page * PAGE);
    paintTeachers();
  }

  function paintTeachers() {
    const s = state.teacher;
    const list = document.getElementById('adm-teacher-list');
    if (!list) return;
    const totalEl = document.getElementById('adm-teacher-total');
    if (totalEl) totalEl.textContent = num(s.total);
    const scope = document.getElementById('adm-teacher-scope');
    if (scope) scope.textContent = teacherFilterActive() ? '· 전체 ' + num((s.all || []).length) + '명 중' : '· 최근 접속 순 (활성·비활성 전체)';
    const newEl = document.getElementById('adm-teacher-new');
    if (newEl) newEl.innerHTML = s.fresh ? '· <b style="color:var(--violet-700)">새로 등록 ' + num(s.fresh) + '명</b> (최근 24시간)' : '';
    if (!s.rows.length) {
      list.innerHTML = '<div class="adm-empty">조건에 맞는 선생님이 없습니다.' + (teacherFilterActive() ? ' ‘전체/협의’ 포함을 켜거나 조건을 줄여 보세요.' : '') + '</div>';
    } else {
      list.innerHTML = '<div class="adm-row adm-row-head adm-row-teacher">' +
          '<span>선생님</span><span>연락처</span><span>레슨 가능 지역</span><span>학력·출신학교</span><span>전공과목</span><span>가입일 · 최근 접속</span><span class="adm-rowselcell-head">서류·인증</span>' +
        '</div>' + s.rows.map((r) => {
        const phone = phoneOf(r, ['m_cell_1', 'm_cell_2', 'm_cell_3']);
        const area = lessonAreaOf(r);
        const edu = eduOf(r);
        const major = majorOf(r);
        const majorMain = major.major || (major.instrument ? major.instrument : '-');
        const majorSubParts = [];
        if (major.grad) majorSubParts.push('대학원 ' + major.grad);
        if (major.major && major.instrument && major.instrument !== major.major) majorSubParts.push(major.instrument);
        const extraList = extraInstrumentsOf(r);
        if (extraList.length) majorSubParts.push('추가 ' + extraList.join('·'));
        const majorSub = majorSubParts.join(' · ') || (major.major || major.grad ? '' : '전공 미기재');
        const queued = verifyQueueRow(r);
        const prof = hasProfileUpdate(r) ? profShort(r.m_profile_updated_at) : '';
        const legacyDoc = hasLegacyDoc(r);
        const unreviewed = isProfileUnreviewed(r);
        return '<div class="adm-row adm-row-teacher' + (unreviewed ? ' has-prof-pick' : '') + '" data-prof="' + (prof ? '1' : '0') + '" data-legacy-doc="' + (legacyDoc ? '1' : '0') + '" data-admin-action="teacher-open" data-id="' + r.m_user_no + '">' +
          (unreviewed ? '<label class="adm-row-pick" title="확인 완료로 표시할 선생님 선택" onclick="event.stopPropagation()"><input type="checkbox" class="adm-prof-check" data-prof-check="' + esc(r.m_user_no) + '"' + (profIsChecked(r.m_user_no) ? ' checked' : '') + ' /></label>' : '') +
          '<span class="adm-name"><button class="adm-name-btn" type="button" data-admin-action="teacher-open" data-id="' + r.m_user_no + '" aria-label="' + esc(dash(r.m_name)) + ' 선생님 상세 열기">' + esc(dash(r.m_name)) + '</button>' +
            (isNewTeacher(r) ? ' <span class="adm-st adm-new">NEW</span>' : '') +
            (r.m_verified ? ' <span class="adm-st adm-done">✓ 인증</span>' : '') +
            (prof ? ' <span class="adm-st adm-prof" title="프로필 현행화 ' + esc(profDay(r.m_profile_updated_at)) + '">현행화 ' + esc(prof) + '</span>' : '') +
            (isProfileUnreviewed(r) ? ' <span class="adm-st adm-wait" title="관리자가 아직 확인하지 않은 현행화입니다">확인 필요</span>' : '') +
            (!unreviewed && hasProfileReviewed(r) ? ' <span class="adm-st adm-done" title="현행화 확인 완료 ' + esc(kstDateTime(r.m_profile_reviewed_at)) + '">✓ 확인</span>' : '') +
            (queued ? ' <span class="adm-st adm-ing">서류 검토</span>' : '') +
            (r.m_referrer_name ? ' <span class="adm-st adm-ref" title="추천인: ' + esc(r.m_referrer_name + (r.m_referrer_major ? ' · ' + r.m_referrer_major : '')) + '">추천인</span>' : '') +
            (isInactive(r) ? ' <span class="adm-st adm-hold">비활성</span>' : '') +
            (r.m_status && r.m_status !== '활성' && !(isInactive(r) && r.m_status === '비활성') ? ' <span class="adm-st adm-wait">' + esc(r.m_status) + '</span>' : '') +
            (birthLine(birthOf(r)) ? '<span class="adm-birth" title="생년월일 ' + esc(birthLine(birthOf(r))) + ' · 관리자 전용">' + esc(birthLine(birthOf(r))) + '</span>' : '') + '</span>' +
          '<span class="adm-mono">' + esc(dash(phone)) + '</span>' +
          '<span class="adm-addr" title="' + esc(area) + '">' + esc(area ? area.slice(0, 34) : '-') + '</span>' +
          cell2(edu.type ? (edu.type + (edu.grade ? ' · ' + edu.grade : '')) : '-', edu.schools.join(' → '), edu.type + (edu.grade ? ' · ' + edu.grade : '') + (edu.schools.length ? ' · ' + edu.schools.join(' → ') : '')) +
          cell2(majorMain, majorSub, majorMain + (majorSub ? ' · ' + majorSub : '')) +
          cell2(dateOf(r.m_access_date), '최근 ' + dateOf(r.m_visit_date), '가입일 ' + dateOf(r.m_access_date) + ' · 최근 접속일 ' + dateOf(r.m_visit_date)) +
          '<span class="adm-rowselcell adm-doccell">' +
            '<button class="btn btn-soft btn-sm adm-prof-alimtalk" type="button" data-admin-action="prof-alimtalk" data-id="' + esc(r.m_user_no) + '" title="' + esc(dash(r.m_name)) + ' 선생님께 ‘선생님 정보 업데이트 안내’ 알림톡을 보냅니다 (받는 분·내용 확인 후 발송)">정보 업데이트 알림톡</button>' +
            (unreviewed
              ? '<button class="btn btn-soft btn-sm adm-prof-ok" type="button" data-admin-action="prof-review" data-id="' + esc(r.m_user_no) + '" title="상세를 열지 않고 바로 현행화 확인 완료로 표시">확인</button>'
              : '') +
            (legacyDoc
              ? '<button class="adm-st adm-legacy-doc" type="button" data-admin-action="teacher-doc-open" data-focus="legacy" data-id="' + r.m_user_no + '" title="구 홈페이지 학력·경력 서류 있음 · 눌러서 상세에서 확인" aria-label="' + esc(dash(r.m_name)) + ' 선생님 구 홈페이지 학력·경력 서류 열기">구서류</button>'
              : '') +
            (queued
              ? '<button class="btn btn-primary adm-approve" type="button" data-admin-action="verify-approve" data-id="' + r.m_user_no + '" aria-label="' + esc(dash(r.m_name)) + ' 선생님 인증 승인">✓ 인증 승인</button>'
              : (r.m_verified === true ? '<span class="adm-st adm-done">✓ 인증</span>' : '<span class="adm-dim">-</span>')) +
            '<button class="adm-rowdel adm-danger adm-trowdel" type="button" data-admin-action="teacher-delete-row" data-id="' + esc(r.m_user_no) + '"' +
              ' aria-label="' + esc(dash(r.m_name)) + ' 선생님 #' + esc(r.m_user_no) + ' 삭제" title="상세에 들어가지 않고 바로 삭제">삭제</button>' +
          '</span>' +
        '</div>';
      }).join('');
    }
    paintPager('teacher', s, () => loadTeachers());
    paintTeacherActiveBar();
    paintVerifyQueue();
    paintVerifyReq();
    syncProfChecks();
  }

  /* 필터 안내 — ‘검토 대기’·‘현행화’만 보고 있을 때 한 줄로 알리고 바로 빠져나오게 한다. */
  const profCheckedIds = new Set();
  function profIsChecked(no) { return profCheckedIds.has(Number(no)); }
  function profChecked() {
    const ids = Array.from(profCheckedIds).filter((n) => n > 0);
    const rows = (state.teacher.all || []).filter(teacherMatches).filter(isProfileUnreviewed);
    return { ids: ids, all: rows.length > 0 && ids.length >= rows.length };
  }
  function profCheckToggle(no, on) {
    const n = Number(no);
    if (on) profCheckedIds.add(n); else profCheckedIds.delete(n);
    paintTeacherActiveBar();
  }
  /* 목록이 새로 그려진 뒤에도 체크를 유지하고, 남은 미확인에 없는 번호는 정리한다 */
  function syncProfChecks() {
    const alive = new Set(((state.teacher.all || [])).filter(isProfileUnreviewed).map((r) => Number(r.m_user_no)));
    Array.from(profCheckedIds).forEach((n) => { if (!alive.has(n)) profCheckedIds.delete(n); });
    document.querySelectorAll('.adm-prof-check').forEach((el) => {
      el.checked = profCheckedIds.has(Number(el.dataset.profCheck));
    });
    const all = document.getElementById('adm-prof-pick-all');
    if (all) all.checked = profChecked().all;
  }

  function paintTeacherActiveBar() {
    syncWithdrawTab();
    const box = document.getElementById('adm-teacher-activebar');
    if (!box) return;
    const s = state.teacher;
    let html = '';
    if (s.status === '탈퇴요청') {
      const wdTargets = withdrawBatchTargets();
      html += '<span class="adm-activebar-chip">탈퇴요청 선생님만 보는 중</span>' +
        '<span class="adm-dim">활동 상태가 ‘탈퇴요청’인 선생님 ' + num(s.total) + '명 · 전체 ' + num((s.all || []).length) + '명 중</span>' +
        '<button class="btn btn-ghost btn-sm" type="button" data-admin-action="adm-teacher-clearstatus">전체 보기</button>' +
        (wdTargets.length
          ? '<button class="btn btn-ghost btn-sm adm-danger adm-wd-batch" type="button" data-admin-action="teacher-withdraw-batch" title="매칭 이력이 없는 탈퇴요청 선생님만 한 번에 삭제합니다 (매칭 이력이 있는 선생님은 자동으로 건너뜀)">이력 없는 탈퇴요청 일괄 삭제 (' + num(wdTargets.length) + '명)</button>'
          : '');
    }
    if (s.verified === 'queue') {
      html += '<span class="adm-activebar-chip">전공 인증 ‘검토 대기’만 보는 중</span>' +
        '<span class="adm-dim">서류 사진이 올라온 미인증 선생님 · 전체 ' + num((s.all || []).length) + '명 중 ' + num(s.total) + '명</span>' +
        '<button class="btn btn-ghost btn-sm" type="button" data-admin-action="adm-teacher-clearbar">전체 보기</button>';
    }
    if (s.prof === 'undone') {
      html += '<span class="adm-activebar-chip">현행화 미완료</span>' +
        '<span class="adm-dim">프로필을 아직 현행화하지 않은 선생님 ' + num(s.total) + '명 · 최근 접속 순</span>' +
        '<button class="btn btn-ghost btn-sm" type="button" data-admin-action="adm-teacher-clearprof">현행화 필터 해제</button>';
    } else if (s.prof === 'unreviewed') {
      const checked = profChecked();
      html += '<span class="adm-activebar-chip">현행화 완료 · 미확인</span>' +
        '<span class="adm-dim">관리자가 아직 확인하지 않은 현행화 ' + num(s.total) + '명 · 현행화 최신순</span>' +
        '<label class="adm-pick-all" title="지금 목록의 미확인 선생님을 모두 선택"><input type="checkbox" id="adm-prof-pick-all"' +
          (checked.all ? ' checked' : '') + ' /> 전체 선택</label>' +
        '<button class="btn btn-primary btn-sm" type="button" data-admin-action="prof-review-checked"' + (checked.ids.length ? '' : ' disabled') +
          '>선택한 항목 확인 완료' + (checked.ids.length ? ' (' + num(checked.ids.length) + ')' : '') + '</button>' +
        '<button class="btn btn-ghost btn-sm" type="button" data-admin-action="prof-review-all">현재 목록 모두 확인 완료</button>' +
        '<button class="btn btn-ghost btn-sm" type="button" data-admin-action="adm-teacher-clearprof">현행화 필터 해제</button>';
    } else if (s.prof) {
      html += '<span class="adm-activebar-chip">' + (s.prof === 'done_unverified' ? '현행화 완료 · 미인증' : '현행화 완료 (전체)') + ' 최신순</span>' +
        '<span class="adm-dim">프로필을 현행화한 선생님 ' + num(s.total) + '명 · 날짜 최신순으로 보는 중</span>' +
        '<button class="btn btn-ghost btn-sm" type="button" data-admin-action="adm-teacher-clearprof">현행화 필터 해제</button>';
    }
    box.hidden = !html;
    box.innerHTML = html;
  }

  /* 서류 검토 대기 — 사진을 바로 보고 [✓ 인증 승인] 한 번으로 배지를 켠다. */
  function paintVerifyQueue() {
    const box = document.getElementById('adm-verify-queue');
    if (!box) return;
    const rows = (state.teacher.all || []).filter(verifyQueueRow);
    if (!rows.length) { box.innerHTML = ''; return; }
    const shown = rows.slice(0, 12);
    box.innerHTML = '<div class="adm-docq">' +
      '<div class="adm-docq-head"><b>서류 검토 대기</b> <span class="adm-st adm-wait">' + num(rows.length) + '명</span>' +
        '<span class="adm-dim">학력증명 서류 사진이 올라왔습니다. 사진을 확인하고 [✓ 인증 승인] 한 번으로 배지를 켜세요.</span></div>' +
      shown.map((r) => '<div class="adm-docq-row">' +
        '<span class="adm-docq-thumb" id="adm-doc-thumb-' + esc(r.m_user_no) + '"><span class="adm-dim">…</span></span>' +
        '<span class="adm-docq-who"><b>' + esc(dash(r.m_name)) + ' 선생님 <span class="adm-dim">· 회원번호 ' + esc(r.m_user_no) + '</span></b>' +
          '<span>' + esc(teacherSubject(r)) + ' · 신청 ' + esc(dateOf(r.m_verify_at)) + '</span></span>' +
        '<button class="btn btn-ghost btn-sm" type="button" data-admin-action="teacher-open" data-id="' + esc(r.m_user_no) + '">상세</button>' +
        '<button class="btn btn-primary adm-approve" type="button" data-admin-action="verify-approve" data-id="' + esc(r.m_user_no) + '">✓ 인증 승인</button>' +
      '</div>').join('') +
      (rows.length > shown.length ? '<p class="adm-dim" style="margin:8px 0 0;font-size:12px">12명까지만 미리 보입니다. [전공 인증 → 검토 대기] 필터에서 모두 볼 수 있습니다.</p>' : '') +
      '</div>';
    shown.forEach((r) => loadSignedPhotoInto(r.m_verify_photo_path, 'adm-doc-thumb-' + r.m_user_no, '인증 서류 사진 미리보기'));
  }

  /* 미인증 선생님 — 인증 요청 문구를 한 번에 복사할 수 있는 관리자 전용 목록 */
  /* ✓ 인증 요청 카톡 문구 복사 — 미인증 선생님 전체를 30명씩 페이지로 넘겨 본다.
     2026-12-13 제이(@jei338) 요청: 30명에서 잘리던 목록에 이전/다음 페이지를 붙여 끝까지 볼 수 있게. */
  const VERIFY_REQ_PAGE = 30;
  let verifyReqPage = 1;
  let verifyReqSig = '';

  function verifyReqRows() {
    const all = state.teacher.all || [];
    /* 현재 걸린 필터(과목·지역·이름 등)에 맞는 미인증 선생님만 보여 준다 */
    const base = teacherFilterActive() ? all.filter(teacherMatches) : all;
    return base.filter((r) => !r.m_verified && !isInactive(r));
  }

  function paintVerifyReq() {
    const box = document.getElementById('adm-verify-req');
    if (!box) return;
    const rows = verifyReqRows();
    if (!rows.length) { box.innerHTML = ''; verifyReqSig = ''; return; }
    /* 검색·필터가 바뀌어 대상이 달라지면 1페이지부터. 같은 목록이면 보던 페이지를 유지한다. */
    const sig = rows.length + '|' + rows.slice(0, 3).map((r) => r.m_user_no).join(',') + '|' +
      rows.slice(-3).map((r) => r.m_user_no).join(',');
    if (sig !== verifyReqSig) { verifyReqSig = sig; verifyReqPage = 1; }
    const pages = Math.max(1, Math.ceil(rows.length / VERIFY_REQ_PAGE));
    if (verifyReqPage > pages) verifyReqPage = 1;
    if (verifyReqPage < 1) verifyReqPage = 1;
    const start = (verifyReqPage - 1) * VERIFY_REQ_PAGE;
    const shown = rows.slice(start, start + VERIFY_REQ_PAGE);
    const wasOpen = !!box.querySelector('details[open]');
    const pager = pages <= 1 ? '' :
      '<div class="adm-verify-pager">' +
        '<span class="adm-dim">' + num(start + 1) + '~' + num(start + shown.length) + ' / ' + num(rows.length) + '명</span>' +
        '<span class="adm-dim">' + verifyReqPage + ' / ' + pages + '페이지</span>' +
        '<button class="btn btn-ghost btn-sm" type="button" data-admin-action="verify-req-page" data-page="' + (verifyReqPage - 1) + '"' +
          (verifyReqPage === 1 ? ' disabled' : '') + '>‹ 이전</button>' +
        '<button class="btn btn-ghost btn-sm" type="button" data-admin-action="verify-req-page" data-page="' + (verifyReqPage + 1) + '"' +
          (verifyReqPage === pages ? ' disabled' : '') + '>다음 ›</button>' +
      '</div>';
    box.innerHTML = '<details class="adm-verify-req card"' + (wasOpen ? ' open' : '') + '>' +
      '<summary><b>✓ 인증 요청 카톡 문구 복사</b> <span class="adm-st adm-wait">미인증 ' + num(rows.length) + '명</span>' +
        '<span class="adm-dim">— 선생님 이름·본인 전용 링크가 자동으로 채워집니다 (자동 발송 없음 · 복사·확인 후 개별 알림톡)</span></summary>' +
      '<div class="adm-verify-req-body">' +
        '<p class="adm-dim" style="margin:8px 0 4px;font-size:12px">목록의 검색·필터가 그대로 적용됩니다. 30명씩 페이지로 넘겨 보거나, [전공 인증 → 미인증]·이름 검색으로 좁혀 주세요.</p>' +
        shown.map((r) => '<div class="adm-verify-req-row">' +
          '<span class="adm-name">' + esc(dash(r.m_name)) +
            (birthLine(birthOf(r)) ? ' <span class="adm-birth">' + esc(birthLine(birthOf(r))) + '</span>' : '') + '</span>' +
          '<span class="adm-dim">' + esc(teacherSubject(r)) + '</span>' +
          '<button class="btn btn-soft btn-sm" type="button" data-admin-action="teacher-verify-copy" data-id="' + esc(r.m_user_no) + '">인증 요청 카톡 복사</button>' +
          '<button class="btn btn-ghost btn-sm" type="button" data-admin-action="verify-alimtalk" data-id="' + esc(r.m_user_no) + '" title="' + esc(dash(r.m_name)) + ' 선생님께 ‘선생님 전공 인증 안내’ 알림톡을 보냅니다 (받는 분·내용 확인 후 발송)">알림톡 발송</button>' +
          '<button class="btn btn-ghost btn-sm" type="button" data-admin-action="teacher-open" data-id="' + esc(r.m_user_no) + '">상세</button>' +
        '</div>').join('') +
        pager +
      '</div></details>';
  }

  /* 관리자 전용: 비공개 버킷의 서명 URL(10분)로만 사진 열람 */
  async function signPhotoUrl(path) {
    const seg = String(path).split('/').map(encodeURIComponent).join('/');
    const res = await authFetch('/storage/v1/object/sign/teacher-photos/' + seg, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ expiresIn: 600 }),
    });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    const d = await res.json();
    const rel = d.signedURL || d.signedUrl || '';
    if (!rel) throw new Error('no signed url');
    return API.BASE + '/storage/v1' + rel;
  }
  async function loadTeacherPhoto(path, boxId, altText) {
    const box = document.getElementById(boxId || 'adm-teacher-photo');
    if (!box || !path) return;
    try {
      const src = await signPhotoUrl(path);
      if (!box.isConnected) return;
      box.innerHTML = '<a href="' + esc(src) + '" target="_blank" rel="noopener">' +
          '<img src="' + esc(src) + '" alt="' + esc(altText || '선생님 프로필 사진 (관리자 전용)') + '" style="max-width:220px;max-height:220px;border-radius:14px;border:1px solid var(--line-2)" />' +
        '</a><p class="adm-dim" style="margin:6px 0 0;font-size:11.5px">비공개 사진 · 관리자만 열람 (링크 10분 유효)</p>';
    } catch (err) {
      if (box.isConnected) box.innerHTML = '<span class="adm-dim">사진을 불러오지 못했습니다. (파일이 삭제되었거나 권한이 없습니다)</span>';
    }
  }
  /* 서류 검토 대기 미리보기용 작은 썹네일 */
  async function loadSignedPhotoInto(path, boxId, altText) {
    const box = document.getElementById(boxId);
    if (!box || !path) return;
    try {
      const src = await signPhotoUrl(path);
      if (!box.isConnected) return;
      box.innerHTML = '<a href="' + esc(src) + '" target="_blank" rel="noopener" title="사진 크게 보기">' +
        '<img src="' + esc(src) + '" alt="' + esc(altText || '인증 서류 사진 (관리자 전용)') + '" /></a>';
    } catch (err) {
      if (box.isConnected) box.innerHTML = '<span class="adm-dim" style="font-size:11px">사진 없음</span>';
    }
  }

  function verifyMethodLabel(m) {
    return { docs: '서류 사진 업로드', mail: '대학교 웹메일', link: '연주·레슨 영상 링크', kakao: '카카오톡 채널 전송' }[m] || (m || '-');
  }
  function parseAreaText(txt) {
    return String(txt || '').split(/[,·|\n]/).map((s) => s.trim()).filter(Boolean).map((s) => {
      const p = s.split(/\s+/);
      return { sido: p[0] || '', gu: p.slice(1).join(' ') };
    }).filter((a) => a.sido);
  }
  function daysOf(r) {
    return String((r && r.m_lesson_days) || '').split(/\s*,\s*/).map((s) => s.trim()).filter(Boolean);
  }

  function teacherEditHtml(r) {
    const phone = phoneOf(r, ['m_cell_1', 'm_cell_2', 'm_cell_3']);
    const days = daysOf(r);
    const b = birthOf(r);
    const ef = (label, inner, full) => '<label class="adm-f' + (full ? ' adm-f-full' : '') + '"><span>' + esc(label) + '</span>' + inner + '</label>';
    return '<div class="adm-detail card" id="adm-teacher-edit">' +
      '<div class="adm-detail-head">' +
        '<div><span class="adm-detail-kicker">선생님 #' + esc(r.m_user_no) + ' · 정보 수정</span>' +
          '<h2>' + esc(dash(r.m_name)) + ' 선생님 정보 수정</h2>' +
          '<p>입력한 값으로 저장됩니다. 비우면 해당 항목은 ‘없음’으로 저장되고, 이름·휴대폰·성별·과목은 비울 수 없습니다.</p></div>' +
        '<button class="adm-close" type="button" data-admin-action="teacher-edit-cancel" data-id="' + esc(r.m_user_no) + '" aria-label="수정 취소">✕</button>' +
      '</div>' +
      '<div class="adm-fgrid">' +
        ef('이름 (실명)', '<input class="input" id="adm-te-name" type="text" maxlength="20" value="' + esc(r.m_name || '') + '" />') +
        ef('성별', selectHtml('adm-te-sex', [['1', '남자'], ['2', '여자']], r.m_sex, 'adm-finput')) +
        ef('생년월일', '<div class="adm-birth-edit">' +
          selectHtml('adm-te-byear', [['', '연도']].concat(birthYearOptions().map((y) => [String(y), y + '년'])), birthNum(r.m_birth_year) || '', 'adm-finput') +
          selectHtml('adm-te-bmonth', [['', '월']].concat(Array.from({ length: 12 }, (_, i) => [String(i + 1), (i + 1) + '월'])), birthNum(r.m_birth_month) || '', 'adm-finput') +
          selectHtml('adm-te-bday', [['', '일']].concat(Array.from({ length: 31 }, (_, i) => [String(i + 1), (i + 1) + '일'])), birthNum(r.m_birth_day) || '', 'adm-finput') +
          '</div><p class="adm-dim" style="margin:4px 0 0;font-size:11.5px">' + (b.date ? esc(b.date + ' · ' + b.text) : '연도만 입력해도 됩니다. (관리자 전용 · 공개 안 됨)') + '</p>', true) +
        ef('휴대폰', '<input class="input" id="adm-te-phone" type="tel" value="' + esc(phone === '-' ? '' : phone) + '" placeholder="010-0000-0000" />') +
        ef('카카오톡 ID', '<input class="input" id="adm-te-kakao" type="text" maxlength="50" value="' + esc(r.m_kakao_id || '') + '" />') +
        ef('이메일', '<input class="input" id="adm-te-email" type="email" value="' + esc(r.m_email || '') + '" />') +
        ef('과목', selectHtml('adm-te-subject', Object.keys(API.SUBJECT).map((k) => [k, API.SUBJECT[k]]), r.m_subject_1, 'adm-finput')) +
        ef('세부 전공 악기', '<select class="input adm-finput" id="adm-te-kind">' + editKindOptions(r.m_subject_1, r.m_subject_kind_1) + '</select>') +
        ef('악기 표시명', '<input class="input" id="adm-te-instrument" type="text" maxlength="40" value="' + esc(r.m_instrument_name || '') + '" placeholder="예: 실용음악피아노 (재즈)" />') +
        ef('추가 악기 (선택 · 중복 선택)', '<div class="chip-row" id="adm-te-extra">' +
          (API.EXTRA_INSTRUMENTS || []).map((n) => '<button type="button" class="chip' + (extraInstrumentsOf(r).indexOf(n) >= 0 ? ' active' : '') + '" data-admin-action="teacher-edit-extra" data-name="' + esc(n) + '">' + esc(n) + '</button>').join('') +
          '</div><input type="hidden" id="adm-te-extras" value="' + esc(extraInstrumentsOf(r).join(', ')) + '" /><p class="adm-dim" style="margin:4px 0 0;font-size:11.5px">공개 선생님 목록·현행화 링크에 ‘추가 악기’로 표시됩니다.</p>', true) +
        ef('학력 구분', selectHtml('adm-te-type', Object.keys(API.TEACHER_TYPE).map((k) => [k, API.TEACHER_TYPE[k]]), r.m_teacher_type, 'adm-finput')) +
        ef('학년', selectHtml('adm-te-grade', [['', '해당 없음'], ['1', '1학년'], ['2', '2학년'], ['3', '3학년'], ['4', '4학년']], r.m_school_grade, 'adm-finput')) +
        ef('학년 기준연도', '<input class="input" id="adm-te-year" type="number" min="2000" max="2100" value="' + esc(r.m_grade_base_year || '') + '" placeholder="예: 2026" />') +
        ef('대학교', '<input class="input" id="adm-te-school" type="text" maxlength="60" value="' + esc((API.eduClean ? API.eduClean(r.m_school_2) : r.m_school_2) || '') + '" placeholder="예: 한국예술종합학교" />') +
        ef('대학교 전공', '<input class="input" id="adm-te-major" type="text" maxlength="60" value="' + esc((API.eduClean ? API.eduClean(r.m_major_2) : r.m_major_2) || (API.eduClean ? API.eduClean(r.m_major_1) : r.m_major_1) || '') + '" placeholder="예: 바이올린" />') +
        ef('대학원', '<input class="input" id="adm-te-grad" type="text" maxlength="60" value="' + esc((API.eduClean ? API.eduClean(r.m_school_3) : r.m_school_3) || '') + '" placeholder="대학원이 없으면 비워 두세요" />') +
        ef('대학원 전공', '<input class="input" id="adm-te-gradmajor" type="text" maxlength="60" value="' + esc((API.eduClean ? API.eduClean(r.m_major_3) : r.m_major_3) || '') + '" placeholder="예: 음악교육" />') +
        ef('학력 기타', '<input class="input" id="adm-te-eduetc" type="text" maxlength="40" value="' + esc(r.m_edu_etc || '') + '" />') +
        ef('레슨 경력', selectHtml('adm-te-career', [['', '선택 안 함']].concat(Object.keys(API.CAREER).map((k) => [k, API.CAREER[k]])), r.m_career, 'adm-finput')) +
        ef('레슨 대상', '<input class="input" id="adm-te-student" type="text" maxlength="80" value="' + esc(r.m_lesson_student || '') + '" placeholder="예: 유아·초등" />') +
        ef('레슨 방식', '<input class="input" id="adm-te-style" type="text" maxlength="80" value="' + esc(r.m_lesson_style || '') + '" placeholder="예: 방문 1:1" />') +
        ef('희망 장소', '<input class="input" id="adm-te-hope" type="text" maxlength="80" value="' + esc(r.m_hope_place || '') + '" />') +
        ef('레슨 가능 지역', '<input class="input" id="adm-te-area" type="text" value="' + esc(lessonAreaOf(r) === '-' ? '' : lessonAreaOf(r)) + '" placeholder="예: 서울 강남구, 인천 연수구" />', true) +
        ef('레슨 가능 요일', '<div class="chip-row" id="adm-te-daypick">' +
          ['월','화','수','목','금','토','일'].map((d) => '<button type="button" class="chip' + (days.indexOf(d) >= 0 ? ' active' : '') + '" data-admin-action="teacher-edit-day" data-day="' + d + '">' + d + '</button>').join('') +
          '</div><input type="hidden" id="adm-te-days" value="' + esc(days.join(', ')) + '" />', true) +
        ef('추천인 성함', '<input class="input" id="adm-te-refname" type="text" maxlength="20" value="' + esc(r.m_referrer_name || '') + '" />') +
        ef('추천인 전공 악기', '<input class="input" id="adm-te-refmajor" type="text" maxlength="40" value="' + esc(r.m_referrer_major || '') + '" />') +
        ef('추천인 연락처', '<input class="input" id="adm-te-refphone" type="tel" value="' + esc(r.m_referrer_phone || '') + '" />') +
      '</div>' +
      '<div class="field" style="margin-top:14px"><label for="adm-te-intro">자기소개(원문)</label>' +
        '<textarea class="input" id="adm-te-intro" rows="7" maxlength="2000">' + esc(r.m_etc || '') + '</textarea></div>' +
      '<div class="field"><label for="adm-te-memo">관리자 메모 (외부 비공개)</label>' +
        '<textarea class="input" id="adm-te-memo" rows="3" maxlength="2000" placeholder="예: 12/6 통화 완료, 12월 중 매칭 희망">' + esc(r.m_admin_memo || '') + '</textarea></div>' +
      '<div class="adm-edit-err" id="adm-te-edit-err" role="alert" hidden></div>' +
      '<div class="adm-edit-actions">' +
        '<button class="btn btn-primary btn-sm" type="button" data-admin-action="teacher-edit-save" data-id="' + esc(r.m_user_no) + '" id="adm-te-save">저장</button>' +
        '<button class="btn btn-ghost btn-sm" type="button" data-admin-action="teacher-edit-cancel" data-id="' + esc(r.m_user_no) + '">취소</button>' +
      '</div>' +
    '</div>';
  }

  function startTeacherEdit(id) {
    const r = (state.teacher.all || []).find((x) => Number(x.m_user_no) === Number(id));
    const box = document.getElementById('adm-teacher-detail');
    if (!box) return;
    if (!r) { toastAdmin('선생님 정보를 찾지 못했습니다. 목록을 새로고침해 주세요.'); return; }
    box.innerHTML = teacherEditHtml(r);
    box.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  async function saveTeacherEdit(id, btn) {
    const val = (elId) => { const el = document.getElementById(elId); return el ? String(el.value || '').trim() : ''; };
    const errBox = document.getElementById('adm-te-edit-err');
    const fail = (msg) => {
      if (errBox) { errBox.hidden = false; errBox.textContent = msg; errBox.scrollIntoView({ behavior: 'smooth', block: 'center' }); }
      toastAdmin(msg);
    };
    const kindVal = val('adm-te-kind');
    const payload = {
      name: val('adm-te-name'),
      sex: val('adm-te-sex'),
      phone: val('adm-te-phone'),
      kakao: val('adm-te-kakao'),
      email: val('adm-te-email'),
      subject: val('adm-te-subject'),
      instrument: val('adm-te-instrument'),
      teacher_type: val('adm-te-type'),
      grade: val('adm-te-grade'),
      grade_base_year: val('adm-te-year'),
      school: val('adm-te-school'),
      grad_school: val('adm-te-grad'),
      major: val('adm-te-major'),
      grad_major: val('adm-te-gradmajor'),
      edu_etc: val('adm-te-eduetc'),
      career: val('adm-te-career'),
      lesson_days: val('adm-te-days'),
      intro: val('adm-te-intro'),
      lesson_student: val('adm-te-student'),
      lesson_style: val('adm-te-style'),
      hope_place: val('adm-te-hope'),
      referrer_name: val('adm-te-refname'),
      referrer_major: val('adm-te-refmajor'),
      referrer_phone: val('adm-te-refphone'),
      memo: val('adm-te-memo'),
      birth_year: val('adm-te-byear'),
      birth_month: val('adm-te-bmonth'),
      birth_day: val('adm-te-bday'),
      extra_instruments: String((document.getElementById('adm-te-extras') || {}).value || '').split(/\s*,\s*/).filter(Boolean),
    };
    if (kindVal) {
      const parts = String(kindVal).split(':');
      payload.kind = parts[1] || '';
    }
    const areas = parseAreaText(val('adm-te-area'));
    if (!areas.length) { fail('레슨 가능 지역을 하나 이상 적어주세요. (예: 서울 강남구)'); return; }
    const badArea = areas.filter((a) => !SIDO.some((d) => d.key === a.sido));
    if (badArea.length) { fail('지역은 시·도 이름부터 적어주세요. (예: 서울 강남구) — 확인: ' + badArea.map((a) => a.sido).join(', ')); return; }
    payload.areas = areas;
    if (!payload.name) { fail('이름을 적어주세요.'); return; }
    if (!/^0\d{8,10}$/.test(payload.phone.replace(/[\s()\-]/g, ''))) { fail('휴대폰 번호 형식을 확인해주세요. (예: 010-0000-0000)'); return; }
    if (payload.email && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(payload.email)) { fail('이메일 형식을 확인해주세요.'); return; }
    if (payload.referrer_phone && !/^0\d{8,10}$/.test(payload.referrer_phone.replace(/[\s()\-]/g, ''))) { fail('추천인 연락처 형식을 확인해주세요.'); return; }
    if (btn) { btn.disabled = true; btn.textContent = '저장 중…'; }
    try {
      await apiRpc('ln_admin_update_teacher', { p_teacher_no: Number(id), p_payload: payload });
      toastAdmin('선생님 정보를 저장했습니다.');
      await loadTeachers(true);
      openTeacher(id, { scroll: false, history: false });
    } catch (err) {
      if (errBox) { errBox.hidden = false; errBox.textContent = '저장하지 못했습니다. ' + (err.message || ''); }
      toastAdmin('저장하지 못했습니다. ' + (err.message || ''));
      if (btn) { btn.disabled = false; btn.textContent = '저장'; }
    }
  }

  function toggleEditDay(btn) {
    const d = btn.dataset.day;
    const hidden = document.getElementById('adm-te-days');
    if (!hidden) return;
    const cur = String(hidden.value || '').split(/\s*,\s*/).filter(Boolean);
    const i = cur.indexOf(d);
    if (i >= 0) cur.splice(i, 1); else cur.push(d);
    hidden.value = cur.join(', ');
    btn.classList.toggle('active', i < 0);
  }

  /* 추가 악기 칩 — 누를 때마다 고르기/풀기, 정해진 보기 순서대로 hidden 값에 적는다 */
  function toggleEditExtra(btn) {
    const name = btn.dataset.name;
    const hidden = document.getElementById('adm-te-extras');
    if (!hidden) return;
    const cur = String(hidden.value || '').split(/\s*,\s*/).filter(Boolean);
    const i = cur.indexOf(name);
    if (i >= 0) cur.splice(i, 1); else cur.push(name);
    const order = API.EXTRA_INSTRUMENTS || [];
    cur.sort((a, b) => order.indexOf(a) - order.indexOf(b));
    hidden.value = cur.join(', ');
    btn.classList.toggle('active', i < 0);
  }

  function teacherDetailHtml(r, prof) {
    const phone = phoneOf(r, ['m_cell_1', 'm_cell_2', 'm_cell_3']);
    const addr = [r.m_addr_1, r.m_addr_2].filter(Boolean).join(' ');
    const area = [r.m_sido_1, r.m_sigungu_1].filter(Boolean).join(' ');
    const inactive = isInactive(r);
    /* 현행화 링크 본인확인 상태 (2026-12-09) — 잠금·출생연도 미입력 표시 */
    let gateNote = '';
    if (prof && prof.token) {
      if (prof.has_birth_year === false) {
        gateNote += '<p class="adm-pf-warn">⚠ 출생연도 미입력 선생님 — 본인확인은 <b>성함 + 휴대폰 번호 뒷 4자리</b>로 합니다. (프로필을 저장해 출생연도를 받으면 자동으로 성함+출생연도 확인으로 바뀝니다)</p>';
      }
      if (prof.gate_locked) {
        gateNote += '<p class="adm-pf-lock">🔒 본인확인 잠김 — ' + esc(kstDateTime(prof.gate_locked_until)) + '까지 (오입력 ' + esc(String(prof.gate_fail_count || 0)) + '회)' +
          (prof.gate_last_fail_at ? ' · 마지막 오입력 ' + esc(kstDateTime(prof.gate_last_fail_at)) : '') + '</p>';
      } else if (prof.gate_fail_count) {
        gateNote += '<p class="adm-dim">본인확인 오입력 ' + esc(String(prof.gate_fail_count)) + '회 (5회면 잠김)</p>';
      }
      if (prof.gate_locked || prof.gate_fail_count) {
        gateNote += '<button class="btn btn-soft btn-sm" style="margin-top:6px" type="button" data-admin-action="teacher-profile-unlock" data-id="' + esc(r.m_user_no) + '">본인확인 잠금 해제</button>';
      }
    }
    return '<div class="adm-detail card">' +
      '<div class="adm-detail-head">' +
        '<div><button class="adm-back-link" type="button" data-admin-action="detail-close" data-tab="teachers">← 선생님 목록</button>' +
          '<span class="adm-detail-kicker">선생님 #' + esc(r.m_user_no) + (inactive ? ' · 비활성' : '') + '</span>' +
          '<h2>' + esc(dash(r.m_name)) + ' 선생님' +
            ' <span id="adm-t-vis-state">' + (inactive ? '<span class="adm-st adm-hold">비활성</span>' : '<span class="adm-st adm-done">공개 중</span>') + '</span></h2>' +
          '<p>' + esc(teacherSubject(r)) + ' · ' + esc(area || '지역 미기재') + '</p>' +
          (extraInstrumentsOf(r).length ? '<p class="adm-dim" style="margin:2px 0 0">추가 악기: <b>' + esc(extraInstrumentsOf(r).join(', ')) + '</b></p>' : '') + '</div>' +
        '<button class="adm-close" type="button" data-admin-action="detail-close" data-tab="teachers" aria-label="상세 닫기">✕</button>' +
      '</div>' +      '<div class="adm-manage-row">' +
        '<div><b>선생님 관리</b><p>[정보 수정]으로 이름·연락처·전공·학력·지역·요일·소개·추천인·메모를 직접 고칠 수 있습니다. [숨김 처리]하면 공개 선생님 목록·매칭 추천 후보에서 바로 빠지고, [공개 전환]하면 다시 나옵니다. [삭제]는 되돌릴 수 없습니다.</p></div>' +
        '<button class="btn btn-primary btn-sm" type="button" data-admin-action="teacher-edit" data-id="' + esc(r.m_user_no) + '">정보 수정</button>' +
        '<button class="btn ' + (inactive ? 'btn-primary' : 'btn-ghost') + ' btn-sm" type="button" data-admin-action="teacher-hide" data-id="' + esc(r.m_user_no) + '" data-visible="' + (inactive ? 'true' : 'false') + '">' +
          (inactive ? '공개 전환' : '숨김 처리') + '</button>' +
        '<button class="btn btn-ghost btn-sm adm-danger" type="button" data-admin-action="teacher-delete-ask" data-id="' + esc(r.m_user_no) + '">삭제</button>' +
      '</div>' +
      '<div id="adm-teacher-delete-confirm"></div>' +
      (inactive ? '<div class="adm-inactive-note"><b>비활성 선생님입니다.</b><p>공개 선생님 목록(#/teachers)과 매칭 추천 기본 대상에서 빠져 있습니다. 현행화 링크를 보내 [저장하고 계속 활동하기]를 받거나, 아래에서 상태를 ‘활성’으로 저장하면 다시 공개됩니다. 링크는 자동 발송되지 않습니다.</p></div>' : '') +
      '<div class="adm-verify-row">' +
        '<div><b>✓ 인증 선생님 배지</b><p>승인하면 공개 선생님 목록(#/teachers)과 추천 후보, 학부모 전달 요약에 ‘✓ 인증 선생님’ 배지가 표시됩니다.</p>' +
        (r.m_verify_status === 'requested' ? '<p class="adm-dim">인증 신청: ' + esc(r.m_verify_method || '-') + ' · ' + esc(r.m_verify_note || '제출 내용 없음') + ' · ' + esc(dateOf(r.m_verify_at)) + '</p>' : '') +
        '</div>' +
        '<span id="adm-verify-state">' + (r.m_verified ? '<span class="adm-st adm-done">✓ 인증 선생님</span>' : '<span class="adm-st adm-wait">미인증</span>') + '</span>' +
        '<button class="btn ' + (r.m_verified ? 'btn-ghost' : 'btn-primary') + ' btn-sm" type="button" data-admin-action="verify-toggle" data-id="' + esc(r.m_user_no) + '" data-next="' + (r.m_verified ? 'false' : 'true') + '">' +
          (r.m_verified ? '인증 해제' : '✓ 인증 승인') + '</button>' +
      '</div>' +
      (verifyQueueRow(r)
        ? '<div class="adm-docq-note">서류 사진이 올라온 <b>검토 대기</b> 선생님입니다. 아래 <b>전공 인증 서류 사진</b>을 확인한 뒤 [✓ 인증 승인]을 누르면 공개 목록·추천에 배지가 표시됩니다.</div>'
        : '') +
      profileReviewHtml(r) +
      '<div class="adm-manage-row">' +
        '<div><b>프로필 현행화 링크</b><p>로그인 없이 본인이 지역·요일·소개를 직접 고칠 수 있는 링크입니다. <b>기본 안내형</b> 문구를 <b>복사해</b> 카카오톡으로 보내거나, 아래 <b>[정보 업데이트 알림톡]</b>으로 바로 보낼 수 있습니다. (전체 일괄 발송 없음 · 1명씩 확인 후 발송)</p>' +
        '<p class="adm-dim">2026-12-09부터 링크를 열면 본인확인을 먼저 합니다 — <b>성함 + 출생연도</b>(출생연도 미입력 선생님은 <b>성함 + 휴대폰 뒷 4자리</b>). 5회 오입력 시 30분 잠금.</p>' +
        gateNote +
        '</div>' +
        '<select class="input adm-select" id="adm-t-status" aria-label="선생님 상태">' +
          ['활성', '미확인', '휴식', '비활성', '탈퇴요청'].map((st) => '<option value="' + st + '"' + ((r.m_status || '활성') === st ? ' selected' : '') + '>' + st + '</option>').join('') +
        '</select>' +
        '<button class="btn btn-primary btn-sm" type="button" data-admin-action="teacher-status-set" data-id="' + esc(r.m_user_no) + '">상태 저장</button>' +
        '<button class="btn ' + (r.m_verified ? 'btn-ghost' : 'btn-soft') + ' btn-sm" type="button" data-admin-action="teacher-verify-copy" data-id="' + esc(r.m_user_no) + '"' + (r.m_verified ? ' title="이미 인증된 선생님입니다"' : '') + '>인증 요청 카톡 복사</button>' +
      '</div>' +
      '<div class="adm-pf-block">' +
        '<b>현행화 문구</b>' +
        '<div class="adm-pf-line">' +
          '<span class="adm-pf-label">기본 안내형</span>' +
          '<button class="btn btn-soft btn-sm" type="button" data-admin-action="teacher-profile-copy" data-kind="basic" data-id="' + esc(r.m_user_no) + '">문구 복사</button>' +
        '</div>' +
        '<div class="adm-pf-line">' +
          '<span class="adm-pf-label">카카오 알림톡 <span class="adm-dim" style="font-weight:600">(바로 발송)</span></span>' +
          '<button class="btn btn-primary btn-sm" type="button" data-admin-action="prof-alimtalk" data-id="' + esc(r.m_user_no) + '" title="' + esc(dash(r.m_name)) + ' 선생님께 ‘선생님 정보 업데이트 안내’ 알림톡을 보냅니다 (받는 분·내용 확인 후 발송)">정보 업데이트 알림톡</button>' +
        '</div>' +
      '</div>' +
      '<dl class="adm-fields">' +
        field('실명', esc(dash(r.m_name))) +
        field('성별', esc(Number(r.m_sex) === 1 ? '남자' : Number(r.m_sex) === 2 ? '여자' : '-')) +
        field('생년월일 (관리자 전용)', esc(birthOf(r).date || '-')) +
        field('나이', birthOf(r).text ? esc(birthOf(r).text + ' · ' + kstToday().y + '-' + ('0' + kstToday().m).slice(-2) + '-' + ('0' + kstToday().d).slice(-2) + ' 기준') : '-') +
        field('휴대폰', phoneLinks(phone)) +
        field('카카오톡 ID', esc(dash(r.m_kakao_id))) +
        field('이메일', r.m_email ? '<a href="mailto:' + esc(r.m_email) + '">' + esc(r.m_email) + '</a>' : '') +
        field('거주지', esc(addr || '-') + (r.m_post_1 ? ' <span class="adm-dim">(' + esc(r.m_post_1) + ')</span>' : '')) +
        field('레슨 가능 지역', esc(lessonAreaOf(r) || '-')) +
        field('출신학교', esc((function () { const e = eduOf(r); return [e.type].concat(e.schools).filter(Boolean).join(' · ') || '-'; })())) +
        field('과목', esc(teacherSubject(r))) +
        field('희망 장소', esc(dash(r.m_hope_place))) +
        field('학력 구분', esc((Number(r.m_teacher_type) === 5 && r.m_edu_etc) ? r.m_edu_etc : (API.label(API.TEACHER_TYPE, r.m_teacher_type) || '-'))) +
        field('학년', esc(schoolGradeText(r) || '- (재학·휴학일 때만 기록)')) +
        field('학년 기준연도', esc(r.m_grade_base_year ? r.m_grade_base_year + '년' : '-')) +
        field('대학교', esc(cleanDash(r.m_school_2))) +
        field('대학교 전공', esc(cleanDash(r.m_major_2 || r.m_major_1))) +
        field('대학원', esc(cleanDash(r.m_school_3))) +
        field('대학원 전공', esc(cleanDash(r.m_major_3))) +
        field('경력', esc(dash(API.label(API.CAREER, r.m_career)))) +
        field('선생님 구분', esc(dash(API.label(API.TEACHER_TYPE, r.m_teacher_type)))) +
        field('레슨 대상', esc(dash(r.m_lesson_student))) +
        field('레슨 방식', esc(dash(r.m_lesson_style))) +
        field('활동 상태', esc(r.m_status || '활성')) +
        field('공개 상태', isInactive(r) ? '<span class="adm-st adm-hold">비활성 (미공개)</span>' : '<span class="adm-st adm-done">활성 (공개)</span>') +
        field('레슨 가능 요일', esc(dash(r.m_lesson_days))) +
        field('최근 현행화', esc(profDay(r.m_profile_updated_at)) + (hasProfileUpdate(r) ? ' <span class="adm-dim">(한국 시간 기준)</span>' : '')) +
        field('현행화 확인', hasProfileReviewed(r)
          ? esc(kstDateTime(r.m_profile_reviewed_at)) + ' <span class="adm-dim">(한국 시간)</span>' + (isProfileUnreviewed(r) ? ' <span class="adm-st adm-wait">확인 필요</span>' : '')
          : (hasProfileUpdate(r) ? '<span class="adm-st adm-wait">확인 필요</span>' : '-')) +
        field('가입일', esc(dateOf(r.m_access_date))) +
        field('최근 접속일', esc(dateOf(r.m_visit_date))) +
      '</dl>' +
      '<div class="adm-block"><h3>추천인 정보 <span class="adm-dim" style="font-weight:600">(관리자 전용 · 공개 안 됨)</span></h3>' +
        (r.m_referrer_name
          ? '<dl class="adm-fields" style="margin-top:0;padding-top:0;border-top:0">' +
              field('추천인 성함', esc(r.m_referrer_name)) +
              field('추천인 전공 악기', esc(dash(r.m_referrer_major))) +
              field('추천인 연락처', phoneLinks(r.m_referrer_phone)) +
            '</dl>'
          : '<p class="adm-dim" style="margin:0">추천인 없이 등록한 선생님입니다.</p>') +
      '</div>' +
      '<div class="adm-block"><h3>프로필 사진 <span class="adm-dim" style="font-weight:600">(관리자 전용 · 비공개)</span></h3>' +
        '<p class="adm-dim" style="margin:0 0 8px;font-size:12px">학부모·외부에 공개되지 않습니다. 매칭 상담 시 확인용으로만 사용하세요.</p>' +
        '<div id="adm-teacher-photo" data-path="' + esc(r.m_photo_path || '') + '">' +
          (r.m_photo_path ? '<span class="adm-dim">사진을 불러오는 중…</span>' : '<span class="adm-dim">등록된 프로필 사진이 없습니다.</span>') +
        '</div></div>' +
      '<div class="adm-block"><h3>전공 인증 서류 사진 <span class="adm-dim" style="font-weight:600">(관리자 전용 · 비공개)</span></h3>' +
        '<p class="adm-dim" style="margin:0 0 8px;font-size:12px">Step 2에서 올린 증명서·학생증 사진입니다. 공개 화면에는 절대 나오지 않고, 관리자만 서명 URL로 열람합니다.' +
          (r.m_verify_status === 'requested' ? ' <b>신청 방법: ' + esc(verifyMethodLabel(r.m_verify_method)) + '</b>' : '') + '</p>' +
        '<div id="adm-verify-photo" data-path="' + esc(r.m_verify_photo_path || '') + '">' +
          (r.m_verify_photo_path ? '<span class="adm-dim">사진을 불러오는 중…</span>' : '<span class="adm-dim">제출된 서류 사진 파일이 없습니다.' + (r.m_verify_status === 'requested' ? ' (카카오톡·웹메일·영상 링크로 신청한 경우 파일 없음)' : '') + '</span>') +
        '</div>' +
        (r.m_verify_status === 'requested' ? '<p class="adm-dim" style="margin:8px 0 0;font-size:12px">제출 내용: ' + esc(r.m_verify_note || '없음') + ' · ' + esc(dateOf(r.m_verify_at)) + '</p>' : '') +
      '</div>' +
      '<div class="adm-block"><h3>구 홈페이지 학력·경력 서류 <span class="adm-dim" style="font-weight:600">(관리자 전용 · 비공개)</span></h3>' +
        '<p class="adm-dim" style="margin:0 0 8px;font-size:12px">2026년 12월 기존 홈페이지 백업에서 옮겨 온 학력·경력 증빙서류입니다. 공개 화면에는 나오지 않고 관리자만 서명 URL(10분)로 열람합니다.</p>' +
        '<div id="adm-legacy-school" data-path="' + esc(r.m_legacy_school_path || '') + '">' +
          (r.m_legacy_school_path ? '<span class="adm-dim">서류를 불러오는 중…</span>' : '<span class="adm-dim">기존 홈페이지에서 넘어온 학력·경력 서류가 없습니다.</span>') +
        '</div>' +
        (r.m_legacy_school_path && r.m_verified !== true
          ? '<div class="adm-legacy-approve"><span class="adm-dim">이 서류로 학력을 확인했다면 아래 [✓ 인증 승인] 한 번으로 인증 배지를 켤 수 있습니다.</span>' +
            '<button class="btn btn-primary adm-approve btn-sm" type="button" data-admin-action="verify-approve" data-id="' + esc(r.m_user_no) + '" aria-label="' + esc(dash(r.m_name)) + ' 선생님 인증 승인">✓ 인증 승인</button></div>'
          : '') +
        '</div></div>' +
      '<div class="adm-block"><h3>관리자 메모 <span class="adm-dim" style="font-weight:600">(외부 비공개)</span></h3><p class="adm-content">' +
        (r.m_admin_memo ? esc(r.m_admin_memo) : '<span class="adm-dim">메모가 없습니다. [정보 수정]에서 남길 수 있습니다.</span>') +
      '</p></div>' +
      '<div class="adm-block"><h3>자기소개(원문)</h3><p class="adm-content">' + (r.m_etc ? esc(r.m_etc) : '<span class="adm-dim">작성된 자기소개가 없습니다.</span>') + '</p></div>' +
      '<div class="adm-block"><h3>레슨 안내 문구</h3><p class="adm-content">' + (r.m_introduction ? esc(r.m_introduction) : '<span class="adm-dim">작성된 내용이 없습니다.</span>') + '</p></div>' +
    '</div>';
  }

  /* ── 현행화 ‘확인 완료’ (2026-12-15 제이(@jei338) 요청) ──
     관리자 전용 RPC(ln_admin_mark_profile_reviewed)로 확인 시각을 남긴다.
     선생님이 현행화 링크에서 다시 저장하면 m_profile_updated_at 이 더 뒤가 되어 자동으로 미확인으로 돌아온다. */
  function profileReviewHtml(r) {
    const upd = hasProfileUpdate(r);
    const un = isProfileUnreviewed(r);
    const rev = hasProfileReviewed(r);
    return '<div class="adm-review-row" id="adm-review-row">' +
      '<div><b>현행화 확인 완료</b>' +
        '<p>선생님이 현행화 링크로 정보를 저장한 뒤 내용을 확인했으면 눌러 주세요. 확인 시각이 기록되어 ‘미확인’ 목록에서 빠지고, 선생님이 다시 정보를 고치면 자동으로 다시 ‘확인 필요’로 올라옵니다.</p>' +
        (rev ? '<p class="adm-dim">마지막 확인 ' + esc(kstDateTime(r.m_profile_reviewed_at)) + ' (한국 시간)' + (un ? ' · 그 뒤에 선생님이 다시 저장했습니다' : '') + '</p>' : '') +
        (!upd ? '<p class="adm-dim">아직 현행화 저장 기록이 없어 확인할 내용이 없습니다.</p>' : '') +
      '</div>' +
      '<span id="adm-review-state">' + (un
        ? '<span class="adm-st adm-wait">확인 필요</span>'
        : (rev ? '<span class="adm-st adm-done">✓ 확인 완료</span>' : '<span class="adm-dim">-</span>')) + '</span>' +
      '<button class="btn ' + (un ? 'btn-primary' : 'btn-ghost') + ' btn-sm" type="button" data-admin-action="prof-review" data-id="' + esc(r.m_user_no) + '"' + (un ? '' : ' disabled') + '>현행화 확인 완료</button>' +
    '</div>';
  }

  function applyReviewedItems(items) {
    const map = {};
    (items || []).forEach((it) => { map[String(it.m_user_no)] = it.m_profile_reviewed_at; });
    (state.teacher.all || []).forEach((x) => {
      const v = map[String(x.m_user_no)];
      if (v) x.m_profile_reviewed_at = v;
    });
    if (state.teacher.row && map[String(state.teacher.row.m_user_no)]) {
      state.teacher.row.m_profile_reviewed_at = map[String(state.teacher.row.m_user_no)];
    }
    return Object.keys(map).length;
  }

  async function markProfileReviewed(ids, btn) {
    const list = (ids || []).map(Number).filter((n) => n > 0);
    if (!list.length) return 0;
    if (btn) btn.disabled = true;
    try {
      const r = await apiRpc('ln_admin_mark_profile_reviewed', { p_member_ids: list });
      const n = applyReviewedItems(r && r.items);
      toastAdmin(n + '명을 현행화 확인 완료로 표시했습니다.' + (n < list.length ? ' (이미 확인한 ' + (list.length - n) + '명 제외)' : ''));
      paintCounts();
      applyTeacherFilters();
      const openId = state.teacher.open;
      if (openId && list.indexOf(Number(openId)) >= 0) await openTeacher(openId, { scroll: false, history: false });
      return n;
    } catch (err) {
      toastAdmin(err.message || '확인 완료로 표시하지 못했습니다.');
      return 0;
    } finally { if (btn) btn.disabled = false; }
  }

  /* [현재 목록 모두 확인 완료] — 지금 필터(현행화 완료·미확인)에 걸린 전부를 한 번에 */
  async function reviewAllUnreviewed(btn) {
    const rows = (state.teacher.all || []).filter(teacherMatches).filter(isProfileUnreviewed);
    if (!rows.length) { toastAdmin('확인할 현행화가 없습니다.'); return; }
    if (!window.confirm('지금 목록의 현행화 완료(미확인) ' + rows.length + '명을 모두 ‘확인 완료’로 표시할까요?\n\n· 확인 시각이 기록되고 미확인 목록에서 빠집니다.\n· 선생님이 현행화 링크에서 다시 저장하면 자동으로 다시 미확인에 올라옵니다.')) return;
    await markProfileReviewed(rows.map((x) => Number(x.m_user_no)), btn);
    profCheckedIds.clear();
  }

  /* [선택한 항목 확인 완료] — 체크한 선생님만 (2026-12-15 제이 요청) */
  async function reviewCheckedUnreviewed(btn) {
    const checked = profChecked();
    if (!checked.ids.length) { toastAdmin('먼저 선생님을 체크해 주세요.'); return; }
    const rows = (state.teacher.all || []).filter((r) => checked.ids.indexOf(Number(r.m_user_no)) >= 0);
    if (!window.confirm('체크한 ' + rows.length + '명을 ‘확인 완료’로 표시할까요?\n\n· 확인 시각이 기록되고 미확인 목록에서 빠집니다.\n· 선생님이 현행화 링크에서 다시 저장하면 자동으로 다시 미확인에 올라옵니다.')) return;
    await markProfileReviewed(checked.ids, btn);
    profCheckedIds.clear();
  }

  /* 체크박스·전체 선택 — 행 클릭(상세 열기)으로 이벤트가 넘어가지 않게 change 에서 따로 처리 */
  document.addEventListener('change', (e) => {
    const el = e.target;
    if (el && el.id === 'adm-prof-pick-all') {
      const on = el.checked === true;
      (state.teacher.all || []).filter(teacherMatches).filter(isProfileUnreviewed)
        .forEach((r) => { if (on) profCheckedIds.add(Number(r.m_user_no)); else profCheckedIds.delete(Number(r.m_user_no)); });
      document.querySelectorAll('.adm-prof-check').forEach((c) => { c.checked = on; });
      paintTeacherActiveBar();
      return;
    }
    if (el && el.classList && el.classList.contains('adm-prof-check')) {
      profCheckToggle(el.dataset.profCheck, el.checked === true);
    }
  });

  async function openTeacher(id, opt) {
    const box = document.getElementById('adm-teacher-detail');
    if (!box) return;
    markDetailOpen('teacher', id, opt);
    state.teacher.open = Number(id);
    setTeacherDetailMode(true);
    box.innerHTML = '<div class="list-loading">선생님 상세를 불러오는 중…</div>' +
      '<div class="adm-detail-loading-bar"><button class="btn btn-ghost btn-sm" type="button" data-admin-action="detail-close" data-tab="teachers">← 선생님 목록</button></div>';
    try {
      const got = await Promise.all([
        apiGet('t_member', ['select=' + MEMBER_DETAIL_SELECT, 'm_user_no=eq.' + encodeURIComponent(id), 'limit=1']),
        ensureProfileToken(id).catch(() => null),
      ]);
      const res = got[0];
      const prof = got[1];
      const row = res.rows[0];
      if (!row) throw new Error('해당 선생님을 찾을 수 없습니다.');
      box.innerHTML = teacherDetailHtml(row, prof);
      loadTeacherPhoto(row.m_photo_path);
      loadTeacherPhoto(row.m_verify_photo_path, 'adm-verify-photo', '인증 서류 사진 (관리자 전용)');
      loadTeacherPhoto(row.m_legacy_school_path, 'adm-legacy-school', '구 홈페이지 학력·경력 서류 (관리자 전용)');
      /* 목록의 [구서류] 배지로 열었으면 그 서류 블록까지 바로 내려 준다 */
      if (opt && opt.focus === 'legacy') {
        const doc = document.getElementById('adm-legacy-school');
        const blk = doc && doc.closest ? doc.closest('.adm-block') : null;
        if (blk) {
          blk.scrollIntoView({ behavior: 'smooth', block: 'center' });
          blk.classList.add('adm-flash');
          setTimeout(() => blk.classList.remove('adm-flash'), 1800);
        } else {
          box.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }
        return;
      }
      if (!opt || opt.scroll !== false) box.scrollIntoView({ behavior: 'smooth', block: 'start' });
    } catch (err) {
      box.innerHTML = '<div class="adm-empty">' + esc(err.message || '상세를 불러오지 못했습니다.') + '</div>' +
        '<div class="adm-detail-loading-bar"><button class="btn btn-ghost btn-sm" type="button" data-admin-action="detail-close" data-tab="teachers">← 선생님 목록</button></div>';
    }
  }

  /* ---------- 선생님 숨김(비공개)/공개 전환·삭제 ---------- */
  async function toggleTeacherVisibility(id, next, btn) {
    const visible = next === 'true';
    if (btn) btn.disabled = true;
    try {
      const r = await apiRpc('ln_admin_teacher_visibility', { p_teacher_no: Number(id), p_visible: visible });
      const yn = (r && r.lesson_yn != null) ? Number(r.lesson_yn) : (visible ? 1 : 0);
      (state.teacher.all || []).forEach((x) => {
        if (Number(x.m_user_no) === Number(id)) {
          x.m_lesson_yn = yn;
          if (r && r.status) x.m_status = r.status;
        }
      });
      toastAdmin(visible
        ? '공개로 전환했습니다. 공개 선생님 목록에 다시 나옵니다.'
        : '숨김(비공개) 처리했습니다. 공개 목록·매칭 추천에서 빠집니다.');
      paintCounts();
      applyTeacherFilters();
      await openTeacher(id, { scroll: false, history: false });
    } catch (err) {
      toastAdmin(err.message || '공개 상태를 저장하지 못했습니다.');
      if (btn) btn.disabled = false;
    }
  }

  function askDeleteTeacher(id) {
    const box = document.getElementById('adm-teacher-delete-confirm');
    if (!box) return;
    box.innerHTML = '<div class="adm-confirm" role="alertdialog" aria-label="선생님 삭제 확인">' +
      '<b>이 선생님을 영구 삭제할까요? 되돌릴 수 없습니다.</b>' +
      '<p>선생님 계정과 현행화 토큰·변경 기록이 함께 삭제됩니다. 잠시 감추려면 [숨김 처리]를 사용하세요.</p>' +
      '<div class="adm-confirm-actions">' +
        '<button class="btn btn-primary btn-sm adm-danger" type="button" data-admin-action="teacher-delete-ok" data-id="' + esc(id) + '" data-purge="false">삭제 확정</button>' +
        '<button class="btn btn-ghost btn-sm" type="button" data-admin-action="teacher-delete-cancel">취소</button>' +
      '</div></div>';
    box.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }

  async function deleteTeacher(id, purge, btn) {
    if (btn) { btn.disabled = true; btn.textContent = '삭제 중…'; }
    try {
      const r = await apiRpc('ln_admin_delete_teacher', { p_teacher_no: Number(id), p_purge_history: purge === true });
      if (r && r.ok) {
        applyTeacherRemoved(id, r);
        return;
      }
      if (r && r.needs_confirm) {
        const box = document.getElementById('adm-teacher-delete-confirm');
        if (box) {
          const lines = [
            ['매칭 후보·응답 이력', r.match_candidates],
            ['현행화 토큰', r.tokens],
            ['변경 기록', r.logs],
          ].filter((x) => Number(x[1]) > 0);
          const keep = [
            ['레슨 신청 글', r.lesson_posts],
            ['게시글', r.normal_posts],
            ['댓글', r.comments],
          ].filter((x) => Number(x[1]) > 0).map((x) => x[0] + ' ' + num(x[1]) + '건');
          box.innerHTML = '<div class="adm-confirm" role="alertdialog" aria-label="선생님 이력 포함 삭제 확인">' +
            '<b>매칭 이력이 있는 선생님입니다. 이력까지 함께 삭제할까요?</b>' +
            '<ul class="adm-confirm-list">' + lines.map((x) => '<li>' + esc(x[0]) + ' ' + num(x[1]) + '건</li>').join('') + '</ul>' +
            '<p>삭제 후에는 이력이 사라지고 되돌릴 수 없습니다.' +
              (keep.length ? ' (' + esc(keep.join(' · ')) + '은(는) 회원 기록이라 그대로 남습니다)' : '') + '</p>' +
            '<div class="adm-confirm-actions">' +
              '<button class="btn btn-primary btn-sm adm-danger" type="button" data-admin-action="teacher-delete-ok" data-id="' + esc(id) + '" data-purge="true">이력까지 삭제</button>' +
              '<button class="btn btn-ghost btn-sm" type="button" data-admin-action="teacher-delete-cancel">취소</button>' +
            '</div></div>';
          box.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
        }
        if (btn) { btn.disabled = false; btn.textContent = '삭제 확정'; }
        return;
      }
      throw new Error((r && (r.message || r.hint)) || '삭제하지 못했습니다.');
    } catch (err) {
      toastAdmin(err.message || '삭제하지 못했습니다.');
      if (btn) { btn.disabled = false; btn.textContent = '삭제 확정'; }
    }
  }

  /* 2026-12-19 제이(@jei338) 요청 — 선생님 목록 행 [삭제] · 탈퇴요청 일괄 삭제 (모달 확인)
     상세로 들어가지 않고 목록 행에서 바로 지운다. 1차 확인에서 p_purge_history=false 로 부르고,
     RPC가 needs_confirm(매칭 이력 있음)을 돌려주면 모달 안에서 건수를 보여 주며 [이력까지 삭제]를 한 번 더 확인한다.
     일괄 삭제는 이력이 없는 탈퇴요청 선생님만 지우고, 이력이 있는 선생님은 자동으로 건너뛴다. */
  const tdelState = { open: false, busy: false };

  function applyTeacherRemoved(id, r) {
    const no = Number(id);
    const s = state.teacher;
    s.all = (s.all || []).filter((x) => Number(x.m_user_no) !== no);
    const det = document.getElementById('adm-teacher-detail');
    const wasOpen = Number(s.open) === no;
    const shows = wasOpen || !!(det && det.textContent && det.textContent.indexOf('선생님 #' + no) >= 0);
    if (shows) { clearDetailBox('teacher'); dropDetailHistory(); }
    applyTeacherFilters();
    paintCounts();
    toastAdmin('선생님' + (r && r.name ? ' ‘' + r.name + '’' : '') + '을(를) 삭제했습니다.');
  }

  function openTeacherDeleteModal(title, sub) {
    let back = document.getElementById('adm-tdel-back');
    if (!back) {
      const holder = document.createElement('div');
      holder.innerHTML = '<div class="adm-modal-back" id="adm-tdel-back" data-admin-action="tdel-backdrop" role="dialog" aria-modal="true" aria-label="선생님 삭제 확인">' +
        '<div class="adm-modal adm-tdel-modal" role="document">' +
          '<div class="adm-modal-head">' +
            '<div><b id="adm-tdel-title"></b><span class="adm-modal-sub" id="adm-tdel-sub"></span></div>' +
            '<button class="adm-modal-x" type="button" data-admin-action="tdel-close" aria-label="닫기">✕</button>' +
          '</div>' +
          '<div class="adm-modal-body" id="adm-tdel-body"></div>' +
          '<div class="adm-modal-foot" id="adm-tdel-foot"></div>' +
        '</div></div>';
      document.body.appendChild(holder.firstElementChild);
      back = document.getElementById('adm-tdel-back');
    } else if (back.parentNode) {
      back.parentNode.appendChild(back);
    }
    back.hidden = false;
    back.setAttribute('aria-label', title || '선생님 삭제 확인');
    const tEl = document.getElementById('adm-tdel-title');
    if (tEl) tEl.textContent = title || '';
    const sEl = document.getElementById('adm-tdel-sub');
    if (sEl) sEl.textContent = sub || '';
    document.body.classList.add('adm-modal-open');
    tdelState.open = true;
    tdelState.busy = false;
  }

  function closeTeacherDeleteModal(force) {
    if (tdelState.busy && force !== true) return;
    const back = document.getElementById('adm-tdel-back');
    if (back) back.remove();
    document.body.classList.remove('adm-modal-open');
    tdelState.open = false;
    tdelState.busy = false;
  }

  function tdelSetBody(html, footHtml) {
    const body = document.getElementById('adm-tdel-body');
    const foot = document.getElementById('adm-tdel-foot');
    if (body) body.innerHTML = html;
    if (foot) foot.innerHTML = footHtml;
  }

  function tdelWho(r) {
    const phone = phoneOf(r, ['m_cell_1', 'm_cell_2', 'm_cell_3']);
    return '‘' + (r.m_name || '이름 없음') + '’ 선생님 · 회원번호 ' + r.m_user_no + (phone ? ' · ' + phone : '');
  }

  function askDeleteTeacherRow(id, btn) {
    const row = (state.teacher.all || []).find((x) => Number(x.m_user_no) === Number(id));
    const name = row ? (row.m_name || '') : '';
    openTeacherDeleteModal('선생님 삭제 확인', row ? tdelWho(row) : '회원번호 ' + id);
    tdelSetBody(
      '<p class="adm-tdel-lead">' + (name ? '‘' + esc(name) + '’ ' : '') + '선생님을 삭제할까요?</p>' +
      '<p class="adm-tdel-note">매칭 이력이 있으면 <b>이력까지 삭제할지 한 번 더 확인</b>합니다. 삭제한 계정은 되돌릴 수 없고, 잠시 감추려면 상세의 [숨김 처리]를 사용하세요. 남긴 레슨 신청 글·게시글·댓글 본문은 회원 기록이라 그대로 두고 연결만 끊습니다.</p>',
      '<button class="btn btn-primary btn-sm adm-danger" type="button" data-admin-action="tdel-row-ok" data-id="' + esc(id) + '" data-purge="false">삭제 확정</button>' +
      '<button class="btn btn-ghost btn-sm" type="button" data-admin-action="tdel-close">취소</button>'
    );
    if (btn) btn.blur();
  }

  function tdelSecondConfirmHtml(id, r) {
    const lines = [
      ['매칭 후보·응답 이력', r.match_candidates],
      ['현행화 토큰', r.tokens],
      ['변경 기록', r.logs],
    ].filter((x) => Number(x[1]) > 0);
    const keep = [
      ['레슨 신청 글', r.lesson_posts],
      ['게시글', r.normal_posts],
      ['댓글', r.comments],
    ].filter((x) => Number(x[1]) > 0).map((x) => x[0] + ' ' + num(x[1]) + '건');
    const nm = r.name || '';
    return '<p class="adm-tdel-lead">매칭 이력이 있는 선생님입니다. 이력까지 함께 삭제할까요?</p>' +
      (nm ? '<p class="adm-tdel-note"><b>‘' + esc(nm) + '’</b> 선생님의 이력입니다.</p>' : '') +
      '<ul class="adm-confirm-list">' + lines.map((x) => '<li>' + esc(x[0]) + ' ' + num(x[1]) + '건</li>').join('') + '</ul>' +
      '<p class="adm-tdel-note">삭제 후에는 이력이 사라지고 되돌릴 수 없습니다.' +
        (keep.length ? ' (' + esc(keep.join(' · ')) + '은(는) 회원 기록이라 그대로 남습니다)' : '') + '</p>';
  }

  async function tdelRowOk(id, purge, btn) {
    if (tdelState.busy) return;
    tdelState.busy = true;
    const foot = document.getElementById('adm-tdel-foot');
    if (foot) foot.querySelectorAll('button').forEach((b) => { b.disabled = true; });
    if (btn) btn.textContent = purge ? '삭제 중…' : '확인 중…';
    try {
      const r = await apiRpc('ln_admin_delete_teacher', { p_teacher_no: Number(id), p_purge_history: purge === true });
      if (r && r.ok) {
        tdelState.busy = false;
        closeTeacherDeleteModal(true);
        applyTeacherRemoved(id, r);
        return;
      }
      if (r && r.needs_confirm) {
        tdelState.busy = false;
        tdelSetBody(tdelSecondConfirmHtml(id, r),
          '<button class="btn btn-primary btn-sm adm-danger" type="button" data-admin-action="tdel-row-ok" data-id="' + esc(id) + '" data-purge="true">이력까지 삭제</button>' +
          '<button class="btn btn-ghost btn-sm" type="button" data-admin-action="tdel-close">취소</button>');
        const body = document.getElementById('adm-tdel-body');
        if (body) body.scrollTop = 0;
        return;
      }
      throw new Error((r && (r.message || r.hint)) || '삭제하지 못했습니다.');
    } catch (err) {
      tdelState.busy = false;
      if (foot) foot.querySelectorAll('button').forEach((b) => { b.disabled = false; });
      if (btn) btn.textContent = purge ? '이력까지 삭제' : '삭제 확정';
      toastAdmin((err && err.message) || '삭제하지 못했습니다.');
    }
  }

  function withdrawBatchTargets() {
    return (state.teacher.all || []).filter((x) => String(x.m_status || '') === '탈퇴요청' && teacherMatches(x));
  }

  function askBatchDeleteWithdraw() {
    const targets = withdrawBatchTargets();
    if (!targets.length) { toastAdmin('삭제할 탈퇴요청 선생님이 없습니다.'); return; }
    openTeacherDeleteModal('탈퇴요청 일괄 삭제', '이력 없는 탈퇴요청 선생님 ' + num(targets.length) + '명');
    const names = targets.map((x) => (x.m_name || '이름 없음') + ' (#' + x.m_user_no + ')');
    const shown = names.slice(0, 40).join(', ') + (names.length > 40 ? ' 외 ' + num(names.length - 40) + '명' : '');
    tdelSetBody(
      '<p class="adm-tdel-lead">탈퇴요청 선생님 ' + num(targets.length) + '명을 일괄 삭제할까요?</p>' +
      '<p class="adm-tdel-note">매칭 이력이 없는 선생님만 삭제되고, <b>매칭 이력이 있는 선생님은 자동으로 건너뜁니다</b>. 삭제한 계정은 되돌릴 수 없습니다. 건너뛴 선생님은 목록에서 개별 [삭제] 버튼으로 이력 확인 후 처리해 주세요.</p>' +
      '<div class="adm-tdel-names"><b>대상 ' + num(targets.length) + '명</b> · ' + esc(shown) + '</div>' +
      '<p class="adm-tdel-prog" id="adm-tdel-prog" aria-live="polite"></p>',
      '<button class="btn btn-primary btn-sm adm-danger" type="button" data-admin-action="tdel-batch-ok">일괄 삭제 실행</button>' +
      '<button class="btn btn-ghost btn-sm" type="button" data-admin-action="tdel-close">취소</button>'
    );
  }

  function tdelBatchResultHtml(deleted, skipped, failed) {
    let head = '총 ' + num(deleted.length) + '명 삭제 완료';
    if (skipped.length) head += ' · 매칭 이력으로 ' + num(skipped.length) + '명 건너뜀(' + skipped.map((x) => x.name || ('#' + x.no)).join(', ') + ')';
    if (failed.length) head += ' · ' + num(failed.length) + '명 실패';
    let html = '<div class="adm-tdel-result' + (skipped.length || failed.length ? '' : ' ok') + '" id="adm-tdel-result" role="status">' +
      '<b id="adm-tdel-result-head">' + esc(head) + '</b>';
    if (deleted.length) {
      html += '<ul><li>삭제 완료: ' + esc(deleted.map((x) => x.name + ' (#' + x.no + ')').join(', ')) + '</li></ul>';
    }
    if (skipped.length) {
      html += '<p class="adm-tdel-note" style="margin:6px 0 0">건너뛴 선생님은 개별 [삭제] 버튼으로 이력 확인 후 처리해 주세요' +
        (skipped.some((x) => x.cand) ? ' — 매칭 후보·응답 이력: ' + esc(skipped.map((x) => (x.name || ('#' + x.no)) + ' ' + num(x.cand) + '건').join(', ')) : '') + '</p>';
    }
    if (failed.length) {
      html += '<ul><li>실패: ' + esc(failed.map((x) => (x.name || ('#' + x.no)) + ' — ' + x.msg).join(', ')) + '</li></ul>';
    }
    return html + '</div>';
  }

  async function tdelBatchOk(btn) {
    if (tdelState.busy) return;
    const targets = withdrawBatchTargets();
    if (!targets.length) { closeTeacherDeleteModal(true); toastAdmin('삭제할 탈퇴요청 선생님이 없습니다.'); return; }
    tdelState.busy = true;
    const foot = document.getElementById('adm-tdel-foot');
    if (foot) foot.querySelectorAll('button').forEach((b) => { b.disabled = true; });
    if (btn) btn.textContent = '삭제 중…';
    const deleted = [], skipped = [], failed = [];
    const total = targets.length;
    const prog = document.getElementById('adm-tdel-prog');
    for (let i = 0; i < total; i++) {
      const t = targets[i];
      const no = Number(t.m_user_no);
      const nm = t.m_name || '';
      if (prog) prog.textContent = '삭제 확인 중… ' + (i + 1) + ' / ' + total + ' · ' + nm + ' (#' + no + ')';
      try {
        const r = await apiRpc('ln_admin_delete_teacher', { p_teacher_no: no, p_purge_history: false });
        if (r && r.ok) deleted.push({ no: no, name: r.name || nm });
        else if (r && r.needs_confirm) skipped.push({ no: no, name: r.name || nm, cand: Number(r.match_candidates) || 0 });
        else failed.push({ no: no, name: nm, msg: (r && (r.message || r.hint)) || '삭제하지 못했습니다.' });
      } catch (err) {
        failed.push({ no: no, name: nm, msg: (err && err.message) || '삭제하지 못했습니다.' });
      }
    }
    tdelState.busy = false;
    const delIds = new Set(deleted.map((x) => x.no));
    if (delIds.size) {
      const s = state.teacher;
      const det = document.getElementById('adm-teacher-detail');
      const detId = s.open != null ? Number(s.open) : null;
      const shows = (detId != null && delIds.has(detId)) ||
        [...delIds].some((no) => !!(det && det.textContent && det.textContent.indexOf('선생님 #' + no) >= 0));
      s.all = (s.all || []).filter((x) => !delIds.has(Number(x.m_user_no)));
      if (shows) { clearDetailBox('teacher'); dropDetailHistory(); }
    }
    applyTeacherFilters();
    paintCounts();
    const resultHtml = tdelBatchResultHtml(deleted, skipped, failed);
    tdelSetBody(resultHtml, '<button class="btn btn-primary btn-sm" type="button" data-admin-action="tdel-close">닫기</button>');
    const resultBox = document.getElementById('adm-tdel-result');
    if (resultBox) resultBox.scrollIntoView({ block: 'nearest' });
    let msg = '총 ' + num(deleted.length) + '명 삭제 완료';
    if (skipped.length) msg += ' · 매칭 이력으로 ' + num(skipped.length) + '명 건너뜀';
    if (failed.length) msg += ' · ' + num(failed.length) + '명 실패';
    toastAdmin(msg);
  }

  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape' && tdelState.open) closeTeacherDeleteModal();
  });

  async function toggleVerify(id, next, btn) {
    const on = next === 'true';
    if (btn) btn.disabled = true;
    try {
      await apiRpc('ln_admin_verify', { p_teacher_no: Number(id), p_approve: on });
      const st = document.getElementById('adm-verify-state');
      if (st) st.innerHTML = on ? '<span class="adm-st adm-done">✓ 인증 선생님</span>' : '<span class="adm-st adm-wait">미인증</span>';
      if (btn) {
        btn.dataset.next = on ? 'false' : 'true';
        btn.textContent = on ? '인증 해제' : '✓ 인증 승인';
        btn.className = 'btn ' + (on ? 'btn-ghost' : 'btn-primary') + ' btn-sm';
      }
      toastAdmin(on ? '✓ 인증 선생님 배지를 부여했습니다.' : '인증 배지를 해제했습니다.');
      (state.teacher.all || []).forEach((x) => {
        if (Number(x.m_user_no) === Number(id)) {
          x.m_verified = on;
          x.m_verify_status = on ? 'approved' : 'rejected';
        }
      });
      loadTeachers();
      paintCounts();
    } catch (err) {
      toastAdmin(err.message || '저장하지 못했습니다.');
    } finally {
      if (btn) btn.disabled = false;
    }
  }

  /* 목록·서류 검토 대기에서 [✓ 인증 승인] 원클릭 */
  async function approveVerifyDoc(id, btn) {
    if (btn) { btn.disabled = true; btn.textContent = '승인 중…'; }
    try {
      await apiRpc('ln_admin_verify', { p_teacher_no: Number(id), p_approve: true });
      (state.teacher.all || []).forEach((x) => {
        if (Number(x.m_user_no) === Number(id)) { x.m_verified = true; x.m_verify_status = 'approved'; }
      });
      toastAdmin('✓ 인증 승인 — 공개 목록·추천에 인증 배지가 표시됩니다.');
      if (state.teacher.open === Number(id)) openTeacher(id, { scroll: false, history: false });
      applyTeacherFilters();
      paintCounts();
    } catch (err) {
      toastAdmin(err.message || '승인하지 못했습니다.');
      if (btn) { btn.disabled = false; btn.textContent = '✓ 인증 승인'; }
    }
  }

  /* 선생님 계정(공개·비활성)과 일반 회원을 구분 */
  function memberKindOf(r) {
    if (r.m_lesson_yn === 1) return '선생님';
    if (r.m_subject_1 != null && String(r.m_subject_1).trim() !== '' && r.m_teacher_type != null) return '선생님(비활성)';
    return '회원';
  }

  /* ---------- members ---------- */
  async function loadMembers() {
    const s = state.member;
    const list = document.getElementById('adm-member-list');
    if (!list) return;
    list.innerHTML = '<div class="list-loading">불러오는 중…</div>';
    try {
      const params = memberParams();
      params.push('limit=' + PAGE, 'offset=' + ((s.page - 1) * PAGE));
      const res = await apiGet('t_member', params);
      s.rows = res.rows; s.total = res.total;
      paintMembers();
    } catch (err) {
      list.innerHTML = '<div class="adm-empty">' + esc(err.message || '목록을 불러오지 못했습니다.') + '</div>';
    }
  }

  function paintMembers() {
    const s = state.member;
    const list = document.getElementById('adm-member-list');
    if (!list) return;
    const totalEl = document.getElementById('adm-member-total');
    if (totalEl) totalEl.textContent = num(s.total);
    if (!s.rows.length) {
      list.innerHTML = '<div class="adm-empty">조건에 맞는 회원이 없습니다.</div>';
    } else {
      list.innerHTML = '<div class="adm-row adm-row-5 adm-row-head">' +
          '<span>이름</span><span>연락처</span><span>이메일</span><span>가입일 · 최근 접속</span><span>구분</span>' +
        '</div>' + s.rows.map((r) => {
        const phone = phoneOf(r, ['m_cell_1', 'm_cell_2', 'm_cell_3']);
        return '<button class="adm-row adm-row-5" type="button" data-admin-action="member-open" data-id="' + r.m_user_no + '">' +
          '<span class="adm-name">' + esc(dash(r.m_name)) + '</span>' +
          '<span class="adm-mono">' + esc(dash(phone)) + '</span>' +
          '<span class="adm-mail">' + esc(dash(r.m_email)) + '</span>' +
          cell2(dateOf(r.m_access_date), '최근 ' + dateOf(r.m_visit_date), '가입일 ' + dateOf(r.m_access_date) + ' · 최근 접속일 ' + dateOf(r.m_visit_date)) +
          '<span>' + (function () {
            const k = memberKindOf(r);
            const cls = k === '선생님' ? 'adm-ing' : k === '선생님(비활성)' ? 'adm-hold' : 'adm-mute';
            return '<span class="adm-st ' + cls + '">' + esc(k) + '</span>';
          })() + '</span>' +
        '</button>';
      }).join('');
    }
    paintPager('member', s, () => loadMembers());
  }

  async function openMember(id, opt) {
    const box = document.getElementById('adm-member-detail');
    if (!box) return;
    markDetailOpen('member', id, opt);
    box.innerHTML = '<div class="list-loading">회원 정보를 불러오는 중…</div>';
    try {
      const res = await apiGet('t_member', ['select=' + MEMBER_DETAIL_SELECT, 'm_user_no=eq.' + encodeURIComponent(id), 'limit=1']);
      const r = res.rows[0];
      if (!r) throw new Error('해당 회원을 찾을 수 없습니다.');
      const phone = phoneOf(r, ['m_cell_1', 'm_cell_2', 'm_cell_3']);
      const addr = [r.m_addr_1, r.m_addr_2].filter(Boolean).join(' ');
      box.innerHTML = '<div class="adm-detail card">' +
        '<div class="adm-detail-head">' +
          '<div><span class="adm-detail-kicker">회원 #' + esc(r.m_user_no) + '</span>' +
            '<h2>' + esc(dash(r.m_name)) + '</h2>' +
            '<p>' + esc(memberKindOf(r)) + ' · 가입 ' + esc(dateOf(r.m_access_date)) + '</p></div>' +
          '<button class="adm-close" type="button" data-admin-action="detail-close" data-tab="members" aria-label="상세 닫기">✕</button>' +
        '</div>' +
        '<dl class="adm-fields">' +
          field('이름', esc(dash(r.m_name))) +
          field('아이디', esc(dash(r.m_user_id))) +
          field('휴대폰', phoneLinks(phone)) +
          field('카카오톡 ID', esc(dash(r.m_kakao_id))) +
          field('이메일', r.m_email ? '<a href="mailto:' + esc(r.m_email) + '">' + esc(r.m_email) + '</a>' : '') +
          field('주소', esc(addr || '-')) +
          field('활동 상태', esc(r.m_status || '활성') + (isInactive(r) ? ' <span class="adm-st adm-hold">비활성</span>' : '')) +
          field('과목', esc(teacherSubject(r))) +
          field('생년월일 (관리자 전용)', esc(birthOf(r).date || '-')) +
          field('나이', birthOf(r).text ? esc(birthOf(r).text) : '-') +
          field('가입일', esc(dateOf(r.m_access_date))) +
          field('최근 접속일', esc(dateOf(r.m_visit_date))) +
        '</dl>' +
      '</div>';
      box.scrollIntoView({ behavior: 'smooth', block: 'start' });
    } catch (err) {
      box.innerHTML = '<div class="adm-empty">' + esc(err.message || '회원 정보를 불러오지 못했습니다.') + '</div>';
    }
  }

  /* ================= 알림톡 발송 내역 (2027-01-02, v=20270102a) =================
     제이(@jei338) 님 요청 — ln_notify_log(kind='alimtalk')를 최신순으로 한눈에.
     서버 RPC(ln_admin_list_alimtalk_logs)가 ref_id 접두사로 알림톡 종류를 판별하고
     받는 사람(선생님/신청자)·이름·마스킹 연락처·상태·실패 사유를 돌려준다(관리자 전용).
     recipients 는 이미 마스킹(010-****-1234)된 값만 온다 — 원문 전화번호는 어디에도 저장하지 않는다. */
  const ATLOG_PAGE = 50;
  const ATLOG_KIND_OPTS = [
    ['', '전체 종류'],
    ['parent_receipt', '레슨 신청 접수 안내'],
    ['match', '레슨매칭 배정 안내'],
    ['parent_assigned', '선생님 배정 안내'],
    ['profile_update', '선생님 정보 업데이트 안내'],
    ['verify_guide', '선생님 전공 인증 안내'],
    ['other', '알림톡(미분류)'],
  ];
  const ATLOG_STATUS_OPTS = [['', '전체 상태'], ['sent', '성공'], ['failed', '실패'], ['blocked', '차단'], ['skipped', '건너뜀']];
  function atlogIfNeeded() {
    if (!state.atlog) state.atlog = { q: '', kind: '', status: '', page: 1, pageSize: ATLOG_PAGE, data: null, loading: false, error: '' };
    return state.atlog;
  }
  function atlogStamp(v) {
    if (!v) return '-';
    const d = new Date(v);
    if (isNaN(d.getTime())) return String(v).slice(0, 19).replace('T', ' ');
    try {
      const p = {};
      new Intl.DateTimeFormat('ko-KR', { timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false })
        .formatToParts(d).forEach((x) => { p[x.type] = x.value; });
      return p.year + '-' + p.month + '-' + p.day + ' ' + p.hour + ':' + p.minute + ':' + p.second;
    } catch (e) { return String(v).slice(0, 19).replace('T', ' '); }
  }
  function atlogPanel() {
    const s = atlogIfNeeded();
    return '<div class="adm-filter-card">' +
      '<div class="adm-toolbar">' +
        '<div class="field-inline grow adm-search"><input class="input" id="adm-atlog-q" type="search" value="' + esc(s.q) + '" placeholder="이름 · 연락처 뒤 4자리 · 번호(#3204) 검색" aria-label="알림톡 발송 내역 검색" /></div>' +
        '<select class="input adm-select" id="adm-atlog-kind" aria-label="알림톡 종류 필터">' + ATLOG_KIND_OPTS.map((o) => optionHtml(o[0], o[1], s.kind)).join('') + '</select>' +
        '<select class="input adm-select" id="adm-atlog-status" aria-label="발송 상태 필터">' + ATLOG_STATUS_OPTS.map((o) => optionHtml(o[0], o[1], s.status)).join('') + '</select>' +
        '<button class="btn btn-primary btn-sm" type="button" data-admin-action="atlog-search">검색</button>' +
        '<button class="btn btn-ghost btn-sm" type="button" data-admin-action="atlog-reset">필터 초기화</button>' +
        '<button class="btn btn-soft btn-sm" type="button" data-admin-action="atlog-refresh">↻ 새로고침</button>' +
      '</div>' +
      '<p class="adm-fhint" style="margin:8px 0 0">카카오 알림톡 발송 기록(수동 <b>알림톡 발송</b> + 자동 <b>레슨 신청 접수 안내</b>)을 최신순으로 보여 줍니다. 연락처는 가운데가 가려진 <b>마스킹 번호</b>만 보입니다.</p>' +
    '</div>' +
      '<p class="adm-note">알림톡 발송 내역 <b id="adm-atlog-total">–</b>건 <span class="adm-dim" id="adm-atlog-sub"></span></p>' +
      '<div class="adm-list" id="adm-atlog-list"><div class="list-loading">불러오는 중…</div></div>' +
      '<div class="adm-pager" id="adm-atlog-pager"></div>';
  }
  async function loadAtlog(force) {
    const s = atlogIfNeeded();
    const list = document.getElementById('adm-atlog-list');
    if (!list) return;
    if (s.data && !force) { paintAtlog(); return; }
    s.loading = true;
    s.error = '';
    list.innerHTML = '<div class="list-loading">불러오는 중…</div>';
    try {
      const out = await apiRpc('ln_admin_list_alimtalk_logs', {
        p_kind: s.kind || '', p_status: s.status || '', p_q: s.q || '', p_page: s.page, p_page_size: s.pageSize,
      });
      s.data = out || null;
      s.page = Number((s.data && s.data.page) || s.page);
      paintAtlog();
    } catch (err) {
      s.error = (err && err.message) || '알림톡 발송 내역을 불러오지 못했습니다.';
      list.innerHTML = '<div class="adm-empty">' + esc(s.error) +
        '<div style="margin-top:12px"><button class="btn btn-ghost btn-sm" type="button" data-admin-action="atlog-refresh">다시 시도</button></div></div>';
    } finally { s.loading = false; }
  }
  function atlogRowHtml(r) {
    const guess = r.name_guess ? ' <span class="adm-st adm-mute" title="발송 기록에는 선생님 이름이 없어 이 레슨 후보·연락처(마스킹)가 일치하는 분으로 추정했습니다">추정</span>' : '';
    const name = r.recipient_name ? '<b>' + esc(r.recipient_name) + '</b>' : '<span class="adm-dim">이름 없음</span>';
    const type = r.recipient_type ? '<span class="adm-st adm-web">' + esc(r.recipient_type) + '</span> ' : '';
    const stCls = r.status === 'sent' ? 'adm-done' : (r.status === 'skipped' ? 'adm-mute' : 'adm-hold');
    const err = r.error ? '<span class="adm-atlog-err" title="' + esc(r.error) + '">' + esc(r.error) + '</span>' : '';
    const links = [];
    if (r.lesson_no && r.lesson_exists) links.push('<button class="adm-actbtn" type="button" data-admin-action="atlog-open-lesson" data-id="' + esc(r.lesson_no) + '" title="레슨 신청 #' + esc(r.lesson_no) + ' 상세 열기">레슨 #' + esc(r.lesson_no) + '</button>');
    if (r.teacher_no && r.teacher_exists) links.push('<button class="adm-actbtn" type="button" data-admin-action="atlog-open-teacher" data-id="' + esc(r.teacher_no) + '" title="선생님 #' + esc(r.teacher_no) + ' 상세 열기">선생님 #' + esc(r.teacher_no) + '</button>');
    return '<div class="adm-row adm-row-atlog">' +
      '<span class="adm-mono adm-atlog-when">' + esc(atlogStamp(r.created_at)) + '</span>' +
      '<span class="adm-atlog-who">' + type + name + guess + ' <span class="adm-mono adm-dim">' + esc(r.phone || '-') + '</span></span>' +
      '<span class="adm-atlog-tpl">' + esc(r.template_label || '-') + (r.template === 'other' ? ' <span class="adm-dim">(' + esc(r.ref_id || '') + ')</span>' : '') + '</span>' +
      '<span class="adm-atlog-state"><span class="adm-st ' + stCls + '">' + esc(r.status_label || r.status || '-') + '</span>' + err + '</span>' +
      '<span class="adm-actcell adm-atlog-links">' + (links.length ? links.join('') : '<span class="adm-dim">–</span>') + '</span>' +
    '</div>';
  }
  function paintAtlog() {
    const s = atlogIfNeeded();
    const list = document.getElementById('adm-atlog-list');
    if (!list) return;
    const d = s.data || {};
    const rows = d.rows || [];
    const total = Number(d.total || 0);
    const totalEl = document.getElementById('adm-atlog-total');
    if (totalEl) totalEl.textContent = num(total);
    const sub = document.getElementById('adm-atlog-sub');
    if (sub) {
      const bits = [];
      if (s.kind || s.status || s.q) bits.push('조건 적용' + (s.q ? ' · 검색어 "' + s.q + '"' : ''));
      const ov = d.overall || null;
      if (ov && ov.total != null) bits.push('전체 알림톡 ' + num(ov.total) + '건(성공 ' + num((ov.by_status || {}).sent || 0) + ' · 실패 ' + num((ov.by_status || {}).failed || 0) + ')');
      sub.textContent = bits.length ? '· ' + bits.join(' · ') : '';
    }
    const pager = document.getElementById('adm-atlog-pager');
    if (pager) {
      const pages = Math.max(1, Number(d.total_pages || 1));
      if (pages <= 1) { pager.innerHTML = ''; }
      else {
        const cur = Number(d.page || 1);
        let start = Math.max(1, cur - 2);
        let end = Math.min(pages, start + 4);
        start = Math.max(1, end - 4);
        let html = '<button class="adm-page" type="button" data-admin-action="atlog-page" data-page="' + (cur - 1) + '"' + (cur <= 1 ? ' disabled' : '') + '>이전</button>';
        for (let i = start; i <= end; i++) {
          html += '<button class="adm-page' + (i === cur ? ' on' : '') + '" type="button" data-admin-action="atlog-page" data-page="' + i + '"' + (i === cur ? ' aria-current="page"' : '') + '>' + i + '</button>';
        }
        html += '<button class="adm-page" type="button" data-admin-action="atlog-page" data-page="' + (cur + 1) + '"' + (cur >= pages ? ' disabled' : '') + '>다음</button>';
        html += '<span class="adm-page-info">' + cur + ' / ' + pages + ' · ' + num(s.pageSize) + '건씩</span>';
        pager.innerHTML = html;
      }
    }
    if (!rows.length) {
      list.innerHTML = '<div class="adm-empty">' + ((s.kind || s.status || s.q) ? '조건에 맞는 알림톡 발송 내역이 없습니다.' : '아직 발송된 알림톡이 없습니다.') + '</div>';
      return;
    }
    list.innerHTML = '<div class="adm-row adm-row-head adm-row-atlog">' +
        '<span>발송 일시 (KST)</span><span>받는 사람</span><span>알림톡 종류</span><span>상태 · 사유</span><span>관련</span>' +
      '</div>' + rows.map(atlogRowHtml).join('');
  }

  /* ---------- pager ---------- */
  function paintPager(kind, s, reload) {
    const el = document.getElementById('adm-' + kind + '-pager');
    if (!el) return;
    const pages = Math.max(1, Math.ceil(s.total / PAGE));
    if (pages <= 1) { el.innerHTML = ''; return; }
    const cur = s.page;
    let start = Math.max(1, cur - 2);
    const end = Math.min(pages, start + 4);
    start = Math.max(1, end - 4);
    let html = '<button class="adm-page" type="button" data-admin-action="page" data-kind="' + kind + '" data-page="' + (cur - 1) + '"' + (cur <= 1 ? ' disabled' : '') + '>이전</button>';
    for (let i = start; i <= end; i++) {
      html += '<button class="adm-page' + (i === cur ? ' on' : '') + '" type="button" data-admin-action="page" data-kind="' + kind + '" data-page="' + i + '"' + (i === cur ? ' aria-current="page"' : '') + '>' + i + '</button>';
    }
    html += '<button class="adm-page" type="button" data-admin-action="page" data-kind="' + kind + '" data-page="' + (cur + 1) + '"' + (cur >= pages ? ' disabled' : '') + '>다음</button>';
    html += '<span class="adm-page-info">' + cur + ' / ' + pages + '</span>';
    el.innerHTML = html;
    el.dataset.reload = '';
  }

  /* =========================================================
     2026-12-13 (v=20261213a) · 공지사항 관리
     제이(@jei338) 님 피클 요청 — #/admin 에서 공지를 직접 쓰고·고치고·지운다.
     · 표 public.ln_notices (RLS: anon 은 공개된 공지만 읽기, 쓰기는 is_lessonnara_admin 만)
     · 목록은 비공개 공지까지 보이고, [공개/비공개] 배지를 눌러 바로 전환한다.
     ========================================================= */
  const NOTICE_CATS = ['레슨안내', '고객지원', '사용안내', '이벤트'];

  function noticeStateObj() {
    if (!state.notice) state.notice = { rows: null, error: '', draft: null, open: null };
    return state.notice;
  }
  function kstTodayIso() {
    const t = kstToday();
    return t.y + '-' + ('0' + t.m).slice(-2) + '-' + ('0' + t.d).slice(-2);
  }

  function noticesPanel() {
    return '<div class="adm-notice-top">' +
        '<button class="btn btn-primary btn-sm" type="button" data-admin-action="notice-new">＋ 새 공지 작성</button>' +
        '<span class="adm-dim">작성·수정·삭제한 내용은 공개 화면 <a href="#/notices" target="_blank" rel="noopener">#/notices</a> 에 바로 반영됩니다.</span>' +
      '</div>' +
      '<div id="adm-notice-form"></div>' +
      '<div id="adm-notice-detail"></div>' +
      '<div class="adm-list" id="adm-notice-list"><div class="list-loading">불러오는 중…</div></div>' +
      '<p class="adm-hint-line">새 공지는 맨 위에 새 번호로 올라갑니다(기존 번호 3171 … 42 는 그대로). 조회수는 공개 화면에서 공지를 열 때마다 자동으로 올라갑니다.</p>';
  }

  async function loadAdminNotices() {
    const list = document.getElementById('adm-notice-list');
    if (!list) return;
    const s = noticeStateObj();
    if (!s.rows) list.innerHTML = '<div class="list-loading">불러오는 중…</div>';
    try {
      const rows = await noticeWrite(API.noticeAdminList, []);
      s.rows = rows || [];
      s.error = '';
    } catch (err) {
      s.error = err.message || '목록을 불러오지 못했습니다.';
    }
    paintAdminNotices();
    /* 열어 둔 상세가 있으면 고친 내용·상태를 그 자리에서 다시 그린다 */
    paintNoticeDetail();
  }

  function noticePreview(n) {
    const line = (n.body && n.body.length) ? n.body[0] : '';
    return line.length > 46 ? line.slice(0, 46) + '…' : line;
  }

  /* 2026-12-13 (v=20261213b) 제이(@jei338) 님 피클 요청 — 공지 본문의 글자 주소를 링크로.
     app.js와 같은 규칙: 원문을 URL 토큰과 나머지로 나눠 각각 esc() 한 뒤 http(s):// 토큰만 <a> 로 감싼다. */
  const NOTICE_URL_RE = new RegExp("https?://[A-Za-z0-9_.~:/?#\\[\\]@!$&'()*+,;=%\\-]+", 'gi');
  const NOTICE_URL_TAIL = /[.,;:!?'"\u201d\u2019\u00bb\u2026]+$/;

  function trimNoticeUrl(u) {
    let s = u;
    for (;;) {
      const tail = s.match(NOTICE_URL_TAIL);
      if (tail) { s = s.slice(0, -tail[0].length); continue; }
      const close = s.match(/[)\]}]$/);
      if (!close) break;
      const ch = close[0];
      const open = ch === ')' ? '(' : ch === ']' ? '[' : '{';
      if (s.split(ch).length - 1 > s.split(open).length - 1) { s = s.slice(0, -1); continue; }
      break;
    }
    return s;
  }

  function linkifyNoticeText(text) {
    const raw = String(text == null ? '' : text);
    let out = '';
    let last = 0;
    let m;
    NOTICE_URL_RE.lastIndex = 0;
    while ((m = NOTICE_URL_RE.exec(raw)) !== null) {
      const url = trimNoticeUrl(m[0]);
      if (url.slice(url.indexOf('://') + 3).replace(/[^A-Za-z0-9]/g, '') === '') continue;
      out += esc(raw.slice(last, m.index)) +
        '<a class="notice-link" href="' + esc(url) + '" target="_blank" rel="noopener noreferrer">' + esc(url) + '</a>';
      last = m.index + url.length;
    }
    return out + esc(raw.slice(last));
  }

  /* 제목을 누르면 열리는 상세 보기 — 목록에 이미 불러온 행으로만 그린다(추가 DB 요청 없음).
     상세 안에서 수정·공개/비공개 전환·삭제·닫기가 모두 동작하고, 저장 뒤에는 목록과 함께 다시 그려진다. */
  function noticeReadHtml(n) {
    const body = (n.body || []).filter((p) => String(p).trim() !== '');
    if (!body.length) return '<p class="adm-dim">본문이 비어 있습니다.</p>';
    return body.map((p) => '<p>' + linkifyNoticeText(p) + '</p>').join('');
  }

  function noticeDetailPanelHtml(n) {
    return '<div class="adm-detail card adm-notice-detail" id="adm-notice-detail-box">' +
      '<div class="adm-detail-head"><div>' +
        '<span class="adm-detail-kicker">NOTICE #' + esc(n.id) + '</span>' +
        '<h2>' + esc(n.title) + '</h2>' +
        '<p>' + esc(n.date) + ' · 조회 ' + num(n.hits) + '</p>' +
      '</div>' +
      '<button class="adm-close" type="button" data-admin-action="notice-close" aria-label="공지 상세 닫기">✕</button></div>' +
      '<div class="adm-notice-meta">' +
        '<span class="adm-st ' + (n.published ? 'adm-done' : 'adm-mute') + '">' + (n.published ? '공개' : '비공개') + '</span>' +
        '<span class="adm-st ' + (n.cat === '고객지원' ? 'adm-web' : 'adm-ing') + '">' + esc(n.cat || '-') + '</span>' +
        '<span class="adm-dim">' + esc(n.date) + ' · 조회 ' + num(n.hits) + (n.published ? ' · 공개 화면에 보임' : ' · 공개 화면에서 숨김') + '</span>' +
      '</div>' +
      '<div class="adm-notice-read">' + noticeReadHtml(n) + '</div>' +
      '<div class="adm-notice-actions">' +
        '<button class="btn btn-primary btn-sm" type="button" data-admin-action="notice-edit" data-id="' + esc(n.id) + '">수정</button>' +
        '<button class="btn btn-ghost btn-sm" type="button" data-admin-action="notice-publish" data-id="' + esc(n.id) + '" data-on="' + (n.published ? '1' : '0') + '">' + (n.published ? '비공개로 전환' : '공개로 전환') + '</button>' +
        '<button class="btn btn-ghost btn-sm adm-danger" type="button" data-admin-action="notice-delete" data-id="' + esc(n.id) + '">삭제</button>' +
        '<button class="btn btn-ghost btn-sm" type="button" data-admin-action="notice-close">닫기</button>' +
      '</div>' +
    '</div>';
  }

  function paintNoticeDetail() {
    const box = document.getElementById('adm-notice-detail');
    if (!box) return;
    const s = noticeStateObj();
    if (s.open == null || s.error) { box.innerHTML = ''; return; }
    const n = (s.rows || []).find((x) => Number(x.id) === Number(s.open));
    if (!n) { s.open = null; box.innerHTML = ''; return; }
    box.innerHTML = noticeDetailPanelHtml(n);
    markNoticeRowOpen();
  }

  function markNoticeRowOpen() {
    const id = (state.notice && state.notice.open != null) ? String(state.notice.open) : '';
    document.querySelectorAll('#adm-notice-list .adm-row-notice[data-id]').forEach((row) => {
      row.classList.toggle('is-open', !!id && row.dataset.id === id);
    });
  }

  function openAdminNotice(id, opt) {
    const s = noticeStateObj();
    const n = (s.rows || []).find((x) => Number(x.id) === Number(id));
    if (!n) { toastAdmin('공지를 찾지 못했습니다. 목록을 다시 불러와 주세요.'); return; }
    s.open = Number(id);
    markDetailOpen('notice', id, opt);
    paintNoticeDetail();
    const box = document.getElementById('adm-notice-detail-box');
    if (box && (!opt || opt.scroll !== false)) box.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  function closeAdminNotice() {
    const s = noticeStateObj();
    s.open = null;
    const box = document.getElementById('adm-notice-detail');
    if (box) box.innerHTML = '';
    markNoticeRowOpen();
  }

  function noticeAdminRow(n) {
    return '<div class="adm-row adm-row-notice' + (n.published ? '' : ' is-hidden') + '" data-id="' + esc(n.id) + '">' +
        '<span class="adm-mono">#' + esc(n.id) + '</span>' +
        '<span><span class="adm-st ' + (n.cat === '고객지원' ? 'adm-web' : 'adm-ing') + '">' + esc(n.cat || '-') + '</span></span>' +
        '<span class="adm-cell2"><button class="adm-notice-titlebtn" type="button" data-admin-action="notice-view" data-id="' + esc(n.id) + '" aria-label="' + esc(n.title) + ' 본문 열기"><b>' + esc(n.title) + '</b><span>' + esc(noticePreview(n)) + '</span></button></span>' +
        '<span class="adm-date">' + esc(n.date) + '</span>' +
        '<span class="adm-mono">' + num(n.hits) + '</span>' +
        '<span><button class="adm-st ' + (n.published ? 'adm-done' : 'adm-mute') + ' adm-notice-pub" type="button"' +
          ' data-admin-action="notice-publish" data-id="' + esc(n.id) + '" data-on="' + (n.published ? '1' : '0') + '"' +
          ' title="눌러서 공개/비공개를 바꿉니다">' + (n.published ? '공개' : '비공개') + '</button></span>' +
        '<span class="adm-actcell adm-notice-acts">' +
          '<button class="adm-actbtn" type="button" data-admin-action="notice-edit" data-id="' + esc(n.id) + '">수정</button>' +
          '<button class="adm-actbtn" type="button" data-admin-action="notice-delete" data-id="' + esc(n.id) + '">삭제</button>' +
        '</span>' +
      '</div>';
  }

  function paintAdminNotices() {
    const list = document.getElementById('adm-notice-list');
    if (!list) return;
    const s = noticeStateObj();
    if (s.error) {
      list.innerHTML = '<div class="adm-empty">' + esc(s.error) +
        '<div style="margin-top:12px"><button class="btn btn-ghost btn-sm" type="button" data-admin-action="notice-reload">다시 시도</button></div></div>';
      return;
    }
    const rows = s.rows || [];
    if (!rows.length) {
      list.innerHTML = '<div class="adm-empty">등록된 공지사항이 없습니다. [＋ 새 공지 작성]으로 첫 공지를 써 보세요.</div>';
      return;
    }
    list.innerHTML = '<div class="adm-row adm-row-head adm-row-notice">' +
        '<span>번호</span><span>분류</span><span>제목</span><span>날짜</span><span>조회</span><span>상태</span><span class="adm-rowselcell-head">관리</span>' +
      '</div>' + rows.map(noticeAdminRow).join('');
    markNoticeRowOpen();
  }

  function noticeFormHtml(d) {
    const isNew = !d.id;
    const cats = (d.cat && NOTICE_CATS.indexOf(d.cat) < 0) ? NOTICE_CATS.concat([d.cat]) : NOTICE_CATS;
    return '<div class="adm-detail card adm-notice-form" id="adm-notice-form-box">' +
      '<div class="adm-detail-head"><div>' +
        '<span class="adm-detail-kicker">' + (isNew ? 'NEW NOTICE' : 'NOTICE #' + esc(d.id)) + '</span>' +
        '<h2>' + (isNew ? '새 공지 작성' : '공지 수정') + '</h2>' +
        '<p>' + (isNew ? '저장하면 공개 화면 맨 위에 새 번호로 올라갑니다.' : '고친 내용은 저장하는 즉시 공개 화면에 반영됩니다.') + '</p>' +
      '</div>' +
      '<button class="adm-close" type="button" data-admin-action="notice-cancel" aria-label="닫기">✕</button></div>' +
      '<div class="adm-notice-fields">' +
        '<label class="adm-notice-field"><span>분류</span><select class="input" id="adm-notice-cat">' +
          cats.map((c) => '<option value="' + esc(c) + '"' + (c === d.cat ? ' selected' : '') + '>' + esc(c) + '</option>').join('') +
        '</select></label>' +
        '<label class="adm-notice-field"><span>날짜</span><input class="input" id="adm-notice-date" type="date" value="' + esc(d.date || '') + '" /></label>' +
        '<label class="adm-notice-field full"><span>제목</span><input class="input" id="adm-notice-title" type="text" maxlength="120" value="' + esc(d.title) + '" placeholder="예) 12월 레슨 안내" /></label>' +
        '<label class="adm-notice-field full"><span>본문</span><textarea class="input adm-notice-body" id="adm-notice-body" rows="12" placeholder="문단은 줄바꿈(Enter)으로 나눕니다.">' + esc(d.body) + '</textarea></label>' +
        '<label class="adm-notice-check"><input type="checkbox" id="adm-notice-pub"' + (d.published ? ' checked' : '') + ' /> <span>공개 (체크를 풀면 공개 목록에서 숨깁니다)</span></label>' +
      '</div>' +
      '<div class="adm-notice-actions">' +
        '<button class="btn btn-primary" type="button" data-admin-action="notice-save">' + (isNew ? '공지 등록' : '저장') + '</button>' +
        '<button class="btn btn-ghost" type="button" data-admin-action="notice-cancel">취소</button>' +
        (isNew ? '' : '<button class="btn btn-ghost adm-danger" type="button" data-admin-action="notice-delete" data-id="' + esc(d.id) + '">삭제</button>') +
      '</div>' +
    '</div>';
  }

  function openNoticeForm(id) {
    const s = noticeStateObj();
    const box = document.getElementById('adm-notice-form');
    if (!box) return;
    if (id == null) {
      s.draft = { id: null, cat: '레슨안내', title: '', date: kstTodayIso(), body: '', published: true };
    } else {
      const n = (s.rows || []).find((x) => Number(x.id) === Number(id));
      if (!n) { toastAdmin('공지를 찾지 못했습니다. 목록을 다시 불러와 주세요.'); return; }
      s.draft = { id: n.id, cat: n.cat, title: n.title, date: n.date, body: (n.body || []).join('\n'), published: n.published };
    }
    box.innerHTML = noticeFormHtml(s.draft);
    box.scrollIntoView({ behavior: 'smooth', block: 'start' });
    const t = document.getElementById('adm-notice-title');
    if (t) setTimeout(() => { try { t.focus({ preventScroll: true }); } catch (e) { /* noop */ } }, 140);
  }

  function closeNoticeForm() {
    const s = noticeStateObj();
    s.draft = null;
    const box = document.getElementById('adm-notice-form');
    if (box) box.innerHTML = '';
  }

  async function saveNotice(btn) {
    const s = noticeStateObj();
    const d = s.draft;
    if (!d) return;
    const val = (id) => { const el = document.getElementById(id); return el ? el.value : ''; };
    const cat = val('adm-notice-cat') || d.cat;
    const date = val('adm-notice-date');
    const title = (val('adm-notice-title') || '').trim();
    const body = val('adm-notice-body') || '';
    const pubEl = document.getElementById('adm-notice-pub');
    const published = pubEl ? !!pubEl.checked : true;
    if (!title) { toastAdmin('제목을 입력해 주세요.'); return; }
    if (!body.trim()) { toastAdmin('본문을 입력해 주세요.'); return; }
    if (!date) { toastAdmin('날짜를 골라 주세요.'); return; }
    const isNew = !d.id;
    const payload = { cat: cat, title: title, date: date, body: body.trim(), published: published };
    if (btn) { btn.disabled = true; btn.textContent = '저장 중…'; }
    try {
      const saved = isNew
        ? await noticeWrite(API.noticeCreate, [payload])
        : await noticeWrite(API.noticeUpdate, [d.id, payload]);
      const one = Array.isArray(saved) ? saved[0] : saved;
      closeNoticeForm();
      await loadAdminNotices();
      toastAdmin(isNew
        ? '공지를 등록했습니다.' + (one && one.id ? ' (#' + one.id + ')' : '')
        : '공지를 저장했습니다. 공개 화면에 바로 반영됩니다.');
    } catch (err) {
      toastAdmin(err.message || '저장하지 못했습니다.');
      if (btn) { btn.disabled = false; btn.textContent = isNew ? '공지 등록' : '저장'; }
    }
  }

  async function deleteNotice(id, btn) {
    const n = (noticeStateObj().rows || []).find((x) => Number(x.id) === Number(id));
    const label = n ? '‘' + n.title + '’' : '#' + id;
    if (!window.confirm('공지 ' + label + '을(를) 삭제할까요?\n삭제하면 되돌릴 수 없습니다. 잠시 감추려면 상태를 [비공개]로 바꿔 주세요.')) return;
    if (btn) { btn.disabled = true; btn.textContent = '삭제 중…'; }
    try {
      await noticeWrite(API.noticeDelete, [id]);
      const s = noticeStateObj();
      if (s.draft && Number(s.draft.id) === Number(id)) closeNoticeForm();
      await loadAdminNotices();
      toastAdmin('공지를 삭제했습니다.');
    } catch (err) {
      toastAdmin(err.message || '삭제하지 못했습니다.');
      if (btn) { btn.disabled = false; btn.textContent = '삭제'; }
    }
  }

  async function toggleNoticePublish(id, on, btn) {
    if (btn) btn.disabled = true;
    try {
      await noticeWrite(API.noticeSetPublished, [id, on]);
      await loadAdminNotices();
      toastAdmin(on ? '공개로 바꿨습니다. 공개 화면에 보입니다.' : '비공개로 바꿨습니다. 공개 화면에서 사라집니다.');
    } catch (err) {
      toastAdmin(err.message || '상태를 저장하지 못했습니다.');
      if (btn) btn.disabled = false;
    }
  }

  /* ---------- password ---------- */
  function pwdHtml() {
    return '<div class="adm-detail card adm-pwd-card">' +
      '<div class="adm-detail-head"><div><h2>비밀번호 변경</h2><p>관리자 계정의 비밀번호를 새로 정합니다. 변경 후에는 새 비밀번호로 로그인하세요.</p></div>' +
      '<button class="adm-close" type="button" data-admin-action="pwd-close" aria-label="닫기">✕</button></div>' +
      '<div class="adm-pwd-form">' +
        '<label class="adm-label" for="adm-pw1">새 비밀번호</label>' +
        '<input class="input" id="adm-pw1" type="password" autocomplete="new-password" placeholder="8자 이상" />' +
        '<label class="adm-label" for="adm-pw2">새 비밀번호 확인</label>' +
        '<input class="input" id="adm-pw2" type="password" autocomplete="new-password" placeholder="한 번 더 입력" />' +
        '<button class="btn btn-primary btn-sm" type="button" data-admin-action="pwd-save">비밀번호 변경</button>' +
      '</div>' +
      '<p class="adm-hint-line">비밀번호를 잊었을 때는 관리자 메일(lesson_nara@naver.com)로 재설정을 요청해 주세요.</p>' +
    '</div>';
  }

  /* ---------- toast ---------- */
  let toastTimer = null;
  let toastRemoveTimer = null;
  function toastAdmin(msg) {
    const root = document.getElementById('toast-root');
    if (!root) return;
    let el = root.querySelector('.toast.adm-toast');
    if (!el) {
      el = document.createElement('div');
      el.className = 'toast adm-toast';
      root.appendChild(el);
    }
    el.textContent = msg;
    requestAnimationFrame(() => el.classList.add('show'));
    /* 연속으로 띄울 때 앞 토스트의 제거 예약이 새 토스트를 지우지 않게 취소한다 */
    clearTimeout(toastTimer);
    clearTimeout(toastRemoveTimer);
    toastTimer = setTimeout(() => {
      el.classList.remove('show');
      toastRemoveTimer = setTimeout(() => {
        if (el.parentNode && !el.classList.contains('show')) el.remove();
      }, 240);
    }, 2600);
  }

  /* =========================================================
     2026-12-05 · 매칭 후보 추천 / 응답 링크 / 설정
     2026-12-06 · 방문상담 예치금 폐지(매칭 확정 = 연락처 연결) / 문구별 [문자 보내기]
     - 링크는 여기서 만들고 '복사'만 합니다. 자동 발송은 하지 않습니다.
     ========================================================= */
  let matchState = { lesson: null, st: null, rec: null, ts: { open: false, q: '', area: '', subject: '', rows: null, loading: false, error: '' } };
  let settingsState = null;

  function baseUrl() { return location.href.split('#')[0].split('?')[0]; }
  function linkFor(kind, token) { return baseUrl() + '#/' + kind + '?token=' + token; }

  function fallbackCopy(text, done) {
    try {
      const ta = document.createElement('textarea');
      ta.value = text; ta.style.position = 'fixed'; ta.style.opacity = '0';
      document.body.appendChild(ta); ta.select(); document.execCommand('copy'); ta.remove();
      done();
    } catch (e) { toastAdmin('복사가 차단되었습니다. 관리자 화면 주소를 직접 복사해 주세요.'); }
  }
  function copyText(text, okMsg) {
    const done = () => toastAdmin(okMsg || '복사했습니다. 카카오톡에 붙여넣어 보내 주세요.');
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(done, () => fallbackCopy(text, done));
    } else fallbackCopy(text, done);
  }

  /* 문자 보내기(sms:) 링크 도우미는 2026-12-16 제이 님 요청으로 삭제했다 —
     미인증 목록의 [문자] 버튼을 카카오 알림톡(‘선생님 정보 업데이트 안내’) 발송 버튼으로
     교체해, 문자를 여는 곳이 더 이상 없다. */

  function subjText(s, k) { return API.instrumentLabel(s, k) || API.subjectLabel(s) || '과목 미기재'; }
  function gradeText(code) { return API.label(API.SCHOLARSHIP, code) || ''; }
  function cntText(n) { return API.label(API.LESSON_CNT, n) || ''; }
  function minText(n) { return API.label(API.LESSON_MIN, n) || ''; }
  function stageChip(stage) {
    const st = stage || '신규문의';
    return '<span class="adm-st adm-' + (STATUS_CLASS[st] || 'wait') + '">' + esc(stageText(st)) + '</span>';
  }
  /* 2026-12-06: 방문상담 예치금 폐지 — depositChip() 대신 매칭 확정 표시만 남긴다.
     DB의 deposit_status '입금확인'은 기존 데이터 호환을 위해 ‘매칭 확정·연락처 공개’ 표시로 계속 쓴다. */
  function matchedChip(v) {
    return v === '입금확인' ? '<span class="adm-st adm-done">매칭 확정 · 연락처 공개</span>' : '';
  }
  function responseChip(v) {
    if (!v) return '<span class="adm-st adm-wait">응답 대기</span>';
    if (v === '가능') return '<span class="adm-st adm-done">수업 가능</span>';
    return '<span class="adm-st adm-hold">' + esc(v === '휴식' ? '레슨 휴식' : '이번엔 어려움') + '</span>';
  }

  /* 매칭 확정 후 1단계(진행 가능/어려움) 응답 */
  function proceedChip(v) {
    if (v === '가능') return '<span class="adm-st adm-done">진행 가능(1단계)</span>';
    if (v === '어려움') return '<span class="adm-st adm-hold">진행 어려움(1단계)</span>';
    return '';
  }

  function lessonLine(st) {
    const l = st.lesson || {};
    return [subjText(l.subject_1, l.kind_1), [l.sido, l.sigungu].filter(Boolean).join(' '), gradeText(l.scholarship)].filter(Boolean).join(' · ');
  }

  /* 네이버지도 검색 링크 — 주소는 시·도 시·군·구까지만(상세주소는 매칭 확정 전 비공개) */
  function naverMapUrl(addr) {
    const q = String(addr == null ? '' : addr).replace(/\s+/g, ' ').trim();
    return q ? 'https://map.naver.com/p/search/' + encodeURIComponent(q) : '';
  }

  /* 선생님 섭외 카톡 문구 (2026-12-15 제이(@jei338) 님 양식)
     [레슨나라] 이름 선생님, 새 레슨 매칭 안내드립니다.
     - 레슨번호 / - 지역 + 네이버지도 링크 / - 과목 (수준) / - 희망 요일 / - 레슨시간 / - 시작 예정
     비어 있는 줄은 통째로 빠지고, 수준·시간처럼 한 줄 안의 값이 비면 괄호·구분점 없이 자연스럽게 이어진다. */
  function kakaoMatchText(c, st) {
    const l = (st && st.lesson) || {};
    const lines = [];
    /* 선생님 본인에게 가는 문구이므로 실명을 그대로 씁니다(마스킹 금지). */
    lines.push('[레슨나라] ' + (c.name || c.masked) + ' 선생님, 새 레슨 매칭 안내드립니다.');
    lines.push('- 레슨번호: #' + (l.no || '-'));
    const region = [l.sido, l.sigungu].filter(Boolean).join(' ');
    if (region) lines.push('- 지역: ' + region);
    const map = naverMapUrl(region);
    if (map) lines.push('  (네이버지도 링크: ' + map + ')');
    /* 수준 = 학년(초등 고학년 등) · 학습 수준(기초/중급/상급) — 있는 값만 괄호 안에 넣는다 */
    const level = [gradeText(l.scholarship), API.label(API.STUDY_LEVEL, l.study_level)].filter(Boolean).join(' · ');
    lines.push('- 과목: ' + subjText(l.subject_1, l.kind_1) + (level ? ' (' + level + ')' : ''));
    if (l.hope_day) lines.push('- 희망 요일: ' + l.hope_day);
    const time = lessonTimeText(l);
    if (time) lines.push('- 레슨시간: ' + time);
    if (l.start_when) lines.push('- 시작 예정: ' + l.start_when);
    lines.push('');
    lines.push('가능하실까요? 답변 부탁드립니다^^');
    lines.push('아래 링크에서 레슨 내용 확인 후 가능/불가능과 기타 요구사항을 바로 입력해 주세요.');
    lines.push(linkFor('respond', c.token));
    return lines.join('\n');
  }

  /* ---------- 카카오 알림톡 발송 (2026-12-15 · 솔라피 연동) --------------
     실제 발송은 서버(Supabase Edge Function send-alimtalk)가 합니다.
     - 이 파일에는 API Key/Secret 이 없습니다(모두 Supabase Secret 에 있다).
     - 2026-12-18(v=20261218d) 제이(@jei338) 님 요청: window.confirm 대신 전용 편집 모달을 띄웁니다.
       ① dryRun 으로 기본 변수·템플릿 원문(templateContent)을 받아 ② 모달에서 변수 값을 고치면
       하단 최종 발송 본문이 실시간으로 바뀌고 ③ [발송] 때 수정된 variables 를 그대로 보냅니다.
     - 템플릿이 아직 검수 중(INSPECTING)이면 서버가 발송을 거부하므로, 모달에서
       그 사실을 먼저 알려 주고 발송 버튼을 막습니다. */
  const ALIMTALK_FN = API.BASE + '/functions/v1/send-alimtalk';
  function phoneTail(phone) {
    const d = String(phone == null ? '' : phone).replace(/[^0-9]/g, '');
    if (!d) return '번호 없음';
    return (d.length >= 10 ? d.slice(0, 3) : d) + '-****-' + d.slice(-4);
  }
  async function callAlimtalk(payload) {
    const token = (session && session.access_token) || '';
    const res = await fetch(ALIMTALK_FN, {
      method: 'POST',
      headers: {
        apikey: API.KEY,
        Authorization: 'Bearer ' + token,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(payload),
    });
    const text = await res.text();
    let data = null;
    try { data = text ? JSON.parse(text) : null; } catch (e) { data = null; }
    return { status: res.status, ok: res.ok, data: data };
  }
  function alimtalkError(p) {
    const d = p && p.data;
    if (d && (d.error || d.message)) return String(d.error || d.message);
    if (p && p.status === 404) return '알림톡 서버(함수)가 아직 배포되지 않았습니다. 관리자에게 알려 주세요.';
    return '알림톡 서버 응답을 읽지 못했습니다. (HTTP ' + ((p && p.status) || 0) + ')';
  }

  /* ---------- 수동 알림톡 발송 전 변수 편집 모달 (2026-12-18 제이(@jei338) 님 요청) ----------
     대상: ① 선생님용 ‘레슨매칭 배정 안내’(match, 매칭 1단계 [알림톡 발송])
          ② 신청자용 ‘선생님 배정 안내’(parent_assigned, 3단계 [배정 안내 알림톡])
     - 고정 문구는 그대로 두고 변수 값만 편집 · 입력할 때마다 최종 발송 본문 미리보기 실시간 갱신.
     - 시스템 링크(match 의 #{상세링크}·#{응답링크})는 읽기 전용 고정 — 서버도 덮어쓰기를 무시한다.
     - [발송]은 수정된 variables 를 그대로 send-alimtalk 에 넘긴다. 빈 항목은 발송 불가 · 발송 중 중복 클릭/닫기 차단. */
  const AT_VARS = {
    match: [
      { key: '#{선생님이름}', label: '선생님 이름', hint: '받는 선생님 성함' },
      { key: '#{레슨번호}', label: '레슨번호', hint: '예: #3199' },
      { key: '#{과목}', label: '과목', hint: '예: 피아노 (초등학교 저학년 · 기초)' },
      { key: '#{지역}', label: '지역', hint: '예: 인천 연수구' },
      { key: '#{희망일정}', label: '희망 요일·시간', hint: '예: 수 오후 4시 ~ 오후 6시' },
      { key: '#{레슨비}', label: '레슨시간·예상 레슨비', hint: '예: 주 1회 50분 14만원~ (월 4회 기준)' },
      { key: '#{시작예정}', label: '시작 예정', hint: '예: 12월 22일 첫 수업 / 상담 후 결정' },
    ],
    parent_assigned: [
      { key: '#{신청자명}', label: '신청자명', hint: '학부모님 성함' },
      { key: '#{악기}', label: '악기', hint: '예: 피아노' },
      { key: '#{선생님이름}', label: '선생님 이름', hint: '배정 선생님 성함' },
      { key: '#{선생님연락처}', label: '선생님 연락처', hint: '예: 010-1234-5678' },
    ],
  };
  const AT_LOCKED = {
    match: [
      { key: '#{상세링크}', label: '상세링크' },
      { key: '#{응답링크}', label: '응답링크' },
    ],
    parent_assigned: [],
    profile_update: [],
  };
  const atState = {
    open: false, loading: false, sending: false, templateKey: '', params: null, meta: null,
    data: null, defaults: {}, values: {}, error: '', keybound: false,
  };

  /* 템플릿 본문의 #{변수} 를 값으로 치환 — 함수 replacer 로 $ 패턴 해석을 피한다 */
  function atRenderTemplate(text, vars) {
    return String(text || '').replace(/#\{([^}]+)\}/g, function (_m, name) {
      var k = '#{' + name + '}';
      return Object.prototype.hasOwnProperty.call(vars, k) ? String(vars[k] == null ? '' : vars[k]) : '';
    });
  }
  /* 실시간 미리보기용 템플릿 원문 — 새 서버는 templateContent 를 준다.
     혹시 없으면(구버전) 기본 변수 값으로 치환된 preview 에서 자리표시자를 되살린다. */
  function atTemplateOf(d) {
    if (d && typeof d.templateContent === 'string' && d.templateContent) return d.templateContent;
    var preview = String((d && d.preview) || '');
    var vars = (d && d.variables) || {};
    Object.keys(vars).forEach(function (k) {
      var v = String(vars[k] == null ? '' : vars[k]);
      if (v) preview = preview.split(v).join(k);
    });
    return preview;
  }
  function atFieldList(key) { return AT_VARS[key] || []; }
  function atEffectiveVars() {
    var out = {};
    var d = (atState.data && atState.data.variables) || {};
    Object.keys(d).forEach(function (k) { out[k] = String(d[k] == null ? '' : d[k]); });
    atFieldList(atState.templateKey).forEach(function (f) {
      out[f.key] = String(atState.values[f.key] == null ? '' : atState.values[f.key]).trim();
    });
    return out;
  }
  function atEmptyFields() {
    return atFieldList(atState.templateKey).filter(function (f) {
      return !String(atState.values[f.key] == null ? '' : atState.values[f.key]).trim();
    });
  }
  function atChangedCount() {
    var n = 0;
    atFieldList(atState.templateKey).forEach(function (f) {
      var cur = String(atState.values[f.key] == null ? '' : atState.values[f.key]).trim();
      var def = String(atState.defaults[f.key] == null ? '' : atState.defaults[f.key]);
      if (cur !== def) n++;
    });
    return n;
  }
  function atFieldHtml(f, i) {
    var v = atState.values[f.key] == null ? '' : String(atState.values[f.key]);
    return '<label class="adm-at-field">' +
      '<span class="adm-at-label">' + esc(f.label) + ' <span class="adm-at-key">' + esc(f.key) + '</span></span>' +
      '<input class="input adm-at-input' + (String(v).trim() ? '' : ' is-empty') + '" type="text" id="adm-at-f' + i + '" data-at-key="' + esc(f.key) + '" value="' + esc(v) + '" maxlength="200" autocomplete="off" placeholder="' + esc(f.hint || '') + '" />' +
      '</label>';
  }
  function atFootHtml() {
    var d = atState.data;
    if (atState.loading) {
      return '<div class="adm-pb-prog" id="adm-at-status">불러오는 중…</div>' +
        '<button class="btn btn-ghost btn-sm" type="button" data-admin-action="at-close">닫기</button>';
    }
    if (!d) {
      return '<button class="btn btn-ghost btn-sm" type="button" data-admin-action="at-close">닫기</button>';
    }
    if (atState.sending) {
      return '<div class="adm-pb-prog" id="adm-at-status">발송 중…</div>' +
        '<button class="btn btn-primary btn-sm" type="button" data-admin-action="at-send" disabled>발송 중…</button>';
    }
    return '<div class="adm-pb-prog" id="adm-at-status"></div>' +
      '<button class="btn btn-ghost btn-sm" type="button" data-admin-action="at-close">취소</button>' +
      '<button class="btn btn-primary btn-sm" type="button" data-admin-action="at-send">발송</button>';
  }
  /* 실시간 미리보기 + 발송 버튼 상태(빈 항목·검수 중) 갱신 */
  function atPaintLive() {
    var d = atState.data;
    if (!d) return;
    var pre = document.getElementById('adm-at-preview');
    if (pre) pre.textContent = atRenderTemplate(atTemplateOf(d), atEffectiveVars());
    if (atState.sending) return;
    var status = document.getElementById('adm-at-status');
    var empties = atEmptyFields();
    if (status) {
      if (d.willBlock) {
        status.textContent = '템플릿이 ‘' + (d.templateStatusText || '검수 중') + '’ 상태라 지금은 발송할 수 없습니다.';
      } else if (empties.length) {
        status.textContent = '빈 항목을 채워 주세요: ' + empties.map(function (f) { return f.label; }).join(', ');
      } else {
        var ch = atChangedCount();
        status.textContent = ch ? '변경된 변수 ' + ch + '개 — 수정한 값으로 발송됩니다.' : '기본값 그대로 발송됩니다.';
      }
    }
    var btn = document.querySelector('[data-admin-action="at-send"]');
    if (btn) btn.disabled = !!d.willBlock || empties.length > 0;
  }
  function atPaintFoot() {
    var foot = document.getElementById('adm-at-foot');
    if (!foot) return;
    foot.innerHTML = atFootHtml();
    atPaintLive();
  }
  function atPaintBody() {
    var body = document.getElementById('adm-at-body');
    var foot = document.getElementById('adm-at-foot');
    if (!body || !foot) return;
    if (atState.loading) {
      body.innerHTML = '<div class="list-loading">알림톡 내용을 불러오는 중…</div>';
      foot.innerHTML = atFootHtml();
      return;
    }
    var d = atState.data;
    if (!d) {
      body.innerHTML = '<div class="adm-empty">' + esc(atState.error || '알림톡 내용을 불러오지 못했습니다. 잠시 후 다시 시도해 주세요.') + '</div>';
      foot.innerHTML = atFootHtml();
      return;
    }
    var key = atState.templateKey;
    var meta = atState.meta || {};
    var fields = atFieldList(key);
    var vars = d.variables || {};
    var lessonTag = '<span class="adm-pb-chip">레슨 <b>#' + esc(meta.lessonNo || d.lessonNo || '-') + '</b></span>';
    var whoChip = key === 'parent_assigned'
      ? '<span class="adm-pb-chip">받는 분 <b>' + esc((d.applicant || '신청자') + '님 (학부모)') + '</b> · ' + esc(d.toMasked || '연락처 확인 필요') + '</span>' +
        '<span class="adm-pb-chip">배정 선생님 <b>' + esc((d.teacher || meta.teacher || '선생님') + ' 선생님') + '</b></span>' + lessonTag
      : '<span class="adm-pb-chip">받는 분 <b>' + esc((d.teacher || meta.teacher || '선생님') + ' 선생님') + '</b> · ' + esc(d.toMasked || '연락처 확인 필요') + '</span>' + lessonTag;
    /* 고정 시스템 링크 — 서버가 알려 준 lockedVariables(없으면 프론트 기본 목록) */
    var lockedKeys = (Array.isArray(d.lockedVariables) && d.lockedVariables.length ? d.lockedVariables : (AT_LOCKED[key] || []).map(function (x) { return x.key; }));
    var lockHtml = '';
    if (lockedKeys.length) {
      lockHtml = '<div class="adm-at-locked" id="adm-at-locked">' +
        '<div class="adm-at-locked-h">🔒 시스템 링크 · 수정 불가 (항상 자동 값 유지)</div>' +
        lockedKeys.map(function (lk) {
          var hit = (AT_LOCKED[key] || []).filter(function (x) { return x.key === lk; })[0];
          return '<div class="adm-at-lock" data-lock-key="' + esc(lk) + '"><span>' + esc(hit ? hit.label : lk) + '</span><code>' + esc(vars[lk] || '') + '</code></div>';
        }).join('') + '</div>';
    }
    body.innerHTML =
      (atState.error ? '<div class="adm-pb-alert" id="adm-at-error" role="alert"><div class="adm-pb-alert-h">⛔ 발송하지 못했습니다</div><p class="adm-pb-alert-t">' + esc(atState.error) + '</p></div>' : '') +
      (d.willBlock ? '<div class="adm-pb-alert warn" id="adm-at-block" role="alert"><div class="adm-pb-alert-h">⚠ 템플릿이 ‘' + esc(d.templateStatusText || '검수 중') + '’ 상태입니다</div><p class="adm-pb-alert-t">지금은 실제 발송을 하지 않습니다. 검수 완료 후 보낼 수 있습니다.</p></div>' : '') +
      '<div class="adm-at-meta">' + whoChip +
        '<span class="adm-pb-chip ' + (d.willBlock ? 'warn' : 'ok') + '">템플릿 ' + esc(d.templateStatusText || d.templateStatus || '확인 불가') + '</span>' +
      '</div>' +
      (key === 'parent_assigned' && d.alreadySent ? '<p class="adm-pb-note">※ 이 레슨으로 이미 배정 안내를 보낸 기록이 있습니다. 내용을 확인하고 다시 보낼 수 있습니다.</p>' : '') +
      '<p class="adm-pb-note">고정 문구는 그대로 두고 <b>아래 변수 값만</b> 고쳐서 보낼 수 있습니다. 고친 값은 <b>최종 발송 본문</b>과 실제 발송에 그대로 반영됩니다.</p>' +
      '<div class="adm-at-h"><b>변수 값 편집</b><span>' + fields.length + '개 항목 · 입력하면 아래 본문이 바로 바뀝니다</span></div>' +
      '<div class="adm-at-fields" id="adm-at-fields">' + fields.map(atFieldHtml).join('') + '</div>' +
      lockHtml +
      '<div class="adm-at-h"><b>최종 발송 본문 미리보기</b><span>수정한 값이 반영된 실제 발송 본문</span></div>' +
      '<pre class="adm-pb-sample adm-at-preview" id="adm-at-preview" aria-live="polite"></pre>' +
      '<p class="adm-pb-var">' + (lockedKeys.length ? '※ 상세링크·응답링크는 시스템 링크라 수정할 수 없고, 서버가 계산한 값으로 고정됩니다.' : '※ 입력한 값은 알림톡 변수에 그대로 들어가 발송됩니다.') + '</p>';
    foot.innerHTML = atFootHtml();
    atPaintLive();
  }
  function atModalHtml() {
    var key = atState.templateKey;
    var title = key === 'parent_assigned' ? '배정 안내 알림톡' : '레슨매칭 배정 안내 알림톡';
    return '<div class="adm-modal-back" id="adm-at-back" data-admin-action="at-backdrop" role="dialog" aria-modal="true" aria-label="' + esc(title) + ' 발송 전 확인">' +
      '<div class="adm-modal adm-at-modal" role="document">' +
        '<div class="adm-modal-head">' +
          '<div><b>' + esc(title) + '</b>' +
            '<span class="adm-modal-sub">고정 문구는 그대로, 변수 값만 고쳐서 보낼 수 있습니다</span></div>' +
          '<button class="adm-modal-x" type="button" data-admin-action="at-close" aria-label="닫기">✕</button>' +
        '</div>' +
        '<div class="adm-modal-body" id="adm-at-body"></div>' +
        '<div class="adm-modal-foot" id="adm-at-foot"></div>' +
      '</div></div>';
  }
  function atBindInputs() {
    var body = document.getElementById('adm-at-body');
    if (!body || body.__atBound) return;
    body.__atBound = true;
    body.addEventListener('input', function (e) {
      var t = e.target;
      if (!t || !t.getAttribute) return;
      var k = t.getAttribute('data-at-key');
      if (!k) return;
      atState.values[k] = t.value;
      if (t.classList) t.classList.toggle('is-empty', !String(t.value || '').trim());
      atPaintLive();
    });
  }
  function closeAlimtalkEdit(force) {
    if (atState.sending && force !== true) return;
    var back = document.getElementById('adm-at-back');
    if (back) back.remove();
    document.body.classList.remove('adm-modal-open');
    atState.open = false;
    atState.loading = false;
    atState.sending = false;
    atState.data = null;
    atState.error = '';
  }
  async function openAlimtalkEdit(templateKey, params, meta) {
    if (atState.open) return;
    atState.open = true;
    atState.loading = true;
    atState.sending = false;
    atState.templateKey = templateKey;
    atState.params = params;
    atState.meta = meta || {};
    atState.data = null;
    atState.defaults = {};
    atState.values = {};
    atState.error = '';
    var old = document.getElementById('adm-at-back');
    if (old) old.remove();
    var holder = document.createElement('div');
    holder.innerHTML = atModalHtml();
    document.body.appendChild(holder.firstElementChild);
    document.body.classList.add('adm-modal-open');
    atBindInputs();
    atPaintBody();
    if (!atState.keybound) {
      atState.keybound = true;
      document.addEventListener('keydown', function (e) {
        if (e.key === 'Escape' && atState.open) closeAlimtalkEdit();
      });
    }
    try {
      var payload = Object.assign({}, params, { templateKey: templateKey, dryRun: true });
      var p = await callAlimtalk(payload);
      if (!atState.open) return;
      if (p.status === 401) { sessionExpired(); closeAlimtalkEdit(true); return; }
      if (!p.ok || !p.data || p.data.ok !== true) {
        atState.loading = false;
        atState.error = alimtalkError(p);
        atPaintBody();
        return;
      }
      var d = p.data;
      var vars = d.variables || {};
      atState.data = d;
      atState.loading = false;
      atFieldList(templateKey).forEach(function (f) {
        var v = vars[f.key] == null ? '' : String(vars[f.key]);
        atState.defaults[f.key] = v;
        atState.values[f.key] = v;
      });
      atPaintBody();
    } catch (err) {
      if (!atState.open) return;
      atState.loading = false;
      atState.error = '알림톡 서버에 연결하지 못했습니다. ' + ((err && err.message) || '');
      atPaintBody();
    }
  }
  async function submitAlimtalkEdit(btn) {
    if (atState.sending || atState.loading || !atState.data) return;
    var d = atState.data;
    if (d.willBlock) {
      toastAdmin('템플릿이 아직 ‘' + (d.templateStatusText || '검수 중') + '’ 상태라 발송하지 않았습니다. 검수 완료 후 보낼 수 있습니다.');
      return;
    }
    var fields = atFieldList(atState.templateKey);
    var variables = {};
    for (var i = 0; i < fields.length; i++) {
      var k = fields[i].key;
      var v = String(atState.values[k] == null ? '' : atState.values[k]).trim();
      if (!v) { toastAdmin('빈 항목이 있습니다 — ' + fields[i].label + ' 값을 채워 주세요.'); return; }
      variables[k] = v;
    }
    atState.sending = true;
    atState.error = '';
    if (btn) { btn.disabled = true; btn.textContent = '발송 중…'; }
    atPaintFoot();
    try {
      var payload = Object.assign({}, atState.params, { templateKey: atState.templateKey, variables: variables });
      var r = await callAlimtalk(payload);
      if (!atState.open) return;
      if (r.status === 401) { sessionExpired(); closeAlimtalkEdit(true); return; }
      if (r.ok && r.data && r.data.ok === true) {
        var lessonNo = Number(atState.params && atState.params.lesson_no);
        var msg = atState.templateKey === 'parent_assigned'
          ? '배정 안내 알림톡을 보냈습니다 — ' + (r.data.applicant || '신청자') + '님(' + (r.data.toMasked || '') + ') · ' + (r.data.teacher || '선생님') + ' 선생님'
          : '알림톡을 보냈습니다 — ' + (r.data.teacher || '선생님') + ' 선생님(' + (r.data.toMasked || '') + ') · 레슨 #' + lessonNo;
        atState.sending = false;
        closeAlimtalkEdit(true);
        toastAdmin(msg);
        return;
      }
      atState.sending = false;
      atState.error = r.status === 409
        ? '발송되지 않았습니다 — ' + alimtalkError(r)
        : '알림톡 발송 실패 — ' + alimtalkError(r);
      atPaintBody();
    } catch (err) {
      if (!atState.open) return;
      atState.sending = false;
      atState.error = '알림톡 서버에 연결하지 못했습니다. ' + ((err && err.message) || '');
      atPaintBody();
    }
  }

  /* 매칭 1단계 후보 행 [알림톡 발송] — 선생님용 ‘레슨매칭 배정 안내’ 편집 모달 열기 */
  async function sendAlimtalk(id, btn) {
    const c = candById(id);
    if (!c || !matchState.st) return;
    if (c.registered === false) {
      toastAdmin('레슨나라에 등록된 선생님 후보에게만 알림톡을 보낼 수 있습니다.');
      return;
    }
    const lessonNo = Number(matchState.lesson);
    if (btn) btn.disabled = true;
    try {
      await openAlimtalkEdit('match', { lesson_no: lessonNo, candidate_id: Number(id) }, {
        teacher: c.name || c.masked || '선생님', phone: c.phone || c.apply_phone, lessonNo: lessonNo,
      });
    } finally {
      if (btn) btn.disabled = false;
    }
  }

  /* ---------- 카카오 알림톡 (템플릿 2 · 선생님 정보 업데이트 안내) ----------
     2026-12-16 제이 님 요청. 선생님 1명씩 관리자가 직접 누른다(일괄 발송 없음 —
     카카오 심사상 ‘수신자 액션에 의한 1회성 안내’만 허용).
     누르면 ①서버 미리보기(dryRun) → ②확인창(선생님 이름·연락처·보낼 내용) → ③발송. */
  async function sendProfileAlimtalk(teacherNo, btn) {
    if (btn) btn.disabled = true;
    try {
      const p = await callAlimtalk({ templateKey: 'profile_update', teacher_no: Number(teacherNo), dryRun: true });
      if (p.status === 401) { sessionExpired(); return; }
      if (!p.ok || !p.data || p.data.ok !== true) { toastAdmin(alimtalkError(p)); return; }
      const d = p.data;
      const msg = [
        '[정보 업데이트 알림톡]',
        '받는 분: ' + (d.teacher || '선생님') + ' 선생님 · ' + (d.toMasked || '연락처 확인 필요'),
        '',
        '── 보낼 내용 ──',
        String(d.preview || ''),
        '',
        d.willBlock
          ? '※ 템플릿이 ' + (d.templateStatusText || '검수 중') + ' 상태입니다. 지금은 실제 발송을 하지 않습니다.'
          : '위 내용으로 선생님께 알림톡을 보낼까요?',
      ].join('\n');
      if (!window.confirm(msg)) return;
      if (d.willBlock) {
        toastAdmin('템플릿이 아직 ‘' + (d.templateStatusText || '검수 중') + '’ 상태라 발송하지 않았습니다. 검수 완료 후 보낼 수 있습니다.');
        return;
      }
      const r = await callAlimtalk({ templateKey: 'profile_update', teacher_no: Number(teacherNo) });
      if (r.status === 401) { sessionExpired(); return; }
      if (r.ok && r.data && r.data.ok === true) {
        toastAdmin('정보 업데이트 알림톡을 보냈습니다 — ' + (r.data.teacher || '선생님') + ' 선생님(' + (r.data.toMasked || '') + ')');
        return;
      }
      if (r.status === 409) {
        toastAdmin('발송되지 않았습니다 — ' + alimtalkError(r));
        return;
      }
      toastAdmin('알림톡 발송 실패 — ' + alimtalkError(r));
    } catch (err) {
      toastAdmin('알림톡 서버에 연결하지 못했습니다. ' + ((err && err.message) || ''));
    } finally {
      if (btn) btn.disabled = false;
    }
  }

  /* ---------- 카카오 알림톡 (템플릿 4 · 선생님 전공 인증 안내 → 미인증 선생님) ----------
     2026-12-21 제이(@jei338) 님 비서 요청. #/admin ‘✓ 인증 요청 카톡 문구 복사’ 미인증 목록의
     [알림톡 발송] 버튼 전용이다(선생님 관리 목록·상세의 ‘정보 업데이트 알림톡’(profile_update)은 그대로).
     선생님 1명씩 관리자가 직접 누른다(일괄 발송 없음 — 카카오 심사상 ‘수신자 액션에 의한 1회성 안내’).
     누르면 ①서버 미리보기(dryRun) → ②확인창(받는 분 실명·연락처·보낼 내용) → ③발송.
     #{선생님이름} 은 서버에서 smsMaskName 으로 마스킹되고(확인창 ‘받는 분’은 실명),
     #{인증링크} 는 서버가 만든 본인 전용 링크(#/profile-update?token=…&verify=1)로 고정된다. */
  async function sendVerifyGuideAlimtalk(teacherNo, btn) {
    if (btn) btn.disabled = true;
    try {
      const p = await callAlimtalk({ templateKey: 'verify_guide', teacher_no: Number(teacherNo), dryRun: true });
      if (p.status === 401) { sessionExpired(); return; }
      if (!p.ok || !p.data || p.data.ok !== true) { toastAdmin(alimtalkError(p)); return; }
      const d = p.data;
      const lines = [
        '[선생님 전공 인증 안내]',
        '받는 분: ' + (d.teacher || '선생님') + ' 선생님 · ' + (d.toMasked || '연락처 확인 필요'),
        '',
        '── 보낼 내용 ──',
        String(d.preview || ''),
        '',
      ];
      if (d.alreadySent) lines.push('※ 이 선생님에게 이미 전공 인증 안내를 보낸 기록이 있습니다. 다시 보내면 두 번 받게 됩니다.', '');
      lines.push(d.willBlock
        ? '※ 템플릿이 ' + (d.templateStatusText || '검수 중') + ' 상태입니다. 지금은 실제 발송을 하지 않습니다.'
        : '위 내용으로 선생님께 알림톡을 보낼까요?');
      if (!window.confirm(lines.join('\n'))) return;
      if (d.willBlock) {
        toastAdmin('템플릿이 아직 ‘' + (d.templateStatusText || '검수 중') + '’ 상태라 발송하지 않았습니다. 검수 완료 후 보낼 수 있습니다.');
        return;
      }
      const r = await callAlimtalk({ templateKey: 'verify_guide', teacher_no: Number(teacherNo) });
      if (r.status === 401) { sessionExpired(); return; }
      if (r.ok && r.data && r.data.ok === true) {
        toastAdmin('전공 인증 안내 알림톡을 보냈습니다 — ' + (r.data.teacher || '선생님') + ' 선생님(' + (r.data.toMasked || '') + ')');
        return;
      }
      if (r.status === 409) {
        toastAdmin('발송되지 않았습니다 — ' + alimtalkError(r));
        return;
      }
      toastAdmin('알림톡 발송 실패 — ' + alimtalkError(r));
    } catch (err) {
      toastAdmin('알림톡 서버에 연결하지 못했습니다. ' + ((err && err.message) || ''));
    } finally {
      if (btn) btn.disabled = false;
    }
  }

  /* ---------- 카카오 알림톡 (템플릿 3 · 선생님 배정 안내 → 학부모) ----------
     2026-12-17 제이(@jei338) 님 요청. 매칭 확정된 선생님을 학부모(신청자)에게 알린다.
     2026-12-18(v=20261218d): dryRun 확인창(window.confirm) → 전용 변수 편집 모달로 교체.
     #{신청자명}·#{악기}·#{선생님이름}·#{선생님연락처} 4개 변수를 고치고 실시간 미리보기 후 발송.
     수신자는 학부모 번호, 실명 그대로(서버도 마스킹하지 않는다 — profile_update 와 다름). */
  async function sendParentAlimtalk(id, btn) {
    const c = candById(id);
    if (!c || !matchState.st) return;
    const lessonNo = Number(matchState.lesson);
    if (!lessonNo) { toastAdmin('레슨 신청을 먼저 열어 주세요.'); return; }
    if (btn) btn.disabled = true;
    try {
      await openAlimtalkEdit('parent_assigned', { lesson_no: lessonNo, candidate_id: Number(id) }, {
        teacher: c.name || c.masked || '선생님', lessonNo: lessonNo,
      });
    } finally {
      if (btn) btn.disabled = false;
    }
  }

  /* ---------- 일괄 알림톡 — 이관·미현행화 선생님 최근순 100명 (2026-12-17 제이(@jei338) 요청) ----------
     선생님 관리 탭 툴바의 [최근순 100명 알림톡 발송] → ①서버 미리보기(대상 추출, 토큰 생성 없음)
     → ②확인 모달(100명 명단 + 실제 발송 본문 샘플 1건 + 안내) → ③[100명 발송 시작]을 누를 때만
     25명씩 4번 순차 발송. 모달 안에서 진행률·중지·자동 중지를 보여 준다.
     · 자동 중지 사유는 모달 본문 안내 박스에 그대로 띄운다 — 잔액 부족은 1건에서 바로 멈추고
       원문 사유([NotEnoughBalance] 보유 잔액이 부족…)까지 함께 보여 준다(2026-12-18 제이 님 요청).
     · 확인 전까지는 서버에 발송을 요청하지 않는다(미리보기는 읽기만).
     · 이미 보낸 분·현행화 완료자·같은 번호 중복 계정은 서버가 미리 제외한다.
     · 발송 도중 닫아도 이미 보낸 건은 ln_notify_log 에 남아 다음 미리보기에서 자동 제외된다. */
  const PB_CHUNK = 25;
  const pbState = {
    open: false, loading: false, preview: null, sending: false, stop: false,
    done: 0, sent: 0, skipped: 0, failed: 0, streak: 0, note: '',
    stopReason: '', stopTitle: '', stopText: '', stopDetail: '',
    results: [], keybound: false,
  };

  function pbStatusChip(st) {
    const cls = st === '활성' ? 'on' : (st === '미확인' ? 'wait' : 'off');
    return '<span class="adm-pb-st ' + cls + '">' + esc(st) + '</span>';
  }
  function pbResultOf(no) {
    for (const r of pbState.results) if (Number(r.no) === Number(no)) return r;
    return null;
  }
  function pbRowHtml(r) {
    const res = pbResultOf(r.no);
    const cls = res ? (res.status === 'sent' ? ' is-sent' : res.status === 'failed' ? ' is-fail' : ' is-skip') : '';
    const label = res ? (res.status === 'sent' ? '발송' : res.status === 'failed' ? '실패' : '제외') : '–';
    const tok = r.hasToken === null ? '<span class="adm-pb-tok">확인 불가</span>'
      : (r.hasToken ? '<span class="adm-pb-tok yes">있음</span>' : '<span class="adm-pb-tok no">없음</span>');
    const title = res && res.reason ? ' title="' + esc(res.reason) + '"' : '';
    /* 실패 사유는 툴팁(title)뿐 아니라 행 안에 바로 보이게 한다 — 모바일에는 툴팁이 없다 */
    const why = res && res.status === 'failed' && res.reason
      ? '<span class="adm-pb-why">' + esc(res.reason) + '</span>' : '';
    return '<tr data-no="' + esc(r.no) + '" class="' + cls.trim() + '"' + title + '>' +
      '<td class="num">' + esc(r.seq) + '</td>' +
      '<td class="num">#' + esc(r.no) + '</td>' +
      '<td class="nm">' + esc(r.name || r.masked || '–') + '</td>' +
      '<td>' + pbStatusChip(r.status || '활성') + '</td>' +
      '<td class="num">' + esc(r.visit || '–') + '</td>' +
      '<td class="num">' + esc(r.phone || '–') + '</td>' +
      '<td>' + tok + '</td>' +
      '<td><span class="adm-pb-res ' + (res ? esc(res.status) : '') + '">' + label + '</span>' + why + '</td>' +
      '</tr>';
  }
  function pbPaintRows() {
    const box = document.getElementById('adm-pb-rows');
    const d = pbState.preview;
    if (!box || !d) return;
    box.innerHTML = (d.rows || []).map(pbRowHtml).join('');
  }
  function pbProgressHtml() {
    const d = pbState.preview || {};
    const total = (d.rows || []).length;
    const pct = total ? Math.min(100, Math.round((pbState.done / total) * 100)) : 0;
    const parts = [];
    parts.push(pbState.sending
      ? '발송 중 <b>' + pbState.done + '/' + total + '</b>'
      : (pbState.done ? '발송 끝 <b>' + pbState.done + '/' + total + '</b>' : '대상 <b>' + total + '명</b>'));
    parts.push('성공 <b>' + pbState.sent + '</b>');
    parts.push('제외 <b>' + pbState.skipped + '</b>');
    parts.push('실패 <b>' + pbState.failed + '</b>');
    return parts.join(' · ') + '<div class="adm-pb-bar"><i style="width:' + pct + '%"></i></div>';
  }
  function pbPaintProgress() {
    const box = document.getElementById('adm-pb-prog');
    if (box) box.innerHTML = pbProgressHtml();
  }

  /* 자동 중지 안내 — 중지 사유(잔액 부족·일일 한도·인증·연속 3건 실패)와 원문 사유를 모달 본문에 직접 붙인다.
     툴팁·토스트가 아니라 화면에 남는 블록이라 모바일에서도 바로 읽힌다(2026-12-18 제이 님 요청). */
  function pbStopNoticeHtml() {
    if (!pbState.stopText) return '';
    const kind = pbState.stopReason && pbState.stopReason !== 'streak' ? 'warn' : 'fail';
    return '<div class="adm-pb-alert ' + kind + '" id="adm-pb-alert" role="alert">' +
      '<div class="adm-pb-alert-h">' + (kind === 'warn' ? '⚠ ' : '⛔ ') + esc(pbState.stopTitle || '자동 중지') + '</div>' +
      '<p class="adm-pb-alert-t">' + esc(pbState.stopText) + '</p>' +
      (pbState.stopDetail ? '<p class="adm-pb-alert-d">원문 사유: ' + esc(pbState.stopDetail) + '</p>' : '') +
      '</div>';
  }
  /* 중지 관련 상태를 한 번에 지운다(새로 열 때·새 발송을 시작할 때) */
  function pbClearStop() {
    pbState.stopReason = '';
    pbState.stopTitle = '';
    pbState.stopText = '';
    pbState.stopDetail = '';
  }

  function pbModalHtml() {
    return '<div class="adm-modal-back" id="adm-pb-back" data-admin-action="pb-backdrop" role="dialog" aria-modal="true" aria-label="최근순 100명 알림톡 발송 확인">' +
      '<div class="adm-modal" role="document">' +
        '<div class="adm-modal-head">' +
          '<div><b>최근순 100명 알림톡 발송</b>' +
            '<span class="adm-modal-sub">‘선생님 정보 업데이트 안내’ · 이관·미현행화 선생님 중 최근순</span></div>' +
          '<button class="adm-modal-x" type="button" data-admin-action="pb-close" aria-label="닫기">✕</button>' +
        '</div>' +
        '<div class="adm-modal-body" id="adm-pb-body"><div class="list-loading">대상 명단을 불러오는 중…</div></div>' +
        '<div class="adm-modal-foot" id="adm-pb-foot"></div>' +
      '</div></div>';
  }

  function pbPaintBody() {
    const body = document.getElementById('adm-pb-body');
    const foot = document.getElementById('adm-pb-foot');
    if (!body || !foot) return;
    if (pbState.loading) {
      body.innerHTML = '<div class="list-loading">대상 명단을 불러오는 중…</div>';
      foot.innerHTML = '<button class="btn btn-ghost btn-sm" type="button" data-admin-action="pb-close">닫기</button>';
      return;
    }
    const d = pbState.preview;
    if (!d) {
      body.innerHTML = '<div class="adm-empty">대상 명단을 불러오지 못했습니다. 잠시 후 다시 시도해 주세요.</div>';
      foot.innerHTML = '<button class="btn btn-ghost btn-sm" type="button" data-admin-action="pb-close">닫기</button>';
      return;
    }
    const t = d.totals || {};
    const mix = d.batchMix || t.statusMix || {};
    const mixText = ['활성', '미확인', '비활성'].filter((k) => mix[k]).map((k) => k + ' ' + num(mix[k])).join(' · ');
    const rows = d.rows || [];
    const sample = d.sample || null;

    body.innerHTML =
      pbStopNoticeHtml() +
      '<div class="adm-pb-sum">' +
        '<span class="adm-pb-chip">대상 <b>' + num(rows.length) + '명</b></span>' +
        (mixText ? '<span class="adm-pb-chip">' + esc(mixText) + ' 포함</span>' : '') +
        '<span class="adm-pb-chip ok">동일 번호 중복 제외 ' + num(t.dupPhone || 0) + '명</span>' +
        (Number(t.alreadySent) > 0 ? '<span class="adm-pb-chip">이미 받은 분 <b>' + num(t.alreadySent) + '명</b> 제외</span>' : '') +
        '<span class="adm-pb-chip">남은 전체 대상 <b>' + num(t.remaining || 0) + '명</b></span>' +
        (d.willBlock ? '<span class="adm-pb-chip warn">템플릿 ' + esc(d.templateStatusText || '검수 중') + ' — 지금은 발송 안 됨</span>' : '') +
      '</div>' +
      '<p class="adm-pb-note">미리보기 단계에서는 <b>발송·토큰 생성이 되지 않습니다.</b> 이미 받은 분·현행화 완료자·중복 번호는 자동 제외되었고, ' +
        '확인 후 <b>[발송 시작]</b>을 눌렀을 때만 <b>' + PB_CHUNK + '명씩 ' + Math.ceil(rows.length / PB_CHUNK) + '회</b>로 나누어 순차 발송합니다.' +
        ' <b>잔액이 부족하거나 일일 발송량을 넘으면 1건에서 바로 멈추고</b> 사유를 이 화면에 보여 드립니다.</p>' +
      '<div class="adm-pb-h"><b>발송 대상 명단 (' + num(rows.length) + '명)</b><span>최근 접속일 최신순 · 같은 번호는 가장 최근 1명만</span></div>' +
      '<div class="adm-pb-scroll"><table class="adm-pb-table"><thead><tr>' +
        '<th>순번</th><th>회원번호</th><th>성함</th><th>상태</th><th>최근 접속일</th><th>연락처</th><th>토큰</th><th>결과</th>' +
      '</tr></thead><tbody id="adm-pb-rows">' + rows.map(pbRowHtml).join('') + '</tbody></table></div>' +
      (d.tokenReadable === false ? '<p class="adm-pb-var">※ 현행화 토큰 보유 여부는 지금 읽을 수 없어 ‘확인 불가’로 표시됩니다(발송 자체는 그대로 진행됩니다).</p>' : '') +
      (sample ?
        '<div class="adm-pb-h"><b>실제 발송될 알림톡 본문</b><span>1번 ' + esc(sample.no) + '번 · ' + esc(sample.masked) + ' 기준</span></div>' +
        '<pre class="adm-pb-sample" id="adm-pb-sample">' + esc(sample.preview || '') + '</pre>' +
        '<p class="adm-pb-var">※ 링크는 예시입니다 — 실제 발송 때는 본인 전용 현행화 링크(token=…)가 자동으로 들어갑니다. 성함은 마스킹(' + esc(sample.masked) + ')해서 보냅니다.</p>' :
        '<p class="adm-pb-var">보낼 대상이 없습니다.</p>');

    pbPaintRows();
    if (pbState.sending) {
      foot.innerHTML = '<div class="adm-pb-prog" id="adm-pb-prog">' + pbProgressHtml() + '</div>' +
        '<button class="btn btn-soft btn-sm adm-danger" type="button" data-admin-action="pb-stop">중지</button>';
    } else if (pbState.done) {
      foot.innerHTML = '<div class="adm-pb-prog" id="adm-pb-prog">' + pbProgressHtml() +
        (pbState.note ? '<br><b>' + esc(pbState.note) + '</b>' : '') + '</div>' +
        '<button class="btn btn-ghost btn-sm" type="button" data-admin-action="pb-refresh">명단 다시 불러오기</button>' +
        '<button class="btn btn-primary btn-sm" type="button" data-admin-action="pb-close">닫기</button>';
    } else {
      foot.innerHTML = '<div class="adm-pb-prog" id="adm-pb-prog">' + pbProgressHtml() + '</div>' +
        '<button class="btn btn-ghost btn-sm" type="button" data-admin-action="pb-close">닫기</button>' +
        '<button class="btn btn-primary btn-sm" type="button" data-admin-action="pb-send"' +
          (rows.length ? '' : ' disabled') + '>' + num(rows.length) + '명 발송 시작</button>';
    }
  }

  function closeProfileBatch() {
    if (pbState.sending) {
      if (!window.confirm('발송이 진행 중입니다.\n\n지금 닫으면 이번 묶음까지만 발송되고 멈춥니다. 닫을까요?\n(이미 보낸 분은 기록에 남아 다시 열면 자동 제외됩니다)')) return;
      pbState.stop = true;
    }
    const back = document.getElementById('adm-pb-back');
    if (back) back.remove();
    document.body.classList.remove('adm-modal-open');
    pbState.open = false;
  }

  async function openProfileBatch() {
    if (pbState.open) return;
    pbState.open = true;
    pbState.loading = true;
    pbState.preview = null;
    pbState.sending = false;
    pbState.stop = false;
    pbState.done = pbState.sent = pbState.skipped = pbState.failed = 0;
    pbState.streak = 0;
    pbState.note = '';
    pbClearStop();
    pbState.results = [];
    const holder = document.createElement('div');
    holder.innerHTML = pbModalHtml();
    document.body.appendChild(holder.firstElementChild);
    document.body.classList.add('adm-modal-open');
    pbPaintBody();
    if (!pbState.keybound) {
      pbState.keybound = true;
      document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape' && pbState.open) closeProfileBatch();
      });
    }
    await loadProfileBatchPreview();
  }

  async function loadProfileBatchPreview() {
    pbState.loading = true;
    pbPaintBody();
    try {
      const p = await callAlimtalk({ action: 'profile_batch_preview' });
      if (p.status === 401) { sessionExpired(); closeProfileBatch(); return; }
      if (!p.ok || !p.data || p.data.ok !== true) {
        pbState.preview = null;
        pbState.loading = false;
        pbPaintBody();
        toastAdmin(alimtalkError(p));
        return;
      }
      pbState.preview = p.data;
      pbState.loading = false;
      pbPaintBody();
    } catch (err) {
      pbState.preview = null;
      pbState.loading = false;
      pbPaintBody();
      toastAdmin('알림톡 서버에 연결하지 못했습니다. ' + ((err && err.message) || ''));
    }
  }

  async function stopProfileBatch() {
    if (!pbState.sending) return;
    pbState.stop = true;
    pbState.note = '중지를 눌렀습니다 — 지금 묶음이 끝나면 멈춥니다.';
    const btn = document.querySelector('[data-admin-action="pb-stop"]');
    if (btn) { btn.disabled = true; btn.textContent = '중지 중…'; }
  }

  async function startProfileBatch(btn) {
    const d = pbState.preview;
    if (!d || !(d.rows || []).length) { toastAdmin('발송할 대상이 없습니다.'); return; }
    if (pbState.sending) return;   /* 이중 클릭 잠금 */
    if (d.willBlock) {
      toastAdmin('템플릿이 아직 ‘' + (d.templateStatusText || '검수 중') + '’ 상태라 발송하지 않았습니다.');
      return;
    }
    const nos = (d.rows || []).map((r) => Number(r.no)).filter((n) => n > 0);
    if (!nos.length) { toastAdmin('발송할 대상이 없습니다.'); return; }
    if (btn) { btn.disabled = true; btn.textContent = '발송 중…'; }
    pbState.sending = true;
    pbState.stop = false;
    pbState.done = pbState.sent = pbState.skipped = pbState.failed = 0;
    pbState.streak = 0;
    pbState.note = '';
    pbClearStop();
    pbState.results = [];
    pbPaintBody();
    pbPaintProgress();

    let aborted = false;
    for (let i = 0; i < nos.length; i += PB_CHUNK) {
      if (pbState.stop) break;
      const part = nos.slice(i, i + PB_CHUNK);
      let r;
      try {
        r = await callAlimtalk({ action: 'profile_batch_send', teacher_nos: part });
      } catch (err) {
        pbState.note = '서버에 연결하지 못했습니다. ' + ((err && err.message) || '');
        aborted = true;
        break;
      }
      if (r.status === 401) { sessionExpired(); pbState.sending = false; closeProfileBatch(); return; }
      if (!r.ok || !r.data || r.data.ok !== true) {
        pbState.note = '발송을 멈췄습니다 — ' + alimtalkError(r);
        aborted = true;
        break;
      }
      const res = r.data.results || [];
      for (const x of res) {
        pbState.done++;
        if (x.status === 'sent') { pbState.sent++; pbState.streak = 0; }
        else if (x.status === 'failed') { pbState.failed++; pbState.streak++; }
        else { pbState.skipped++; pbState.streak = 0; }
        pbState.results.push(x);
      }
      pbPaintRows();
      pbPaintProgress();
      if (r.data.stopped) {
        /* 서버가 내려준 실제 사유를 그대로 보여 준다(계정 공통 오류면 1건에서 바로 멈춘다). */
        pbState.stopReason = r.data.stopReason || 'streak';
        pbState.stopTitle = r.data.stopTitle || (pbState.stopReason !== 'streak' ? '자동 중지' : '연속 3건 실패');
        pbState.stopText = r.data.stopText || '연속 3건 실패로 자동 중지했습니다. 원인을 확인한 뒤 [명단 다시 불러오기]로 이어서 보내 주세요.';
        pbState.stopDetail = r.data.stopDetail || '';
        if (!pbState.stopDetail) {
          const lastFail = pbState.results.slice().reverse().find((x) => x.status === 'failed' && x.reason);
          if (lastFail) pbState.stopDetail = String(lastFail.reason);
        }
        pbState.note = pbState.stopText;
        aborted = true;
        break;
      }
      if (pbState.streak >= 3) {
        pbState.stopReason = 'streak';
        pbState.stopTitle = '연속 3건 실패';
        pbState.stopText = '연속 3건 실패로 자동 중지했습니다. 원인을 확인한 뒤 [명단 다시 불러오기]로 이어서 보내 주세요.';
        pbState.note = pbState.stopText;
        aborted = true;
        break;
      }
    }
    if (!aborted && pbState.stop) pbState.note = '중지를 눌러 멈췄습니다.';
    pbState.sending = false;
    pbPaintBody();
    const tail = pbState.done ? ' — 성공 ' + pbState.sent + ' · 제외 ' + pbState.skipped + ' · 실패 ' + pbState.failed : '';
    toastAdmin((aborted ? '발송을 멈췄습니다' : '알림톡 발송을 마쳤습니다') + tail);
    /* 목록·카운트 최신화 (이미 보낸 분·현행화 반영) */
    try { await loadTeachers(); } catch (e) { /* 목록 갱신 실패는 발송 결과와 무관 */ }
  }

  /* ---------- 프로필 현행화 안내 문구 (2026-12-06 제이 님 요청) ----------
     {선생님성함}·{개별 profile-update 링크}를 채워 넣는다.
     2026-12-09 제이 님 요청: 문자 오발송 위험 때문에 실명 대신 마스킹(김*수)을 넣는다.
     2026-12-30 제이(@jei338) 요청: 12월 개편·인증 혜택 강조형 문구는 빠졌다 — 기본 안내형만 쓴다. */
  const PROFILE_TEXT_BASIC = [
    '안녕하세요, {name} 선생님! 레슨나라입니다 :)',
    '',
    '이번에 레슨나라 홈페이지를 새롭게 개편하면서, 기존에 등록해 주신 선생님들의 프로필을 최신 상태로 정리하고 있어요.',
    '',
    '요즘 레슨 가능하신 지역이나 요일, 변동된 경력이 있으시면 아래 링크에서 간단히 수정해 주시겠어요?',
    '프로필을 업데이트해 두시면 새 레슨 문의가 들어올 때 우선적으로 매칭 안내를 드리고 있습니다.',
    '',
    '▶ 프로필 확인·수정하기',
    '{link}',
    '',
    '편하신 시간에 한 번만 확인 부탁드려요. 감사합니다!',
  ].join('\n');

  function profileUpdateText(t) {
    return PROFILE_TEXT_BASIC.replace('{name}', smsMaskName(t.name) || t.masked || '선생님').replace('{link}', linkFor('profile-update', t.token));
  }

  /* 문자 문구용 성함 마스킹 — 정*진(3자 이상 가운데 *), 김*(2자 뒤 1자), 외자 그대로.
     문자는 번호가 바뀐 사람에게도 갈 수 있어 실명을 싣지 않는다. */
  function smsMaskName(raw) {
    const s = String(raw || '').replace(/선생님/g, '').replace(/\s+/g, '').trim();
    if (!s) return '';
    const chars = Array.from(s);
    if (chars.length <= 1) return chars.join('');
    if (chars.length === 2) return chars[0] + '*';
    return chars[0] + '*'.repeat(chars.length - 2) + chars[chars.length - 1];
  }

  /* 인증 요청 카톡·문자 문구 — 성함은 smsMaskName()으로 마스킹(김*늘)해 넣고 본인 전용 링크가 자동으로 채워진다.
     번호가 바뀐 사람에게도 갈 수 있어 실명을 싣지 않는다. (자동 발송 없음 · 복사·확인 후 개별 알림톡) */
  const VERIFY_REQUEST_TEXT = [
    '{name} 선생님, 레슨나라에 등록해 주셔서 감사합니다 :)',
    '',
    '확실한 매칭을 위해 졸업증명서, 재학증명서 또는 학생증 사진 1장을 아래 링크에 업데이트해 주세요. (주민번호 등 민감한 정보는 가리셔도 되며, 전공 확인 후 `✓ 인증 선생님` 배지가 붙어 매칭 시 우선 추천됩니다.)',
    '',
    '▶ 서류 업로드 및 프로필 수정: {link}',
  ].join('\n');

  function verifyRequestText(t) {
    return VERIFY_REQUEST_TEXT.replace('{name}', smsMaskName(t.name) || t.masked || '선생님')
      .replace('{link}', linkFor('profile-update', t.token) + '&verify=1');
  }

  /* ---------- 학부모 전달용 요약 (2026-12-15 제이(@jei338) 님 요청) ----------
     성함·연락처는 빼고 연령대·성별·학력·경력·소개·가능 요일·예상 레슨비만 보낸다.
     여러 명은 제이가 준 양식대로 머리말 + `1. …` 목록 + 맺음말을 한 번에 복사한다. */
  function briefText(v, max) {
    const s = String(v == null ? '' : v).replace(/\s+/g, ' ').trim();
    return s.length > max ? s.slice(0, max - 1) + '…' : s;
  }

  /* 출생연도·생년월일 → 연령대 (예: 30대 초반). 연도만 있는 이관 데이터는 범위로 표기 */
  function ageBandOf(c) {
    const b = birthOfCand(c);
    const y = birthNum(c && c.birth_year);
    if (!y) return '';
    const t = kstToday();
    let lo, hi;
    if (b && b.age != null) { lo = hi = b.age; }
    else { hi = Math.max(t.y - y, 0); lo = Math.max(hi - 1, 0); }
    const band = (n) => {
      const d = Math.floor(n / 10);
      if (!d) return n + '세';
      const r = n % 10;
      return (d * 10) + '대 ' + (r <= 3 ? '초반' : r <= 6 ? '중반' : '후반');
    };
    const a = band(lo), z = band(hi);
    return a === z ? a : a + '~' + z;
  }

  /* 예상 레슨비 — data.js 요금표(기초·취미 과정)에서 과목·수업 시간으로 찾는다 */
  function feeEstimate(l) {
    l = l || {};
    const group = { 1: 'piano', 2: 'classic', 3: 'gugak', 4: 'practical', 5: 'theory' }[Number(l.subject_1)];
    const fees = (window.LN && window.LN.fees) || [];
    const g = fees.filter((f) => f.key === group)[0];
    if (!g) return '';
    const dur = String(minText(l.lesson_min) || '').replace(/[^0-9]/g, '');
    if (!dur) return '';
    const row = (g.rows || []).filter((r) => String(r.dur).replace(/[^0-9]/g, '').indexOf(dur) === 0)[0];
    if (!row) return '';
    const twice = Number(l.lesson_cnt) >= 2;
    const amt = twice ? row.m8 : row.m4;
    if (!amt) return '';
    return amt + ' (' + (twice ? '월 8회 기준' : '월 4회 기준') + ')';
  }

  function eduCleanOf(v) { return API.eduClean ? API.eduClean(v) : String(v == null ? '' : v).trim(); }

  /* 통합 요약용 간결 레슨비 — feeEstimate(l)의 `14만원~ (월 4회 기준)`을 `월4회 기준 14만원~`로 바꾼다.
     2026-12-19 제이(@jei338) 님 요청: `주1회 50분 월4회 기준 15만원 진행 예정` 형태 (요금표에 없으면 '') */
  function feePlanText(l) {
    const est = String(feeEstimate(l) || '');
    const m = est.match(/^(.+?)\s*\((월 [48]회) 기준\)$/);
    if (!m) return '';
    return m[2].replace(/\s+/g, '') + ' 기준 ' + m[1];
  }

  /* 선생님 1명 → 통합 요약 한 줄 (성함·연락처 없음, 빈 항목은 통째로 빠짐) */
  function parentLineOf(c, st) {
    c = c || {};
    const l = (st && st.lesson) || {};
    const parts = [];
    const age = ageBandOf(c);
    const gender = Number(c.sex) === 1 ? '남자' : Number(c.sex) === 2 ? '여자' : '';
    parts.push([age, gender ? gender + '선생님' : '선생님'].filter(Boolean).join(' '));
    if (c.registered !== false) {
      const type = API.label(API.TEACHER_TYPE, c.teacher_type);
      const eduMain = [eduCleanOf(c.school), eduCleanOf(c.major)].filter(Boolean).join(' ');
      const eduGrad = [eduCleanOf(c.grad_school), eduCleanOf(c.grad_major)].filter(Boolean).join(' ');
      /* 학교·전공이 있으면 그대로, 없을 때만 학력 구분(대학교 졸업 등)을 대신 보여 준다 */
      const edu = (eduMain || eduGrad)
        ? [eduMain, eduGrad ? '대학원 ' + eduGrad : ''].filter(Boolean).join(' · ')
        : type;
      if (edu) parts.push(edu);
      const career = API.label(API.CAREER, c.career) || (typeof c.career === 'string' ? c.career : '');
      if (career) parts.push('레슨경력 ' + career);
      const intro = briefText(c.intro || '', 200);
      if (intro) parts.push(intro);
    } else {
      parts.push('과목 ' + subjText(c.subject_1 || l.subject_1, c.kind_1 || l.kind_1));
      if (c.apply_note) parts.push(briefText(c.apply_note, 200));
      parts.push('홈페이지 직접 지원 (학력·경력은 방문상담에서 확인)');
    }
    const avail = (c.avail_days || c.days || '') || '';
    if (avail) parts.push('가능요일 ' + briefText(avail, 60));
    const timePart = [cntText(l.lesson_cnt).replace(/\s+/g, ''), minText(l.lesson_min)].filter(Boolean).join(' ');
    const fee = feePlanText(l);
    const plan = [timePart, fee].filter(Boolean).join(' ');
    if (plan) parts.push(plan + ' 진행 예정');
    parts.push('무료 방문상담 진행 가능');
    return parts.filter((x) => x && String(x).trim()).join(' / ');
  }

  /* 여러 명 통합 요약 — 제이 님이 준 양식 그대로 (머리말 / 빈 줄 / 1. 2. 3. 사이 빈 줄 / 맺음말)
     2026-12-19 제이(@jei338) 님 요청: 머리말 두 줄은 붙여서, 번호 항목 사이에는 빈 줄 1줄 */
  function parentSummaryMultiText(list, st) {
    const arr = (list || []).filter(Boolean);
    if (!arr.length) return '';
    const head = ['어머니 안녕하세요. 기다려주셔서 감사합니다^^', '레슨가능하신 선생님 프로필 안내드립니다.'];
    const body = arr.map((c, i) => (i + 1) + '. ' + parentLineOf(c, st));
    const tail = [
      '상담 원하시는 선생님으로 말씀해주시면 선생님 연락처와 성함 안내드린 후 선생님과 직접 전화상담 하실 수 있도록 진행 도와드릴께요. 선생님들께서 스케쥴 확보 후 기다리고 계시므로 바쁘시겠지만 빠른 답변 주시면 감사하겠습니다^^',
      '',
      '어느분으로 안내 드릴까요?^^',
    ];
    return head.concat([''], body.join('\n\n'), [''], tail).join('\n');
  }

  /* 1명 요약 — 기존 [학부모 전달용 요약] 복사·문자 문구 (개별 복사용) */
  function parentSummaryText(c, st) {
    const l = (st && st.lesson) || {};
    const lines = ['[레슨나라] ' + ((c && (c.masked || c.name)) || 'OO') + ' 선생님 프로필 요약'];
    const fee = feeEstimate(l);
    if (c.registered === false) {
      lines.push('· 지원 과목: ' + subjText(l.subject_1, l.kind_1));
      if (c.avail_days || c.apply_days) lines.push('· 가능 요일·시간: ' + (c.avail_days || c.apply_days));
      if (c.apply_note) lines.push('· 소개: ' + c.apply_note);
      if (fee) lines.push('· 예상 레슨비: ' + fee);
      lines.push('· 홈페이지에서 직접 지원한 선생님입니다. (경력·학력은 방문상담에서 확인)');
    } else {
      lines.push('· 과목: ' + subjText(c.subject_1, c.kind_1));
      const age = ageBandOf(c);
      if (age) lines.push('· 연령대: ' + age);
      if (c.career) lines.push('· 경력: ' + (API.label(API.CAREER, c.career) || c.career));
      if (c.school || c.major) lines.push('· 학력(대학교): ' + [c.school, c.major].filter(Boolean).join(' '));
      if (c.grad_school || c.grad_major) lines.push('· 학력(대학원): ' + [c.grad_school, c.grad_major].filter(Boolean).join(' '));
      if (c.area) lines.push('· 레슨 가능 지역: ' + c.area);
      if (c.days || c.avail_days) lines.push('· 가능 요일: ' + (c.days || c.avail_days));
      if (fee) lines.push('· 예상 레슨비: ' + fee);
      if (c.verified) lines.push('· ✓ 인증 선생님');
    }
    lines.push('');
    lines.push('방문상담 후 결정하실 수 있습니다. (시작 전 15분 무료 방문상담)');
    return lines.join('\n');
  }

  /* 매칭 확정 후: 선생님 본인에게 보내는 [학부모 연락처] 문구 — 실명 사용 */
  /* 선생님 섭외용 공통 조각 — 레슨시간·횟수·예상 레슨비 / 희망 요일·시간 */
  function lessonTimeText(l) {
    l = l || {};
    return [cntText(l.lesson_cnt), minText(l.lesson_min), feeEstimate(l)].filter(Boolean).join(' ');
  }
  function hopeTimeText(l) {
    l = l || {};
    const day = String(l.hope_day || '').trim();
    let time = '';
    if (l.start_type && l.start_hour) {
      const ampm = (t) => (Number(t) === 1 ? '오전' : '오후');
      time = ampm(l.start_type) + ' ' + l.start_hour + '시';
      if (l.end_type && l.end_hour) time += ' ~ ' + ampm(l.end_type) + ' ' + l.end_hour + '시';
    }
    return [day, time].filter(Boolean).join(' ');
  }

  /* 첫 달 안심결제(2026-12-25 제이(@jei338) 님 요청) — 첫 달 레슨비는 첫 수업 전날까지 레슨나라로 결제(계좌이체·카드),
     레슨나라가 보관 후 첫 수업 확인되면 수수료 50%를 제외한 정산액을 선생님께 보낸다. 둘째 달부터 학부모가 선생님께 직접 입금.
     카드 결제 링크는 제이가 #/admin ③ 최종 확정 화면에서 붙여넣어 저장(localStorage)하고, 비어 있으면 [카드 결제 링크] 자리로 표시된다. */
  const CARD_LINK_KEY = 'ln_card_payment_link_v1';
  const CARD_LINK_STUB = '[카드 결제 링크]';
  function cardLinkValue() {
    try { return String(localStorage.getItem(CARD_LINK_KEY) || '').trim(); } catch (e) { return ''; }
  }
  function cardLinkText() { return cardLinkValue() || CARD_LINK_STUB; }

  /* 매칭 확정 후: 선생님에게 보내는 [학부모 연락처·레슨 안내] 문구 (2026-12-15 제이(@jei338) 님 양식)
     계좌·수수료·결석 규정은 제이가 준 문장 그대로 넣는다. 어머님/어머니 호칭은 관리자 화면에서 고쳐 보낼 수 있다. */
  function teacherContactText(c, st) {
    const l = (st && st.lesson) || {};
    const who = c.name || c.masked || '선생님';
    const parent = (l.writer || '학부모') + '어머님';
    const region = l.sigungu || l.sido || '';
    const subject = subjText(l.subject_1 || c.subject_1, l.kind_1 || c.kind_1);
    const addr = [l.addr, l.post ? '(' + l.post + ')' : ''].filter(Boolean).join(' ');
    const hope = hopeTimeText(l) || '학부모님과 협의';
    const fee = lessonTimeText(l) || '학부모님과 협의';
    const rows = [];
    rows.push(who + '선생님 레슨나라입니다.');
    rows.push([region, subject].filter(Boolean).join(' ') + ' 레슨관련하여 ' + parent + ' 연락처 안내드립니다. ');
    rows.push('');
    rows.push('연락처 : ' + (l.cell || '-'));
    rows.push('레슨장소 : ' + (addr || '-'));
    rows.push('(정확한 동,호수 및 주소는 어머님과 전화상담 시 꼭 다시 확인하여 주세요.)');
    rows.push('레슨요일 및 시간 : ' + hope);
    rows.push('레슨비 : ' + fee);
    rows.push('');
    rows.push('첫 달 레슨비는 학부모님이 첫 수업 전날까지 레슨나라로 안전하게 결제(계좌이체·카드)하십니다. ');
    rows.push('첫 달 레슨비는 레슨나라가 보관 후 첫 수업 확인되면 수수료 50%를 제외한 정산액을 보내 드립니다. 둘째 달부터는 학부모님께 직접 안내해 주세요.');
    rows.push('(카드로 결제된 경우의 결제 수수료 약 3.74%는 레슨나라가 부담하며, 선생님 정산액에서 차감하지 않습니다. 정산은 첫 수업 확인 후 진행됩니다.)');
    rows.push('');
    rows.push('학생이 수업 결석을 원할경우, 적어도 하루전에는 선생님께 연락을 드리시도록 안내 드렸으며, 당일이 아닌 하루 전에 연락을 받으셨을 경우는 다른요일로 보강을 잡아주시거나 레슨을 한번 미뤄서 진행해주시면 됩니다.');
    rows.push('');
    rows.push('어머님과 통화가 되시면 첫 방문일정 (상담일정 또는 레슨일정)을 꼭 레슨나라 카카오톡으로 알려주시길 부탁드립니다.');
    return rows.join('\n');
  }

  /* 매칭 확정 후: 학부모(신청자)에게 보내는 [선생님 성함·연락처] 문구 (2026-12-15 제이(@jei338) 님 양식) */
  function parentContactText(c, st) {
    const l = (st && st.lesson) || {};
    const who = c.name || c.masked || '선생님';
    const parentName = (l.writer || '학부모') + '어머니';
    const subject = subjText(l.subject_1 || c.subject_1, l.kind_1 || c.kind_1);
    const hope = hopeTimeText(l) || '선생님과 협의';
    const fee = lessonTimeText(l) || '선생님과 협의';
    const rows = [];
    rows.push(parentName + ', 레슨신청 해 주신 선생님 성함과 연락처 안내드립니다.');
    rows.push(subject + ' ' + who + '선생님' + (c.phone ? ' (' + c.phone + ')' : '') + ' 입니다. 레슨시간은 ' + hope + '에 선생님과 협의 후 진행 됩니다. ' + fee + '으로 진행 예정이며, 부득이하게 수업을 못하시게 될 경우 적어도 하루 전까지 선생님께 미리 연락해주셔야 다른날로 보강 및 수업 횟수 연기 가능한 점 참고 부탁드립니다. ');
    rows.push('');
    rows.push('전화상담은 선생님께서 어머니께 직접 전화주실 예정이오니, 선생님 핸드폰 번호로 전화가 오면 잘 받아주세요. (수업 중이실 수 있어서 최대한 빨리 연락 드립니다. 조금만 기다려주세요.) ');
    rows.push('');
    rows.push('선생님과 직접 전화상담 후 원하실 경우 무료방문상담이 15분 정도 진행 되어질 예정이며, 방문상담 없이 바로 수업진행을 원하실 경우 선생님과 협의 후 수업 진행도 가능합니다.');
    rows.push('');
    rows.push('첫 달 레슨비는 첫 수업 전날까지 레슨나라로 안전하게 결제(계좌이체·카드)하며, 첫 수업 불만족 시 선생님 무료 교체 가능합니다. (단, 진행된 1회 수업료는 제외하고 적용)');
    rows.push('- 계좌이체 : 카카오뱅크 3333-39-3515442 (예금주 : 레슨나라)');
    rows.push('- 카드결제 : ' + cardLinkText());
    rows.push('결제하신 첫 달 레슨비는 레슨나라가 보관하며, 첫 수업 확인 후 수수료 50%를 제외한 정산액을 선생님께 보내드립니다. 둘째 달부터는 선생님께 직접 입금해 주시면 됩니다.');
    rows.push('');
    rows.push('궁금하신 사항 있으시면 레슨나라 카카오톡으로 언제든 문의주세요. 감사합니다^^');
    return rows.join('\n');
  }

  /* 선생님에게 보내는 [일정 입력] 링크 — 2026-12-16부터 선생님 링크는 방문상담·첫 수업 일정만 입력한다(레슨비·정산은 관리자 전용). */
  function reportLinkText(c, st) {
    const l = st.lesson || {};
    return ['[레슨나라] ' + (c.name || c.masked) + ' 선생님, 방문상담·첫 수업 일정을 입력해 주세요.',
      '- 레슨번호: #' + (l.no || '-') + ' · ' + subjText(l.subject_1, l.kind_1),
      '아래 링크에서 로그인 없이 바로 방문상담 날짜와 첫 수업 시작일을 입력하실 수 있습니다.',
      linkFor('respond', c.token)].join('\n');
  }

  /* ---------- 정산 계산기 ----------
     2026-12-30 제이(@jei338) 요청 — 12월 학부모 할인·친구 추천 40% 자동 적용을 모두 걷어내고
     첫 달 레슨비 × 기본 매칭 수수료율(설정값, 기본 50%)로만 계산한다.
     DB에 이미 저장된 정산값(fee_*)은 건드리지 않는다. */
  let settleState = null;

  function settleSelected(st) {
    return ((st && st.candidates) || []).filter((c) => c.selected)[0] || null;
  }

  function settleDefaults(st) {
    const c = settleSelected(st);
    if (!c) return null;
    const base = Number((st.settings || {}).fee_rate || 50);
    return {
      cid: c.id, fee: c.monthly_fee == null ? '' : String(c.monthly_fee),
      rate: base, base: base,
      saved: c.fee_calc_by === 'admin',
    };
  }

  /* 성사 후 정산 — 첫 달 레슨비 × 매칭 수수료율(기본 50%). 예치금 차감·12월 할인 없음. */
  function settleCompute(s) {
    const fee = Math.max(Number(s.fee || 0), 0);
    const rate = Number(s.rate || 0);
    const total = Math.round(fee * rate / 100);
    return { fee: fee, rate: rate, total: total, pays: fee, remain: total };
  }

  function settleHtml(st) {
    const c = settleSelected(st);
    const l = st.lesson || {};
    if (!c) {
      return '<div class="adm-settle adm-settle-empty">' +
        '<b>정산 계산기</b>' +
        '<p>선생님을 <b>매칭 확정</b>하면 첫 달 레슨비·수수료를 자동 계산하는 정산 계산기가 열립니다.</p>' +
      '</div>';
    }
    if (c.settled_at) {
      return '<div class="adm-settle adm-settle-empty">' +
        '<b>정산 계산기</b> <span class="adm-st adm-done">정산 완료</span>' +
        '<p>이 건은 정산 완료 처리되었습니다. (첫 달 레슨비 ' + num(c.monthly_fee) + '원 · 수수료 ' + esc(c.fee_rate || 50) + '% ' + num(c.fee_total) + '원 · 레슨나라 수수료 ' + num(c.fee_remaining) + '원)</p>' +
        '<p class="adm-dim">첫 달 레슨비는 레슨나라가 보관하고, 첫 수업 확인 후 수수료 50%를 제외한 정산액을 선생님께 보냈습니다. 금액을 고치려면 [정산 완료 취소]를 먼저 눌러 주세요. (메모: ' + esc(c.settle_note || '') + ')</p>' +
        '<button class="btn btn-ghost btn-sm" type="button" data-admin-action="match-settle-undo" data-id="' + esc(c.id) + '">정산 완료 취소</button>' +
      '</div>';
    }
    settleState = settleDefaults(st);
    const s = settleState;
    const base = s.base;
    return '<div class="adm-settle" id="adm-settle">' +
      '<div class="adm-settle-head">' +
        '<div><b>정산 계산기</b></div>' +
        '<p>확정 선생님 <b>' + esc(c.masked || c.name) + '</b> ' + matchedChip(c.deposit_status) + '</p>' +
      '</div>' +
      '<div class="adm-settle-form">' +
        '<label class="adm-ef"><span>첫 달 레슨비 (원)</span><input class="input" id="adm-settle-fee" type="number" min="0" step="10000" placeholder="예: 200000" value="' + esc(s.fee) + '" /></label>' +
        '<label class="adm-ef"><span>매칭 수수료율</span><select class="input" id="adm-settle-rate">' +
          '<option value="' + base + '" selected>' + base + '% · 기본</option>' +
        '</select></label>' +
      '</div>' +
      '<div id="adm-settle-out"></div>' +
      '<div class="adm-edit-actions"><button class="btn btn-primary btn-sm" type="button" data-admin-action="settle-save" id="adm-settle-save">계산 저장</button>' +
        '<span class="adm-dim" id="adm-settle-hint">' + (c.fee_calc_by === 'admin' ? '관리자가 저장한 계산값입니다.' : (c.monthly_fee != null ? '이전에 입력된 계산값입니다. 저장하면 관리자 계산값으로 갱신됩니다.' : '관리자만 입력·저장할 수 있습니다.')) + '</span></div>' +
    '</div>';
  }

  function paintSettle() {
    const box = document.getElementById('adm-settle-out');
    const s = settleState;
    if (!box || !s) return;
    const k = settleCompute(s);
    if (!k.fee) {
      box.innerHTML = '<div class="adm-settle-empty-line">첫 달 레슨비를 입력하면 두 정산 금액이 자동 계산됩니다.</div>';
      return;
    }
    const teacherPay = Math.max(k.pays - k.remain, 0);
    box.innerHTML = '<div class="adm-settle-out">' +
      '<div class="adm-settle-line"><span>학부모 → 레슨나라 첫 달 결제액</span><b>' + num(k.pays) + '원</b></div>' +
      '<div class="adm-settle-line"><span>총 매칭 수수료 (' + k.rate + '%)</span><b>' + num(k.total) + '원</b></div>' +
      '<div class="adm-settle-line adm-settle-total"><span>레슨나라 수수료 (보관 후 정산 제외분)</span><b>' + num(k.remain) + '원</b></div>' +
      '<div class="adm-settle-line"><span>선생님 정산 수령액 (첫 수업 확인 후 송금)</span><b>' + num(teacherPay) + '원</b></div>' +
      '<div class="adm-settle-sub">계산식: 첫 달 레슨비 ' + num(k.fee) + '원 × ' + k.rate + '% = ' + num(k.remain) + '원 (수수료) · ' + num(k.pays) + ' − ' + num(k.remain) + ' = ' + num(teacherPay) + '원 (선생님 정산)</div>' +
      '<div class="adm-settle-sum"><b>검산 요약</b>' +
        '<div><span>학부모 첫 달 결제액 (레슨나라)</span><b>' + num(k.pays) + '원</b></div>' +
        '<div><span>레슨나라 수수료 (' + k.rate + '% · 보관 후 정산 제외분)</span><b>' + num(k.remain) + '원</b></div>' +
        '<div><span>선생님 정산 수령액 (수수료 정산 후)</span><b>' + num(teacherPay) + '원</b></div>' +
        '<div><span>레슨나라 실수입</span><b>' + num(k.remain) + '원</b></div>' +
      '</div>' +
      '<div class="adm-settle-note">첫 달 레슨비는 첫 수업 전날까지 학부모님이 레슨나라로 결제(계좌이체·카드)하고, 레슨나라가 보관 후 첫 수업 확인되면 수수료를 제외한 정산액을 선생님께 보냅니다. 카드 결제 수수료 약 3.74%는 레슨나라가 부담하며 위 수수료 계산에서 따로 차감하지 않습니다.</div>' +
    '</div>';
  }

  function readSettle() {
    if (!settleState) return null;
    const s = settleState;
    s.fee = (document.getElementById('adm-settle-fee') || {}).value || '';
    s.rate = Number((document.getElementById('adm-settle-rate') || {}).value || s.base);
    return s;
  }

  async function saveSettle(btn) {
    const s = readSettle();
    if (!s) return;
    const k = settleCompute(s);
    if (!k.fee) { toastAdmin('첫 달 레슨비를 입력해 주세요.'); return; }
    if (btn) btn.disabled = true;
    try {
      const r = await apiRpc('ln_admin_settle_calc', {
        p_lesson_no: matchState.lesson,
        p_candidate_id: s.cid,
        p_monthly_fee: k.fee,
        p_rate: k.rate,
        /* 12월 학부모 할인 자동 적용을 막기 위해 0을 명시한다(DB 함수는 null일 때만 자동 계산) */
        p_parent_support: 0,
        p_save: true,
      });
      toastAdmin('정산을 저장했습니다. 학부모 첫 달 결제액 ' + num(r.parent_pays) + '원 · 레슨나라 수수료 ' + num(r.fee_remaining) + '원 · 선생님 정산 수령액 ' + num(Math.max(Number(r.parent_pays || 0) - Number(r.fee_remaining || 0), 0)) + '원');
      await loadMatch(matchState.lesson);
    } catch (err) {
      toastAdmin(err.message || '정산을 저장하지 못했습니다.');
    } finally { if (btn) btn.disabled = false; }
  }

  function nextStageOf(stage) {
    const i = STAGES.indexOf(stage || '신규문의');
    return (i >= 0 && i < STAGES.length - 1) ? STAGES[i + 1] : '';
  }

  /* ── 매칭 화면 4단계 (2026-12-15 제이(@jei338) 요청) ──
     DB 상태값(bd_stage 7단계)은 그대로 두고 관리자 화면만
     ① 선생님 섭외 → ② 학부모 전달 → ③ 최종 확정 → ④ 수업·정산 네 칸으로 정리한다.
     세부 단계 조작(7단계 셀렉트·이전/다음 단계)은 [단계·기타 설정 펼치기] 접기 안으로 넣고,
     문자(sms:) 보내기 버튼은 매칭 화면에서 모두 뺐다 — 복사 버튼만 남긴다. */
  const MATCH_STEPS = ['선생님 섭외', '학부모 전달', '최종 확정', '수업·정산'];

  function matchStep(st, sel) {
    const cands = (st && st.candidates) || [];
    if (!cands.length) return 1;
    if (!sel) return 2;
    if ((sel.deposit_status || 'none') !== '입금확인') return 3;
    return 4;
  }

  function stepBarHtml(cur) {
    return '<div class="adm-steps" aria-label="매칭 진행 4단계">' + MATCH_STEPS.map((t, i) => {
      const n = i + 1;
      const cls = n < cur ? 'is-done' : (n === cur ? 'is-on' : '');
      return '<span class="adm-step ' + cls + '"' + (n === cur ? ' aria-current="step"' : '') + '>' +
          '<b>' + n + '</b> ' + esc(t) +
          (n < cur ? ' <span class="adm-step-tick" aria-hidden="true">✓</span>' : '') +
        '</span>' + (i < MATCH_STEPS.length - 1 ? '<span class="adm-step-sep" aria-hidden="true"></span>' : '');
    }).join('') + '</div>';
  }

  function stepSectionHtml(n, cur, hint, body) {
    const cls = n < cur ? 'is-done' : (n === cur ? 'is-on' : '');
    return '<section class="adm-mstep ' + cls + '" data-step="' + n + '" aria-label="' + n + '단계 ' + esc(MATCH_STEPS[n - 1]) + '">' +
      '<div class="adm-mstep-head">' +
        '<span class="adm-mstep-n" aria-hidden="true">' + n + '</span>' +
        '<div><b>' + esc(MATCH_STEPS[n - 1]) + '</b>' + (hint ? '<p>' + hint + '</p>' : '') + '</div>' +
        (n === cur ? '<span class="adm-mstep-now">지금 단계</span>' : '') +
      '</div>' + body + '</section>';
  }

  /* 선생님 상태 배지 — 활성·비활성·휴식·미확인·탈퇴요청 */
  function teacherStatusChip(t) {
    const st = String((t && t.status) || '활성');
    if ((t && t.inactive) || st === '비활성') return '<span class="adm-st adm-hold">비활성</span>';
    if (st === '휴식') return '<span class="adm-st adm-wait">휴식</span>';
    if (st === '미확인') return '<span class="adm-st adm-wait">미확인</span>';
    if (st === '탈퇴요청') return '<span class="adm-st adm-wait">탈퇴요청</span>';
    return '<span class="adm-st adm-done">활성</span>';
  }

  /* ---------- 선생님 이름 = 인라인 프로필 상세 토글 (2026-12-18f) ----------
     목록 3곳(추천·후보·직접 검색)에서 이름을 누르면 체크박스가 아니라 상세가 열린다.
     이름 버튼과 [상세 보기] 버튼은 같은 data-detail-kind·data-detail-key로 묶여 상태가 함께 맞춰진다. */
  function detailPrefix(kind) {
    return kind === 'rec' ? 'adm-rec-detail-' : (kind === 'ts' ? 'adm-ts-detail-' : 'adm-cand-detail-');
  }

  function nameDetailBtnHtml(text, kind, key) {
    const k = esc(key);
    return '<button class="adm-name-toggle" type="button" data-admin-action="match-name-detail" data-kind="' + kind + '"' +
      ' data-detail-kind="' + kind + '" data-detail-key="' + k + '"' +
      ' aria-expanded="false" aria-controls="' + detailPrefix(kind) + k + '"' +
      ' title="눌러서 선생님 프로필 상세 보기"><b>' + esc(text) + '</b></button>';
  }

  function detailToggleEls(kind, key) {
    return Array.from(document.querySelectorAll('[data-detail-kind]'))
      .filter((el) => el.dataset.detailKind === kind && String(el.dataset.detailKey) === String(key));
  }

  /* 이름 버튼·[상세 보기] 버튼의 문구와 aria-expanded를 한꺼번에 같은 상태로 맞춘다 */
  function syncDetailToggles(kind, key, open) {
    detailToggleEls(kind, key).forEach((el) => {
      el.setAttribute('aria-expanded', open ? 'true' : 'false');
      if (el.classList.contains('adm-name-toggle')) {
        /* 선생님 이름은 '상세 접기/보기'로 덮어쓰지 않고 색만 바꾼다 */
        el.classList.toggle('is-open', open);
        return;
      }
      el.textContent = open ? '상세 접기' : '상세 보기';
    });
  }

  /* ---------- 선생님 직접 검색 (2026-12-15 → 2026-12-18g: 지역·과목 확장) ---------- */
  /* 과목 드롭다운 — API.SUBJECT(대과목 5) + API.KIND(세부 악기 44) 공식 목록.
     대과목 이름과 같은 세부 악기(피아노·국악)는 대과목 옵션이 이미 모든 세부 악기를 포함하므로 한 번만 둔다. */
  function tsSubjectOptionsHtml(cur) {
    const curV = String(cur || '');
    const seen = {};
    let major = '', detail = '';
    Object.keys(API.SUBJECT || {}).forEach((s) => {
      const label = API.SUBJECT[s];
      seen[label] = true;
      major += '<option value="' + esc(label) + '"' + (curV === label ? ' selected' : '') + '>' + esc(label) + '</option>';
    });
    Object.keys(API.KIND || {}).forEach((s) => {
      Object.keys(API.KIND[s]).forEach((k) => {
        const label = API.KIND[s][k];
        if (seen[label]) return;
        seen[label] = true;
        detail += '<option value="' + esc(label) + '"' + (curV === label ? ' selected' : '') + '>' + esc(label) + '</option>';
      });
    });
    return '<option value="">과목 전체</option>' +
      '<optgroup label="대과목">' + major + '</optgroup>' +
      '<optgroup label="세부 악기">' + detail + '</optgroup>';
  }

  function teacherSearchBoxHtml() {
    const ts = matchState.ts || {};
    if (!ts.open) return '<div id="adm-match-search" hidden></div>';
    return '<div id="adm-match-search" class="adm-ts">' +
      '<div class="adm-ts-head"><b>선생님 직접 검색</b> <span class="adm-dim">이름·연락처, 지역, 과목 중 하나 이상으로 찾습니다 · 비활성·휴식·미확인 선생님까지 검색합니다.</span></div>' +
      '<div class="adm-ts-form">' +
        '<input class="input adm-ts-q" id="adm-ts-q" type="search" value="' + esc(ts.q || '') + '" placeholder="예: 김민지 또는 5678" aria-label="선생님 이름 또는 연락처" />' +
        '<input class="input adm-ts-area" id="adm-ts-area" type="search" value="' + esc(ts.area || '') + '" placeholder="지역 예: 인천 연수구" aria-label="지역" />' +
        '<select class="input adm-ts-subject" id="adm-ts-subject" aria-label="과목">' + tsSubjectOptionsHtml(ts.subject) + '</select>' +
        '<button class="btn btn-primary btn-sm" type="button" data-admin-action="match-search-run">검색</button>' +
        '<button class="btn btn-ghost btn-sm" type="button" data-admin-action="match-search-close">접기</button>' +
      '</div>' +
      '<div id="adm-ts-out">' + teacherSearchResultHtml() + '</div>' +
    '</div>';
  }

  function teacherSearchResultHtml() {
    const ts = matchState.ts || {};
    if (ts.loading) return '<div class="list-loading">선생님을 찾는 중…</div>';
    if (ts.error) return '<div class="adm-empty">' + esc(ts.error) + '</div>';
    if (!ts.rows) return '<p class="adm-ts-hint">이름(두 글자 이상)·연락처 뒤 4자리, 지역(예: 인천 연수구), 과목 중 하나 이상을 넣고 [검색]을 눌러 주세요.</p>';
    if (!ts.rows.length) return '<div class="adm-empty">검색 결과가 없습니다. 이름·연락처, 지역, 과목 조건을 바꿔 다시 찾아보세요.</div>';
    const more = ts.rows.length >= 50
      ? '<p class="adm-ts-more">조건에 맞는 선생님이 많아 앞 50명만 보여 줍니다. 지역·과목을 함께 넣어 좁혀 보세요.</p>' : '';
    return more + '<div class="adm-ts-list">' + ts.rows.map((t) => {
      const isCand = !!t.candidate_id;
      const subj1 = subjText(t.subject_1, t.kind_1);
      const subj2 = t.subject_2 ? subjText(t.subject_2, t.kind_2) : '';
      const extras = Array.isArray(t.extra_instruments) && t.extra_instruments.length ? t.extra_instruments.join(', ') : '';
      const subLine = [subj1, subj2, extras ? '추가 ' + extras : '', t.instrument || '', t.career ? (API.label(API.CAREER, t.career) || '') : '', t.area, t.days].filter(Boolean).join(' · ');
      return '<div class="adm-ts-row' + (isCand ? ' has' : '') + '" data-tno="' + esc(t.teacher_no) + '">' +
        '<div class="adm-ts-main">' +
          nameDetailBtnHtml(t.name, 'ts', t.teacher_no) + ' ' +
          (t.masked && t.masked !== t.name ? '<span class="adm-dim">' + esc(t.masked) + '</span> ' : '') +
          (t.verified ? '<span class="adm-st adm-done">✓ 인증</span> ' : '') +
          teacherStatusChip(t) +
          (hasProfileUpdate(t) ? ' <span class="adm-st adm-prof" title="프로필 현행화 ' + esc(profDay(t.profile_updated_at)) + '">현행화 ' + esc(profShort(t.profile_updated_at)) + '</span>' : '') +
          '<p>' + esc(subLine) + '</p>' +
          (t.phone ? '<p class="adm-dim">' + esc(t.phone) + '</p>' : '') +
        '</div>' +
        '<div class="adm-ts-acts">' +
          (isCand
            ? '<span class="adm-st adm-done">이미 후보</span>'
            : '<button class="btn btn-primary btn-sm" type="button" data-admin-action="match-add-candidate" data-tno="' + esc(t.teacher_no) + '">후보 추가</button>') +
          '<button class="btn btn-soft btn-sm adm-alimtalk" type="button" data-admin-action="match-ts-alimtalk" data-tno="' + esc(t.teacher_no) + '"' +
            ' title="필요하면 후보로 등록하고 응답 링크를 만든 뒤 ‘레슨매칭 배정 안내’ 알림톡을 엽니다(보내기 전 내용을 먼저 보여 줍니다)">알림톡 발송</button>' +
          '<button class="btn btn-ghost btn-sm adm-detail-toggle" type="button" data-admin-action="match-ts-detail" data-tno="' + esc(t.teacher_no) + '"' +
            ' data-detail-kind="ts" data-detail-key="' + esc(t.teacher_no) + '" aria-expanded="false" aria-controls="adm-ts-detail-' + esc(t.teacher_no) + '">상세 보기</button>' +
        '</div>' +
        '<div class="adm-cand-detail" id="adm-ts-detail-' + esc(t.teacher_no) + '" hidden></div>' +
      '</div>';
    }).join('') + '</div>';
  }

  function paintTeacherSearchBox() {
    const old = document.getElementById('adm-match-search');
    if (!old) return;
    const tmp = document.createElement('div');
    tmp.innerHTML = teacherSearchBoxHtml();
    const next = tmp.firstElementChild;
    if (next) old.replaceWith(next);
  }

  function toggleTeacherSearch(force) {
    const ts = matchState.ts || (matchState.ts = { open: false, q: '', area: '', subject: '', rows: null, loading: false, error: '' });
    ts.open = force === false ? false : !ts.open;
    paintTeacherSearchBox();
    if (ts.open) {
      const q = document.getElementById('adm-ts-q');
      if (q) { q.focus({ preventScroll: true }); q.scrollIntoView({ behavior: 'smooth', block: 'center' }); }
    }
  }

  /* 추천 목록 원스텝 알림톡 (2026-12-18f 제이 님 요청)
     이미 후보면 바로 ‘레슨매칭 배정 안내’ 변수 편집 모달, 아직 후보가 아니면
     후보 등록·응답 링크 생성(ln_admin_prepare_links) → 재조회로 candidate_id 확보 → 모달.
     실제 발송은 모달에서 제이가 [발송]을 눌러야만 일어난다(취소하면 0건). */
  async function alimtalkFromRecommend(tno, btn) {
    const lesson = matchState.lesson;
    if (!lesson) { toastAdmin('레슨 신청을 먼저 열어 주세요.'); return; }
    const row = ((matchState.rec || {}).candidates || [])
      .filter((c) => String(c.teacher_no) === String(tno))[0];
    if (!row) return;
    const who = row.name || row.masked || '선생님';
    /* ① 이미 후보 — 링크 생성 없이 바로 모달 */
    if (row.candidate_id) {
      await sendAlimtalk(row.candidate_id, btn);
      return;
    }
    /* ② 아직 후보 아님 — 후보 등록 → candidate_id 확보 → 모달 */
    const label = btn ? btn.textContent : '';
    if (btn) { btn.disabled = true; btn.textContent = '후보 등록 중…'; }
    try {
      await apiRpc('ln_admin_prepare_links', {
        p_lesson_no: Number(lesson),
        p_teacher_nos: [Number(tno)],
        p_allow_inactive: includeInactive(),
      });
      await loadMatch(lesson);
      const lrow = (state.lesson.all || []).filter((x) => String(x.bd_idx) === String(lesson))[0];
      if (lrow) { lrow.bd_stage = '선생님 응답대기'; applyLessonFilters(); }
      syncStageSelect('선생님 응답대기');
      /* 추천 목록은 loadMatch에서 비워지므로 읽기 전용 RPC로 다시 그린다(이번엔 후보로 표시) */
      await openRecommend(null);
      const cd = ((matchState.st || {}).candidates || [])
        .filter((c) => String(c.teacher_no) === String(tno))[0];
      if (!cd) {
        toastAdmin(who + ' 선생님을 후보로 등록했지만 알림톡을 열지 못했습니다. 아래 후보 목록에서 [알림톡 발송]을 눌러 주세요.');
        return;
      }
      toastAdmin(who + ' 선생님을 후보로 등록하고 응답 링크를 만들었습니다. 알림톡 내용을 확인해 주세요.');
      await sendAlimtalk(cd.id, btn);
    } catch (err) {
      toastAdmin(rpcErrMsg(err, who + ' 선생님을 후보로 등록하지 못해 알림톡을 보내지 못했습니다.'));
    } finally {
      if (btn && btn.isConnected) { btn.disabled = false; btn.textContent = label; }
    }
  }

  async function runTeacherSearch(btn) {
    const ts = matchState.ts || (matchState.ts = { open: true, q: '', area: '', subject: '', rows: null, loading: false, error: '' });
    const elQ = document.getElementById('adm-ts-q');
    const elA = document.getElementById('adm-ts-area');
    const elS = document.getElementById('adm-ts-subject');
    const q = String(elQ ? elQ.value : (ts.q || '')).trim();
    const area = String(elA ? elA.value : (ts.area || '')).trim();
    const subject = String(elS ? elS.value : (ts.subject || '')).trim();
    /* 2026-12-18g: 이름·연락처 / 지역 / 과목 중 하나만 채워도 검색(AND 조합) */
    if (!q && !area && !subject) { toastAdmin('이름·연락처, 지역, 과목 중 하나 이상 입력해 주세요.'); return; }
    if (q && q.length < 2 && q.replace(/[^0-9]/g, '').length < 2) { toastAdmin('이름은 두 글자 이상, 연락처는 숫자 두 자리 이상 입력해 주세요.'); return; }
    if (area && area.length < 2) { toastAdmin('지역은 두 글자 이상 입력해 주세요. (예: 인천, 연수구, 인천 연수구)'); return; }
    ts.q = q;
    ts.area = area;
    ts.subject = subject;
    ts.rows = null;
    ts.error = '';
    ts.loading = true;
    const out = document.getElementById('adm-ts-out');
    if (out) out.innerHTML = teacherSearchResultHtml();
    if (btn) btn.disabled = true;
    try {
      const rows = await apiRpc('ln_admin_search_teachers', {
        p_q: q, p_lesson_no: matchState.lesson, p_area: area, p_subject: subject,
      });
      ts.rows = Array.isArray(rows) ? rows : [];
    } catch (err) {
      ts.error = err.message || '선생님을 검색하지 못했습니다.';
    } finally {
      ts.loading = false;
      if (btn) btn.disabled = false;
      const o = document.getElementById('adm-ts-out');
      if (o) o.innerHTML = teacherSearchResultHtml();
    }
  }

  /* 직접 검색 행 원스텝 알림톡 (2026-12-18g 제이 님 요청 — 추천 목록 alimtalkFromRecommend 와 같은 흐름)
     ① 이미 후보(candidate_id)면 바로 ‘레슨매칭 배정 안내’ 변수 편집 모달.
     ② 아직 후보가 아니면 후보 등록·응답 링크 생성(ln_admin_prepare_links, p_allow_inactive=true —
        직접 검색은 비활성 선생님도 포함하므로) → loadMatch 재조회(검색 결과는 matchState.ts 로 유지) →
        검색 결과 행을 ‘이미 후보’로 다시 그린 뒤 모달.
     실제 발송은 모달에서 제이가 [발송]을 눌러야만 일어난다(취소하면 0건). */
  async function alimtalkFromSearch(tno, btn) {
    const lesson = matchState.lesson;
    if (!lesson) { toastAdmin('레슨 신청을 먼저 열어 주세요.'); return; }
    const row = ((matchState.ts || {}).rows || [])
      .filter((t) => String(t.teacher_no) === String(tno))[0];
    if (!row) return;
    const who = row.name || row.masked || '선생님';
    /* ① 이미 후보 — 링크 생성 없이 바로 모달 */
    if (row.candidate_id) {
      await sendAlimtalk(row.candidate_id, btn);
      return;
    }
    /* ② 아직 후보 아님 — 후보 등록 → candidate_id 확보 → 검색 결과 유지 → 모달 */
    const label = btn ? btn.textContent : '';
    if (btn) { btn.disabled = true; btn.textContent = '후보 등록 중…'; }
    try {
      await apiRpc('ln_admin_prepare_links', {
        p_lesson_no: Number(lesson),
        p_teacher_nos: [Number(tno)],
        p_allow_inactive: true,
      });
      await loadMatch(lesson);
      const lrow = (state.lesson.all || []).filter((x) => String(x.bd_idx) === String(lesson))[0];
      if (lrow) { lrow.bd_stage = '선생님 응답대기'; applyLessonFilters(); }
      syncStageSelect('선생님 응답대기');
      const cd = ((matchState.st || {}).candidates || [])
        .filter((c) => String(c.teacher_no) === String(tno))[0];
      if (!cd) {
        toastAdmin(who + ' 선생님을 후보로 등록했지만 알림톡을 열지 못했습니다. 아래 후보 목록에서 [알림톡 발송]을 눌러 주세요.');
        return;
      }
      /* loadMatch 가 검색 상자(matchState.ts)를 그대로 다시 그리므로, 그 행만 후보로 바꿔 다시 그린다 */
      row.candidate_id = cd.id;
      const out = document.getElementById('adm-ts-out');
      if (out) out.innerHTML = teacherSearchResultHtml();
      toastAdmin(who + ' 선생님을 후보로 등록하고 응답 링크를 만들었습니다. 알림톡 내용을 확인해 주세요.');
      await sendAlimtalk(cd.id, btn);
    } catch (err) {
      toastAdmin(err.message || (who + ' 선생님을 후보로 등록하지 못해 알림톡을 보내지 못했습니다.'));
    } finally {
      if (btn && btn.isConnected) { btn.disabled = false; btn.textContent = label; }
    }
  }

  /* 직접 검색한 선생님 → 이 레슨의 후보로 바로 추가 (기존 추천 후보와 같은 흐름으로 이어짐) */
  async function addCandidateFromSearch(tno, btn) {
    const lesson = matchState.lesson;
    if (!lesson) { toastAdmin('레슨 신청을 먼저 열어 주세요.'); return; }
    const row = ((matchState.ts || {}).rows || []).filter((t) => String(t.teacher_no) === String(tno))[0] || null;
    const who = (row && row.name) || '선생님';
    if (btn) btn.disabled = true;
    try {
      const r = await apiRpc('ln_admin_add_candidate', { p_lesson_no: Number(lesson), p_teacher_no: Number(tno) });
      if (row) row.candidate_id = (r && r.candidate_id) || 'added';
      toastAdmin((r && r.already ? '이미 후보였습니다 — ' : '') + who + ' 선생님을 후보에 ' +
        (r && r.already ? '그대로 두었습니다.' : '추가했습니다.') + ' [섭외 문구 복사]로 초대 문구를 보내세요.');
      const stage = r && r.stage;
      await loadMatch(lesson);
      const lrow = (state.lesson.all || []).filter((x) => String(x.bd_idx) === String(lesson))[0];
      if (lrow && stage) { lrow.bd_stage = stage; applyLessonFilters(); }
      if (stage) syncStageSelect(stage);
    } catch (err) {
      toastAdmin(err.message || '후보로 추가하지 못했습니다.');
    } finally { if (btn) btn.disabled = false; }
  }

  /* 보내기 전 문구 고치기 — 복사 전용(문자 보내기 버튼 없음) */
  function msgEditHtml(sel, st) {
    return '<details class="adm-msg-edit">' +
      '<summary>보내기 전 문구 고치기 (어머니/어버님 호칭 등)</summary>' +
      '<label class="adm-ef"><span>선생님께 보낼 문구 (첫 달 정산 안내)</span>' +
        '<textarea class="input adm-msg-area" id="adm-msg-teacher" rows="8">' + esc(teacherContactText(sel, st)) + '</textarea></label>' +
      '<div class="adm-msg-actions">' +
        '<button class="btn btn-ghost btn-sm" type="button" data-admin-action="match-copy-msg" data-target="adm-msg-teacher">이 문구 복사</button>' +
      '</div>' +
      '<label class="adm-ef"><span>학부모님께 보낼 문구 (첫 달 안심결제 안내)</span>' +
        '<textarea class="input adm-msg-area" id="adm-msg-parent" rows="8">' + esc(parentContactText(sel, st)) + '</textarea></label>' +
      '<div class="adm-msg-actions">' +
        '<button class="btn btn-ghost btn-sm" type="button" data-admin-action="match-copy-msg" data-target="adm-msg-parent">이 문구 복사</button>' +
        '<button class="btn btn-soft btn-sm" type="button" data-admin-action="match-parent-alimtalk" data-id="' + esc(sel.id) + '">배정 안내 알림톡</button>' +
      '</div>' +
      '<label class="adm-ef"><span>카드 결제 링크 (선택 · 페이앱 등 링크를 붙여넣으면 학부모 문구에 반영, 비우면 ' + esc(CARD_LINK_STUB) + ')</span>' +
        '<input class="input" id="adm-card-link" type="url" inputmode="url" autocomplete="off" placeholder="https://..." value="' + esc(cardLinkValue()) + '" /></label>' +
      '<p class="adm-dim" style="margin:4px 0 0;font-size:12px">첫 달 결제 : 계좌이체 카카오뱅크 3333-39-3515442 (예금주 : 레슨나라) 또는 카드 결제 링크 · 첫 수업 확인 후 수수료 50% 제외 정산 · 둘째 달부터 학부모가 선생님께 직접 입금</p>' +
    '</details>';
  }

  /* 후보 한 줄 — 기본은 [섭외 문구 복사] 하나, 나머지(문자 대신 복사·상세·후보 제외)는 [더 보기] 안 */
  function candRowHtml(c) {
    const sel2 = c.selected;
    const web = c.apply_source === 'web';
    const unreg = c.registered === false;
    const sub = unreg
      ? ['미등록 직접지원', c.apply_phone, c.apply_days || c.avail_days].filter(Boolean).join(' · ')
      : [subjText(c.subject_1, c.kind_1), c.career ? (API.label(API.CAREER, c.career) || '') : '', c.school, c.area].filter(Boolean).join(' · ');
    const bAge = unreg ? null : birthOfCand(c);
    const canDrop = !sel2 && c.deposit_status !== '입금확인' && !c.report_at && !c.settled_at;
    return '<div class="adm-cand' + (sel2 ? ' on' : '') + (unreg ? ' unreg' : '') + '" data-cid="' + esc(c.id) + '">' +
      '<label class="adm-cand-pick" title="학부모 통합 요약에 넣기">' +
        '<input type="checkbox" name="adm-pick" value="' + esc(c.id) + '" data-pick="1" /></label>' +
      '<div class="adm-cand-main">' +
        nameDetailBtnHtml(c.name || c.masked, 'cand', c.id) + ' <span class="adm-dim">' + esc(c.masked) + '</span> ' +
        (c.verified ? '<span class="adm-st adm-done">✓ 인증</span>' : '') +
        (web ? '<span class="adm-st adm-web">웹 지원</span>' : '') +
        (unreg ? '<span class="adm-st adm-wait">미등록</span>' : '') +
        (bAge && birthLine(bAge) ? '<span class="adm-st adm-mute" title="생년월일 ' + esc(birthLine(bAge)) + ' · 관리자 전용">' + esc(bAge.text) + '</span>' : '') +
        (c.status && c.status !== '활성' ? ' <span class="adm-st adm-wait">' + esc(c.status) + '</span>' : '') +
        '<p>' + esc(sub) + '</p>' +
        '<p class="adm-dim">' + responseChip(c.response) +
          (c.proceed ? ' ' + proceedChip(c.proceed) : '') +
          ((c.avail_days || (unreg && c.apply_days)) ? ' ' + esc(c.avail_days || c.apply_days) : '') +
          ((web && c.apply_note) ? ' · ' + esc(c.apply_note) : '') +
          (c.avail_note ? ' · 남긴 메모: ' + esc(briefText(c.avail_note, 120)) : '') +
          (c.decline_reason ? ' · 사유: ' + esc(c.decline_reason) : '') +
          (c.deposit_status === '입금확인' ? ' ' + matchedChip('입금확인') : '') + '</p>' +
      '</div>' +
      '<div class="adm-cand-actions">' +
        (unreg ? '' : '<button class="btn btn-primary btn-sm" type="button" data-admin-action="match-copy-kakao" data-id="' + esc(c.id) + '">섭외 문구 복사</button>') +
        (unreg ? '' : '<button class="btn btn-soft btn-sm adm-alimtalk" type="button" data-admin-action="match-alimtalk" data-id="' + esc(c.id) + '" title="카카오 알림톡으로 매칭 안내를 보냅니다 (누르면 보낼 내용을 먼저 보여 줍니다)">알림톡 발송</button>') +
        '<details class="adm-cand-more"><summary>더 보기</summary><div class="adm-cand-morein">' +
          '<button class="btn btn-ghost btn-sm adm-detail-toggle" type="button" data-admin-action="match-cand-detail" data-id="' + esc(c.id) + '"' +
            ' data-detail-kind="cand" data-detail-key="' + esc(c.id) + '" aria-expanded="false" aria-controls="adm-cand-detail-' + esc(c.id) + '">상세 보기</button>' +
          (unreg ? '' : '<button class="btn btn-ghost btn-sm" type="button" data-admin-action="match-copy-link" data-id="' + esc(c.id) + '">링크만 복사</button>') +
          '<button class="btn btn-ghost btn-sm" type="button" data-admin-action="match-copy-summary" data-id="' + esc(c.id) + '">학부모 개별 요약</button>' +
          (sel2 ? '' : '<button class="btn btn-soft btn-sm" type="button" data-admin-action="match-select" data-id="' + esc(c.id) + '">매칭 확정 · 연락처 연결</button>') +
          (canDrop ? '<button class="btn btn-ghost btn-sm adm-drop" type="button" data-admin-action="match-cand-drop" data-id="' + esc(c.id) + '">후보 제외</button>' : '') +
        '</div></details>' +
      '</div>' +
      '<div class="adm-cand-detail" id="adm-cand-detail-' + esc(c.id) + '" hidden></div>' +
    '</div>';
  }

  /* 4단계 본문 */
  function matchStep1Html(st, cands, cur) {
    const recBox = '<div id="adm-match-recommend"></div>';
    const rows = cands.length
      ? cands.map(candRowHtml).join('')
      : '<div class="adm-empty">아직 후보가 없습니다. [조건 맞는 선생님 추천]이나 [선생님 직접 검색 추가]로 후보를 고르면 응답 링크(카톡 문구)가 만들어집니다.</div>';
    return stepSectionHtml(1, cur,
      '추천으로 후보를 고르거나 이름·연락처·지역·과목으로 선생님을 직접 찾아 추가합니다. 후보마다 <b>[섭외 문구 복사]</b>로 카톡 초대 문구를, <b>[알림톡 발송]</b>으로 카카오 알림톡을 보냅니다(보내기 전 내용을 먼저 확인).',
      '<div class="adm-mstep-acts">' +
        '<button class="btn btn-primary btn-sm" type="button" data-admin-action="match-recommend">조건 맞는 선생님 추천</button>' +
        '<button class="btn btn-soft btn-sm" type="button" data-admin-action="match-search-toggle">선생님 직접 검색 추가</button>' +
        '<label class="adm-rec-toggle" title="공개 목록에 없는 예전 선생님 계정도 추천에 함께 넣습니다"><input type="checkbox" id="adm-rec-inactive" data-rec-inactive /> 비활성 포함 추천</label>' +
        '<label class="adm-rec-toggle" title="켜면 신청한 악기가 정확히 같은 선생님 외에 같은 대분류의 다른 악기·이름이 겹치는 인접 악기 선생님까지 함께 보여 줍니다(구간을 나눠 표시)"><input type="checkbox" id="adm-rec-near" data-rec-near /> 인접 과목 포함</label>' +
        '<label class="adm-rec-toggle adm-rec-region" title="기본은 신청 주소의 구·군과 같은 선생님만, 바꾸면 같은 시·도 전체로 넓힙니다">지역 <select class="input adm-select adm-rec-regionsel" id="adm-rec-region" data-rec-region aria-label="추천 지역 범위">' +
          '<option value="sigungu" selected>같은 구·군 일치</option><option value="sido">같은 시·도 전체</option></select></label>' +
      '</div>' + teacherSearchBoxHtml() + recBox +
      '<div class="adm-cands">' + rows + '</div>');
  }

  function matchStep2Html(cands, cur) {
    return stepSectionHtml(2, cur,
      '응답한 선생님을 체크해 <b>[학부모 통합 요약 복사]</b> 한 번으로 전달합니다. 성함·연락처는 빠지고, 2~3명을 권합니다.',
      '<div class="adm-pickbar">' +
        '<span class="adm-dim" id="adm-pick-count">' + (cands.length
          ? '선생님을 체크하면 학부모 통합 요약을 만들 수 있습니다.'
          : '후보를 먼저 추가해 주세요.') + '</span>' +
        '<button class="btn btn-primary adm-big" type="button" data-admin-action="match-copy-pick">학부모 통합 요약 복사</button>' +
      '</div>');
  }

  /* 2026-12-18e 제이(@jei338) 요청 — 매칭 확정 취소(정산 전)
     기존 안내·알림톡 버튼과 섞이지 않게 별도 상자에 경고 톤 보조 버튼으로 둔다.
     정산 완료 건은 누르면 [정산 완료 취소]를 먼저 하라는 안내만 하고 실행하지 않는다. */
  function revertHtml(sel) {
    if (!sel) return '';
    const settled = !!sel.settled_at;
    return '<div class="adm-revert">' +
      '<div class="adm-revert-head"><b>매칭 확정 취소</b>' +
        '<span class="adm-dim">' + (settled
          ? '정산이 완료된 건이라 매칭 확정을 취소할 수 없습니다.'
          : '잘못 확정했을 때 되돌립니다. 진행 단계가 <b>선생님 추천중(응답대기)</b>으로 돌아가고 양쪽 연락처 공개가 닫힙니다.') + '</span></div>' +
      '<div class="adm-revert-acts">' +
        '<button class="btn btn-ghost btn-sm adm-revert-btn" type="button" data-admin-action="match-revert" data-id="' + esc(sel.id) + '"' +
          (settled ? ' data-settled="1"' : '') + '>' +
          (settled ? '매칭 확정 취소 (정산 완료 취소 먼저)' : '매칭 확정 취소') + '</button>' +
      '</div>' +
      (settled
        ? '<p class="adm-revert-hint">정산 완료 건은 <b>[정산 완료 취소]</b>를 먼저 누른 뒤 매칭 확정을 취소할 수 있습니다. (4단계 정산 영역 · 단계·기타 설정)</p>'
        : '<p class="adm-revert-hint">후보와 선생님 응답 기록은 그대로 남아 다시 확정할 수 있고, 선생님이 입력한 일정도 지워지지 않습니다.</p>') +
    '</div>';
  }

  function matchStep3Html(st, cands, sel, ready, cur) {
    let body;
    if (sel && (sel.deposit_status || 'none') === '입금확인') {
      body = '<p><b>' + esc(sel.name || sel.masked) + '</b> 선생님으로 <b>매칭 확정</b>되었습니다. 양쪽 연락처가 공개되었으니 아래 문구를 복사해 보내고, 학부모님께는 <b>[배정 안내 알림톡]</b>으로 배정 선생님을 안내할 수 있습니다.</p>' +
        '<div class="adm-bigbtns">' +
          '<button class="btn btn-primary adm-big" type="button" data-admin-action="match-copy-teacher-contact" data-id="' + esc(sel.id) + '">선생님 안내 복사</button>' +
          '<button class="btn btn-primary adm-big" type="button" data-admin-action="match-copy-parent-contact" data-id="' + esc(sel.id) + '">학부모 안내 복사</button>' +
          '<button class="btn btn-soft adm-big" type="button" data-admin-action="match-parent-alimtalk" data-id="' + esc(sel.id) + '">배정 안내 알림톡</button>' +
        '</div>' + msgEditHtml(sel, st) + revertHtml(sel) +
        '<p class="adm-dim">' + (sel.proceed === '어려움'
          ? '선생님이 <b>진행 어려움</b>으로 답했습니다 — 다른 선생님을 다시 선택해 주세요.'
          : (sel.proceed === '가능'
            ? '1단계 응답 완료: 학부모님 연락처가 열렸습니다. 선생님이 3단계에서 일정을 입력하면 📅 캘린더에 표시됩니다.'
            : '선생님이 링크 1단계에서 <b>진행 가능</b>을 누르면 학부모님 연락처가 열립니다.')) + '</p>';
    } else if (sel) {
      body = '<p><b>' + esc(sel.name || sel.masked) + '</b> 선생님이 최종 후보로 선택되어 있습니다. [매칭 확정 · 연락처 연결]을 누르면 진행 단계가 <b>방문상담 예정</b>으로 바뀌고 학부모님·선생님 양쪽 연락처가 공개됩니다.</p>' +
        '<div class="adm-bigbtns">' +
          '<button class="btn btn-primary adm-big" type="button" data-admin-action="match-select" data-id="' + esc(sel.id) + '">매칭 확정 · 연락처 연결</button>' +
        '</div>' + msgEditHtml(sel, st);
    } else {
      body = '<p class="adm-dim">' + (ready
        ? '<b>' + esc(ready.name || ready.masked) + '</b> 선생님이 <b>수업 가능</b>으로 응답했습니다. 후보 행의 [매칭 확정 · 연락처 연결]을 누르면 이 단계가 열립니다.'
        : (cands.length
          ? '선생님 응답을 기다리는 중입니다. 응답이 오면 후보 행의 [매칭 확정 · 연락처 연결]을 누르세요.'
          : '후보를 먼저 추가해 주세요.')) + '</p>';
    }
    return stepSectionHtml(3, cur,
      '확정 뒤에는 <b>[선생님 안내 복사]</b>·<b>[학부모 안내 복사]</b> 문구를 복사해 보내고, 학부모님께는 <b>[배정 안내 알림톡]</b>을 보낼 수 있습니다.',
      body);
  }

  function matchStep4Html(st, sel, cur) {
    let body;
    if (!sel) {
      body = '<p class="adm-dim">매칭이 확정되면 방문상담·첫 수업 일정과 정산 계산기가 여기에서 열립니다.</p>';
    } else {
      /* 레슨비·수수료 저장은 관리자 정산 계산기에서만 한다. 선생님 일정 입력(report_at)만으로는 [정산 완료 처리]가 열리지 않는다. */
      const feeKnown = !!(sel.monthly_fee || sel.fee_calc_by === 'admin');
      body = '<div class="adm-mstep-acts">' +
          (sel.settled_at
            ? '<span class="adm-st adm-done">정산 완료 · ' + esc(dateOf(sel.settled_at)) + '</span>'
            : (feeKnown
              ? '<button class="btn btn-primary adm-big" type="button" data-admin-action="match-settle-done" data-id="' + esc(sel.id) + '">정산 완료 처리</button>'
              : '<span class="adm-dim">아래 정산 계산기에서 첫 달 레슨비를 입력·저장하면 [정산 완료 처리]가 열립니다.</span>')) +
          '<button class="btn btn-ghost btn-sm" type="button" data-admin-action="match-copy-report" data-id="' + esc(sel.id) + '">일정 입력 링크 복사</button>' +
        '</div>' +
        (sel.report_at ? '<p class="adm-dim">선생님 입력 일정: 방문상담 ' + esc(sel.consult_date || '미정') + (sel.consult_time ? ' ' + esc(sel.consult_time) : '') + ' · 첫 수업 ' + esc(sel.first_lesson_date || '미정') + '</p>' : '') +
        scheduleEditorHtml(st, sel) +
        '<div id="adm-settle-wrap">' + settleHtml(st) + '</div>';
    }
    return stepSectionHtml(4, cur, '첫 달 레슨비·수수료는 아래 정산 계산기에서 관리자만 입력·저장합니다. 첫 수업 확인 후 선생님께 수수료 50%를 제외한 정산액을 보내고 <b>[정산 완료 처리]</b>를 누릅니다. (첫 달은 레슨나라가 보관·정산, 둘째 달부터 학부모가 선생님께 직접 입금)', body);
  }

  /* 단계·기타 설정 — 7단계 셀렉트·이전/다음 단계는 기본 화면에서 빼고 여기(접힘)에 둔다 */
  function matchMoreHtml(st, sel) {
    const stage = stageKey((st.lesson || {}).stage || '신규문의');
    const prev = prevStageOf(stage);
    const next = nextStageOf(stage);
    return '<details class="adm-more" id="adm-match-more">' +
      '<summary>단계·기타 설정 펼치기</summary>' +
      '<div class="adm-more-body">' +
        '<div class="adm-status-row">' +
          '<label for="adm-status-select"><b>진행 상태</b></label>' +
          '<select class="input adm-select" id="adm-status-select" data-admin-action="status-set" data-id="' + esc((st.lesson || {}).no) + '">' +
            statusListWith(stage).map((s2) => '<option value="' + esc(s2) + '"' + (stage === s2 ? ' selected' : '') + '>' + esc(stageText(s2)) + '</option>').join('') +
          '</select>' +
          '<span class="adm-save-hint" id="adm-status-hint"></span>' +
        '</div>' +
        '<div class="adm-more-acts">' +
          (prev ? '<button class="btn btn-ghost btn-sm" type="button" data-admin-action="match-stage-back">이전 단계로 되돌리기</button>' : '') +
          (next ? '<button class="btn btn-ghost btn-sm" type="button" data-admin-action="match-advance">다음 단계 → ' + esc(stageText(next)) + '</button>' : '') +
          (sel && sel.settled_at ? '<button class="btn btn-ghost btn-sm" type="button" data-admin-action="match-settle-undo" data-id="' + esc(sel.id) + '">정산 완료 취소</button>' : '') +
        '</div>' +
        '<p class="adm-more-hint">진행 상태는 DB에 그대로 저장됩니다(신규문의 → 상담완료 → 응답대기 → 선택대기 → 방문상담 예정 → 첫수업/정산대기 → 완료). 위 4단계 표시는 이 값과 후보 응답에서 자동으로 정해집니다.</p>' +
      '</div></details>';
  }

  /* 관리자 일정 직접 입력·수정 (저장하면 캘린더·진행 단계에 반영) */
  function scheduleEditorHtml(st, sel) {
    if (!sel) return '';
    return '<div class="adm-sched" id="adm-sched">' +
      '<div class="adm-sched-head"><b>방문상담 · 첫 수업 일정</b> ' +
        (sel.report_at ? '<span class="adm-st adm-done">선생님 입력 완료</span>' : '<span class="adm-st adm-wait">미입력</span>') +
        (sel.settled_at ? ' <span class="adm-st adm-done">정산 완료</span>' : '') +
        '<span class="adm-dim">선생님이 #/respond 3단계에서 입력한 일정입니다. 직접 고쳐 저장하면 <b>📅 일정 캘린더</b>에 바로 반영됩니다.</span></div>' +
      '<div class="adm-sched-form">' +
        '<label class="adm-ef"><span>방문상담 날짜</span><input class="input" id="adm-sched-consult" type="date" value="' + esc(sel.consult_date || '') + '" /></label>' +
        '<label class="adm-ef"><span>상담 시간 (선택)</span><input class="input" id="adm-sched-time" maxlength="20" placeholder="예: 오후 7시" value="' + esc(sel.consult_time || '') + '" /></label>' +
        '<label class="adm-ef"><span>첫 수업 시작일</span><input class="input" id="adm-sched-first" type="date" value="' + esc(sel.first_lesson_date || '') + '" /></label>' +
        '<button class="btn btn-primary btn-sm" type="button" data-admin-action="match-schedule-save" data-id="' + esc(sel.id) + '">일정 저장</button>' +
      '</div>' +
      (sel.proceed === '어려움'
        ? '<p class="adm-sched-alert">선생님이 <b>진행 어려움</b>으로 답했습니다' + (sel.decline_reason ? ' · 사유: ' + esc(sel.decline_reason) : '') +
          ' — 학부모님 연락처와 일정 입력이 닫혀 있습니다. 다른 선생님을 다시 선택하거나 진행 방향을 정해 주세요.</p>'
        : (sel.proceed === '가능' ? '<p class="adm-dim">선생님 1단계 응답: <b>진행 가능</b>' + (sel.proceed_at ? ' · ' + esc(dateOf(sel.proceed_at)) : '') + '</p>'
          : (sel.deposit_status === '입금확인' ? '<p class="adm-dim">선생님이 아직 1단계(진행 가능 여부)에 답하지 않았습니다. 답하면 학부모님 연락처가 열립니다.</p>' : ''))) +
    '</div>';
  }

  async function saveSchedule(candidateId, btn) {
    const c = candById(candidateId);
    if (!c) return;
    const consult = (document.getElementById('adm-sched-consult') || {}).value || '';
    const time = ((document.getElementById('adm-sched-time') || {}).value || '').trim();
    const first = (document.getElementById('adm-sched-first') || {}).value || '';
    if (!consult) { toastAdmin('방문상담 날짜를 선택해 주세요.'); return; }
    if (!first) { toastAdmin('첫 수업 시작일을 선택해 주세요.'); return; }
    if (btn) btn.disabled = true;
    try {
      const r = await apiRpc('ln_admin_schedule_save', {
        p_lesson_no: matchState.lesson,
        p_candidate_id: Number(c.id),
        p_consult_date: consult,
        p_first_lesson: first,
        p_consult_time: time || null,
        p_note: null,
      });
      toastAdmin('일정을 저장했습니다. 📅 일정 캘린더에 반영됩니다.');
      await loadMatch(matchState.lesson);
      const lrow = (state.lesson.all || []).filter((x) => String(x.bd_idx) === String(matchState.lesson))[0];
      if (lrow && r && r.stage) { lrow.bd_stage = r.stage; applyLessonFilters(); }
      if (r && r.stage) syncStageSelect(r.stage);
      calState().rows = [];
    } catch (err) {
      toastAdmin(err.message || '일정을 저장하지 못했습니다.');
    } finally { if (btn) btn.disabled = false; }
  }

  function matchBlockHtml(st) {
    const cands = st.candidates || [];
    const sel = cands.filter((c) => c.selected)[0];
    const ready = cands.filter((c) => c.response === '가능' && !c.selected)[0];
    const l = st.lesson || {};
    const webN = cands.filter((c) => c.apply_source === 'web').length;
    const unregN = cands.filter((c) => c.registered === false).length;
    const cur = matchStep(st, sel);
    const head = '<div class="adm-match-head">' +
      '<div><b>매칭 후보 · 선생님 응답</b>' +
        ' <span class="adm-st adm-ing">진행 단계 ' + esc(stageText(l.stage || '신규문의')) + '</span>' +
        '<p>① 섭외 → ② 학부모 전달 → ③ 최종 확정 → ④ 수업·정산 순서로 진행합니다. ' +
          '<span class="adm-dim">문구는 모두 복사해 카톡으로 직접 보냅니다(자동 발송 없음).</span></p>' +
        (webN ? '<p class="adm-match-sel"><span class="adm-st adm-web">웹 지원 ' + webN + '명</span> ' +
          (unregN ? '<span class="adm-st adm-wait">미등록 직접지원 ' + unregN + '명</span> ' : '') +
          '<span class="adm-dim">홈페이지 레슨 상세에서 바로 지원한 선생님입니다.</span></p>' : '') +
        (sel ? '<p class="adm-match-sel">확정 선생님: <b>' + esc(sel.name) + '</b> ' + responseChip(sel.response) + ' ' +
          proceedChip(sel.proceed) + ' ' + matchedChip(sel.deposit_status) +
          (sel.settled_at ? ' <span class="adm-st adm-done">정산 완료</span>' : '') + '</p>' : '') +
      '</div>' +
    '</div>';
    return '<div class="adm-match">' + head + stepBarHtml(cur) +
      matchStep1Html(st, cands, cur) +
      matchStep2Html(cands, cur) +
      matchStep3Html(st, cands, sel, ready, cur) +
      matchStep4Html(st, sel, cur) +
      matchMoreHtml(st, sel) +
      '</div>';
  }

  function syncStageSelect(stage) {
    const sel = document.getElementById('adm-status-select');
    if (sel && stage) sel.value = stage;
  }

  function includeInactive() {
    const el = document.getElementById('adm-rec-inactive');
    return !!(el && el.checked);
  }
  /* 2027-01-02(v=20270102a) 제이(@jei338) 님 요청 — 추천 필터 정밀화
     · 악기: 기본 ‘정확 일치’(주전공·부전공·추가 가능 악기 코드 일치)만, [인접 과목 포함] 켜면 같은 대분류·이름이 겹치는 악기까지
     · 지역: 기본 ‘같은 구·군 일치’, 바꾸면 ‘같은 시·도 전체’ */
  function includeNear() {
    const el = document.getElementById('adm-rec-near');
    return !!(el && el.checked);
  }
  function recRegionMode() {
    const el = document.getElementById('adm-rec-region');
    return el && el.value === 'sido' ? 'sido' : 'sigungu';
  }
  function recMatchBadge(c) {
    const b = c.match_basis || 'major';
    const cls = c.match === 'near' ? 'adm-mute' : (b === 'major' ? 'adm-done' : ((b === 'secondary' || b === 'extra') ? 'adm-ref' : 'adm-ing'));
    const label = c.match_badge || (c.match === 'near' ? '인접 과목' : '일치');
    const title = (c.match_label || '') + (c.match_instrument ? ' — ' + c.match_instrument : '');
    return '<span class="adm-st ' + cls + ' adm-rec-mb" title="' + esc(title) + '">' + esc(label) + '</span>';
  }
  function recRowHtml(c) {
    const has = !!c.candidate_id;
    const tid = 'adm-rec-' + esc(c.teacher_no);
    const guList = Array.isArray(c.gu_list) ? c.gu_list.filter(Boolean) : [];
    return '<div class="adm-rec-row' + (has ? ' has' : '') + (c.inactive ? ' inactive' : '') + (c.match === 'near' ? ' is-near' : '') + (c.region_basis === 'sido' ? ' is-wideregion' : '') + '">' +
      '<input type="checkbox" name="adm-rec" id="' + tid + '" value="' + esc(c.teacher_no) + '"' + (has ? ' disabled' : '') + ' />' +
      '<span class="adm-rec-score">' + esc(c.score) + '</span>' +
      '<span class="adm-rec-main">' +
        '<span class="adm-rec-info">' +
        '<span class="adm-rec-name">' + nameDetailBtnHtml(c.name, 'rec', c.teacher_no) + ' <span class="adm-dim">' + esc(c.masked) + '</span> ' +
          recMatchBadge(c) + ' ' +
          (c.match === 'near' && c.match_instrument ? '<span class="adm-st adm-mute" title="인접 과목으로 분류된 악기">' + esc(c.match_instrument) + '</span> ' : '') +
          (c.match === 'exact' && (c.match_basis === 'secondary' || c.match_basis === 'extra') && c.match_instrument ? '<span class="adm-st adm-mute" title="부전공 또는 추가 가능 악기">' + esc(c.match_instrument) + '</span> ' : '') +
          (c.region_basis === 'sido' ? '<span class="adm-st adm-mute" title="신청지와 같은 시·도이지만 다른 구·군이거나 시·도 전체로 등록한 선생님입니다">같은 시·도</span> ' : '') +
          (c.verified ? '<span class="adm-st adm-done">✓ 인증</span> ' : '') +
          (c.inactive ? '<span class="adm-st adm-hold">비활성</span> ' : (c.status !== '활성' ? '<span class="adm-st adm-wait">' + esc(c.status) + '</span> ' : '')) +
          (c.response ? responseChip(c.response) + ' ' : '') +
          (birthLine(birthOfCand(c)) ? '<span class="adm-st adm-mute" title="생년월일 ' + esc(birthLine(birthOfCand(c))) + ' · 관리자 전용">' + esc(birthOfCand(c).text) + '</span>' : '') +
          '<span class="adm-rec-sub">' + esc([subjText(c.subject_1, c.kind_1), c.career ? (API.label(API.CAREER, c.career) || '') : '', c.school, c.major, c.grad_school, c.grad_major, c.area, c.days].filter(Boolean).join(' · ')) + '</span>' +
          (guList.length ? '<span class="adm-rec-gu">등록 구·군: ' + esc(guList.join(', ')) + '</span>' : '') +
        '</span>' +
        '</span>' +
        '<span class="adm-rec-acts">' +
          '<button class="btn btn-soft btn-sm adm-alimtalk" type="button" data-admin-action="match-rec-alimtalk" data-tno="' + esc(c.teacher_no) + '"' +
            ' title="필요하면 후보로 등록하고 응답 링크를 만든 뒤 ‘레슨매칭 배정 안내’ 알림톡을 엽니다(보내기 전 내용을 먼저 보여 줍니다)">알림톡 발송</button>' +
          '<button class="adm-rec-more adm-detail-toggle" type="button" data-admin-action="match-rec-detail" data-tno="' + esc(c.teacher_no) + '"' +
            ' data-detail-kind="rec" data-detail-key="' + esc(c.teacher_no) + '" aria-expanded="false" aria-controls="adm-rec-detail-' + esc(c.teacher_no) + '">상세 보기</button>' +
        '</span>' +
        '<div class="adm-cand-detail" id="adm-rec-detail-' + esc(c.teacher_no) + '" hidden></div>' +
      '</span>' +
    '</div>';
  }
  function recommendHtml(rec) {
    const cands = (rec && rec.candidates) || [];
    const inc = !!(rec && rec.include_inactive);
    const near = !!(rec && rec.instrument_mode === 'near');
    const rmode = (rec && rec.region_mode === 'sido') ? 'sido' : 'sigungu';
    const counts = (rec && rec.counts) || {};
    const lesson = (rec && rec.lesson) || {};
    const where = [lesson.sido, lesson.sigungu].filter(Boolean).join(' ') || '지역 미입력';
    const instName = lesson.subject_name_1 || '신청 악기';
    const cond = '악기 ' + instName + (lesson.subject_name_2 ? ' / ' + lesson.subject_name_2 : '') + ' · 지역 ' + where + ' · ' + (near ? '정확+인접 과목' : '정확 일치만') + ' · ' + (rmode === 'sido' ? '같은 시·도 전체' : '같은 구·군');
    const exactCands = cands.filter((c) => (c.match || 'exact') !== 'near');
    const nearCands = cands.filter((c) => c.match === 'near');
    const curCount = near ? (rmode === 'sido' ? counts.near_sido : counts.near_gu) : (rmode === 'sido' ? counts.exact_sido : counts.exact_gu);
    const hints = [];
    if (rmode === 'sigungu') {
      const wide = near ? counts.near_sido : counts.exact_sido;
      if (Number(wide || 0) > Number(curCount || 0)) {
        hints.push('<button class="btn btn-soft btn-sm adm-rec-hintbtn" type="button" data-admin-action="match-rec-region-sido">같은 시·도 전체로 보기 <b>' + num(wide) + '명</b></button>');
      }
    } else {
      const narrow = near ? counts.near_gu : counts.exact_gu;
      if (Number(narrow || 0) < Number(curCount || 0)) {
        hints.push('<button class="btn btn-ghost btn-sm adm-rec-hintbtn" type="button" data-admin-action="match-rec-region-gu">같은 구·군만 보기 <b>' + num(narrow) + '명</b></button>');
      }
    }
    if (!near) {
      const wNear = rmode === 'sido' ? counts.near_sido : counts.near_gu;
      if (Number(wNear || 0) > Number(curCount || 0)) {
        hints.push('<button class="btn btn-soft btn-sm adm-rec-hintbtn" type="button" data-admin-action="match-rec-near-on">인접 과목 포함해 보기 <b>' + num(wNear) + '명</b></button>');
      }
    }
    const head = '<div class="adm-rec-head"><b>조건 맞는 선생님 추천</b><span class="adm-dim">점수 = 악기 일치 → 지역 → 희망요일 → 인증 → 활동상태 → 경력 순 가점 · 이미 후보인 선생님은 체크할 수 없습니다.' + (inc ? ' · 비활성 선생님은 -30점으로 후순위 포함(최대 15명)' : '') + '</span></div>' +
      '<div class="adm-rec-cond" id="adm-rec-cond" data-instrument="' + esc(rec && rec.instrument_mode || 'exact') + '" data-region="' + esc(rmode) + '">' + esc(cond) + '</div>' +
      (hints.length ? '<div class="adm-rec-hints">' + hints.join('') + '</div>' : '');
    const foot = '<div class="adm-rec-foot"><button class="btn btn-primary btn-sm" type="button" data-admin-action="match-create-links">선택한 선생님 응답 링크 만들기</button>' +
      '<button class="btn btn-ghost btn-sm" type="button" data-admin-action="match-copy-rec">학부모 전달용 통합 요약 복사</button>' +
      '<span class="adm-dim">링크를 만든 뒤 각 후보의 [카톡 문구+링크]를 복사해 직접 전달해 주세요. 체크한 선생님은 [통합 요약]으로 한 번에 정리할 수 있습니다.</span></div>';
    if (!cands.length) {
      return '<div class="adm-rec">' + head +
        '<div class="adm-empty">조건(‘' + esc(cond) + '’)에 맞는 선생님이 없습니다.' +
        (inc ? '' : ' 비활성 선생님까지 보려면 [비활성 포함 추천]을 켜고 다시 추천해 주세요.') + '</div>' + foot + '</div>';
    }
    let bodyHtml;
    if (!near) {
      bodyHtml = '<div class="adm-rec-list">' + exactCands.map(recRowHtml).join('') + '</div>';
    } else {
      bodyHtml = (exactCands.length
          ? '<div class="adm-rec-sec">정확 일치 <b>' + num(exactCands.length) + '명</b> <span class="adm-dim">주전공·부전공·추가 가능 악기 코드가 신청 악기와 같은 선생님</span></div>' +
            '<div class="adm-rec-list adm-rec-list-exact">' + exactCands.map(recRowHtml).join('') + '</div>'
          : '<div class="adm-rec-sec">정확 일치 <b>0명</b> <span class="adm-dim">이 조건의 정확 일치 선생님은 없습니다.</span></div>') +
        (nearCands.length
          ? '<div class="adm-rec-sec adm-rec-sec-near">인접 과목 <b>' + num(nearCands.length) + '명</b> <span class="adm-dim">같은 대분류의 다른 악기 또는 이름이 겹치는 악기 — 정확 일치는 아닙니다.</span></div>' +
            '<div class="adm-rec-list adm-rec-list-near">' + nearCands.map(recRowHtml).join('') + '</div>'
          : '');
    }
    return '<div class="adm-rec">' + head + bodyHtml + foot + '</div>';
  }

  async function loadMatch(lessonId, focusNext) {
    const box = document.getElementById('adm-match-block');
    if (!box) return;
    /* 레슨이 바뀌면 직접 검색 상태(검색어·결과)를 비운다 */
    if (matchState.lesson !== Number(lessonId)) {
      matchState.ts = { open: false, q: '', area: '', subject: '', rows: null, loading: false, error: '' };
    }
    matchState.lesson = Number(lessonId);
    matchState.rec = null;
    try {
      const st = await apiRpc('ln_admin_match_state', { p_lesson_no: Number(lessonId) });
      matchState.st = st;
      settleState = null;
      box.innerHTML = matchBlockHtml(st);
      paintSettle();
      if (focusNext) {
        const nx = document.getElementById('adm-next');
        if (nx) nx.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }
    } catch (err) {
      box.innerHTML = '<div class="adm-empty">' + esc(err.message || '매칭 정보를 불러오지 못했습니다.') + '</div>';
    }
  }

  function candById(id) {
    return ((matchState.st || {}).candidates || []).filter((c) => String(c.id) === String(id))[0] || null;
  }

  /* ---------- 선생님 상세 펼치기 · 통합 요약 · 후보 제외 · 단계 되돌리기 (2026-12-15) ---------- */
  /* t_member 한 행을 선생님 번호별로 한 번만 읽어 둔다(읽기 전용).
     후보·추천 응답에 빠져 있는 생년월일·자기소개·학력 구분을 채우는 데만 쓴다. */
  const teacherRowCache = {};
  async function teacherRow(no) {
    if (no == null) return null;
    const key = String(no);
    if (teacherRowCache[key] !== undefined) return teacherRowCache[key];
    try {
      const res = await apiGet('t_member', ['select=' + MEMBER_DETAIL_SELECT, 'm_user_no=eq.' + encodeURIComponent(key), 'limit=1']);
      teacherRowCache[key] = (res.rows && res.rows[0]) || null;
    } catch (e) { teacherRowCache[key] = null; }
    return teacherRowCache[key];
  }
  /* 요약·상세에 필요한 값이 비어 있으면 t_member 값으로 채운 사본을 돌려준다 */
  async function withTeacherExtra(list) {
    return Promise.all((list || []).map(async (c) => {
      if (!c || c.teacher_no == null) return c;
      const r = await teacherRow(c.teacher_no);
      if (!r) return c;
      const m = Object.assign({}, c);
      if (!birthNum(m.birth_year)) { m.birth_year = r.m_birth_year; m.birth_month = r.m_birth_month; m.birth_day = r.m_birth_day; }
      if (!m.sex) m.sex = r.m_sex;
      if (!m.teacher_type) m.teacher_type = r.m_teacher_type;
      if (!m.career) m.career = r.m_career;
      if (!eduCleanOf(m.school)) m.school = r.m_school_2;
      if (!eduCleanOf(m.major)) m.major = r.m_major_2 || r.m_major_1;
      if (!eduCleanOf(m.grad_school)) m.grad_school = r.m_school_3;
      if (!eduCleanOf(m.grad_major)) m.grad_major = r.m_major_3;
      if (!m.days) m.days = r.m_lesson_days;
      if (!m.area) m.area = r.m_introduction;
      if (!m.intro) m.intro = r.m_etc;
      if (!m.verified) m.verified = r.m_verified === true;
      return m;
    }));
  }

  /* 후보·추천 목록에서 바로 펼쳐 보는 선생님 상세 — 학교·전공·경력·연령대·가능 요일·자기소개·연락처 */
  function detailFieldsHtml(obj, r) {
    obj = obj || {};
    const birthSrc = r ? { birth_year: r.m_birth_year, birth_month: r.m_birth_month, birth_day: r.m_birth_day } : obj;
    const b = birthInfo(birthSrc.birth_year, birthSrc.birth_month, birthSrc.birth_day);
    const band = ageBandOf(birthSrc);
    const phone = r
      ? [r.m_cell_1, r.m_cell_2, r.m_cell_3].filter(Boolean).join('-')
      : (obj.phone || obj.apply_phone || '');
    const school = r ? eduCleanOf(r.m_school_2) : eduCleanOf(obj.school);
    const major = r ? (eduCleanOf(r.m_major_2) || eduCleanOf(r.m_major_1)) : eduCleanOf(obj.major);
    const gradSchool = r ? eduCleanOf(r.m_school_3) : eduCleanOf(obj.grad_school);
    const gradMajor = r ? eduCleanOf(r.m_major_3) : eduCleanOf(obj.grad_major);
    const type = API.label(API.TEACHER_TYPE, r ? r.m_teacher_type : obj.teacher_type);
    const careerRaw = r ? r.m_career : obj.career;
    const career = API.label(API.CAREER, careerRaw) || (typeof careerRaw === 'string' ? careerRaw : '');
    const days = (r ? r.m_lesson_days : obj.days) || obj.avail_days || obj.apply_days || '';
    const area = briefText((r ? r.m_introduction : obj.area) || '', 160);
    const intro = (r ? r.m_etc : '') || obj.apply_note || '';
    const verified = r ? r.m_verified === true : !!obj.verified;
    const eduMain = [school, major].filter(Boolean).join(' ');
    const eduGrad = [gradSchool, gradMajor].filter(Boolean).join(' ');
    const rows = [
      ['출신학교', eduMain || type],
      ['학력 구분', eduMain ? type : ''],
      ['대학원', eduGrad],
      ['경력', career],
      ['연령대', [band, b.text].filter(Boolean).join(' · ')],
      ['가능 요일', days],
      ['레슨 가능 지역', area],
      ['연락처', phone],
      ['인증', verified ? '✓ 인증 선생님' : '미인증'],
      ['자기소개', intro],
    ].filter((x) => x[1]);
    return '<dl class="adm-cand-dl">' + rows.map((x) =>
      '<div><dt>' + esc(x[0]) + '</dt><dd>' + esc(x[1]) + '</dd></div>').join('') + '</dl>' +
      (obj.registered === false
        ? '<p class="adm-dim">홈페이지에서 직접 지원한 선생님입니다. 등록 프로필이 없어 지원 내용만 보여 줍니다.</p>'
        : '');
  }

  async function toggleDetail(btn, kind) {
    const id = (btn && btn.dataset.detailKey != null && btn.dataset.detailKey !== '')
      ? btn.dataset.detailKey
      : ((kind === 'rec' || kind === 'ts') ? btn.dataset.tno : btn.dataset.id);
    if (id == null || id === '') return;
    const box = document.getElementById(detailPrefix(kind) + id);
    if (!box) return;
    const open = box.hidden;
    box.hidden = !open;
    /* 이름으로 열든 [상세 보기]로 열든 같은 행의 두 버튼을 같은 상태로 맞춘다 */
    syncDetailToggles(kind, id, open);
    if (open) {
      try { box.scrollIntoView({ behavior: 'smooth', block: 'nearest' }); } catch (e) { /* 스크롤 불가 환경은 무시 */ }
    }
    if (!open || box.dataset.filled === '1') return;
    const obj = kind === 'rec'
      ? ((matchState.rec || {}).candidates || []).filter((c) => String(c.teacher_no) === String(id))[0]
      : kind === 'ts'
        ? ((matchState.ts || {}).rows || []).filter((t) => String(t.teacher_no) === String(id))[0]
        : candById(id);
    box.innerHTML = '<div class="list-loading">불러오는 중…</div>';
    const r = await teacherRow(kind === 'ts' ? Number(id) : (obj && obj.teacher_no));
    box.innerHTML = detailFieldsHtml(obj, r);
    box.dataset.filled = '1';
  }

  function paintPickCount() {
    const el = document.getElementById('adm-pick-count');
    if (!el) return;
    const n = document.querySelectorAll('input[name="adm-pick"]:checked').length;
    el.textContent = n ? '선택한 선생님 ' + n + '명' : '선생님을 체크하면 학부모 전달용 통합 요약을 만들 수 있습니다.';
  }

  /* 후보 목록에서 체크한 선생님 → 학부모 전달용 통합 요약 복사 */
  async function copyPickSummary(btn) {
    const list = Array.from(document.querySelectorAll('input[name="adm-pick"]:checked'))
      .map((x) => candById(x.value)).filter(Boolean);
    if (!list.length) { toastAdmin('통합 요약으로 복사할 선생님을 먼저 체크해 주세요.'); return; }
    if (btn) btn.disabled = true;
    try {
      const filled = await withTeacherExtra(list);
      copyText(parentSummaryMultiText(filled, matchState.st), list.length + '명 통합 요약을 복사했습니다. 학부모님께 그대로 붙여넣어 보내세요.');
    } finally { if (btn) btn.disabled = false; }
  }

  /* 추천 목록에서 체크한 선생님 → 같은 통합 요약 복사 */
  async function copyRecSummary(btn) {
    const rec = (matchState.rec || {}).candidates || [];
    const list = Array.from(document.querySelectorAll('input[name="adm-rec"]:checked'))
      .map((x) => rec.filter((c) => String(c.teacher_no) === String(x.value))[0]).filter(Boolean);
    if (!list.length) { toastAdmin('통합 요약으로 복사할 선생님을 먼저 체크해 주세요.'); return; }
    if (btn) btn.disabled = true;
    try {
      const filled = await withTeacherExtra(list);
      copyText(parentSummaryMultiText(filled, matchState.st), list.length + '명 통합 요약을 복사했습니다. 학부모님께 그대로 붙여넣어 보내세요.');
    } finally { if (btn) btn.disabled = false; }
  }

  /* 후보 제외 — t_match_candidate 행을 지운다(관리자 RLS DELETE).
     매칭 확정·일정·정산이 걸린 후보는 지우지 않고 안내만 한다. */
  async function dropCandidate(id, btn) {
    const c = candById(id);
    if (!c) return;
    if (c.selected || c.deposit_status === '입금확인') {
      toastAdmin('매칭이 확정된 후보는 제외할 수 없습니다. 진행 단계를 먼저 확인해 주세요.');
      return;
    }
    if (c.report_at || c.settled_at) {
      toastAdmin('일정·정산이 입력된 후보는 제외할 수 없습니다.');
      return;
    }
    const who = c.name || c.masked || '이 선생님';
    if (!window.confirm(who + ' 선생님을 후보에서 제외할까요?\n후보 목록에서 빠지고, 이미 보낸 응답 링크도 바로 만료됩니다.' +
      (c.response ? '\n응답 기록(' + c.response + ')도 함께 지워집니다.' : ''))) return;
    if (btn) btn.disabled = true;
    try {
      await apiDelete('ln_match_candidates', 'id=eq.' + Number(c.id));
      toastAdmin(who + ' 선생님을 후보에서 제외했습니다.');
      await loadMatch(matchState.lesson);
    } catch (err) {
      toastAdmin(err.message || '후보에서 제외하지 못했습니다.');
    } finally { if (btn) btn.disabled = false; }
  }

  function prevStageOf(stage) {
    const i = STAGES.indexOf(stageKey(stage || '신규문의'));
    return i > 0 ? STAGES[i - 1] : '';
  }

  /* 이전 단계로 되돌리기 — 링크 생성으로 ‘응답대기’까지 넘어간 걸 되돌린다 */
  async function stageBack(btn) {
    const st = matchState.st || {};
    const cur = (st.lesson || {}).stage || '신규문의';
    const prev = prevStageOf(cur);
    if (!prev) { toastAdmin('이미 첫 단계(신규문의)입니다.'); return; }
    const fixed = ((st.candidates || []).filter((c) => c.selected || c.deposit_status === '입금확인' || c.report_at || c.settled_at)[0]);
    if (['방문상담 예정', '첫수업/정산대기', '완료'].indexOf(stageKey(cur)) >= 0 || fixed) {
      toastAdmin('매칭이 확정되었거나 일정·정산이 진행된 건은 단계를 되돌릴 수 없습니다. 먼저 후보·일정을 정리해 주세요.');
      return;
    }
    if (!window.confirm('진행 단계를 ‘' + stageText(cur) + '’에서 ‘' + stageText(prev) + '’(으)로 되돌릴까요?\n목록·상세의 진행 단계도 함께 바뀝니다.')) return;
    if (btn) btn.disabled = true;
    try {
      await apiRpc('ln_admin_stage', { p_lesson_no: matchState.lesson, p_stage: prev });
      toastAdmin('진행 단계를 ‘' + stageText(prev) + '’(으)로 되돌렸습니다.');
      await loadMatch(matchState.lesson, true);
      const lrow = (state.lesson.all || []).filter((x) => String(x.bd_idx) === String(matchState.lesson))[0];
      if (lrow) { lrow.bd_stage = prev; applyLessonFilters(); }
      syncStageSelect(prev);
    } catch (err) {
      toastAdmin(err.message || '단계를 되돌리지 못했습니다.');
    } finally { if (btn) btn.disabled = false; }
  }

  async function openRecommend(btn) {
    const box = document.getElementById('adm-match-recommend');
    if (!box) return;
    if (btn) btn.disabled = true;
    box.innerHTML = '<div class="list-loading">조건에 맞는 선생님을 찾는 중…</div>';
    try {
      const rec = await apiRpc('ln_admin_recommend', {
        p_lesson_no: matchState.lesson,
        p_include_inactive: includeInactive(),
        p_instrument_mode: includeNear() ? 'near' : 'exact',
        p_region_mode: recRegionMode(),
      });
      matchState.rec = rec;
      box.innerHTML = recommendHtml(rec);
    } catch (err) {
      box.innerHTML = '<div class="adm-empty">' + esc(err.message || '추천을 불러오지 못했습니다.') + '</div>';
    } finally { if (btn) btn.disabled = false; }
  }

  async function createMatchLinks(btn) {
    const ids = Array.from(document.querySelectorAll('input[name="adm-rec"]:checked')).map((x) => Number(x.value));
    if (!ids.length) { toastAdmin('링크를 만들 선생님을 체크해 주세요.'); return; }
    if (btn) btn.disabled = true;
    try {
      await apiRpc('ln_admin_prepare_links', { p_lesson_no: matchState.lesson, p_teacher_nos: ids, p_allow_inactive: includeInactive() });
      toastAdmin(ids.length + '명 응답 링크를 만들었습니다. [카톡 문구+링크]를 복사해 전달해 주세요.');
      await loadMatch(matchState.lesson);
      const lrow = (state.lesson.all || []).filter((x) => String(x.bd_idx) === String(matchState.lesson))[0];
      if (lrow) { lrow.bd_stage = '선생님 응답대기'; applyLessonFilters(); }
      syncStageSelect('선생님 응답대기');
    } catch (err) {
      toastAdmin(err.message || '링크를 만들지 못했습니다.');
    } finally { if (btn) btn.disabled = false; }
  }

  async function selectTeacher(id, btn) {
    const c = candById(id);
    if (!c) return;
    if (!window.confirm((c.name || c.masked) + ' 선생님으로 매칭을 확정할까요?\n확정하면 진행 단계가 ‘방문상담 예정’으로 바뀌고 학부모님·선생님 양쪽 연락처가 바로 공개됩니다.')) return;
    if (btn) btn.disabled = true;
    try {
      const r = await apiRpc('ln_admin_select_teacher', {
        p_lesson_no: matchState.lesson,
        p_teacher_no: c.teacher_no == null ? null : c.teacher_no,
        p_candidate_id: Number(c.id),
      });
      toastAdmin('매칭을 확정했습니다. 3단계의 [선생님 안내 복사]·[학부모 안내 복사]로 문구를 복사해 카톡으로 보내 주세요.');
      await loadMatch(matchState.lesson, true);
      const lrow = (state.lesson.all || []).filter((x) => String(x.bd_idx) === String(matchState.lesson))[0];
      if (lrow) { lrow.bd_stage = (r && r.stage) || '방문상담 예정'; applyLessonFilters(); }
      syncStageSelect((r && r.stage) || '방문상담 예정');
      const box = document.getElementById('adm-match-recommend');
      if (box) box.innerHTML = '';
    } catch (err) {
      toastAdmin(err.message || '매칭을 확정하지 못했습니다.');
    } finally { if (btn) btn.disabled = false; }
  }

  /* RPC 오류 본문(HTTP 400 {"code":…,"message":…})에서 사람이 읽을 문장만 뽑는다 */
  function rpcErrMsg(err, fallback) {
    const raw = String((err && err.message) || '');
    const m = raw.match(/\{[\s\S]*\}/);
    if (m) {
      try {
        const o = JSON.parse(m[0]);
        const t = o.message || o.msg || o.error_description || '';
        if (t) return t;
      } catch (e) { /* JSON 이 아니면 아래로 */ }
    }
    return raw && raw.indexOf('HTTP ') !== 0 ? raw : (fallback || '처리하지 못했습니다.');
  }

  /* 2026-12-18e 매칭 확정 취소 — 정산 전 확정만 되돌린다(정산 완료 건은 [정산 완료 취소] 먼저) */
  async function revertMatch(id, btn) {
    const c = candById(id);
    if (!c) return;
    const who = c.name || c.masked || '이 선생님';
    if (c.settled_at) {
      toastAdmin('정산 완료된 건이라 매칭 확정을 취소할 수 없습니다. [정산 완료 취소]를 먼저 눌러 주세요. (4단계 정산 영역 · 단계·기타 설정)');
      return;
    }
    if (!window.confirm(who + ' 선생님의 매칭 확정을 취소할까요?\n\n· 진행 단계가 ‘선생님 추천중(응답대기)’으로 돌아갑니다.\n· 학부모님·선생님 양쪽 연락처 공개가 닫힙니다(이미 보낸 안내 문구는 되돌릴 수 없습니다).\n· 후보와 선생님 응답 기록은 남아 다시 확정할 수 있습니다.')) return;
    if (btn) btn.disabled = true;
    try {
      const r = await apiRpc('ln_admin_match_revert', {
        p_lesson_no: matchState.lesson, p_candidate_id: Number(c.id), p_reason: null,
      });
      toastAdmin('매칭 확정을 취소했습니다. 진행 단계가 ‘선생님 추천중(응답대기)’으로 돌아갔습니다 — 다른 선생님을 찾거나 다시 확정할 수 있습니다.');
      await loadMatch(matchState.lesson);
      const stage = (r && r.stage) || '선생님 응답대기';
      const lrow = (state.lesson.all || []).filter((x) => String(x.bd_idx) === String(matchState.lesson))[0];
      if (lrow) { lrow.bd_stage = stage; applyLessonFilters(); }
      syncStageSelect(stage);
      calState().rows = [];
    } catch (err) {
      toastAdmin(rpcErrMsg(err, '매칭 확정을 취소하지 못했습니다.'));
    } finally { if (btn) btn.disabled = false; }
  }

  async function settleDone(id, btn) {
    const c = candById(id);
    if (!c) return;
    if (!window.confirm('정산을 완료 처리할까요?\n진행 단계가 ‘완료’로 바뀝니다. 잘못 눌렀다면 [정산 완료 취소]로 되돌릴 수 있습니다.')) return;
    if (btn) btn.disabled = true;
    try {
      const r = await apiRpc('ln_admin_settle_done', {
        p_lesson_no: matchState.lesson, p_candidate_id: Number(c.id), p_note: null,
      });
      toastAdmin('정산을 완료 처리했습니다. (레슨나라 수수료 ' + num(r && r.fee_remaining) + '원)');
      await loadMatch(matchState.lesson, true);
      const lrow = (state.lesson.all || []).filter((x) => String(x.bd_idx) === String(matchState.lesson))[0];
      if (lrow) { lrow.bd_stage = '완료'; applyLessonFilters(); }
      syncStageSelect('완료');
    } catch (err) {
      toastAdmin(err.message || '정산 완료 처리하지 못했습니다.');
    } finally { if (btn) btn.disabled = false; }
  }

  async function settleUndo(id, btn) {
    const c = candById(id);
    if (!c) return;
    if (!window.confirm('정산 완료를 취소하고 ‘첫수업/정산대기’로 되돌릴까요?')) return;
    if (btn) btn.disabled = true;
    try {
      await apiRpc('ln_admin_settle_undo', { p_lesson_no: matchState.lesson, p_candidate_id: Number(c.id) });
      toastAdmin('정산 완료를 취소했습니다. 다시 계산·저장할 수 있습니다.');
      await loadMatch(matchState.lesson, true);
      const lrow = (state.lesson.all || []).filter((x) => String(x.bd_idx) === String(matchState.lesson))[0];
      if (lrow) { lrow.bd_stage = '첫수업/정산대기'; applyLessonFilters(); }
      syncStageSelect('첫수업/정산대기');
    } catch (err) {
      toastAdmin(err.message || '취소하지 못했습니다.');
    } finally { if (btn) btn.disabled = false; }
  }

  async function advanceStage(btn) {
    const st = matchState.st || {};
    const cur = (st.lesson || {}).stage || '신규문의';
    const next = nextStageOf(cur);
    if (!next) { toastAdmin('이미 마지막 단계(완료)입니다.'); return; }
    if (!window.confirm('진행 단계를 ‘' + stageText(cur) + '’에서 ‘' + stageText(next) + '’(으)로 바꿀까요?')) return;
    if (btn) btn.disabled = true;
    try {
      await apiRpc('ln_admin_stage', { p_lesson_no: matchState.lesson, p_stage: next });
      toastAdmin('진행 단계를 ‘' + stageText(next) + '’(으)로 바꿨습니다.');
      await loadMatch(matchState.lesson, true);
      const lrow = (state.lesson.all || []).filter((x) => String(x.bd_idx) === String(matchState.lesson))[0];
      if (lrow) { lrow.bd_stage = next; applyLessonFilters(); }
      syncStageSelect(next);
    } catch (err) {
      toastAdmin(err.message || '단계를 바꾸지 못했습니다.');
    } finally { if (btn) btn.disabled = false; }
  }

  /* ---------- 📅 일정 캘린더 탭 ---------- */
  const CAL_WD = ['일', '월', '화', '수', '목', '금', '토'];
  const pad2 = (n) => (n < 10 ? '0' : '') + n;
  const todayStr = () => { const d = new Date(); return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()); };
  const ymToday = () => { const d = new Date(); return d.getFullYear() + '-' + pad2(d.getMonth() + 1); };
  const dateStr = (y, m, d) => y + '-' + pad2(m) + '-' + pad2(d);
  const wdOf = (dstr) => { const [y, m, d] = dstr.split('-').map(Number); return new Date(y, m - 1, d).getDay(); };
  const koDate = (dstr) => { if (!dstr) return ''; const [y, m, d] = dstr.split('-').map(Number); return m + '/' + d + ' (' + CAL_WD[wdOf(dstr)] + ')'; };

  function calState() {
    if (!state.cal) state.cal = { ym: ymToday(), rows: [], view: 'month', day: '', error: '' };
    return state.cal;
  }

  function calendarPanel() {
    return '<div class="adm-cal-panel" id="adm-cal-panel"><div class="list-loading">일정을 불러오는 중…</div></div>';
  }

  async function loadCalendar(force) {
    const box = document.getElementById('adm-cal-panel');
    if (!box) return;
    const s = calState();
    if (s.rows.length && !force) { paintCalendar(); return; }
    box.innerHTML = '<div class="list-loading">일정을 불러오는 중…</div>';
    try {
      const parts = s.ym.split('-').map(Number);
      const y = parts[0], m = parts[1];
      const last = new Date(y, m, 0).getDate();
      const rows = await apiRpc('ln_admin_schedule_list', { p_from: dateStr(y, m, 1), p_to: dateStr(y, m, last) });
      s.rows = Array.isArray(rows) ? rows : [];
      s.error = '';
    } catch (err) {
      s.rows = [];
      s.error = err.message || '일정을 불러오지 못했습니다.';
    }
    paintCalendar();
  }

  function eventsOn(rows, dstr) {
    const out = [];
    rows.forEach((r) => {
      if (r.consult_date === dstr) out.push({ kind: 'consult', r: r });
      if (r.first_lesson_date === dstr) out.push({ kind: 'lesson', r: r });
    });
    return out.sort((a, b) => (a.kind === b.kind ? 0 : a.kind === 'consult' ? -1 : 1));
  }

  function calEventHtml(ev, short) {
    const who = short ? (ev.r.student_masked || '') : (ev.r.student || ev.r.student_masked || '-');
    const label = ev.kind === 'consult' ? '방문상담' : '첫 수업';
    return '<button class="adm-cal-ev ' + ev.kind + '" type="button" data-admin-action="cal-open" data-id="' + esc(ev.r.lesson_no) + '" ' +
      'title="' + esc(label + ' · ' + (ev.r.student || '') + ' · ' + (ev.r.teacher || '') + ' 선생님') + '">' +
      '<span class="adm-cal-dot"></span>' + esc(who) + '</button>';
  }

  function paintCalendar() {
    const box = document.getElementById('adm-cal-panel');
    if (!box) return;
    const s = calState();
    const parts = s.ym.split('-').map(Number);
    const y = parts[0], m = parts[1];
    const today = todayStr();
    const consultN = s.rows.filter((r) => r.consult_date && r.consult_date.slice(0, 7) === s.ym).length;
    const lessonN = s.rows.filter((r) => r.first_lesson_date && r.first_lesson_date.slice(0, 7) === s.ym).length;

    let grid = CAL_WD.map((d, i) => '<div class="adm-cal-wd' + (i === 0 ? ' sun' : i === 6 ? ' sat' : '') + '">' + d + '</div>').join('');
    const firstWd = new Date(y, m - 1, 1).getDay();
    const days = new Date(y, m, 0).getDate();
    for (let i = 0; i < firstWd; i++) grid += '<div class="adm-cal-cell blank"></div>';
    for (let d = 1; d <= days; d++) {
      const ds = dateStr(y, m, d);
      const evs = eventsOn(s.rows, ds);
      const shown = evs.slice(0, 3);
      grid += '<div class="adm-cal-cell' + (ds === today ? ' today' : '') + (s.day === ds ? ' on' : '') + (evs.length ? ' has' : '') + '" ' +
        'role="button" tabindex="0" data-admin-action="cal-day" data-date="' + ds + '">' +
        '<span class="adm-cal-num">' + d + '</span>' +
        '<span class="adm-cal-evs">' + shown.map((e) => calEventHtml(e, true)).join('') +
          (evs.length > shown.length ? '<span class="adm-cal-more">+' + (evs.length - shown.length) + '</span>' : '') + '</span>' +
        '</div>';
    }
    const tail = (7 - ((firstWd + days) % 7)) % 7;
    for (let i = 0; i < tail; i++) grid += '<div class="adm-cal-cell blank"></div>';

    const dayEvents = s.day ? eventsOn(s.rows, s.day) : [];
    const dayBox = s.day
      ? '<div class="adm-cal-daybox">' +
          '<div class="adm-cal-dayhead"><b>' + esc(koDate(s.day)) + '</b> <span class="adm-dim">' +
            (dayEvents.length ? '일정 ' + dayEvents.length + '건' : '일정 없음') + '</span>' +
            '<button class="btn btn-ghost btn-sm" type="button" data-admin-action="cal-day-close">닫기</button></div>' +
          (dayEvents.length
            ? dayEvents.map((e) => '<div class="adm-cal-dayrow">' +
                '<span class="adm-st ' + (e.kind === 'consult' ? 'adm-ref' : 'adm-done') + '">' + (e.kind === 'consult' ? '방문상담' : '첫 수업') + '</span>' +
                '<b>' + esc(e.r.student || e.r.student_masked || '-') + '</b>' +
                '<span class="adm-dim">' + esc(e.r.teacher || '-') + ' 선생님 · ' + esc(subjText(e.r.subject_1, e.r.kind_1)) +
                  (e.r.sigungu ? ' · ' + esc(e.r.sigungu) : '') + '</span>' +
                '<span class="adm-dim">' + (e.kind === 'consult' && e.r.consult_time ? esc(e.r.consult_time) : '') + '</span>' +
                '<button class="btn btn-ghost btn-sm" type="button" data-admin-action="cal-open" data-id="' + esc(e.r.lesson_no) + '">상세 보기</button>' +
              '</div>').join('')
            : '<p class="adm-dim">이 날은 등록된 일정이 없습니다.</p>') +
        '</div>'
      : '';

    const listBox = '<div class="adm-cal-list">' +
      '<div class="adm-cal-listrow head"><span>방문상담</span><span>첫 수업</span><span>학생</span><span>선생님</span><span>과목·지역</span><span></span></div>' +
      (s.rows.length ? s.rows.map((r) => '<div class="adm-cal-listrow">' +
          '<span class="adm-mono">' + esc(r.consult_date ? koDate(r.consult_date) : '-') + (r.consult_time ? ' ' + esc(r.consult_time) : '') + '</span>' +
          '<span class="adm-mono">' + esc(r.first_lesson_date ? koDate(r.first_lesson_date) : '-') + '</span>' +
          '<span class="adm-name">' + esc(r.student || '-') + '</span>' +
          '<span>' + esc(r.teacher || '-') + '</span>' +
          '<span class="adm-addr">' + esc(subjText(r.subject_1, r.kind_1)) + (r.sigungu ? ' · ' + esc(r.sigungu) : '') + '</span>' +
          '<span><button class="btn btn-ghost btn-sm" type="button" data-admin-action="cal-open" data-id="' + esc(r.lesson_no) + '">상세</button></span>' +
        '</div>').join('') : '<div class="adm-empty">이 달에 등록된 일정이 없습니다. 선생님이 #/respond 3단계에서 일정을 입력하거나, 레슨 상세의 [일정 입력]에서 직접 넣을 수 있습니다.</div>') +
      '</div>';

    box.innerHTML = '<div class="adm-cal-head">' +
        '<div class="adm-cal-title">' +
          '<button class="adm-cal-nav" type="button" data-admin-action="cal-prev" aria-label="이전 달">‹</button>' +
          '<b>' + y + '년 ' + m + '월</b>' +
          '<button class="adm-cal-nav" type="button" data-admin-action="cal-next" aria-label="다음 달">›</button>' +
          '<button class="btn btn-ghost btn-sm" type="button" data-admin-action="cal-today">이번 달</button>' +
        '</div>' +
        '<div class="adm-cal-actions">' +
          '<span class="adm-cal-count">방문상담 <b>' + consultN + '</b> · 첫 수업 <b>' + lessonN + '</b></span>' +
          '<button class="btn btn-ghost btn-sm" type="button" data-admin-action="cal-view" data-view="' + (s.view === 'month' ? 'list' : 'month') + '">' +
            (s.view === 'month' ? '목록 보기' : '달력 보기') + '</button>' +
          '<button class="btn btn-ghost btn-sm" type="button" data-admin-action="cal-refresh">새로고침</button>' +
        '</div>' +
      '</div>' +
      '<div class="adm-cal-legend"><span class="adm-cal-key consult">방문상담</span><span class="adm-cal-key lesson">첫 수업</span>' +
        '<span class="adm-dim">일정을 누르면 해당 레슨 상세로 이동합니다.</span></div>' +
      (s.error ? '<div class="adm-empty">' + esc(s.error) + '</div>'
        : s.view === 'month' ? '<div class="adm-cal-scroll"><div class="adm-cal">' + grid + '</div></div>' + dayBox : listBox);
  }

  function calShift(delta) {
    const s = calState();
    const parts = s.ym.split('-').map(Number);
    const d = new Date(parts[0], parts[1] - 1 + delta, 1);
    s.ym = d.getFullYear() + '-' + pad2(d.getMonth() + 1);
    s.day = '';
    s.rows = [];
    loadCalendar(true);
  }

  function openLessonFromCalendar(lessonNo) {
    const id = Number(lessonNo);
    if (!id) return;
    switchTab('lessons');
    setTimeout(() => { openLesson(id); }, 220);
  }

  /* ---------- 매칭·설정 탭 ---------- */
  function matchPanel() {
    return '<div class="adm-match-panel" id="adm-match-panel"><div class="list-loading">설정을 불러오는 중…</div></div>';
  }

  async function loadMatchPanel() {
    const box = document.getElementById('adm-match-panel');
    if (!box) return;
    try {
      const v = await apiRpc('ln_admin_settings_get', {});
      settingsState = v || {};
      box.innerHTML = settingsHtml(settingsState);
      apiGet('t_member', ['select=m_user_no', 'limit=1', 'm_lesson_yn=eq.0', 'm_subject_1=not.is.null', 'm_teacher_type=not.is.null']).then((r) => {
        const el = document.getElementById('adm-csv-inactive-n');
        if (el) el.textContent = ' (' + num(r.total) + '명)';
      }).catch(() => {});
    } catch (err) {
      box.innerHTML = '<div class="adm-empty">' + esc(err.message || '설정을 불러오지 못했습니다.') + '</div>';
    }
  }

  function settingsHtml(v) {
    const rate = v.fee_rate == null ? 50 : v.fee_rate;
    return '<div class="adm-detail card adm-settings">' +
      '<div class="adm-detail-head"><div><span class="adm-detail-kicker">매칭 설정</span><h2>매칭 수수료 · 정산</h2>' +
        '<p>여기 값은 선생님·학부모 링크 화면과 정산 계산에 바로 반영됩니다. 매칭 확정 시 양쪽 연락처가 공개되고, 비용은 레슨 성사 후 정산합니다(선입금 없음).</p></div></div>' +
      '<div class="adm-edit-grid">' +
        '<label class="adm-ef"><span>매칭 수수료율 (첫 달 레슨비의 %)</span><input class="input" id="adm-set-rate" type="number" min="0" max="100" step="5" value="' + esc(rate) + '" /></label>' +
      '</div>' +
      '<p class="adm-fhint">이 수수료율은 정산 계산기의 기본 매칭 수수료율로 적용됩니다.</p>' +
      '<div class="adm-edit-actions"><button class="btn btn-primary btn-sm" type="button" data-admin-action="settings-save">설정 저장</button></div>' +
      '</div>' +
      '<div class="adm-detail card">' +
        '<div class="adm-detail-head"><div><span class="adm-detail-kicker">선생님 프로필 현행화</span><h2>미확인·비활성 선생님 정리</h2>' +
          '<p>오래 활동 기록이 없는 선생님(미확인)과 공개 목록에 없는 예전 선생님 계정(<span class="adm-inactive-n">' + esc(inactiveText()) + '</span>)의 현행화 링크를 CSV로 내려 카카오톡·문자로 직접 전달하세요. 링크는 자동 발송되지 않습니다. 비활성 선생님이 링크에서 [저장하고 계속 활동하기]를 누르면 다시 공개 목록에 노출됩니다.</p></div></div>' +
        '<div class="adm-edit-actions">' +
          '<button class="btn btn-soft btn-sm" type="button" data-admin-action="teacher-csv" data-status="미확인">미확인 선생님 링크 CSV</button>' +
          '<button class="btn btn-soft btn-sm" type="button" data-admin-action="teacher-csv" data-status="비활성">비활성 선생님 링크 CSV<span id="adm-csv-inactive-n"></span></button>' +
          '<button class="btn btn-ghost btn-sm" type="button" data-admin-action="teacher-csv" data-status="활성">활성 선생님 링크 CSV</button>' +
          '<button class="btn btn-ghost btn-sm" type="button" data-admin-action="teacher-csv" data-status="휴식">휴식 선생님 링크 CSV</button>' +
        '</div>' +
        '<p class="adm-fhint">CSV에는 선생님 이름·연락처·레슨 가능 지역·현행화 링크가 들어 있습니다. 외부에 공유하지 마세요.</p>' +
      '</div>' +
      '<div class="adm-detail card">' +
        '<div class="adm-detail-head"><div><span class="adm-detail-kicker">진행 단계</span><h2>레슨 진행 파이프라인 ' + STAGES.length + '단계</h2></div></div>' +
        '<p class="adm-content">' + STAGES.map((st, i) => (i + 1) + '. ' + esc(stageText(st))).join(' → ') + '</p>' +
        '<p class="adm-fhint">선생님 응답(가능) → 선택대기, 매칭 확정(연락처 연결) → 방문상담 예정, 일정 입력 → 첫수업/정산대기 로 자동 전환됩니다.</p>' +
      '</div>';
  }

  async function saveSettings(btn) {
    /* 수수료율만 보낸다. 기존 설정값(예치금·계좌 키)은 DB에서 병합되어 그대로 남지만 화면·계산에는 쓰지 않는다. */
    const val = {
      fee_rate: Number((document.getElementById('adm-set-rate') || {}).value || 0),
    };
    if (btn) btn.disabled = true;
    try {
      const r = await apiRpc('ln_admin_settings_set', { p_value: val });
      settingsState = r;
      toastAdmin('설정을 저장했습니다.');
      loadMatchPanel();
    } catch (err) {
      toastAdmin(err.message || '설정을 저장하지 못했습니다.');
    } finally { if (btn) btn.disabled = false; }
  }

  function csvCell(v) { return '"' + String(v == null ? '' : v).replace(/"/g, '""') + '"'; }

  async function exportTeacherCsv(status, btn) {
    const st = status || '미확인';
    if (btn) btn.disabled = true;
    try {
      const rows = await apiRpc('ln_admin_profile_tokens', { p_status: st });
      const list = Array.isArray(rows) ? rows : [];
      if (!list.length) { toastAdmin('해당 상태의 선생님이 없습니다.'); return; }
      const head = ['선생님번호', '이름', '공개표시', '연락처', '과목', '세부악기', '생년월일', '나이', '레슨가능지역', '상태', '현행화링크'];
      const lines = [head.map(csvCell).join(',')];
      list.forEach((t) => {
        const b = birthOfCand(t);
        lines.push([t.teacher_no, t.name, t.masked, t.phone, API.subjectLabel(t.subject_1), t.instrument || API.kindLabel(t.subject_1, t.kind_1), b.date, b.text, t.area, t.status, linkFor('profile-update', t.token)].map(csvCell).join(','));
      });
      const blob = new Blob(['\ufeff' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      const d = new Date();
      const stamp = '' + d.getFullYear() + String(d.getMonth() + 1).padStart(2, '0') + String(d.getDate()).padStart(2, '0');
      a.href = url; a.download = 'lessonnara_teachers_' + st + '_' + stamp + '.csv';
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 4000);
      toastAdmin(st + ' 선생님 ' + list.length + '명 링크 CSV를 내려받았습니다.');
    } catch (err) {
      toastAdmin(err.message || 'CSV를 만들지 못했습니다.');
    } finally { if (btn) btn.disabled = false; }
  }

  /* 프로필 현행화 토큰은 한 번 받아 두고 재사용한다(복사·문자 버튼이 같은 링크를 쓴다). */
  let profileTokenCache = {};
  async function ensureProfileToken(teacherNo) {
    const key = String(teacherNo);
    if (profileTokenCache[key] && profileTokenCache[key].token) return profileTokenCache[key];
    const t = await apiRpc('ln_admin_profile_token', { p_teacher_no: Number(teacherNo) });
    if (t && t.token) profileTokenCache[key] = t;
    return (t && t.token) ? t : null;
  }

  /* [본인확인 잠금 해제] — 5회 오입력으로 잠긴 현행화 링크를 바로 풀어 준다 */
  async function unlockProfileGate(teacherNo, btn) {
    if (btn) btn.disabled = true;
    try {
      await apiRpc('ln_admin_profile_unlock', { p_teacher_no: Number(teacherNo) });
      delete profileTokenCache[String(teacherNo)];
      toastAdmin('본인확인 잠금을 해제했습니다. 선생님이 바로 다시 시도할 수 있습니다.');
      await openTeacher(teacherNo, { scroll: false, history: false });
    } catch (err) {
      toastAdmin(err.message || '잠금을 해제하지 못했습니다.');
      if (btn) btn.disabled = false;
    }
  }

  /* [문구 복사] — 기본 안내형 */
  async function copyProfileMessage(teacherNo, btn) {
    if (btn) btn.disabled = true;
    try {
      const t = await ensureProfileToken(teacherNo);
      if (!t) throw new Error('현행화 링크를 만들지 못했습니다.');
      copyText(profileUpdateText(t), '현행화 기본 안내형 문구+링크를 복사했습니다. 카카오톡·문자에 붙여넣어 보내 주세요.');
    } catch (err) {
      toastAdmin(err.message || '현행화 문구를 만들지 못했습니다.');
    } finally { if (btn) btn.disabled = false; }
  }

  /* [문자 보내기] — 선생님 상세에서는 제거(2026-12-15). 현행화·인증 요청은 카톡 문구 복사만 쓴다. */

  async function copyVerifyRequest(teacherNo, btn) {
    if (btn) btn.disabled = true;
    try {
      const t = await ensureProfileToken(teacherNo);
      if (!t || !t.token) throw new Error('현행화 링크를 만들지 못했습니다.');
      copyText(verifyRequestText(t), '인증 요청 문구+링크를 복사했습니다. 카카오톡·문자에 붙여넣어 보내 주세요.');
    } catch (err) {
      toastAdmin(err.message || '인증 요청 문구를 만들지 못했습니다.');
    } finally { if (btn) btn.disabled = false; }
  }

  async function setTeacherStatus(teacherNo, btn) {
    const el = document.getElementById('adm-t-status');
    const val = el ? el.value : '';
    if (!val) return;
    if (btn) btn.disabled = true;
    try {
      await apiRpc('ln_admin_teacher_status', { p_teacher_no: Number(teacherNo), p_status: val });
      toastAdmin('선생님 상태를 ‘' + val + '’(으)로 저장했습니다.');
      await loadTeachers(true);
      openTeacher(teacherNo, { history: false });
    } catch (err) {
      toastAdmin(err.message || '상태를 저장하지 못했습니다.');
    } finally { if (btn) btn.disabled = false; }
  }

  /* ================= 월 매출 (2026-12-06) =================
     성사된 매칭 1건 = 매출 1건.
       · 총 레슨비 = 첫 달 레슨비(monthly_fee) 합계
       · 레슨나라 수수료 = fee_remaining 합계 (첫 달 레슨비 보관 후 첫 수업 확인 정산분)
       · 입금 완료 = fee_settled_at 있음 / 정산 대기 = 그 밖
     월 귀속은 DB(ln_admin_sales_month)에서 정산 완료일(없으면 매칭 확정일)로 정합니다. */
  function kstNowMonth() {
    const t = kstToday();
    return { year: t.y, month: t.m };
  }
  function monthKey(y, m) { return y + '-' + ('0' + m).slice(-2); }
  function monthLabel(y, m) { return y + '년 ' + m + '월'; }
  function shiftMonth(y, m, delta) {
    const d = new Date(y, m - 1 + delta, 1);
    return { year: d.getFullYear(), month: d.getMonth() + 1 };
  }
  function monthOptionsHtml(sel) {
    const now = kstNowMonth();
    const out = [];
    let y = now.year, m = now.month;
    for (let i = 0; i < 24; i++) {
      out.push(optionHtml(monthKey(y, m), monthLabel(y, m), sel));
      const prev = shiftMonth(y, m, -1);
      y = prev.year; m = prev.month;
    }
    /* 자료가 있는 달이 더 앞서 있어도 고를 수 있게 */
    const extra = shiftMonth(now.year, now.month, 1);
    if (monthKey(extra.year, extra.month) === sel) out.unshift(optionHtml(monthKey(extra.year, extra.month), monthLabel(extra.year, extra.month), sel));
    if (!out.some((x) => x.indexOf('value="' + sel + '"') >= 0)) {
      out.push(optionHtml(sel, monthLabel(Number(sel.slice(0, 4)), Number(sel.slice(5, 7))), sel));
    }
    return out.join('');
  }
  function salesIfNeeded() {
    if (!state.sales) {
      const now = kstNowMonth();
      state.sales = { year: now.year, month: now.month, includeExcluded: false, data: null, loading: false, error: '' };
    }
    return state.sales;
  }
  function money(v) { const n = Number(v || 0); return num(n) + '원'; }
  function salesRegion(addr) {
    const toks = String(addr || '').trim().split(/\s+/);
    for (let i = 0; i < toks.length; i++) {
      if (/(시|군|구)$/.test(toks[i]) && toks[i].length <= 8) return toks[i];
    }
    return toks[0] || '';
  }
  function salesInstrument(r) {
    const names = API.parseNames(r.etc_data);
    return names.subject_name1 || API.instrumentLabel(r.subject_1, r.subject_kind_1) || '과목 미기재';
  }

  function salesPanel() {
    const s = salesIfNeeded();
    return '<div class="adm-filter-card">' +
      '<div class="adm-sales-nav">' +
        '<button class="btn btn-ghost btn-sm" type="button" data-admin-action="sales-prev" aria-label="이전 달">‹ 이전 달</button>' +
        '<select class="input adm-select adm-sales-monthsel" id="adm-sales-month" aria-label="조회 월">' + monthOptionsHtml(monthKey(s.year, s.month)) + '</select>' +
        '<button class="btn btn-ghost btn-sm" type="button" data-admin-action="sales-next" aria-label="다음 달">다음 달 ›</button>' +
        '<label class="adm-check"><input type="checkbox" id="adm-sales-incl"' + (s.includeExcluded ? ' checked' : '') + ' /> <span>제외한 건도 보기</span></label>' +
        '<button class="btn btn-soft btn-sm" type="button" data-admin-action="sales-refresh">↻ 새로고침</button>' +
      '</div>' +
      '<p class="adm-fhint" style="margin:8px 0 0">정산 완료일(아직 입금 전이면 매칭 확정일) 기준 월별 매출입니다. 레슨 신청·매칭 데이터는 지우지 않고, [×] 는 이 달 매출 집계에서만 뺍니다.<br />표의 <b>정산 상태</b> 배지를 누르면 <b>정산 대기 ↔ 입금 완료</b>로 바로 바뀌고(잘못 눌렀으면 다시 눌러 되돌림), 위 합계도 함께 다시 계산됩니다.</p>' +
    '</div>' +
      '<div class="adm-summary adm-sales-sum" id="adm-sales-sum">' +
        salesCard('총 레슨비', 'tuition', '성사된 레슨의 첫 달 레슨비 합계') +
        salesCard('레슨나라 입금액', 'net', '레슨나라 수수료 합계 (첫 달 보관분)') +
        salesCard('입금 완료', 'settled', '정산까지 끝난 건') +
        salesCard('정산 대기', 'pending', '성사 후 정산 전') +
      '</div>' +
      '<p class="adm-note">성사 <b id="adm-sales-count">–</b>건 <span class="adm-dim" id="adm-sales-sub"></span></p>' +
      '<div class="adm-list" id="adm-sales-list"><div class="list-loading">불러오는 중…</div></div>';
  }
  function salesCard(label, key, hint) {
    return '<div class="adm-card"><span class="adm-card-label">' + esc(label) + '</span>' +
      '<b class="adm-card-value" id="adm-sales-' + key + '">–</b>' +
      '<span class="adm-card-hint" id="adm-sales-' + key + '-hint">' + esc(hint) + '</span></div>';
  }

  async function loadSales(force) {
    const s = salesIfNeeded();
    const list = document.getElementById('adm-sales-list');
    if (!list) return;
    if (s.data && !force) { paintSales(); return; }
    s.loading = true;
    s.error = '';
    list.innerHTML = '<div class="list-loading">불러오는 중…</div>';
    try {
      const out = await apiRpc('ln_admin_sales_month', {
        p_year: s.year, p_month: s.month, p_include_excluded: !!s.includeExcluded,
      });
      s.data = out || null;
      if (s.data && s.data.year && s.data.month) { s.year = Number(s.data.year); s.month = Number(s.data.month); }
      paintSales();
    } catch (err) {
      list.innerHTML = '<div class="adm-empty">' + esc(err.message || '매출을 불러오지 못했습니다.') + '</div>';
    } finally { s.loading = false; }
  }

  /* 정산 상태 셀 — 표 안에서 바로 토글한다.
     · 제외 행·정산 금액이 없는 ‘계산 전’ 행은 누를 수 없는 배지로 둔다(실수 토글 방지).
     · 눌린 버튼은 data-settled 로 현재 상태를 들고 있어 ‘다시 누르면 되돌리기’가 된다. */
  function salesSettleable(r) {
    return !r.excluded && !!r.calculated && Number(r.tuition || 0) > 0;
  }
  function salesStatusCell(r) {
    if (r.excluded) {
      return '<span class="adm-st adm-mute">제외</span>' + (r.exclude_reason
        ? '<span class="adm-dim" style="display:block;font-size:11px">' + esc(r.exclude_reason) + '</span>' : '');
    }
    if (!salesSettleable(r)) {
      return '<span class="adm-st adm-mute" title="정산 계산기에서 첫 달 레슨비와 수수료를 먼저 저장하면 바로 바꿀 수 있습니다">계산 전</span>';
    }
    const settled = !!r.settled;
    const label = settled ? '입금 완료' : '정산 대기';
    const next = settled ? '정산 대기' : '입금 완료';
    return '<button class="adm-st ' + (settled ? 'adm-done' : 'adm-wait') + ' adm-settle-toggle" type="button"' +
      ' data-admin-action="sales-settle" data-id="' + esc(r.candidate_id) + '" data-lesson="' + esc(r.lesson_no) + '"' +
      ' data-settled="' + (settled ? '1' : '0') + '" aria-pressed="' + (settled ? 'true' : 'false') + '"' +
      ' aria-label="#' + esc(r.lesson_no) + ' 정산 상태 ' + label + ' — 누르면 ' + next + '(으)로 바꿉니다"' +
      ' title="누르면 ' + next + '(으)로 바꿉니다">' + label +
      '<span class="adm-settle-swap" aria-hidden="true">⇄</span></button>' +
      (settled && r.settled_at
        ? '<span class="adm-dim" style="display:block;font-size:11px">' + esc(r.settled_at) + '</span>'
        : '<span class="adm-dim adm-settle-hint" style="display:block;font-size:11px">누르면 입금 완료</span>');
  }

  function paintSales() {
    const s = salesIfNeeded();
    const list = document.getElementById('adm-sales-list');
    if (!list) return;
    const msel = document.getElementById('adm-sales-month');
    if (msel) {
      const k = monthKey(s.year, s.month);
      if ([].slice.call(msel.options).every(function (o) { return o.value !== k; })) {
        msel.innerHTML = monthOptionsHtml(k);
      }
      msel.value = k;
    }
    const d = s.data || {};
    const t = d.totals || {};
    const set = (id, v) => { const el = document.getElementById(id); if (el) el.textContent = v; };
    set('adm-sales-tuition', money(t.tuition_sum));
    set('adm-sales-tuition-hint', '성사 ' + num(t.lesson_count) + '건 · 첫 달 레슨비 합계');
    set('adm-sales-net', money(t.net_sum));
    set('adm-sales-net-hint', '레슨나라 수수료 합계 (첫 달 보관분)');
    set('adm-sales-settled', num(t.settled_count) + '건');
    set('adm-sales-settled-hint', money(t.settled_amount) + ' 입금');
    set('adm-sales-pending', num(t.pending_count) + '건');
    set('adm-sales-pending-hint', money(t.pending_amount) + ' 정산 전');
    const cnt = document.getElementById('adm-sales-count');
    if (cnt) cnt.textContent = num(t.lesson_count);
    const sub = document.getElementById('adm-sales-sub');
    if (sub) {
      const bits = [];
      if (s.includeExcluded) bits.push('표시 ' + num((d.rows || []).length) + '건(제외 포함)');
      if (t.uncalculated_count) bits.push('정산 계산 전 ' + num(t.uncalculated_count) + '건');
      if (t.excluded_count) bits.push('집계 제외 ' + num(t.excluded_count) + '건');
      sub.textContent = bits.length ? '· ' + bits.join(' · ') : '';
    }
    const rows = d.rows || [];
    if (!rows.length) {
      list.innerHTML = '<div class="adm-empty">이 달 매출로 잡히는 성사 건이 없습니다.' +
        (s.includeExcluded ? '' : ' (제외한 건은 ‘제외한 건도 보기’로 확인할 수 있습니다.)') + '</div>';
      return;
    }
    list.innerHTML = '<div class="adm-row adm-row-head adm-row-sales">' +
        '<span>신청번호</span><span>학부모 · 지역</span><span>악기</span><span>선생님</span>' +
        '<span>총 레슨비</span><span>레슨나라 입금액</span><span>정산 상태</span><span>제외</span>' +
      '</div>' + rows.map((r) => {
      const status = salesStatusCell(r);
      return '<div class="adm-row adm-row-sales' + (r.excluded ? ' is-excluded' : '') + '">' +
        '<span class="adm-mono">#' + esc(r.lesson_no) + '</span>' +
        '<span class="adm-cell2"><b>' + esc(dash(r.parent)) + '</b><span>' + esc(salesRegion(r.addr) || '-') + '</span></span>' +
        '<span>' + esc(salesInstrument(r)) + '</span>' +
        '<span>' + esc(dash(r.teacher_name)) + (r.teacher_no ? ' <span class="adm-dim" style="font-size:11px">#' + esc(r.teacher_no) + '</span>' : '') + '</span>' +
        '<span class="adm-mono">' + money(r.tuition) + '</span>' +
        '<span class="adm-mono"><b>' + money(r.net) + '</b></span>' +
        '<span>' + status + '</span>' +
        '<span class="adm-rowselcell">' + (r.excluded
          ? '<button class="btn btn-ghost btn-sm adm-approve" type="button" data-admin-action="sales-restore" data-id="' + esc(r.candidate_id) + '" data-lesson="' + esc(r.lesson_no) + '">되살리기</button>'
          : '<button class="btn btn-ghost btn-sm adm-approve adm-danger" type="button" data-admin-action="sales-exclude" data-id="' + esc(r.candidate_id) + '" data-lesson="' + esc(r.lesson_no) + '" aria-label="#' + esc(r.lesson_no) + ' 매출 집계에서 제외">× 제외</button>') +
        '</span></div>';
    }).join('');
  }

  async function setSalesExcluded(lessonNo, candidateId, exclude, btn) {
    if (btn) btn.disabled = true;
    try {
      await apiRpc('ln_admin_sales_exclude', {
        p_lesson_no: Number(lessonNo),
        p_candidate_id: candidateId ? Number(candidateId) : null,
        p_exclude: !!exclude,
        p_note: exclude ? '관리자 제외' : null,
      });
      toastAdmin(exclude ? '이 달 매출 집계에서 제외했습니다. (레슨 신청은 그대로)' : '매출 집계에 다시 넣었습니다.');
      await loadSales(true);
    } catch (err) {
      toastAdmin(err.message || '적용하지 못했습니다.');
      if (btn) btn.disabled = false;
    }
  }

  /* 표 안 정산 상태 토글 — 실수해도 다시 눌러 되돌린다.
     · 정산 대기 → 입금 완료: ln_admin_settle_done (오늘 날짜가 정산 완료일로 기록)
     · 입금 완료 → 정산 대기: ln_admin_settle_undo
     · 바꾼 뒤에는 이 달 매출(합계 카드 + 목록)을 그대로 다시 불러와 즉시 반영한다. */
  async function toggleSalesSettled(lessonNo, candidateId, wasSettled, btn) {
    if (btn) btn.disabled = true;
    const s = salesIfNeeded();
    try {
      if (wasSettled) {
        await apiRpc('ln_admin_settle_undo', {
          p_lesson_no: Number(lessonNo),
          p_candidate_id: candidateId ? Number(candidateId) : null,
        });
      } else {
        await apiRpc('ln_admin_settle_done', {
          p_lesson_no: Number(lessonNo),
          p_candidate_id: candidateId ? Number(candidateId) : null,
          p_note: null,
        });
      }
      /* 레슨 신청 관리 탭에 이미 불러 둔 행이 있으면 진행 단계도 같이 맞춰 둔다 */
      const lrow = (state.lesson.all || []).filter((x) => String(x.bd_idx) === String(lessonNo))[0];
      if (lrow) { lrow.bd_stage = wasSettled ? '첫수업/정산대기' : '완료'; applyLessonFilters(); }
      await loadSales(true);
      const d = s.data || {};
      const rows = d.rows || [];
      const stillHere = rows.some((r) => String(r.candidate_id) === String(candidateId) && !r.excluded);
      const now = kstNowMonth();
      if (wasSettled) {
        toastAdmin(stillHere
          ? '정산 대기로 되돌렸습니다. 다시 누르면 입금 완료로 바뀝니다.'
          : '정산 대기로 되돌렸습니다. 매출이 매칭 확정한 달로 돌아가 이 달 목록에서는 빠졌습니다.');
      } else {
        toastAdmin(stillHere
          ? '입금 완료로 바꿨습니다. 다시 누르면 정산 대기로 되돌릴 수 있습니다.'
          : '입금 완료로 바꿨습니다. 정산 완료일 기준으로 ' + monthLabel(now.year, now.month) + ' 매출로 옮겨졌습니다.');
      }
    } catch (err) {
      toastAdmin(err.message || '정산 상태를 바꾸지 못했습니다.');
      if (btn) btn.disabled = false;
    }
  }

  /* ---------- events ---------- */
  function current(kind) { return state[kind]; }

  document.addEventListener('submit', (e) => {
    const editForm = e.target.closest('#adm-lesson-edit-form');
    if (editForm) {
      e.preventDefault();
      saveLessonEdit(editForm, document.getElementById('adm-edit-save'));
      return;
    }
    const form = e.target.closest('#adm-login-form');
    if (!form) return;
    e.preventDefault();
    const email = (form.querySelector('#adm-email').value || '').trim();
    const pw = form.querySelector('#adm-pw').value || '';
    /* ‘아이디 저장’ 체크 시에만 이메일을 남긴다(비밀번호는 저장하지 않음) */
    state.loginEmail = email;
    const saveEl = form.querySelector('#adm-save-id');
    setSavedEmail(saveEl && saveEl.checked ? email : '');
    const btn = form.querySelector('#adm-login-btn');
    if (btn) { btn.disabled = true; btn.textContent = '로그인 중…'; }
    state.error = '';
    login(email, pw).then(() => {
      renderRoot();
      toastAdmin('관리자로 로그인했습니다.');
      notifySessionChange();
    }).catch((err) => {
      state.error = err.message || '로그인에 실패했습니다.';
      const box = document.getElementById('admin-root');
      if (box) box.innerHTML = loginHtml();
    });
  });

  const T_FILTER_IDS = {
    'adm-t-statusf': 'status',
    'adm-t-sex': 'sex', 'adm-t-subject': 'subject', 'adm-t-kind': 'kind', 'adm-t-sido': 'sido',
    'adm-t-sigungu': 'sigungu', 'adm-t-verified': 'verified', 'adm-t-prof': 'prof', 'adm-t-career': 'career',
    'adm-t-edu': 'edu', 'adm-t-target': 'target',
  };
  const L_FILTER_IDS = {
    'adm-l-sex': 'sex', 'adm-l-subject': 'subject', 'adm-l-kind': 'kind', 'adm-l-sido': 'sido', 'adm-l-sigungu': 'sigungu',
  };
  function refreshKind(kind) {
    const el = document.getElementById(kind === 'teacher' ? 'adm-t-kind' : 'adm-l-kind');
    if (!el) return;
    el.innerHTML = kindOptionsInner(state[kind].subject, state[kind].kind);
    el.value = state[kind].kind || '';
  }
  function refreshSigungu(kind) {
    const el = document.getElementById(kind === 'teacher' ? 'adm-t-sigungu' : 'adm-l-sigungu');
    if (!el) return;
    el.innerHTML = sigunguOptionsInner(kind);
    el.disabled = !state[kind].sido;
    el.value = state[kind].sigungu || '';
  }

  document.addEventListener('change', (e) => {
    const el = e.target;
    if (el.name === 'adm-pick') { paintPickCount(); return; }
    /* 2027-01-02 — 추천 옵션(인접 과목 포함·지역 범위·비활성 포함)을 바꾸면 이미 뜬 추천을 같은 레슨으로 바로 다시 받아 온다 */
    if (el.id === 'adm-rec-near' || el.id === 'adm-rec-region' || el.id === 'adm-rec-inactive') {
      if (matchState.rec) openRecommend(null);
      return;
    }
    if (el.id === 'adm-save-id') {
      if (!el.checked) setSavedEmail('');
      else {
        const em = ((document.getElementById('adm-email') || {}).value || '').trim();
        if (em) setSavedEmail(em);
      }
      return;
    }
    if (el.id === 'adm-settle-rate') {
      readSettle(); paintSettle(); return;
    }
    if (el.id === 'adm-e-subject1' || el.id === 'adm-e-subject2') {      const n = el.id === 'adm-e-subject1' ? '1' : '2';
      const box = document.getElementById('adm-e-kind' + n);
      if (box) {
        /* 과목을 바꾸면 이전 악기 코드는 다른 악기로 잘못 매칭될 수 있어 비웁니다. */
        box.innerHTML = editKindOptions(el.value, '');
        box.disabled = !Number(el.value);
        box.value = '';
      }
      return;
    }
    if (el.id === 'adm-lesson-status') {
      state.lesson.status = el.value;
      applyLessonFilters(true);
      return;
    }
    if (L_FILTER_IDS[el.id]) {
      const s = state.lesson;
      s[L_FILTER_IDS[el.id]] = el.value;
      if (el.id === 'adm-l-sido') { s.sigungu = ''; refreshSigungu('lesson'); }
      if (el.id === 'adm-l-subject') { s.kind = ''; refreshKind('lesson'); }
      applyLessonFilters(true);
      return;
    }
    if (el.id === 'adm-te-subject') {
      const box = document.getElementById('adm-te-kind');
      if (box) { box.innerHTML = editKindOptions(el.value, ''); box.value = ''; }
      return;
    }
    if (el.id === 'adm-te-byear' || el.id === 'adm-te-bmonth') {
      const y = birthNum((document.getElementById('adm-te-byear') || {}).value);
      const m = birthNum((document.getElementById('adm-te-bmonth') || {}).value);
      const dEl = document.getElementById('adm-te-bday');
      if (dEl) {
        const cur = birthNum(dEl.value);
        const max = m ? new Date(y || 2000, m, 0).getDate() : 31;
        dEl.innerHTML = dayOptionsHtml(max, cur && cur <= max ? cur : 0);
      }
      return;
    }
    if (T_FILTER_IDS[el.id]) {
      const s = state.teacher;
      s[T_FILTER_IDS[el.id]] = el.value;
      if (el.id === 'adm-t-sido') { s.sigungu = ''; refreshSigungu('teacher'); }
      if (el.id === 'adm-t-subject') { s.kind = ''; refreshKind('teacher'); }
      applyTeacherFilters(true);
      return;
    }
    if (el.id === 'adm-t-broad') {
      state.teacher.includeBroad = !!el.checked;
      applyTeacherFilters(true);
      return;
    }
    if (el.id === 'adm-sales-month') {
      const s = salesIfNeeded();
      const bits = String(el.value || '').split('-');
      if (bits.length === 2) { s.year = Number(bits[0]); s.month = Number(bits[1]); s.data = null; loadSales(true); }
      return;
    }
    if (el.id === 'adm-sales-incl') {
      const s = salesIfNeeded();
      s.includeExcluded = !!el.checked;
      s.data = null;
      loadSales(true);
      return;
    }
    if (el.dataset && el.dataset.adminAction === 'status-set') {
      const id = el.dataset.id;
      const val = el.value;
      const prev = (state.lesson.all || []).find((x) => String(x.bd_idx) === String(id));
      const before = prev ? statusOf(prev) : '';
      el.disabled = true;
      apiRpc('ln_admin_stage', { p_lesson_no: Number(id), p_stage: val }).then(() => {
        const isDetail = el.id === 'adm-status-select';
        const hint = isDetail ? document.getElementById('adm-status-hint') : null;
        if (hint) hint.textContent = '저장됨 · ' + new Date().toLocaleTimeString('ko-KR');
        toastAdmin('진행 단계를 "' + stageText(val) + '"(으)로 저장했습니다.');
        (state.lesson.all || []).forEach((x) => {
          if (String(x.bd_idx) === String(id)) { x.bd_stage = val; x.bd_etc = (val === '신규문의' ? '대기' : val === '완료' ? '연결완료' : '상담중'); }
        });
        /* 목록에서 바꾼 경우, 같은 건의 상세 화면 셀렉트도 같은 값으로 맞춘다 */
        const detailSel = document.getElementById('adm-status-select');
        if (detailSel && !isDetail && detailSel.dataset.id === String(id)) detailSel.value = val;
        applyLessonFilters();
        paintCounts();
      }).catch((err) => {
        /* 저장을 못 하면 셀렉트를 원래 값으로 되돌린다 */
        if (before) el.value = before;
        toastAdmin(err.message || '단계를 저장하지 못했습니다.');
      }).finally(() => { el.disabled = false; });
    }
  });

  let dongTimer = null;
  document.addEventListener('input', (e) => {
    if (e.target.id === 'adm-settle-fee') {
      readSettle(); paintSettle(); return;
    }
    /* 카드 결제 링크 입력 → 브라우저에 저장하고 학부모 문구 textarea를 바로 갱신한다 */
    if (e.target.id === 'adm-card-link') {
      const v = String(e.target.value || '').trim();
      try { if (v) localStorage.setItem(CARD_LINK_KEY, v); else localStorage.removeItem(CARD_LINK_KEY); } catch (err) { /* ignore */ }
      const st = matchState.st;
      const c = st ? settleSelected(st) : null;
      const ta = document.getElementById('adm-msg-parent');
      if (ta && c) ta.value = parentContactText(c, st);
      return;
    }
    if (e.target.id !== 'adm-t-dong') return;
    const v = e.target.value;
    clearTimeout(dongTimer);
    dongTimer = setTimeout(() => { state.teacher.dong = v; applyTeacherFilters(true); }, 250);
  });

  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter') return;
    const el = e.target;
    if (el.id === 'adm-lesson-q') { e.preventDefault(); state.lesson.q = el.value; applyLessonFilters(true); }
    else if (el.id === 'adm-ts-q' || el.id === 'adm-ts-area') { e.preventDefault(); runTeacherSearch(null); }
    else if (el.id === 'adm-teacher-q') { e.preventDefault(); state.teacher.q = el.value; applyTeacherFilters(true); }
    else if (el.id === 'adm-t-dong') { e.preventDefault(); clearTimeout(dongTimer); state.teacher.dong = el.value; applyTeacherFilters(true); }
    else if (el.id === 'adm-member-q') { e.preventDefault(); state.member.q = el.value; state.member.page = 1; switchTab('members'); }
    else if (el.id === 'adm-atlog-q') {
      e.preventDefault();
      const s = atlogIfNeeded();
      s.q = String(el.value || '').trim();
      s.kind = String((document.getElementById('adm-atlog-kind') || {}).value || '');
      s.status = String((document.getElementById('adm-atlog-status') || {}).value || '');
      s.page = 1;
      loadAtlog(true);
    }
  });

  document.addEventListener('click', async (e) => {
    const el = e.target.closest('[data-admin-action]');
    if (!el) return;
    const action = el.dataset.adminAction;
    switch (action) {
      case 'tab':
        switchTab(el.dataset.tab);
        break;
      case 'logout':
        if (logoutAdmin()) toastAdmin('로그아웃되었습니다.');
        break;
      case 'pwd-open': {
        const box = document.getElementById('adm-pwd');
        if (box) { box.innerHTML = pwdHtml(); box.scrollIntoView({ behavior: 'smooth', block: 'center' }); }
        break;
      }
      case 'pwd-close': {
        const box = document.getElementById('adm-pwd');
        if (box) box.innerHTML = '';
        break;
      }
      case 'pwd-save': {
        const p1 = (document.getElementById('adm-pw1') || {}).value || '';
        const p2 = (document.getElementById('adm-pw2') || {}).value || '';
        changePassword(p1, p2).then(() => {
          toastAdmin('비밀번호를 변경했습니다.');
          const box = document.getElementById('adm-pwd');
          if (box) box.innerHTML = '';
        }).catch((err) => toastAdmin(err.message || '변경하지 못했습니다.'));
        break;
      }
      /* 공지사항 (2026-12-13) */
      case 'notice-view':
        openAdminNotice(el.dataset.id);
        break;
      case 'notice-close':
        /* 쌓아 둔 히스토리 항목을 되돌려 닫는다 — 뒤로가기 한 번에 목록으로 */
        if (detailHist && detailHist.kind === 'notice') {
          try { window.history.back(); break; } catch (e) { /* 히스토리를 못 쓰면 아래에서 직접 닫는다 */ }
        }
        closeAdminNotice();
        break;
      case 'notice-new':
        openNoticeForm(null);
        break;
      case 'notice-edit':
        openNoticeForm(el.dataset.id);
        break;
      case 'notice-cancel':
        closeNoticeForm();
        break;
      case 'notice-save':
        saveNotice(el);
        break;
      case 'notice-delete':
        deleteNotice(el.dataset.id, el);
        break;
      case 'notice-publish':
        toggleNoticePublish(el.dataset.id, el.dataset.on !== '1', el);
        break;
      case 'notice-reload':
        loadAdminNotices();
        break;
      /* ── 알림톡 발송 내역 (2027-01-02) ── */
      case 'atlog-search': {
        const s = atlogIfNeeded();
        s.q = String((document.getElementById('adm-atlog-q') || {}).value || '').trim();
        s.kind = String((document.getElementById('adm-atlog-kind') || {}).value || '');
        s.status = String((document.getElementById('adm-atlog-status') || {}).value || '');
        s.page = 1;
        loadAtlog(true);
        break;
      }
      case 'atlog-reset': {
        state.atlog = null;
        switchTab('atlog');
        break;
      }
      case 'atlog-refresh':
        loadAtlog(true);
        break;
      case 'atlog-page': {
        const s = atlogIfNeeded();
        const p = Number(el.dataset.page) || 1;
        if (p < 1) break;
        s.page = p;
        loadAtlog(true);
        break;
      }
      case 'atlog-open-lesson': {
        const id = Number(el.dataset.id);
        if (!id) break;
        switchTab('lessons');
        setTimeout(() => { openLesson(id); }, 220);
        break;
      }
      case 'atlog-open-teacher': {
        const id = Number(el.dataset.id);
        if (!id) break;
        switchTab('teachers');
        setTimeout(() => { openTeacher(id); }, 260);
        break;
      }
      case 'adm-lesson-search':
        state.lesson.q = (document.getElementById('adm-lesson-q') || {}).value || '';
        applyLessonFilters(true);
        break;
      case 'adm-lesson-reset': {
        const keep = state.lesson.all;
        state.lesson = blankLesson();
        state.lesson.all = keep;
        switchTab('lessons');
        break;
      }
      /* 상단 ‘대기 중’ 카드 → 레슨 신청 관리 탭에서 신규문의(대기) 건만 */
      case 'tab-pending': {
        const keep = state.lesson.all;
        state.lesson = blankLesson();
        state.lesson.all = keep;
        state.lesson.status = '신규문의';
        switchTab('lessons');
        const bar = document.getElementById('adm-lesson-activebar');
        if (bar) bar.scrollIntoView({ behavior: 'smooth', block: 'center' });
        break;
      }
      /* 상단 ‘서류 검토 대기’ 카드 → 선생님 관리 탭에서 전공 인증 ‘검토 대기’만 */
      case 'tab-verify-queue': {
        const keep = state.teacher.all;
        state.teacher = blankTeacher(keep);
        state.teacher.verified = 'queue';
        switchTab('teachers');
        const box = document.getElementById('adm-verify-queue');
        if (box) box.scrollIntoView({ behavior: 'smooth', block: 'center' });
        break;
      }
      /* 상단 ‘현행화 완료’ 카드 → 선생님 관리 탭에서 현행화 여부 ‘현행화 완료 (미확인)’만 (2026-12-15) */
      case 'tab-profile-done': {
        const keep = state.teacher.all;
        state.teacher = blankTeacher(keep);
        state.teacher.prof = 'unreviewed';
        switchTab('teachers');
        const bar = document.getElementById('adm-teacher-activebar');
        if (bar) bar.scrollIntoView({ behavior: 'smooth', block: 'center' });
        break;
      }
      /* 메뉴 ‘탈퇴요청’·상단 카드 → 선생님 관리 탭에서 활동 상태 ‘탈퇴요청’만, 나머지 필터는 초기화 (2026-12-19) */
      case 'tab-withdraw': {
        const keep = state.teacher.all;
        state.teacher = blankTeacher(keep);
        state.teacher.status = '탈퇴요청';
        switchTab('teachers');
        const bar = document.getElementById('adm-teacher-activebar');
        if (bar) bar.scrollIntoView({ behavior: 'smooth', block: 'center' });
        break;
      }
      /* ‘검토 대기’ 안내바의 전체 보기 → 인증 필터만 해제 */
      case 'adm-teacher-clearbar': {
        state.teacher.verified = '';
        const sel = document.getElementById('adm-t-verified');
        if (sel) sel.value = '';
        applyTeacherFilters(true);
        break;
      }
      /* ‘탈퇴요청’ 안내바의 전체 보기 → 활동 상태 필터만 해제 */
      case 'adm-teacher-clearstatus': {
        state.teacher.status = '';
        const sel = document.getElementById('adm-t-statusf');
        if (sel) sel.value = '';
        applyTeacherFilters(true);
        break;
      }
      /* ✓ 인증 요청 카톡 문구 복사 목록 페이지 이동 (2026-12-13) */
      case 'verify-req-page': {
        const n = Number(el.dataset.page) || 1;
        const box = document.getElementById('adm-verify-req');
        const open = !!(box && box.querySelector('details[open]'));
        verifyReqPage = n;
        paintVerifyReq();
        /* 페이지를 넘겨도 펼친 상태 유지 + 같은 위치에서 보이게 */
        const box2 = document.getElementById('adm-verify-req');
        const det = box2 && box2.querySelector('details');
        if (det && open) det.open = true;
        if (det) { det.scrollIntoView({ block: 'nearest' }); }
        break;
      }
      /* 현행화 안내바의 해제 → 현행화 필터만 해제(정렬도 기본으로 돌아간다) */
      case 'adm-teacher-clearprof': {
        state.teacher.prof = '';
        const sel = document.getElementById('adm-t-prof');
        if (sel) sel.value = '';
        applyTeacherFilters(true);
        break;
      }
      case 'verify-approve': approveVerifyDoc(el.dataset.id, el); break;
      /* 현행화 확인 완료 (2026-12-15) — 행 끝 단건 / 현재 목록 일괄 / 체크 선택 일괄 */
      case 'prof-review': {
        e.stopPropagation();
        await markProfileReviewed([el.dataset.id], el);
        break;
      }
      case 'prof-review-all': reviewAllUnreviewed(el); break;
      case 'prof-review-checked': reviewCheckedUnreviewed(el); break;
      /* ── 월 매출 ── */
      case 'sales-prev': {
        const s = salesIfNeeded();
        const p = shiftMonth(s.year, s.month, -1);
        s.year = p.year; s.month = p.month; s.data = null;
        loadSales(true);
        break;
      }
      case 'sales-next': {
        const s = salesIfNeeded();
        const p = shiftMonth(s.year, s.month, 1);
        s.year = p.year; s.month = p.month; s.data = null;
        loadSales(true);
        break;
      }
      case 'sales-refresh': loadSales(true); toastAdmin('매출을 새로 불러왔습니다.'); break;
      case 'sales-exclude': setSalesExcluded(el.dataset.lesson, el.dataset.id, true, el); break;
      case 'sales-restore': setSalesExcluded(el.dataset.lesson, el.dataset.id, false, el); break;
      case 'sales-settle': toggleSalesSettled(el.dataset.lesson, el.dataset.id, el.dataset.settled === '1', el); break;
      /* 활성 필터 안내의 ‘전체 보기’ → 상태 필터만 해제 */
      case 'adm-lesson-clearbar': {
        state.lesson.status = '';
        const sel = document.getElementById('adm-lesson-status');
        if (sel) sel.value = '';
        applyLessonFilters(true);
        break;
      }
      case 'adm-teacher-search': {
        const dEl = document.getElementById('adm-t-dong');
        state.teacher.q = (document.getElementById('adm-teacher-q') || {}).value || '';
        if (dEl) state.teacher.dong = dEl.value;
        applyTeacherFilters(true);
        break;
      }
      case 'adm-teacher-reset':
        state.teacher = blankTeacher(state.teacher.all);
        switchTab('teachers');
        break;
      case 'adm-member-search':
        state.member.q = (document.getElementById('adm-member-q') || {}).value || '';
        state.member.page = 1;
        switchTab('members');
        break;
      case 'adm-member-reset':
        state.member = { q: '', page: 1, rows: [], total: 0, open: null, loading: false };
        switchTab('members');
        break;
      case 'page': {
        const kind = el.dataset.kind;
        const page = Number(el.dataset.page) || 1;
        if (page < 1) return;
        current(kind).page = page;
        if (kind === 'lesson') loadLessons();
        else if (kind === 'teacher') loadTeachers();
        else loadMembers();
        break;
      }
      case 'lesson-open': openLesson(el.dataset.id); break;
      case 'lesson-act': toggleLessonAct(el.dataset.id, el); break;
      case 'lesson-edit': startLessonEdit(el.dataset.id); break;
      case 'lesson-edit-cancel': cancelLessonEdit(); break;
      case 'lesson-hide': toggleLessonHidden(el.dataset.id, el.dataset.next, el); break;
      case 'lesson-delete-ask': askDeleteLesson(el.dataset.id); break;
      case 'lesson-delete-row': askDeleteLessonRow(el.dataset.id, el); break;
      case 'lesson-delete-ok': deleteLesson(el.dataset.id, el); break;
      case 'lesson-delete-cancel': {
        const box = document.getElementById('adm-delete-confirm');
        if (box) box.innerHTML = '';
        break;
      }
      case 'teacher-open': openTeacher(el.dataset.id); break;
      case 'teacher-doc-open': openTeacher(el.dataset.id, { focus: el.dataset.focus || '' }); break;
      case 'teacher-edit': startTeacherEdit(el.dataset.id); break;
      case 'teacher-edit-cancel': openTeacher(el.dataset.id, { scroll: false, history: false }); break;
      case 'teacher-edit-save': saveTeacherEdit(el.dataset.id, el); break;
      case 'teacher-edit-day': toggleEditDay(el); break;
      case 'teacher-edit-extra': toggleEditExtra(el); break;
      case 'adm-teacher-refresh':
        loadTeachers(true);
        paintCounts();
        toastAdmin('선생님 목록을 새로 불러왔습니다.');
        break;
      case 'teacher-hide': toggleTeacherVisibility(el.dataset.id, el.dataset.visible, el); break;
      case 'teacher-delete-ask': askDeleteTeacher(el.dataset.id); break;
      case 'teacher-delete-ok': deleteTeacher(el.dataset.id, el.dataset.purge === 'true', el); break;
      case 'teacher-delete-cancel': {
        const box = document.getElementById('adm-teacher-delete-confirm');
        if (box) box.innerHTML = '';
        break;
      }
      /* 2026-12-19 — 선생님 목록 행 [삭제] · 탈퇴요청 일괄 삭제 (모달) */
      case 'teacher-delete-row': askDeleteTeacherRow(el.dataset.id, el); break;
      case 'teacher-withdraw-batch': askBatchDeleteWithdraw(); break;
      case 'tdel-row-ok': tdelRowOk(el.dataset.id, el.dataset.purge === 'true', el); break;
      case 'tdel-batch-ok': tdelBatchOk(el); break;
      case 'tdel-close': closeTeacherDeleteModal(); break;
      case 'tdel-backdrop':
        if (e.target === el) closeTeacherDeleteModal();
        break;
      case 'member-open': openMember(el.dataset.id); break;
      case 'detail-close': {
        const kind = DETAIL_FOR_TAB[el.dataset.tab] || 'lesson';
        /* 쌓아 둔 히스토리 항목을 되돌려 소비한다 — 뒤로가기를 누를 때 목록으로 한 번에 돌아가도록 */
        if (detailHist && detailHist.kind === kind) {
          try { window.history.back(); break; } catch (e) { /* 히스토리를 쓸 수 없으면 아래에서 직접 닫는다 */ }
        }
        clearDetailBox(kind);
        break;
      }
      case 'verify-toggle':
        toggleVerify(el.dataset.id, el.dataset.next, el);
        break;
      case 'match-recommend':
        openRecommend(el);
        break;
      /* 2027-01-02 — 추천 조건 빠른 전환(같은 시·도 전체 / 같은 구·군만 / 인접 과목 포함) */
      case 'match-rec-region-sido': {
        const sel = document.getElementById('adm-rec-region');
        if (sel) sel.value = 'sido';
        openRecommend(el);
        break;
      }
      case 'match-rec-region-gu': {
        const sel = document.getElementById('adm-rec-region');
        if (sel) sel.value = 'sigungu';
        openRecommend(el);
        break;
      }
      case 'match-rec-near-on': {
        const cb = document.getElementById('adm-rec-near');
        if (cb) cb.checked = true;
        openRecommend(el);
        break;
      }
      /* 선생님 직접 검색 추가 (2026-12-15) */
      case 'match-search-toggle': toggleTeacherSearch(); break;
      case 'match-search-close': toggleTeacherSearch(false); break;
      case 'match-search-run': runTeacherSearch(el); break;
      case 'match-add-candidate': addCandidateFromSearch(el.dataset.tno, el); break;
      case 'match-ts-detail': toggleDetail(el, 'ts'); break;
      case 'match-name-detail': toggleDetail(el, (el.dataset.kind === 'rec' || el.dataset.kind === 'ts') ? el.dataset.kind : 'cand'); break;
      case 'match-create-links':
        createMatchLinks(el);
        break;
      case 'match-copy-link': {
        const c = candById(el.dataset.id);
        if (c) copyText(linkFor('respond', c.token), '응답 링크를 복사했습니다. 카카오톡으로 보내 주세요.');
        break;
      }
      case 'match-copy-kakao': {
        const c = candById(el.dataset.id);
        if (c && matchState.st) copyText(kakaoMatchText(c, matchState.st), '안내 문구+링크를 복사했습니다. 카카오톡에 그대로 붙여넣으세요.');
        break;
      }
      case 'match-alimtalk': sendAlimtalk(el.dataset.id, el); break;
      case 'match-rec-alimtalk': alimtalkFromRecommend(el.dataset.tno, el); break;
      case 'match-ts-alimtalk': alimtalkFromSearch(el.dataset.tno, el); break;
      case 'match-parent-alimtalk': sendParentAlimtalk(el.dataset.id, el); break;
      /* 수동 알림톡 변수 편집 모달 (2026-12-18) */
      case 'at-close': closeAlimtalkEdit(); break;
      case 'at-send': submitAlimtalkEdit(el); break;
      case 'at-backdrop':
        if (e.target === el) closeAlimtalkEdit();
        break;
      case 'prof-alimtalk': sendProfileAlimtalk(el.dataset.id, el); break;
      case 'verify-alimtalk': sendVerifyGuideAlimtalk(el.dataset.id, el); break;
      /* 일괄 알림톡 (최근순 100명) — 2026-12-17 */
      case 'profile-batch': openProfileBatch(); break;
      case 'pb-send': startProfileBatch(el); break;
      case 'pb-stop': stopProfileBatch(); break;
      case 'pb-close': closeProfileBatch(); break;
      case 'pb-refresh':
        pbState.done = pbState.sent = pbState.skipped = pbState.failed = 0;
        pbState.streak = 0;
        pbState.note = '';
        pbState.results = [];
        loadProfileBatchPreview();
        break;
      case 'pb-backdrop':
        if (e.target === el) closeProfileBatch();
        break;
      case 'match-copy-summary': {
        const c = candById(el.dataset.id);
        if (c && matchState.st) copyText(parentSummaryText(c, matchState.st), '학부모 전달용 프로필 요약을 복사했습니다.');
        break;
      }
      case 'match-copy-teacher-contact': {
        const c = candById(el.dataset.id);
        if (c && matchState.st) copyText(teacherContactText(c, matchState.st), '선생님께 보낼 첫 달 정산·학부모 연락처 안내 문구를 복사했습니다.');
        break;
      }
      case 'match-copy-parent-contact': {
        const c = candById(el.dataset.id);
        if (c && matchState.st) copyText(parentContactText(c, matchState.st), '학부모님께 보낼 첫 달 안심결제·선생님 안내 문구를 복사했습니다.');
        break;
      }
      case 'match-copy-report': {
        const c = candById(el.dataset.id);
        if (c && matchState.st) copyText(reportLinkText(c, matchState.st), '선생님께 보낼 일정 입력 링크 문구를 복사했습니다.');
        break;
      }
      case 'match-schedule-save':
        saveSchedule(el.dataset.id, el);
        break;
      case 'match-settle-done':
        settleDone(el.dataset.id, el);
        break;
      case 'match-settle-undo':
        settleUndo(el.dataset.id, el);
        break;
      case 'match-advance':
        advanceStage(el);
        break;
      case 'match-select':
        selectTeacher(el.dataset.id, el);
        break;
      case 'match-stage-back': stageBack(el); break;
      case 'match-revert': revertMatch(el.dataset.id, el); break;
      case 'match-cand-drop': dropCandidate(el.dataset.id, el); break;
      case 'match-cand-detail': toggleDetail(el, 'cand'); break;
      case 'match-rec-detail': toggleDetail(el, 'rec'); break;
      case 'match-copy-pick': copyPickSummary(el); break;
      case 'match-copy-rec': copyRecSummary(el); break;
      case 'match-copy-msg': {
        const ta = document.getElementById(el.dataset.target);
        if (ta) copyText(ta.value, '문구를 복사했습니다. 카톡에 그대로 붙여넣어 보세요.');
        break;
      }
      case 'cal-prev': calShift(-1); break;
      case 'cal-next': calShift(1); break;
      case 'cal-today': {
        const s = calState();
        s.ym = ymToday(); s.day = ''; s.rows = [];
        loadCalendar(true);
        break;
      }
      case 'cal-refresh': {
        const s = calState();
        s.rows = [];
        loadCalendar(true);
        toastAdmin('일정을 새로 불러왔습니다.');
        break;
      }
      case 'cal-view': {
        const s = calState();
        s.view = el.dataset.view === 'list' ? 'list' : 'month';
        paintCalendar();
        break;
      }
      case 'cal-day': {
        const s = calState();
        s.day = el.dataset.date || '';
        paintCalendar();
        break;
      }
      case 'cal-day-close': {
        const s = calState();
        s.day = '';
        paintCalendar();
        break;
      }
      case 'cal-open':
        openLessonFromCalendar(el.dataset.id);
        break;
      case 'settings-save':
        saveSettings(el);
        break;
      case 'settle-save':
        saveSettle(el);
        break;
      case 'teacher-csv':
        exportTeacherCsv(el.dataset.status, el);
        break;
      case 'teacher-profile-link':
        copyProfileMessage(el.dataset.id, el);
        break;
      case 'teacher-profile-copy':
        copyProfileMessage(el.dataset.id, el);
        break;
      case 'teacher-profile-unlock':
        unlockProfileGate(el.dataset.id, el);
        break;
      case 'teacher-verify-copy':
        copyVerifyRequest(el.dataset.id, el);
        break;
      case 'teacher-status-set':
        setTeacherStatus(el.dataset.id, el);
        break;
      case 'copy': {
        const text = el.dataset.copy || '';
        if (navigator.clipboard && navigator.clipboard.writeText) {
          navigator.clipboard.writeText(text).then(() => toastAdmin('복사했습니다: ' + text), () => toastAdmin('복사가 차단되었습니다: ' + text));
        } else {
          toastAdmin(text);
        }
        break;
      }
      default: break;
    }
  });

  /* 2026-12-23(v=20261223a) 제이(@jei338) 님 비서 요청 — 탭/창 복귀 자동 재조회 제거.
     이전에는 visibilitychange·focus 때 autoRefreshTeachers()가 15초 이상 지난 복귀에서
     loadTeachers(true)를 불러 목록을 로딩 문구로 덮고 t_member 전체를 다시 조회했다.
     이제 다른 창·탭에 갔다 돌아와도 자동 재조회하지 않고, 불러온 목록·필터·페이지 상태를 그대로 둔다.
     갱신은 [↻ 목록 새로고침](adm-teacher-refresh), 브라우저 새로고침, 저장·상태 변경 등
     명시적 액션 시에만 일어난다. */

  return {
    page: page,
    /* 2026-12-18(v=20261218h): 푸터 [로그아웃] 버튼(app.js)과 관리자 세션 상태 공유 */
    hasSession: function () { return !!session; },
    logout: logoutAdmin,
    onSessionChange: function (fn) { if (typeof fn === 'function') sessionListeners.push(fn); },
  };
})();
