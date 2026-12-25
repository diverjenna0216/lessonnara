/* =========================================================
   레슨나라 — 토큰 링크 화면 (로그인 없이)
   #/respond?token=...   #/match-report?token=...   선생님 응답·일정 (2026-12-16 레슨비·정산 화면은 관리자 전용으로 분리)
   #/deposit?token=...   학부모님 매칭 확정 안내(확정 선생님 연락처)
                        ※ 2026-12-06 방문상담 예치금 폐지 — 예전에 보낸 학부모 링크도 이 화면으로 열린다.
   #/profile-update?token=...  선생님 프로필 현행화(활동/휴식/탈퇴·인증 신청)

   - 링크는 관리자 화면에서만 만들고, 관리자가 직접 복사해 전달합니다.
   - 이 화면은 어떤 알림(문자·메일·푸시)도 자동으로 보내지 않습니다.
   ========================================================= */
window.LNMatch = (function () {
  'use strict';

  const API = window.LNApi;
  const D = window.LN;

  const esc = (s) => String(s == null ? '' : s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  const won = (n) => (n == null || n === '' || isNaN(n)) ? '-' : Number(n).toLocaleString('ko-KR') + '원';
  const dash = (v) => (v == null || String(v).trim() === '' || (API.eduClean && API.eduClean(v) === '') ? '-' : String(v));
  /* 저장 시각 표기 (2026-12-18 제이(@jei338) 님 요청)
     서버 timestamptz(UTC)를 선생님이 보는 화면에서는 한국 시간 'YYYY-MM-DD HH:MM'으로 보여 준다. */
  const kstStamp = (v) => {
    if (!v) return '';
    const d = new Date(v);
    if (isNaN(d.getTime())) return '';
    try {
      const parts = new Intl.DateTimeFormat('en-GB', {
        timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit',
        hour: '2-digit', minute: '2-digit', hour12: false,
      }).formatToParts(d).reduce((a, p) => { a[p.type] = p.value; return a; }, {});
      const hh = parts.hour === '24' ? '00' : parts.hour;
      return parts.year + '-' + parts.month + '-' + parts.day + ' ' + hh + ':' + parts.minute;
    } catch (e) {
      return String(v).slice(0, 16).replace('T', ' ');
    }
  };
  /* 학력: 대학교·대학교 전공 / 대학원·대학원 전공을 따로 보여 준다 */
  const eduOf = (v) => (API.eduClean ? API.eduClean(v) : (v == null ? '' : String(v).trim()));
  const DAYS = ['월', '화', '수', '목', '금', '토', '일'];

  const SVG = {
    badge: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="9" r="5.6"/><path d="m9.4 5.9 2.6 2.8 2.6-2.8"/><path d="M9 14.2 7.8 21l4.2-2.3 4.2 2.3-1.2-6.8"/></svg>',
    doc: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M14 3H7a1 1 0 0 0-1 1v16a1 1 0 0 0 1 1h10a1 1 0 0 0 1-1V7Z"/><path d="M14 3v4h4M9 13h6M9 17h4"/></svg>',
    shield: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3 5 6v6c0 4.4 3 7.8 7 9 4-1.2 7-4.6 7-9V6Z"/><path d="m9 12 2.2 2.2L15.4 10"/></svg>',
  };

  /* 2026-12-06: 방문상담 예치금 폐지 — ‘예치금 대기’ 단계 삭제.
     기존 데이터에 남아 있는 값은 ‘방문상담 예정’으로 표기한다. */
  const STAGES = ['신규문의', '상담완료', '선생님 응답대기', '학부모 선택대기', '방문상담 예정', '첫수업/정산대기', '완료'];
  /* 2026-12-09 제이(@jei338) 요청: 화면 표기만 짧게 — ‘선생님 응답대기’→‘응답대기’, ‘학부모 선택대기’→‘선택대기’.
     DB 값·RPC가 주는 stage 문자열은 원문 그대로 비교하고(stageKey), 단계 막대를 그릴 때만 stageText()로 줄인다. */
  /* 2026-12-16: 선생님 링크 진행 막대에서도 ‘정산’ 글자는 빼고 ‘첫수업 시작’으로 표기(DB 값은 그대로). */
  const STAGE_SHORT = { '선생님 응답대기': '응답대기', '학부모 선택대기': '선택대기', '첫수업/정산대기': '첫수업 시작' };
  const stageText = (s) => STAGE_SHORT[s] || (s === '예치금 대기' ? '방문상담 예정' : s);
  const stageKey = (s) => (s === '예치금 대기' ? '방문상담 예정' : s);

  function toast(msg, bad) {
    const root = document.getElementById('toast-root');
    if (!root) return;
    const el = document.createElement('div');
    el.className = 'toast' + (bad ? ' bad' : '');
    el.textContent = msg;
    root.appendChild(el);
    requestAnimationFrame(() => el.classList.add('show'));
    setTimeout(() => { el.classList.remove('show'); setTimeout(() => el.remove(), 240); }, 2800);
  }

  function shell(title, lead, body) {
    return '<section class="page-head"><div class="container">' +
        '<nav class="breadcrumb" aria-label="현재 위치"><a href="#/home">홈</a><span>' + esc(title) + '</span></nav>' +
        '<h1>' + esc(title) + '</h1>' +
        '<p class="lead">' + lead + '</p>' +
      '</div></section>' +
      '<div class="page-body"><div class="container"><div class="tk-wrap">' + body + '</div></div></div>';
  }

  function errBox(msg) {
    return '<div class="tk-card tk-alert"><b>링크를 확인해 주세요</b><p>' + esc(msg || '링크가 올바르지 않습니다.') +
      '</p><p class="tk-dim">매니저(카카오톡 채널 ‘레슨나라’)에게 새 링크를 요청해 주세요.</p></div>' +
      '<div class="tk-actions"><a class="btn btn-primary" href="' + esc(D.company.kakaoUrl) + '" target="_blank" rel="noopener">카카오톡 채널 열기</a>' +
      '<a class="btn btn-ghost" href="#/home">홈으로</a></div>';
  }

  function loading() { return '<div class="tk-card"><div class="list-loading">불러오는 중…</div></div>'; }

  /* 홈페이지 개편 안내 (2026-12-17 제이(@jei338) 님 요청)
     알림톡 본문은 카카오 재심사 없이 기존 승인본을 그대로 쓰고, 링크로 들어온 선생님이
     바로 볼 수 있도록 현행화 페이지(#/profile-update) 상단에 안내 박스를 둔다.
     본인확인 화면·정보 입력(수정) 화면 모두 같은 자리(#tk-root 위)에 고정 노출된다. */
  function revampNoticeHtml() {
    return '<div class="pf-revamp" role="note">' +
      '<span class="pf-revamp-kicker">홈페이지 개편 안내</span>' +
      '<p>레슨나라 홈페이지가 새롭게 개편되었습니다. 원활한 레슨 매칭을 위해 등록된 프로필 정보를 확인하시고 최신 정보로 업데이트해 주세요.</p>' +
      '</div>';
  }

  /* 미인증 선생님 인증 넛지 (응답 링크 상단) — 인증 완료된 선생님에게는 절대 미노출 */
  function respondVerifyNudge(st) {
    const t = (st && st.teacher) || {};
    if ((st && st.role) !== 'teacher' || t.registered === false || !t.no) return '';
    if (t.verified) return '';
    if (t.verify_status === 'requested') {
      return '<div class="tk-card tk-nudge-wait"><b>전공 인증 신청이 접수되어 있어요.</b>' +
        '<p class="tk-dim">매니저가 서류를 확인한 뒤 ‘✓ 인증 선생님’ 배지를 등록합니다. 보통 1~2 영업일 걸려요.</p></div>';
    }
    if (!t.verify_token) return '';
    return '<section class="verify-nudge tk-nudge" id="tk-nudge" aria-label="전공 인증 안내">' +
      '<span class="vn-badge">' + SVG.badge + '✓ 인증 선생님</span>' +
      '<h3>아직 미인증 상태예요! 서류 사진 <em>1장</em>만 올리면<br>이번 매칭에서 ‘✓ 인증 선생님’ 배지로 우선 추천돼요</h3>' +
      '<p class="vn-lead">지금은 배지가 없어 학부모님께 <b>나중에</b> 소개될 수 있어요. 인증을 마치면 <b>1순위 우선 추천</b> 대상이 됩니다.</p>' +
      '<div class="vn-actions">' +
        '<button class="btn btn-primary btn-lg vn-primary" type="button" data-tk-action="vn-open">' + SVG.doc + '30초 인증하기</button>' +
      '</div>' +
      '<div class="vn-upload" id="tk-vn-upload" hidden>' +
        '<p class="vn-upload-title">서류 사진 1장 선택</p>' +
        '<p>졸업·재학증명서, 학생증, 졸업장 중 1장이면 충분해요. 휴대폰 사진 그대로 올리면 자동으로 줄여서 저장합니다.</p>' +
        '<label class="vn-file"><input type="file" id="tk-vn-file" accept="image/*" /><span>주민등록번호 뒷자리·상세주소는 가린 사진으로 올려주세요.</span></label>' +
        '<button class="btn btn-primary" type="button" data-tk-action="vn-upload" data-token="' + esc(t.verify_token) + '">' + SVG.shield + '사진 올리고 인증 신청</button>' +
      '</div>' +
      '<p class="vn-note">' + SVG.shield + '<span>확인 후 원본 서류는 보관하지 않고 즉시 파기하며, 사이트에는 ‘✓ 인증 선생님’ 배지만 남깁니다.</span></p>' +
    '</section>';
  }

  function tokenFrom(q) { return String((q && q.token) || '').trim(); }

  function subjLabel(s, k) {
    if (!s) return '과목 미기재';
    if (s === 1) return k === 2 ? '오르간' : (k >= 4 ? '실용음악피아노' : '클래식피아노');
    return API.instrumentLabel(s, k) || API.subjectLabel(s) || '과목 미기재';
  }
  function gradeLabel(code) { return API.label(API.SCHOLARSHIP, code) || '-'; }
  function cntLabel(n) { return API.label(API.LESSON_CNT, n) || '-'; }
  function minLabel(n) { return API.label(API.LESSON_MIN, n) || '-'; }
  function timeRange(l) {
    if (!l.start_type) return '시간 협의';
    const ampm = (t) => (t === 1 ? '오전' : '오후');
    return ampm(l.start_type) + ' ' + l.start_hour + '시 ~ ' + ampm(l.end_type) + ' ' + l.end_hour + '시';
  }

  /* 네이버지도 검색 링크 — 매칭 확정 전에는 시·도 시·군·구까지만 안내한다(상세주소 비공개) */
  function naverMapUrl(addr) {
    const q = String(addr == null ? '' : addr).replace(/\s+/g, ' ').trim();
    return q ? 'https://map.naver.com/p/search/' + encodeURIComponent(q) : '';
  }

  /* 예상 월 레슨비 — 요금표 참고값 (월 4회 기준) */
  function feeEstimate(l) {
    const group = { 1: 'piano', 2: 'classic', 3: 'gugak', 4: 'practical', 5: 'theory' }[l.subject_1];
    const g = (D.fees || []).filter((f) => f.key === group)[0];
    if (!g) return '';
    const durNum = String(minLabel(l.lesson_min)).replace(/[^0-9]/g, '');
    const row = (g.rows || []).filter((r) => String(r.dur).replace(/[^0-9]/g, '').indexOf(durNum) === 0)[0];
    if (!row) return '';
    const monthly = Number(l.lesson_cnt) >= 2 ? row.m8 : row.m4;
    return monthly ? monthly + ' (월 4회 기준 · ' + (Number(l.lesson_cnt) >= 2 ? '주 2회는 상담 시 안내' : '주 1회') + ')' : '';
  }

  /* opts.hideEstimate === true 이면 ‘예상 레슨비’ 줄을 그리지 않는다.
     2026-12-16 제이(@jei338) 요청: 선생님 링크(#/respond, #/match-report)에서는 레슨비 표기를 모두 숨기고,
     학부모 확정 안내(#/deposit)에서는 참고용으로 그대로 둔다. */
  function lessonCard(l, opts) {
    const est = (opts && opts.hideEstimate) ? '' : feeEstimate(l);
    const region = [l.sido, l.sigungu].filter(Boolean).join(' ');
    const map = naverMapUrl(region);
    return '<div class="tk-card">' +
      '<div class="tk-card-head"><span class="tk-kicker">레슨 신청 #' + esc(l.no) + '</span>' +
        '<h2>' + esc(subjLabel(l.subject_1, l.kind_1)) + (l.subject_2 ? ' · ' + esc(subjLabel(l.subject_2, l.kind_2)) : '') + '</h2>' +
        '<p>' + esc(region || '지역 미기재') + ' · ' + esc(gradeLabel(l.scholarship)) + '</p></div>' +
      '<dl class="tk-list">' +
        '<div><dt>지역</dt><dd>' + esc(region || '-') +
          (map ? ' <a class="tk-map-link" href="' + esc(map) + '" target="_blank" rel="noopener noreferrer">지도 보기</a>' : '') + '</dd></div>' +
        '<div><dt>학년</dt><dd>' + esc(gradeLabel(l.scholarship)) + '</dd></div>' +
        (l.purpose ? '<div><dt>레슨 목적</dt><dd>' + esc(API.label(API.PURPOSE, l.purpose)) + '</dd></div>' : '') +
        (l.study_level ? '<div><dt>수준</dt><dd>' + esc(API.label(API.STUDY_LEVEL, l.study_level)) + '</dd></div>' : '') +
        '<div><dt>희망 요일</dt><dd>' + esc(dash(l.hope_day)) + '</dd></div>' +
        '<div><dt>희망 시간대</dt><dd>' + esc(timeRange(l)) + '</dd></div>' +
        '<div><dt>횟수·시간</dt><dd>' + esc(cntLabel(l.lesson_cnt)) + ' · ' + esc(minLabel(l.lesson_min)) + '</dd></div>' +
        '<div><dt>레슨 형태</dt><dd>' + esc(dash(l.lesson_form)) + '</dd></div>' +
        '<div><dt>악기 보유</dt><dd>' + esc(dash(l.inst_owned)) + '</dd></div>' +
        '<div><dt>시작 예정</dt><dd>' + esc(dash(l.start_when)) + '</dd></div>' +
        (est ? '<div><dt>예상 레슨비</dt><dd>' + esc(est) + '</dd></div>' : '') +
      '</dl>' +
      '<p class="tk-note">학생의 이름·연락처·상세주소는 매칭 확정 전에는 공개되지 않습니다.</p>' +
    '</div>';
  }

  /* 매칭 확정 전 — 학부모 화면 안내 (2026-12-06 예치금 폐지 · 2026-12-25 첫 달만 레슨나라 안심결제) */
  function matchPendingBox() {
    return '<div class="tk-card">' +
      '<div class="tk-card-head"><span class="tk-kicker">매칭 진행 안내</span>' +
        '<h2>아직 선생님 매칭이 확정되지 않았습니다</h2>' +
        '<p>매니저가 선생님을 확정하면 이 화면에서 확정 선생님의 연락처를 확인하실 수 있습니다.</p></div>' +
      '<ul class="tk-bullets">' +
        '<li>레슨 연결비·입회비·방문상담비는 <b>없습니다</b>. 레슨비 외 추가 비용은 0원입니다.</li>' +
        '<li>첫 달 레슨비는 첫 수업 전날까지 레슨나라로 안전하게 결제(계좌이체·카드)하며, 첫 수업 불만족 시 선생님 무료 교체가 가능합니다. (단, 진행된 1회 수업료는 제외하고 적용)</li>' +
        '<li>결제하신 첫 달 레슨비는 레슨나라가 보관하며, 첫 수업 확인 후 수수료 50%를 제외한 정산액을 선생님께 보내드립니다. 둘째 달부터는 선생님께 직접 입금하시면 됩니다.</li>' +
        '<li>매칭 확정 후 매니저가 선생님 연락처와 첫 달 결제 안내를 문자·카카오톡으로 안내드립니다.</li>' +
      '</ul>' +
      '<p class="tk-note">문의: 카카오톡 채널 <a class="tk-kakao-link" href="' + esc(D.company.kakaoUrl) + '" target="_blank" rel="noopener noreferrer">‘레슨나라’</a></p>' +
    '</div>';
  }

  /* 학부모 화면: 매칭 확정 후 확정 선생님 연락처 공개 */
  function teacherContactBox(st) {
    const t = st.teacher_contact;
    if (!t) return '';
    return '<div class="tk-card tk-contact">' +
      '<div class="tk-card-head"><span class="tk-kicker">확정 선생님 연락처</span><h2>' + esc(dash(t.name)) + ' 선생님' +
        (t.verified ? ' <span class="pill pill-verified">✓ 인증 선생님</span>' : '') + '</h2>' +
        '<p>매칭이 확정되어 선생님 연락처가 열렸습니다. 선생님과 직접 방문상담 일정을 잡아 주세요.</p></div>' +
      '<dl class="tk-list">' +
        '<div><dt>선생님</dt><dd>' + esc(dash(t.name)) + '</dd></div>' +
        '<div><dt>휴대폰</dt><dd><a class="tk-tel" href="tel:' + esc(String(t.phone || '').replace(/[^0-9+]/g, '')) + '">' + esc(dash(t.phone)) + '</a></dd></div>' +
        (t.kakao ? '<div><dt>카카오톡</dt><dd>' + esc(t.kakao) + '</dd></div>' : '') +
        (t.subject_1 ? '<div><dt>과목</dt><dd>' + esc(subjLabel(t.subject_1, t.kind_1)) + (t.career ? ' · 경력 ' + esc(t.career) + '년 이상' : '') + '</dd></div>' : '') +
        (st.candidate && st.candidate.consult_date ? '<div><dt>방문상담</dt><dd>' + esc(st.candidate.consult_date) + '</dd></div>' : '') +
        (st.candidate && st.candidate.first_lesson_date ? '<div><dt>첫 수업</dt><dd>' + esc(st.candidate.first_lesson_date) + '</dd></div>' : '') +
      '</dl>' +
      '<p class="tk-note">선생님과 통화가 어렵거나 일정 변경이 필요하면 매니저(카카오톡 채널 ‘레슨나라’)에게 알려 주세요.</p>' +
    '</div>';
  }

  /* ================= 3단계 진행 흐름 (선생님 전용 링크) =================
     1단계 진행 가능/어려움 → 2단계 학부모님 연락처 → 3단계 방문상담·첫 수업 일정
     매칭이 확정되면(#/admin [매칭 확정 · 연락처 연결]) 1단계부터 순서대로 열립니다.
     2026-12-06 방문상담 예치금 폐지로 입금 확인 단계는 없습니다. */
  const FLOW_STEPS = ['진행 여부', '학부모님 연락처', '방문상담·첫 수업'];
  let respondUI = { ack: false, reopen: false, memo: '' };

  function flowRail(states) {
    return '<ol class="tk-flow" aria-label="진행 단계">' + FLOW_STEPS.map((label, i) => {
      const n = i + 1;
      const state = states[i] || 'lock';
      const cls = state === 'done' ? 'done' : state === 'on' ? 'on' : '';
      return '<li class="' + cls + '"><span>' + (state === 'done' ? '✓' : n) + '</span>' + esc(label) + '</li>';
    }).join('') + '</ol>';
  }

  function flowCard(n, state, title, lead, body, foot) {
    const tag = state === 'done' ? '<span class="tk-flow-tag done">완료</span>'
      : state === 'on' ? '<span class="tk-flow-tag on">진행</span>'
      : '<span class="tk-flow-tag">대기</span>';
    return '<section class="tk-card tk-flow-card ' + state + '" id="tk-step-' + n + '">' +
      '<div class="tk-flow-head">' +
        '<span class="tk-flow-num">' + (state === 'done' ? '✓' : n) + '</span>' +
        '<div class="tk-flow-title"><h2>' + esc(title) + '</h2>' + (lead ? '<p>' + lead + '</p>' : '') + '</div>' + tag +
      '</div>' + (body || '') + (foot ? '<p class="tk-note">' + foot + '</p>' : '') + '</section>';
  }

  /* 매칭 확정 이후 = 3단계 흐름이 열린 상태 (연락처는 1단계 '진행 가능' 후 공개) */
  function isPost(c) { return !!(c && c.selected); }

  function answerLabel(v) { return { '가능': '진행 가능', '어려움': '진행 어려움', '휴식': '당분간 레슨 휴식' }[v] || v || ''; }

  /* 1단계 — 이 레슨 진행할 수 있나요? */
  function step1Card(st) {
    const c = st.candidate || {};
    const post = isPost(c);                    /* 매칭 확정 후 = 3단계 흐름 */
    const answer = post ? (c.proceed || '') : (c.response || '');
    const act = post ? 'proceed' : 'respond';
    const showForm = !answer || respondUI.reopen;
    const lead = post
      ? '매칭이 확정되었습니다. 이 레슨을 진행할 수 있는지 먼저 알려 주세요.'
      : '학부모님께 전달하기 전에 진행 가능 여부만 먼저 확인합니다.';

    if (!showForm) {
      const bad = answer !== '가능';
      const memo = String(respondUI.memo || c.avail_note || '').trim();
      return flowCard(1, bad ? 'on' : 'done', '이 레슨 진행할 수 있나요?', null,
        '<div class="tk-answer' + (bad ? ' bad' : '') + '"><b>' + esc(answerLabel(answer)) + '</b>' +
          (bad && c.decline_reason ? '<span>사유: ' + esc(c.decline_reason) + '</span>' : '') +
          (!bad && memo ? '<span>남기신 메모: ' + esc(memo) + '</span>' : '') +
          '<span>' + (bad ? '매니저가 확인하고 다시 안내드립니다.' : (post ? (respondUI.ack || c.report_at ? '학부모님 연락처가 열려 있습니다.' : '아래 2단계에서 학부모님 연락처가 열립니다.') : '매니저가 학부모님과 일정을 조율합니다.')) + '</span></div>' +
        '<button class="tk-link-btn" type="button" data-tk-action="reopen">답변 바꾸기</button>');
    }

    return flowCard(1, 'on', '이 레슨 진행할 수 있나요?', lead,
      '<div class="tk-form">' +
        (!post ? '<label class="tk-label" for="tk-days">수업 가능한 요일·시간 (선택)</label>' +
          '<input class="input" id="tk-days" maxlength="100" placeholder="예: 월·수 저녁 7시 이후" value="' + esc(c.avail_days || '') + '" />' : '') +
        '<label class="tk-label" for="tk-reason">기타 요구사항 / 가능 시간·메모 (선택)</label>' +
        '<textarea class="input" id="tk-reason" rows="3" style="min-height:78px" maxlength="500" ' +
          'placeholder="가능 시간이나 문의하실 내용을 적어 주세요. 예: 평일 저녁 7시 이후 가능, 주차 가능 여부 확인 부탁드립니다">' +
          esc(respondUI.memo || c.avail_note || '') + '</textarea>' +
        '<p class="tk-dim" style="font-size:12px;margin:0">진행이 어려우시면 사유를 함께 적어 주세요. 가능하실 때 적은 메모는 일정 입력 때 매니저에게 함께 전달됩니다.</p>' +
        '<div class="tk-actions tk-actions-2">' +
          '<button class="btn btn-primary btn-lg" type="button" data-tk-action="' + act + '" data-value="가능">진행 가능</button>' +
          '<button class="btn btn-ghost btn-lg tk-danger" type="button" data-tk-action="' + act + '" data-value="어려움">진행 어려움</button>' +
        '</div>' +
        (!post ? '<button class="tk-link-btn" type="button" data-tk-action="respond" data-value="휴식">당분간 레슨을 쉬고 싶어요</button>' : '') +
        (respondUI.reopen ? '<button class="tk-link-btn" type="button" data-tk-action="reopen-off">바꾸지 않고 그대로 두기</button>' : '') +
      '</div>',
      post ? '‘진행 가능’을 고르면 다음 단계에서 학부모님 연락처가 열립니다.' : null);
  }

  /* 2단계 — 학부모님 연락처 */
  function step2Card(st) {
    const c = st.candidate || {};
    const post = isPost(c);
    const answer = post ? (c.proceed || '') : (c.response || '');

    if (!c.selected) return '';
    if (answer !== '가능') {
      return flowCard(2, 'lock', '학부모님 연락처', null,
        '<p class="tk-lock-line">1단계에서 <b>[진행 가능]</b>을 선택하면 학부모님 연락처가 열립니다.</p>');
    }

    const k = st.contact || {};
    const tel = String(k.phone || '').replace(/[^0-9+]/g, '');
    const digits = String(k.phone || '').trim();
    return flowCard(2, respondUI.ack ? 'done' : 'on', '학부모님 연락처',
      '이제 학부모님께 직접 전화해 방문상담 일정을 정하실 수 있습니다.',
      '<dl class="tk-list">' +
        '<div><dt>학부모님</dt><dd>' + esc(dash(k.writer)) + '</dd></div>' +
        '<div><dt>휴대폰</dt><dd><a class="tk-tel" href="tel:' + esc(tel) + '">' + esc(dash(k.phone)) + '</a></dd></div>' +
        (k.kakao ? '<div><dt>카카오톡</dt><dd>' + esc(k.kakao) + '</dd></div>' : '') +
        '<div><dt>지역</dt><dd>' + esc(dash(k.addr)) + (k.post ? ' (' + esc(k.post) + ')' : '') + '</dd></div>' +
      '</dl>' +
      '<div class="tk-actions tk-actions-2">' +
        '<a class="btn btn-primary btn-lg" href="tel:' + esc(tel) + '">' + '전화 걸기</a>' +
        '<button class="btn btn-ghost btn-lg" type="button" data-tk-action="copy-phone" data-copy="' + esc(digits) + '">번호 복사</button>' +
      '</div>' +
      (respondUI.ack
        ? '<p class="tk-note">통화 확인 완료 — 아래 3단계에서 일정을 입력해 주세요.</p>'
        : '<button class="btn btn-soft btn-block" type="button" data-tk-action="ack-contact">통화했습니다 · 일정 입력하기</button>'),
      '통화가 어려우면 매니저(카카오톡 채널 ‘레슨나라’)에게 알려 주세요.');
  }

  /* 3단계 — 방문상담·첫 수업 일정 */
  function step3Card(st) {
    const c = st.candidate || {};
    const post = isPost(c);
    const answer = post ? (c.proceed || '') : (c.response || '');
    if (!c.selected) return '';
    if (c.report_at) return reportCard(st);
    if (answer !== '가능') {
      return flowCard(3, 'lock', '방문상담·첫 수업 일정', null,
        '<p class="tk-lock-line">1단계에서 <b>[진행 가능]</b>을 선택하면 일정 입력이 열립니다.</p>');
    }
    if (!respondUI.ack) {
      return flowCard(3, 'lock', '방문상담·첫 수업 일정', null,
        '<p class="tk-lock-line">2단계에서 <b>[통화했습니다 · 일정 입력하기]</b>를 누르면 열립니다. ' +
        '학부모님과 통화해 정한 <b>방문상담 날짜</b>와 <b>첫 수업 시작일</b>을 입력해 주세요.</p>');
    }
    return flowCard(3, 'on', '방문상담·첫 수업 일정', '통화로 정한 일정을 입력해 주세요. 두 날짜 모두 입력해야 저장됩니다.',
      '<div class="tk-form">' +
        '<div class="grid-2">' +
          '<div><label class="tk-label" for="tk-consult">방문상담 날짜 <span class="tk-req">필수</span></label>' +
            '<input class="input" id="tk-consult" type="date" value="' + esc(c.consult_date || '') + '" required /></div>' +
          '<div><label class="tk-label" for="tk-consult-time">방문상담 시간 (선택)</label>' +
            '<input class="input" id="tk-consult-time" maxlength="20" placeholder="예: 오후 7시" value="' + esc(c.consult_time || '') + '" /></div>' +
        '</div>' +
        '<label class="tk-label" for="tk-first">첫 수업 시작일 <span class="tk-req">필수</span></label>' +
        '<input class="input" id="tk-first" type="date" value="' + esc(c.first_lesson_date || '') + '" required />' +
        '<label class="tk-label" for="tk-note">기타 요구사항·메모 (선택)</label>' +
        '<textarea class="input" id="tk-note" rows="3" style="min-height:78px" maxlength="500" ' +
          'placeholder="예: 가능 시간, 주차 여부, 준비물 등 매니저에게 전할 내용">' +
          esc(respondUI.memo || c.avail_note || '') + '</textarea>' +
        '<button class="btn btn-primary btn-lg btn-block" type="button" data-tk-action="report">일정 저장</button>' +
      '</div>');
  }

  /* 2026-12-16 제이(@jei338) 요청: 선생님 링크에서는 일정만 보여 준다(레슨비·수수료·정산 내역은 관리자 화면 전용). */
  function reportCard(st) {
    const c = st.candidate || {};
    if (!c.report_at) return '';
    return '<div class="tk-card tk-flow-card done">' +
      '<div class="tk-flow-head"><span class="tk-flow-num">✓</span>' +
        '<div class="tk-flow-title"><h2>입력한 일정</h2><p>접수되었습니다. 변경이 필요하면 매니저에게 알려 주세요.</p></div>' +
        '<span class="tk-flow-tag done">완료</span></div>' +
      '<dl class="tk-list">' +
        '<div><dt>방문상담</dt><dd>' + esc(dash(c.consult_date)) + (c.consult_time ? ' ' + esc(c.consult_time) : '') + '</dd></div>' +
        '<div><dt>첫 수업</dt><dd>' + esc(dash(c.first_lesson_date)) + '</dd></div>' +
      '</dl>' +
    '</div>';
  }

  function stageBar(stageName) {
    const idx = STAGES.indexOf(stageKey(stageName)) + 1;
    return '<ol class="tk-steps">' + STAGES.map((s, i) =>
      '<li class="' + (i + 1 < idx ? 'done' : i + 1 === idx ? 'on' : '') + '"><span>' + (i + 1) + '</span>' + esc(stageText(s)) + '</li>'
    ).join('') + '</ol>';
  }

  /* ---------------- respond / match-report ---------------- */
  let current = { kind: 'respond', token: '' };

  function renderRespond(root) {
    root.innerHTML = loading();
    API.rpc('ln_match_get', { p_token: current.token }).then((st) => {
      if (!st || !st.lesson) throw new Error('응답을 읽지 못했습니다.');
      current.st = st;
      const c = st.candidate || {};
      const post = isPost(c);
      const answer = post ? (c.proceed || '') : (c.response || '');
      const railStates = c.report_at && (!post || answer === '가능')
        ? ['done', 'done', 'done']
        : !post
          ? [answer ? 'done' : 'on', 'lock', 'lock']
          : answer !== '가능'
            ? [answer ? 'done' : 'on', 'lock', 'lock']
            : ['done', respondUI.ack ? 'done' : 'on', respondUI.ack ? 'on' : 'lock'];
      root.innerHTML = '<div class="tk-stack">' +
        respondVerifyNudge(st) +
        stageBar(st.stage) +
        flowRail(railStates) +
        lessonCard(st.lesson, { hideEstimate: true }) +
        (st.teacher && (st.teacher.name || st.teacher.masked) ? '<div class="tk-card tk-teacher"><span class="tk-kicker">담당 선생님</span><h3>' +
          esc(st.teacher.name || st.teacher.masked) + ' 선생님' + (st.teacher.verified ? ' <span class="pill pill-verified">✓ 인증 선생님</span>' : '') + '</h3></div>' : '') +
        step1Card(st) +
        step2Card(st) +
        step3Card(st) +
        '<div class="tk-foot">문의: 카카오톡 채널 <a class="tk-kakao-link" href="' + esc(D.company.kakaoUrl) + '" target="_blank" rel="noopener noreferrer">‘레슨나라’</a> · ' + esc(D.company.email) + '</div>' +
        '</div>';
    }).catch((err) => { root.innerHTML = errBox(err && err.message); });
  }

  function pageRespond(q) {
    const token = tokenFrom(q);
    current = { kind: 'respond', token: token };
    respondUI = { ack: false, reopen: false, memo: '' };
    return {
      title: '선생님 매칭 안내 — 레슨나라',
      html: shell('선생님 매칭 안내', '로그인 없이 이 링크에서 바로 응답하고 일정을 입력할 수 있습니다.', '<div id="tk-root">' + loading() + '</div>'),
      after: function () {
        const root = document.getElementById('tk-root');
        if (!root) return;
        bindDelegates(root);
        if (!token) { root.innerHTML = errBox('링크에 토큰이 없습니다.'); return; }
        renderRespond(root);
      },
    };
  }

  /* ---------------- 매칭 확정 안내 (학부모 · 예전 #/deposit 링크 호환) ---------------- */
  function renderDeposit(root) {
    root.innerHTML = loading();
    API.rpc('ln_match_get', { p_token: current.token }).then((st) => {
      if (!st || !st.lesson) throw new Error('응답을 읽지 못했습니다.');
      current.st = st;
      const sel = !!(st.candidate && st.candidate.selected);
      root.innerHTML = '<div class="tk-stack">' +
        stageBar(st.stage) +
        lessonCard(st.lesson) +
        (st.teacher_contact && (st.teacher_contact.name || st.teacher_contact.phone)
          ? teacherContactBox(st)
          : (st.teacher && (st.teacher.masked || st.teacher.name) ? '<div class="tk-card tk-teacher"><span class="tk-kicker">안내 선생님</span><h3>' +
          esc(st.teacher_contact ? (st.teacher_contact.name || st.teacher.name) : (st.teacher.masked || st.teacher.name)) + ' 선생님' + (st.teacher.verified ? ' <span class="pill pill-verified">✓ 인증 선생님</span>' : '') + '</h3>' +
          (st.teacher.subject_1 ? '<p>' + esc(subjLabel(st.teacher.subject_1, st.teacher.kind_1)) + (st.teacher.career ? ' · 경력 ' + esc(st.teacher.career) + '년 이상' : '') + '</p>' : '') +
          '</div>' : '')) +
        (sel ? '' : matchPendingBox()) +
        '<div class="tk-foot">매칭 확정은 매니저가 확인해 안내드립니다. 문의: 카카오톡 채널 <a class="tk-kakao-link" href="' + esc(D.company.kakaoUrl) + '" target="_blank" rel="noopener noreferrer">‘레슨나라’</a></div>' +
        '</div>';
    }).catch((err) => { root.innerHTML = errBox(err && err.message); });
  }

  function pageDeposit(q) {
    const token = tokenFrom(q);
    current = { kind: 'deposit', token: token };
    return {
      title: '매칭 확정 안내 — 레슨나라',
      html: shell('매칭 확정 안내', '매칭이 확정되면 이 화면에서 확정 선생님의 연락처를 확인하실 수 있습니다.', '<div id="tk-root">' + loading() + '</div>'),
      after: function () {
        const root = document.getElementById('tk-root');
        if (!root) return;
        bindDelegates(root);
        if (!token) { root.innerHTML = errBox('링크에 토큰이 없습니다.'); return; }
        renderDeposit(root);
      },
    };
  }

  /* ---------------- profile-update ---------------- */
  let pf = { token: '', data: null, areas: [], activeSido: '서울', gate: null, hasBirthYear: null, done: null };

  /* 저장 완료 뒤에도 화면에 남는 안내 (2026-12-18 제이(@jei338) 님 요청)
     2.8초 토스트는 금방 사라져 선생님이 저장이 됐는지 헷갈린다. 저장 직후 상태를 pf.done 에
     남겨 renderProfile() 재조회로 화면을 다시 그려도 맨 위에 계속 보이게 한다.
     · 미인증 선생님: 담당자 확인 후 인증 배지가 부여된다는 안내까지
     · 이미 인증된 선생님: 완료 문구만 */
  function markSaved(res) {
    const r = res || {};
    pf.done = {
      at: r.profile_updated_at || new Date().toISOString(),
      verified: r.verified === true,
    };
  }

  function pfDoneHtml() {
    if (!pf.done) return '';
    const at = kstStamp(pf.done.at);
    return '<div class="pf-done" role="status" aria-live="polite">' +
      '<b>업데이트가 완료되었습니다.</b>' +
      (pf.done.verified ? '' : '<p>담당자 확인 후 인증 배지가 부여됩니다.</p>') +
      (at ? '<span class="pf-done-at">마지막 저장: ' + esc(at) + '</span>' : '') +
      '</div>';
  }

  /* ---------- 본인확인 게이트 (2026-12-09 → 2026-12-17 방안 A) ----------
     현행화 링크는 문자로 보내므로 번호가 바뀐 분에게 갈 수 있다. 토큰만 가진 제3자가
     개인정보를 보지 못하도록 서버(ln_profile_get/ln_profile_update)에서 먼저 확인한다.
     · 출생연도가 등록된 선생님: 성함 + 출생연도 4자리
     · 출생연도가 비어 있는 선생님: 성함 + 휴대폰 번호 뒷 4자리 (성함 단독 통과 없음)
     화면은 확인 전에는 아무 정보도 그리지 않는다. 5회 오입력 시 30분 잠금. */
  function gateHelpHtml() {
    return '<div class="pf-gate-help">' +
      '<b>안내 대상 선생님이 아니시거나 번호가 변경되셨나요?</b>' +
      '<p>잘못 받으신 문자라면 이 창을 닫으셔도 됩니다. <b>번호가 바뀐 기존 선생님</b>은 <a href="#/teacher-register">새 선생님 등록</a>에서 다시 등록해 주세요. 기존 프로필은 매니저가 확인해 정리해 드립니다.</p>' +
      '<p class="pf-gate-contact">문의: 카카오톡 채널 <a href="' + esc(D.company.kakaoUrl) + '" target="_blank" rel="noopener noreferrer">‘레슨나라’</a> · <a href="mailto:' + esc(D.company.email) + '">' + esc(D.company.email) + '</a></p>' +
      '</div>';
  }

  function gateCardHtml() {
    const noYear = pf.hasBirthYear === false;
    return '<div class="tk-stack">' +
      '<div class="tk-card pf-gate">' +
        '<div class="tk-card-head"><span class="tk-kicker">본인 확인</span>' +
          '<h2>' + (noYear ? '성함과 휴대폰 번호로 확인합니다' : '성함과 출생연도로 확인합니다') + '</h2>' +
          '<p>선생님 개인정보를 보호하기 위해 먼저 본인 확인을 합니다. 확인이 끝나면 프로필을 보고 그 자리에서 바로 수정할 수 있어요.</p></div>' +
        '<form class="pf-gate-form" id="pf-gate-form" novalidate>' +
          '<label class="tk-label" for="pf-gate-name">성함</label>' +
          '<input class="input" id="pf-gate-name" name="name" type="text" maxlength="20" autocomplete="name" enterkeyhint="next" placeholder="예: 김하늘" />' +
          (noYear
            ? '<label class="tk-label" for="pf-gate-phone">휴대폰 번호 뒷 4자리</label>' +
              '<input class="input" id="pf-gate-phone" name="phoneLast4" type="text" inputmode="numeric" maxlength="4" autocomplete="tel-national" enterkeyhint="go" placeholder="예: 1234" />' +
              '<p class="tk-note">성함과 <b>휴대폰 번호 뒷 4자리</b>로 확인합니다. 레슨나라에 등록하신 휴대폰 번호의 마지막 4자리입니다.</p>'
            : '<label class="tk-label" for="pf-gate-year">출생연도 (4자리)</label>' +
              '<input class="input" id="pf-gate-year" name="birthYear" type="text" inputmode="numeric" maxlength="4" autocomplete="bday-year" enterkeyhint="go" placeholder="예: 1993" />' +
              '<p class="tk-note">레슨나라에 등록하실 때 적어 주신 성함과 출생연도입니다.</p>') +
          '<div class="pf-gate-msg" id="pf-gate-msg" role="alert" hidden></div>' +
          '<button class="btn btn-primary btn-lg btn-block" type="submit" id="pf-gate-submit">본인 확인</button>' +
        '</form>' +
        gateHelpHtml() +
      '</div>' +
    '</div>';
  }

  function gateLockHtml(res) {
    const mins = Number(res && res.retry_after_minutes) || 30;
    return '<div class="tk-stack">' +
      '<div class="tk-card pf-gate pf-gate-locked">' +
        '<div class="tk-card-head"><span class="tk-kicker">본인 확인</span>' +
          '<h2>잠시 후 다시 시도해 주세요</h2>' +
          '<p>본인 확인을 여러 번 틀려 이 링크가 잠시 잠겼습니다.</p></div>' +
        '<div class="pf-gate-msg pf-gate-msg-lock" role="alert">' +
          '<b>약 ' + mins + '분 뒤에 다시 시도해 주세요.</b>' +
          '<p>' + esc((res && res.message) || '잠금이 풀린 뒤 다시 시도해 주시면 됩니다.') + '</p>' +
        '</div>' +
        gateHelpHtml() +
      '</div>' +
    '</div>';
  }

  function renderGate(root) {
    root.innerHTML = gateCardHtml();
    const form = document.getElementById('pf-gate-form');
    if (form) form.addEventListener('submit', (e) => { e.preventDefault(); submitGate(root); });
    const nameEl = document.getElementById('pf-gate-name');
    if (nameEl) setTimeout(() => { try { nameEl.focus({ preventScroll: true }); } catch (e) { /* noop */ } }, 80);
  }

  /* 링크 유효성·잠금·출생연도 유무를 먼저 확인한 뒤 본인확인 화면을 그린다.
     성함이 비어 있으면 시도 횟수가 늘지 않으므로 안전하다. */
  function loadGate(root) {
    root.innerHTML = loading();
    API.rpc('ln_profile_get', { p_token: pf.token })
      .then((res) => {
        if (res && res.locked) { root.innerHTML = gateLockHtml(res); return; }
        pf.hasBirthYear = !(res && res.has_birth_year === false);
        renderGate(root);
      })
      .catch((err) => { root.innerHTML = errBox((err && err.message) || '링크를 확인하지 못했습니다.'); });
  }

  function gateMsg(html, kind) {
    const box = document.getElementById('pf-gate-msg');
    if (!box) return;
    box.hidden = false;
    box.className = 'pf-gate-msg' + (kind ? ' pf-gate-msg-' + kind : '');
    box.innerHTML = html;
  }

  /* 사진·인증 오류를 화면에 남겨 두는 안내 박스 (토스트는 금방 사라진다) */
  function setInlineErr(id, msg) {
    const box = document.getElementById(id);
    if (!box) return;
    box.hidden = !msg;
    box.innerHTML = msg ? esc(msg) : '';
    if (msg) { try { box.scrollIntoView({ behavior: 'smooth', block: 'center' }); } catch (e) { /* noop */ } }
  }

  function submitGate(root) {
    const nameEl = document.getElementById('pf-gate-name');
    const yearEl = document.getElementById('pf-gate-year');
    const phoneEl = document.getElementById('pf-gate-phone');
    const btn = document.getElementById('pf-gate-submit');
    const name = ((nameEl && nameEl.value) || '').trim();
    const year = ((yearEl && yearEl.value) || '').replace(/[^0-9]/g, '');
    const last4 = ((phoneEl && phoneEl.value) || '').replace(/[^0-9]/g, '');
    if (!name) { gateMsg('성함을 입력해 주세요.', 'err'); if (nameEl) nameEl.focus(); return; }
    if (phoneEl && last4.length !== 4) { gateMsg('휴대폰 번호 뒷 4자리를 숫자 4자리로 입력해 주세요.', 'err'); if (phoneEl) phoneEl.focus(); return; }
    if (yearEl && year && year.length !== 4) { gateMsg('출생연도는 4자리로 입력해 주세요. (예: 1993)', 'err'); if (yearEl) yearEl.focus(); return; }
    if (btn) { btn.disabled = true; btn.textContent = '확인 중…'; }
    const restore = () => { if (btn) { btn.disabled = false; btn.textContent = '본인 확인'; } };
    API.rpc('ln_profile_get', { p_token: pf.token, p_name: name, p_birth_year: year || null, p_phone_last4: last4 || null })
      .then((res) => {
        if (res && res.ok) { pf.gate = { name: name, year: year, last4: last4 }; renderProfile(root); return; }
        restore();
        if (res && res.locked) { root.innerHTML = gateLockHtml(res); return; }
        /* 서버가 요구하는 확인 방식과 화면 상태가 어긋나면(방금 출생연도가 저장된 경우 등) 화면을 다시 그린다 */
        if (res && typeof res.has_birth_year === 'boolean' && (res.has_birth_year === false) !== (pf.hasBirthYear === false)) {
          pf.hasBirthYear = res.has_birth_year;
          renderGate(root);
          gateMsg(esc(res.message || '한 번 더 확인해 주세요.'), 'err');
          return;
        }
        if (res && (res.need === 'birth_year' || res.need === 'phone_last4')) {
          gateMsg(esc(res.message || (res.need === 'phone_last4' ? '휴대폰 번호 뒷 4자리를 입력해 주세요.' : '출생연도를 입력해 주세요.')), 'err');
          const el = res.need === 'phone_last4' ? phoneEl : yearEl;
          if (el) el.focus();
          return;
        }
        const left = (res && res.remaining != null) ? ' <span class="pf-gate-left">남은 횟수 ' + Number(res.remaining) + '회</span>' : '';
        gateMsg(esc((res && res.message) || (pf.hasBirthYear === false ? '성함 또는 휴대폰 번호 뒷 4자리가 일치하지 않습니다.' : '성함 또는 출생연도가 일치하지 않습니다.')) + left, 'err');
        if (nameEl) nameEl.focus();
      })
      .catch((err) => {
        restore();
        gateMsg(esc((err && err.message) || '본인 확인에 실패했습니다. 잠시 후 다시 시도해 주세요.'), 'err');
      });
  }

  /* 쓰기 요청에 함께 보낼 본인확인 값 — 출생연도 등록 선생님은 연도, 미등록 선생님은 휴대폰 뒷 4자리 */
  function gateArgs() {
    return {
      p_name: (pf.gate && pf.gate.name) || null,
      p_birth_year: (pf.gate && pf.gate.year) || null,
      p_phone_last4: (pf.gate && pf.gate.last4) || null,
    };
  }

  /* 쓰기 도중 게이트가 다시 걸린 경우(잠금 등) — 화면을 본인확인으로 되돌린다 */
  function handleGated(root, res) {
    pf.gate = null;
    if (res && typeof res.has_birth_year === 'boolean') pf.hasBirthYear = res.has_birth_year;
    if (res && res.locked) { root.innerHTML = gateLockHtml(res); return; }
    renderGate(root);
    if (res && res.message) gateMsg(esc(res.message), 'err');
  }

  /* 저장된 '레슨 가능 지역' 문장 → 2026 표준 구·군 선택값 목록.
     2026-12-22 제이(@jei338) 요청 — 옛 명칭·약칭·동네 이름(인천 중구/동구/서구·화성시·분당·동탄 등)이
     와도 data.js parseAreas 로 2026 표준 이름에 맞춰 칩 선택을 유지한다(조용히 사라지지 않음). */
  function areaGroupsFromText(text) {
    const groups = (D && D.parseAreas) ? D.parseAreas(text) : [];
    const out = [];
    groups.forEach((g) => {
      if (!g.gus || !g.gus.length) out.push({ sido: g.sido, gu: '' });
      else g.gus.forEach((gu) => out.push({ sido: g.sido, gu: gu }));
    });
    return out;
  }

  function areaHtml() {
    const tags = pf.areas.length
      ? pf.areas.map((a) => '<button type="button" class="area-tag" data-tk-action="pf-area-remove" data-sido="' + esc(a.sido) + '" data-gu="' + esc(a.gu || '') + '">' +
          esc(a.sido + ' ' + (a.gu || '전체')) + ' <span aria-hidden="true">×</span></button>').join('')
      : '<span class="area-empty">아래에서 시·도를 고르고 구·군을 탭해 추가하세요.</span>';
    const sidos = D.pickerSidos.map((s) => '<button type="button" class="chip' + (s === pf.activeSido ? ' active' : '') + '" data-tk-action="pf-sido" data-sido="' + esc(s) + '">' + esc(s) + '</button>').join('');
    const list = D.districtList(pf.activeSido);
    const has = (gu) => pf.areas.some((a) => a.sido === pf.activeSido && (a.gu || '') === (gu || ''));
    const chips = '<button type="button" class="chip' + (has('') ? ' active' : '') + '" data-tk-action="pf-area-all" data-sido="' + esc(pf.activeSido) + '">' + esc(pf.activeSido) + ' 전체</button>' +
      list.map((gu) => '<button type="button" class="chip' + (has(gu) ? ' active' : '') + '" data-tk-action="pf-area-toggle" data-sido="' + esc(pf.activeSido) + '" data-gu="' + esc(gu) + '">' + esc(gu) + '</button>').join('');
    return '<div class="reg-area-tags">' + tags + '</div>' +
      '<div class="chip-row scroll-x reg-area-sidos">' + sidos + '</div>' +
      '<div class="chip-row reg-area-gus">' + chips + '</div>';
  }

  function dayChipsHtml(currentDays) {
    const on = String(currentDays || '').split(/\s*,\s*/).map((s) => s.trim());
    return DAYS.map((d) => '<label class="chip' + (on.indexOf(d) >= 0 ? ' active' : '') + '"><input type="checkbox" name="pf-days" value="' + d + '"' + (on.indexOf(d) >= 0 ? ' checked' : '') + ' style="display:none" />' + d + '</label>').join('');
  }

  function statusLabel(s) { return { '활성': '활동 중', '미확인': '확인 필요', '휴식': '휴식 중', '비활성': '비활성 (공개 목록 미노출)', '탈퇴요청': '탈퇴 요청' }[s] || s || '활동 중'; }
  function isDormant(p) { return !p || p.status === '비활성' || p.status === '휴식' || p.status === '탈퇴요청'; }

  /* 생년월일 — 선생님 본인만 보는 정보(공개 프로필·학부모 전달 자료 비노출) */
  function birthText(p) {
    const y = String(p.birth_year || '').replace(/[^0-9]/g, '');
    const m = String(p.birth_month || '').replace(/[^0-9]/g, '');
    const d = String(p.birth_day || '').replace(/[^0-9]/g, '');
    if (!y) return '';
    if (m && d) return y + '-' + ('0' + m).slice(-2) + '-' + ('0' + d).slice(-2);
    if (m) return y + '-' + ('0' + m).slice(-2);
    return y + '년생';
  }
  function birthSelects(p) {
    const y = Number(String(p.birth_year || '').replace(/[^0-9]/g, '')) || 0;
    const m = Number(String(p.birth_month || '').replace(/[^0-9]/g, '')) || 0;
    const d = Number(String(p.birth_day || '').replace(/[^0-9]/g, '')) || 0;
    const cy = new Date().getFullYear();
    let yo = '<option value="">연도</option>';
    for (let i = cy; i >= 1930; i--) yo += '<option value="' + i + '"' + (y === i ? ' selected' : '') + '>' + i + '년</option>';
    let mo = '<option value="">월</option>';
    for (let i = 1; i <= 12; i++) mo += '<option value="' + i + '"' + (m === i ? ' selected' : '') + '>' + i + '월</option>';
    const max = m ? new Date(y || 2000, m, 0).getDate() : 31;
    let dd = '<option value="">일</option>';
    for (let i = 1; i <= max; i++) dd += '<option value="' + i + '"' + (d === i ? ' selected' : '') + '>' + i + '일</option>';
    const mustYear = pf.hasBirthYear === false;
    return '<div class="grid-3"><div><label class="tk-label" for="pf-byear">생년월일 (연도)' + (mustYear ? ' <span class="tk-dim">필수</span>' : '') + '</label><select class="input" id="pf-byear">' + yo + '</select></div>' +
      '<div><label class="tk-label" for="pf-bmonth">월</label><select class="input" id="pf-bmonth">' + mo + '</select></div>' +
      '<div><label class="tk-label" for="pf-bday">일</label><select class="input" id="pf-bday">' + dd + '</select></div></div>' +
      '<p class="tk-note">' + (mustYear
        ? '<b>출생연도는 필수</b>입니다. 본인 확인 기준으로 함께 저장됩니다. 관리자 확인용으로만 쓰며, 공개 프로필·학부모님께 전달되는 자료에는 표시되지 않습니다.'
        : '관리자 확인용으로만 쓰며, 공개 프로필·학부모님께 전달되는 자료에는 표시되지 않습니다. (선택)') + '</p>';
  }

  function profileBody(p) {
    const verified = p.verified ? ' <span class="pill pill-verified">✓ 인증 선생님</span>' : '';
    const extras = Array.isArray(p.extra_instruments) ? p.extra_instruments : [];
    const extraChips = '<div class="chip-row" id="pf-extra">' + (D.extraInstruments || []).map((n) => {
      const on = extras.indexOf(n) >= 0;
      return '<label class="chip' + (on ? ' active' : '') + '"><input type="checkbox" name="pf-extra" value="' + esc(n) + '"' + (on ? ' checked' : '') + ' style="display:none" />' + esc(n) + '</label>';
    }).join('') + '</div>';
    const verifyLine = p.verify_status === 'requested'
      ? '<p class="tk-note">인증 신청이 접수되었습니다. 매니저 확인 후 배지가 표시됩니다. (' + esc(p.verify_at ? String(p.verify_at).slice(0, 10) : '') + ')</p>'
      : p.verified ? '<p class="tk-note">전공 인증이 완료된 선생님입니다.</p>' : '';
    return '<div class="tk-card">' +
        '<div class="tk-card-head"><span class="tk-kicker">내 프로필</span>' +
          '<h2>' + esc(p.name || p.masked) + ' 선생님' + verified + '</h2>' +
          '<p>' + esc(subjLabel(p.subject_1, p.kind_1)) + ' · ' + esc(p.area_text || '지역 미기재') + '</p>' +
          (kstStamp(p.profile_updated_at) ? '<p class="pf-saved-at">마지막 저장: ' + esc(kstStamp(p.profile_updated_at)) + '</p>' : '') +
        '</div>' +
        '<dl class="tk-list">' +
          '<div><dt>현재 상태</dt><dd><b>' + esc(statusLabel(p.status)) + '</b></dd></div>' +
          '<div><dt>레슨 가능 요일</dt><dd>' + esc(dash(p.days)) + '</dd></div>' +
          '<div><dt>경력</dt><dd>' + esc(API.label(API.CAREER, p.career) || '-') + '</dd></div>' +
          '<div><dt>추가 악기</dt><dd>' + esc(extras.length ? extras.join(', ') : '-') + '</dd></div>'+
          '<div><dt>생년월일</dt><dd>' + esc(birthText(p) || '-') + '</dd></div>' +
          '<div><dt>학력 구분</dt><dd>' + esc(API.label(API.TEACHER_TYPE, p.teacher_type) || '-') +
            (p.grade ? ' · ' + esc(p.grade) + '학년' + (p.grade_year ? ' (' + esc(p.grade_year) + '년 기준)' : '') : '') + '</dd></div>' +
          '<div><dt>대학교</dt><dd>' + esc(dash(p.school)) + '</dd></div>' +
          '<div><dt>대학교 전공</dt><dd>' + esc(dash(p.major)) + '</dd></div>' +
          '<div><dt>대학원</dt><dd>' + esc(dash(p.grad_school)) + '</dd></div>' +
          '<div><dt>대학원 전공</dt><dd>' + esc(dash(p.grad_major)) + '</dd></div>' +
          '<div><dt>휴대폰</dt><dd>' + esc(dash(p.phone)) + '</dd></div>' +
        '</dl>' + verifyLine +
      '</div>' +
      '<div class="tk-card"><div class="tk-card-head"><span class="tk-kicker">내 정보 수정</span>' +
        '<h2>' + (isDormant(p) ? '계속 활동하기' : '내 정보 수정') + '</h2><p>' +
        (isDormant(p)
          ? '지금은 공개 선생님 목록에 노출되지 않은 상태입니다. 학력·지역·요일·경력을 지금 상태로 확인하고 [저장하고 계속 활동하기]를 누르면 다시 선생님 목록에 노출됩니다.'
          : '학력(대학교·대학원 전공)·지역·요일·경력·소개를 지금 상태로 고쳐 주세요. 저장하면 바로 매칭에 반영됩니다.') +
        '</p></div>' +
        '<div class="tk-form">' +
          '<div class="grid-2">' +
            '<div><label class="tk-label" for="pf-type">학력 구분</label><select class="input" id="pf-type">' +
              '<option value=""' + (p.teacher_type == null ? ' selected' : '') + '>선택 안 함</option>' +
              ['1', '2', '3', '4', '6', '5'].map((v) => '<option value="' + v + '"' + (String(p.teacher_type) === v ? ' selected' : '') + '>' + esc(API.label(API.TEACHER_TYPE, Number(v))) + '</option>').join('') +
            '</select></div>' +
            '<div id="pf-grade-wrap"' + ((Number(p.teacher_type) === 1 || Number(p.teacher_type) === 6) ? '' : ' hidden') + '><label class="tk-label" for="pf-grade">학년 (대학교 재학·휴학)</label><select class="input" id="pf-grade">' +
              '<option value="">선택</option>' + [1, 2, 3, 4].map((n) => '<option value="' + n + '"' + (Number(p.grade) === n ? ' selected' : '') + '>' + n + '학년</option>').join('') +
            '</select></div>' +
          '</div>' +
          '<div class="grid-2">' +
            '<div><label class="tk-label" for="pf-school">대학교</label><input class="input" id="pf-school" maxlength="60" value="' + esc(eduOf(p.school)) + '" placeholder="예: 한국예술종합학교" /></div>' +
            '<div><label class="tk-label" for="pf-major">대학교 전공</label><input class="input" id="pf-major" maxlength="60" value="' + esc(eduOf(p.major)) + '" placeholder="예: 바이올린" /></div>' +
          '</div>' +
          '<div class="grid-2">' +
            '<div><label class="tk-label" for="pf-gradschool">대학원</label><input class="input" id="pf-gradschool" maxlength="60" value="' + esc(eduOf(p.grad_school)) + '" placeholder="대학원이 없으면 비워 두세요" /></div>' +
            '<div><label class="tk-label" for="pf-gradmajor">대학원 전공</label><input class="input" id="pf-gradmajor" maxlength="60" value="' + esc(eduOf(p.grad_major)) + '" placeholder="예: 음악교육" /></div>' +
          '</div>' +
          '<div class="grid-2">' +
            '<div><label class="tk-label" for="pf-career">레슨 경력</label><select class="input" id="pf-career">' +
              '<option value="">선택</option>' + [1, 2, 3, 4, 5, 6, 7, 8].map((n) => '<option value="' + n + '"' + (Number(p.career) === n ? ' selected' : '') + '>' + (n === 1 ? '1년 이하' : n + '년 이상') + '</option>').join('') +
            '</select></div>' +
            '<div><label class="tk-label">레슨 가능 요일</label><div class="chip-row" id="pf-days">' + dayChipsHtml(p.days) + '</div></div>' +
          '</div>' +
          '<label class="tk-label">레슨 가능한 추가 악기 <span class="tk-dim">(선택 · 중복 선택 가능)</span></label>' +
          extraChips +
          '<p class="tk-note">세부 전공 외에 더 가르칠 수 있는 악기입니다. 고르지 않아도 되고, 여러 개를 고를 수 있어요. 공개 프로필에 ‘추가 악기’로 표시됩니다.</p>' +
          birthSelects(p) +
          '<label class="tk-label">방문 레슨 가능 지역</label>' +
          '<div id="pf-area">' + areaHtml() + '</div>' +
          '<label class="tk-label" for="pf-photo">프로필 사진 (선택 · 관리자 확인용)</label>' +
          '<input class="input" id="pf-photo" type="file" accept="image/*" />' +
          '<p class="tk-note">학부모·외부에 공개되지 않으며 매칭 상담 시 담당 매니저 확인용으로만 사용됩니다. 휴대폰 사진 그대로 올리면 자동으로 줄여서 저장합니다.' +
            (p.has_photo ? ' · 현재 사진 등록됨' : '') + '</p>' +
          '<div class="pf-photo-err" id="pf-photo-err" hidden></div>' +
          '<label class="tk-label" for="pf-intro">자기소개 · 경력 사항</label>' +
          '<textarea class="input" id="pf-intro" rows="6" maxlength="2000">' + esc(p.intro || '') + '</textarea>' +
          '<button class="btn btn-primary btn-lg btn-block" type="button" data-tk-action="pf-save">저장하고 계속 활동하기</button>' +
          (p.verified ? '' : '<p class="tk-note pf-save-hint">아래 <b>전공 인증</b>에 서류 사진을 첨부해 두면 이 저장 버튼 한 번으로 <b>프로필 저장 + 인증 신청</b>이 함께 접수됩니다.</p>') +
        '</div></div>' +
      '<div class="tk-card" id="pf-verify-card"><div class="tk-card-head"><span class="tk-kicker">전공 인증</span><h2>✓ 인증 선생님 배지 신청</h2>' +
        '<p>' + (p.verified
          ? '이미 전공 인증이 완료된 선생님입니다. 감사합니다!'
          : '서류 사진 1장이면 30초 만에 끝나요. 졸업·재학증명서·학생증 사진을 올리거나, 학교 웹메일·연주 영상·카카오톡 채널 중 편한 방법으로 보내 주셔도 됩니다.') + '</p></div>' +
        (p.verified
          ? '<p class="tk-note">✓ 인증 선생님 배지가 프로필에 표시되어 매칭 시 우선 노출됩니다.</p>'
          : '<div class="pf-verify-hl"><span class="pf-verify-hl-badge">1순위 추천</span><div><b>전공 인증 서류를 올려 인증을 완료하시면 레슨 연결 시 우선순위로 배정(1순위 추천)됩니다.</b><p>인증 선생님 배지가 프로필에 표시되고, 학부모님 레슨 신청이 들어올 때 먼저 추천됩니다.</p></div></div>' +
            (p.verify_status === 'requested' ? '<p class="tk-note">인증 신청이 접수되어 있습니다. 매니저가 확인한 뒤 배지를 등록합니다.</p>' : '') + '<div class="tk-form">' +
          '<label class="tk-label" for="pf-vfile">서류 사진 1장 올리기 <span class="tk-dim">(가장 빠름)</span></label>' +
          '<input class="input" id="pf-vfile" type="file" accept="image/*" />' +
          '<p class="tk-note">졸업·재학증명서·학생증·졸업장 사진 중 1장. 주민등록번호 뒷자리·상세주소는 가린 뒤 올려주세요. 휴대폰 사진 그대로 올리면 자동으로 줄여서 저장합니다.' +
            (p.has_verify_photo ? ' · 인증 서류 사진이 접수되어 있습니다' : '') + '</p>' +
          '<div class="pf-photo-err" id="pf-verify-err" hidden></div>' +
          '<label class="tk-label" for="pf-vmethod">또는 인증 방법 선택</label>' +
          '<select class="input" id="pf-vmethod">' +
            '<option value="docs">졸업·재학증명서 / 학생증 사진</option>' +
            '<option value="mail">대학교 웹메일(.ac.kr)</option>' +
            '<option value="link">연주·레슨 영상 또는 SNS 링크</option>' +
            '<option value="kakao">카카오톡 채널로 사진 전송</option>' +
          '</select>' +
          '<label class="tk-label" for="pf-vnote">제출 내용 (메일 주소·링크·보낸 시기 등)</label>' +
          '<input class="input" id="pf-vnote" maxlength="300" placeholder="예: hong@xxx.ac.kr / 유튜브 링크 / 12/6 카톡 전송" />' +
          '<p class="tk-note">사진은 위에서 바로 올리거나 카카오톡 채널 ‘레슨나라’로 보내 주세요.</p>' +
          '<a class="btn btn-soft btn-sm" style="margin-top:8px" href="' + esc(D.company.kakaoUrl) + '" target="_blank" rel="noopener noreferrer">카카오톡 채널 열기</a>' +
          '<button class="btn btn-primary btn-lg btn-block" type="button" data-tk-action="pf-verify">✓ 인증 신청하기</button>' +
        '</div>') +
      '<div class="tk-card tk-danger-card"><div class="tk-card-head"><span class="tk-kicker">잠시 쉬어가기</span><h2>휴식 또는 탈퇴</h2>' +
        '<p>휴식으로 바꾸면 매칭 추천에서 제외되고 공개 목록에서 내려갑니다. 언제든 다시 활동할 수 있습니다.</p></div>' +
        '<div class="tk-actions">' +
          '<button class="btn btn-ghost btn-lg" type="button" data-tk-action="pf-rest">휴식 전환 (매칭 제외)</button>' +
          '<button class="btn btn-ghost btn-lg tk-danger" type="button" data-tk-action="pf-leave">탈퇴 요청</button>' +
        '</div></div>' +
      '<div class="tk-foot">문의: 카카오톡 채널 <a class="tk-kakao-link" href="' + esc(D.company.kakaoUrl) + '" target="_blank" rel="noopener noreferrer">‘레슨나라’</a> · ' + esc(D.company.email) + '</div>';
  }

  function renderProfile(root) {
    if (!pf.gate) { renderGate(root); return; }
    root.innerHTML = loading();
    API.rpc('ln_profile_get', Object.assign({ p_token: pf.token }, gateArgs())).then((p) => {
      if (p && p.gated) { handleGated(root, p); return; }
      if (typeof p.has_birth_year === 'boolean') pf.hasBirthYear = p.has_birth_year;
      pf.data = p;
      pf.areas = areaGroupsFromText(p.area_text);
      const s = pf.areas.length
        ? pf.areas[0].sido
        : D.pickerSidos.filter((x) => (p.area_text || '').indexOf(x) >= 0)[0];
      if (s) pf.activeSido = s;
      root.innerHTML = '<div class="tk-stack">' + pfDoneHtml() + profileBody(p) + '</div>';
      root.querySelectorAll('input[name="pf-days"]').forEach((cb) => {
        cb.addEventListener('change', () => {
          const label = cb.closest('.chip');
          if (label) label.classList.toggle('active', cb.checked);
        });
      });
      /* ‘지금 바로 30초 인증하기’로 들어온 경우 인증 영역으로 바로 이동 */
      if (pf.verifyFocus && !p.verified) {
        const card = document.getElementById('pf-verify-card');
        if (card) setTimeout(() => { card.scrollIntoView({ behavior: 'smooth', block: 'start' }); }, 120);
        const f = document.getElementById('pf-vfile');
        if (f) setTimeout(() => { try { f.focus({ preventScroll: true }); } catch (e) { /* noop */ } }, 420);
      }
    }).catch((err) => { root.innerHTML = errBox(err && err.message); });
  }

  function pageProfile(q) {
    const token = tokenFrom(q);
    pf = { token: token, data: null, areas: [], activeSido: '서울', verifyFocus: !!(q && q.verify), gate: null, hasBirthYear: null, done: null };
    return {
      title: '선생님 프로필 현행화 — 레슨나라',
      html: shell('선생님 프로필 현행화', '로그인 없이 이 링크에서 내 프로필을 최신 상태로 고칠 수 있습니다.',
        revampNoticeHtml() + '<div id="tk-root">' + loading() + '</div>'),
      after: function () {
        const root = document.getElementById('tk-root');
        if (!root) return;
        bindDelegates(root);
        if (!token) { root.innerHTML = errBox('링크에 토큰이 없습니다.'); return; }
        loadGate(root);
      },
    };
  }

  /* ---------------- 이벤트 (위임) ---------------- */
  function bindDelegates(root) {
    root.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-tk-action]');
      if (!btn || !root.contains(btn)) return;
      handleAction(btn, root);
    });
    root.addEventListener('change', (e) => {
      if (!e.target) return;
      /* 추가 악기 칩 — 체크 상태를 칩 모양에 반영 */
      if (e.target.matches && e.target.matches('input[name="pf-extra"]')) {
        const lab = e.target.closest('.chip');
        if (lab) lab.classList.toggle('active', e.target.checked);
        return;
      }
      if (e.target.id === 'pf-byear' || e.target.id === 'pf-bmonth') {
        const dEl = document.getElementById('pf-bday');
        if (dEl) {
          const y = Number((document.getElementById('pf-byear') || {}).value || 0);
          const m = Number((document.getElementById('pf-bmonth') || {}).value || 0);
          const max = m ? new Date(y || 2000, m, 0).getDate() : 31;
          const cur = Number(dEl.value || 0);
          dEl.innerHTML = '<option value="">일</option>' +
            Array.from({ length: max }, (_, i) => '<option value="' + (i + 1) + '">' + (i + 1) + '일</option>').join('');
          dEl.value = cur && cur <= max ? String(cur) : '';
        }
        return;
      }
      if (e.target.id !== 'pf-type') return;
      const wrap = document.getElementById('pf-grade-wrap');
      const grade = document.getElementById('pf-grade');
      const need = e.target.value === '1' || e.target.value === '6';
      if (wrap) wrap.hidden = !need;
      if (grade && !need) grade.value = '';
    });
  }

  function handleAction(btn, root) {
    const act = btn.dataset.tkAction;

    if (act === 'vn-open') {
      const box = document.getElementById('tk-vn-upload');
      if (box) {
        box.hidden = false;
        box.scrollIntoView({ behavior: 'smooth', block: 'center' });
        const f = document.getElementById('tk-vn-file');
        if (f) setTimeout(() => { try { f.focus({ preventScroll: true }); } catch (e) { /* noop */ } }, 280);
      }
      return;
    }
    if (act === 'vn-upload') {
      const input = document.getElementById('tk-vn-file');
      const file = input && input.files && input.files[0];
      const token = btn.dataset.token || '';
      if (!file) { toast('서류 사진 1장을 선택해 주세요.', true); if (input) input.focus(); return; }
      if (!token) { toast('인증 링크를 찾지 못했습니다. 매니저에게 문의해 주세요.', true); return; }
      const old = btn.innerHTML;
      btn.disabled = true;
      btn.innerHTML = '사진 올리는 중…';
      API.uploadVerifyPhoto(file)
        .then((path) => {
          btn.innerHTML = '신청 접수 중…';
          return API.rpc('ln_profile_update', {
            p_token: token, p_action: 'verify',
            p_payload: { method: 'docs', note: '서류 사진 제출' + (file.name ? ' · ' + file.name : ''), photo_path: path },
          });
        })
        .then(() => {
          toast('인증 신청이 접수되었습니다. 매니저 확인 후 배지가 등록돼요.');
          if (current.kind === 'deposit') renderDeposit(root); else renderRespond(root);
        })
        .catch((err) => {
          btn.disabled = false;
          btn.innerHTML = old;
          toast((err && err.message) || '인증 신청을 접수하지 못했습니다. 잠시 후 다시 시도해주세요.', true);
        });
      return;
    }

    if (act === 'reopen') {
      respondUI.reopen = true;
      if (current.kind === 'deposit') renderDeposit(root); else renderRespond(root);
      return;
    }
    if (act === 'reopen-off') {
      respondUI.reopen = false;
      if (current.kind === 'deposit') renderDeposit(root); else renderRespond(root);
      return;
    }

    if (act === 'ack-contact') {
      respondUI.ack = true;
      renderRespond(root);
      const box = document.getElementById('tk-step-3');
      if (box) setTimeout(() => box.scrollIntoView({ behavior: 'smooth', block: 'center' }), 80);
      return;
    }
    if (act === 'copy-phone') {
      const text = btn.dataset.copy || '';
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(text).then(
          () => toast('학부모님 번호를 복사했습니다.'),
          () => toast('복사가 차단되었습니다. 번호를 직접 확인해 주세요.', true));
      } else {
        toast('복사가 지원되지 않는 브라우저입니다. 번호를 직접 확인해 주세요.', true);
      }
      return;
    }

    if (act === 'proceed') {
      const value = btn.dataset.value || '';
      const memo = ((document.getElementById('tk-reason') || {}).value || '').trim();
      if (value === '어려움' && !memo) {
        toast('진행이 어려우시면 사유를 간단히 적어 주세요.', true);
        const el = document.getElementById('tk-reason');
        if (el) el.focus();
        return;
      }
      respondUI.memo = memo;
      btn.disabled = true;
      API.rpc('ln_respond_proceed', { p_token: current.token, p_proceed: value, p_reason: memo || null })
        .then(() => {
          respondUI.reopen = false;
          toast(value === '가능' ? '진행 가능으로 답했습니다. 학부모님 연락처가 열렸습니다.' + (memo ? ' 남기신 메모는 일정 입력 때 함께 전달됩니다.' : '') : '사유와 함께 전달했습니다. 매니저가 확인합니다.');
          renderRespond(root);
          if (value === '가능') {
            const box = document.getElementById('tk-step-2');
            if (box) setTimeout(() => box.scrollIntoView({ behavior: 'smooth', block: 'center' }), 80);
          }
        })
        .catch((err) => { btn.disabled = false; toast((err && err.message) || '응답을 보내지 못했습니다.', true); });
      return;
    }

    if (act === 'respond') {
      const days = (document.getElementById('tk-days') || {}).value || '';
      const note = (document.getElementById('tk-reason') || document.getElementById('tk-note') || {}).value || '';
      const value = btn.dataset.value || '';
      if (value === '어려움' && !note.trim()) {
        toast('진행이 어려우시면 사유를 간단히 적어 주세요.', true);
        const el = document.getElementById('tk-reason');
        if (el) el.focus();
        return;
      }
      btn.disabled = true;
      API.rpc('ln_match_respond', {
        p_token: current.token, p_response: value, p_days: days,
        p_note: note, p_reason: value === '어려움' ? note : null,
      })
        .then((r) => {
          respondUI.reopen = false;
          toast(r && r.response === '휴식' ? '휴식으로 전환했습니다. 매니저가 확인합니다.' : '응답을 보냈습니다.');
          if (current.kind === 'deposit') renderDeposit(root); else renderRespond(root);
        })
        .catch((err) => { btn.disabled = false; toast((err && err.message) || '응답을 보내지 못했습니다.', true); });
      return;
    }

    if (act === 'report') {
      const consult = (document.getElementById('tk-consult') || {}).value || '';
      const consultTime = ((document.getElementById('tk-consult-time') || {}).value || '').trim();
      const first = (document.getElementById('tk-first') || {}).value || '';
      const note = ((document.getElementById('tk-note') || {}).value || '').trim();
      if (!consult) { toast('방문상담 날짜를 선택해 주세요.', true); const el = document.getElementById('tk-consult'); if (el) el.focus(); return; }
      if (!first) { toast('첫 수업 시작일을 선택해 주세요.', true); const el = document.getElementById('tk-first'); if (el) el.focus(); return; }
      btn.disabled = true;
      /* 선생님 링크 저장은 일정만 보낸다. 레슨비·수수료·정산 저장은 관리자(#/admin) 정산 계산기에서만 한다. */
      API.rpc('ln_match_report', { p_token: current.token, p_consult_date: consult, p_first_lesson: first, p_consult_time: consultTime || null, p_note: note || null })
        .then(() => { toast('일정을 저장했습니다.'); renderRespond(root); })
        .catch((err) => { btn.disabled = false; toast((err && err.message) || '저장하지 못했습니다.', true); });
      return;
    }

    if (act === 'pf-sido') {
      pf.activeSido = btn.dataset.sido;
      rerenderAreas();
      return;
    }
    if (act === 'pf-area-all') {
      const sido = btn.dataset.sido;
      pf.areas = pf.areas.filter((a) => a.sido !== sido);
      pf.areas.push({ sido: sido, gu: '' });
      rerenderAreas();
      return;
    }
    if (act === 'pf-area-toggle') {
      const sido = btn.dataset.sido, gu = btn.dataset.gu;
      const has = pf.areas.some((a) => a.sido === sido && a.gu === gu);
      if (has) pf.areas = pf.areas.filter((a) => !(a.sido === sido && a.gu === gu));
      else pf.areas.push({ sido: sido, gu: gu });
      rerenderAreas();
      return;
    }
    if (act === 'pf-area-remove') {
      const sido = btn.dataset.sido, gu = btn.dataset.gu;
      pf.areas = pf.areas.filter((a) => !(a.sido === sido && (a.gu || '') === (gu || '')));
      rerenderAreas();
      return;
    }

    if (act === 'pf-save') {
      const days = Array.from(document.querySelectorAll('input[name="pf-days"]:checked')).map((c) => c.value);
      const typeVal = (document.getElementById('pf-type') || {}).value || '';
      const gradeVal = (document.getElementById('pf-grade') || {}).value || '';
      const needGrade = typeVal === '1' || typeVal === '6';
      if (needGrade && !gradeVal) { toast('학년을 선택해주세요.', true); return; }
      /* 2026-12-17 방안 A — 출생연도를 등록하지 않은 선생님은 저장할 때 출생연도를 함께 남긴다(필수) */
      const needBirthYear = pf.hasBirthYear === false;
      const pickedYear = ((document.getElementById('pf-byear') || {}).value || '').replace(/[^0-9]/g, '');
      if (needBirthYear && pickedYear.length !== 4) {
        toast('출생연도를 선택해주세요. (본인 확인 기준으로 함께 저장됩니다)', true);
        const el = document.getElementById('pf-byear');
        if (el) { el.scrollIntoView({ behavior: 'smooth', block: 'center' }); try { el.focus({ preventScroll: true }); } catch (e) { /* noop */ } }
        return;
      }
      const photoInput = document.getElementById('pf-photo');
      const photoFile = photoInput && photoInput.files && photoInput.files[0];
      /* 아래 전공 인증 카드에 서류를 첨부만 해 둔 경우까지 함께 접수한다 */
      const vFileInput = document.getElementById('pf-vfile');
      const vFile = vFileInput && vFileInput.files && vFileInput.files[0];
      const vNote = ((document.getElementById('pf-vnote') || {}).value || '').trim();
      const payload = {
        days: days.join(', '),
        career: (document.getElementById('pf-career') || {}).value || null,
        intro: (document.getElementById('pf-intro') || {}).value || '',
        areas: pf.areas,
        teacher_type: typeVal || null,
        grade: needGrade ? Number(gradeVal) : null,
        school: (document.getElementById('pf-school') || {}).value || '',
        major: (document.getElementById('pf-major') || {}).value || '',
        grad_school: (document.getElementById('pf-gradschool') || {}).value || '',
        grad_major: (document.getElementById('pf-gradmajor') || {}).value || '',
        birth_year: (document.getElementById('pf-byear') || {}).value || '',
        birth_month: (document.getElementById('pf-bmonth') || {}).value || '',
        birth_day: (document.getElementById('pf-bday') || {}).value || '',
        extra_instruments: Array.from(document.querySelectorAll('input[name="pf-extra"]:checked')).map((c) => c.value),
      };
      btn.disabled = true;
      btn.textContent = (photoFile || vFile) ? '사진 올리는 중…' : '저장 중…';
      let photoWarn = '';
      let savedRes = null;
      /* 프로필 사진은 ‘선택’이라 올리지 못해도 나머지 내용은 저장한다(pf-save 전체를 막지 않음) */
      (photoFile
        ? API.uploadTeacherPhoto(photoFile).catch((err) => {
            photoWarn = (err && err.message) || '프로필 사진을 올리지 못했습니다.';
            return null;
          })
        : Promise.resolve(null))
        .then((path) => {
          if (path) payload.photo_path = path;
          btn.textContent = '저장 중…';
          return API.rpc('ln_profile_update', Object.assign({ p_token: pf.token, p_action: 'activate', p_payload: payload }, gateArgs()));
        })
        .then((r) => {
          if (r && r.gated) {
            btn.disabled = false; btn.textContent = '저장하고 계속 활동하기';
            setInlineErr('pf-photo-err', photoWarn);
            handleGated(root, r);
            return null;
          }
          savedRes = r;   /* 저장 결과(저장 시각·인증 여부) — 재조회 화면의 완료 안내에 쓴다 */
          /* 저장으로 출생연도가 새로 채워졌으면, 같은 화면의 후속 액션(verify 등)이
             ‘출생연도 필요’로 막히지 않도록 본인확인 상태도 함께 갱신한다. */
          if (pf.hasBirthYear === false) {
            const y = String((r && r.birth_year) || pickedYear || '').replace(/[^0-9]/g, '');
            if (y.length === 4) {
              pf.hasBirthYear = true;
              pf.gate = { name: (pf.gate && pf.gate.name) || null, year: y, last4: (pf.gate && pf.gate.last4) || null };
            }
          }
          /* 인증 서류를 첨부만 해 두고 위 저장 버튼을 누른 경우 — 저장과 인증 신청을 한 번에 처리 */
          if (!vFile) return { skip: true };
          btn.textContent = '인증 서류 올리는 중…';
          return API.uploadVerifyPhoto(vFile)
            .then((vpath) => API.rpc('ln_profile_update', Object.assign({
              p_token: pf.token, p_action: 'verify',
              p_payload: {
                method: 'docs',
                note: vNote || ('서류 사진 제출' + (vFile.name ? ' · ' + vFile.name : '')),
                photo_path: vpath,
              },
            }, gateArgs())))
            .then((rv) => (rv && rv.gated ? { gated: true, res: rv } : { ok: true }))
            .catch((err) => ({ ok: false, msg: (err && err.message) || '인증 서류를 접수하지 못했습니다.' }));
        })
        .then((vres) => {
          if (!vres) return;                       /* 게이트로 되돌린 경우 */
          btn.disabled = false;
          btn.textContent = '저장하고 계속 활동하기';
          if (vres.gated) { setInlineErr('pf-photo-err', photoWarn); handleGated(root, vres.res); return; }
          if (vres.ok) {
            setInlineErr('pf-photo-err', photoWarn);
            markSaved(savedRes);
            toast(photoWarn
              ? '내용은 저장하고 인증 신청도 접수했습니다. 다만 프로필 사진은 올리지 못했습니다.'
              : '저장했습니다. 전공 인증 신청도 함께 접수되었습니다. 매니저 확인 후 배지가 표시됩니다.');
            renderProfile(root);
            return;
          }
          if (vres.skip) {
            if (photoWarn) {
              setInlineErr('pf-photo-err', photoWarn);
              toast('내용은 저장했습니다. 다만 프로필 사진은 올리지 못했습니다. ' + photoWarn, true);
            } else {
              toast('저장했습니다. 프로필이 최신 상태로 반영되었습니다.');
            }
            markSaved(savedRes);
            renderProfile(root);
            return;
          }
          /* 프로필은 저장됐고 인증 서류만 실패 — 고른 파일을 그대로 두고 안내만 보여 준다 */
          if (photoWarn) setInlineErr('pf-photo-err', photoWarn);
          setInlineErr('pf-verify-err', '프로필은 저장했습니다. 다만 인증 서류는 접수하지 못했습니다. ' + (vres.msg || ''));
          toast('프로필은 저장했습니다. 인증 서류만 다시 확인해 주세요.', true);
        })
        .catch((err) => {
          btn.disabled = false;
          btn.textContent = '저장하고 계속 활동하기';
          toast((err && err.message) || '저장하지 못했습니다.', true);
        });
      return;
    }
    if (act === 'pf-verify') {
      const method = (document.getElementById('pf-vmethod') || {}).value || 'docs';
      const note = ((document.getElementById('pf-vnote') || {}).value || '').trim();
      const fileInput = document.getElementById('pf-vfile');
      const file = fileInput && fileInput.files && fileInput.files[0];
      if (!file && !note) {
        toast('서류 사진 1장을 올리거나 제출 내용을 적어 주세요.', true);
        if (fileInput) { fileInput.scrollIntoView({ behavior: 'smooth', block: 'center' }); fileInput.focus({ preventScroll: true }); }
        return;
      }
      const old = btn.innerHTML;
      btn.disabled = true;
      setInlineErr('pf-verify-err', '');
      if (file) btn.innerHTML = '사진 올리는 중…';
      (file ? API.uploadVerifyPhoto(file) : Promise.resolve(null))
        .then((path) => {
          if (file) btn.innerHTML = '신청 접수 중…';
          const payload = {
            method: file ? 'docs' : method,
            note: note || ('서류 사진 제출' + (file && file.name ? ' · ' + file.name : '')),
          };
          if (path) payload.photo_path = path;
          return API.rpc('ln_profile_update', Object.assign({ p_token: pf.token, p_action: 'verify', p_payload: payload }, gateArgs()));
        })
        .then((r) => {
          if (r && r.gated) { btn.disabled = false; btn.innerHTML = old; handleGated(root, r); return; }
          toast('인증 신청이 접수되었습니다. 매니저 확인 후 배지가 표시됩니다.'); renderProfile(root);
        })
        .catch((err) => {
          btn.disabled = false;
          btn.innerHTML = old;
          const msg = (err && err.message) || '인증 신청을 접수하지 못했습니다. 잠시 후 다시 시도해 주세요.';
          /* 사진 형식·용량처럼 안내가 긴 경우는 화면에 남겨 두고, 짧은 오류는 토스트로 */
          if (msg.length > 40) setInlineErr('pf-verify-err', msg);
          toast(msg, true);
        });
      return;
    }
    if (act === 'pf-rest') {
      if (!window.confirm('휴식으로 바꾸면 매칭 추천과 공개 목록에서 제외됩니다. 계속할까요?')) return;
      API.rpc('ln_profile_update', Object.assign({ p_token: pf.token, p_action: 'rest', p_payload: {} }, gateArgs()))
        .then((r) => {
          if (r && r.gated) { handleGated(root, r); return; }
          pf.done = null;   /* 휴식 전환 뒤에는 ‘업데이트가 완료되었습니다’를 남기지 않는다 */
          toast('휴식으로 전환했습니다. 언제든 다시 활동할 수 있습니다.'); renderProfile(root);
        })
        .catch((err) => toast((err && err.message) || '변경하지 못했습니다.', true));
      return;
    }
    if (act === 'pf-leave') {
      if (!window.confirm('탈퇴 요청을 보낼까요? 매니저 확인 후 처리됩니다.')) return;
      API.rpc('ln_profile_update', Object.assign({ p_token: pf.token, p_action: 'leave', p_payload: {} }, gateArgs()))
        .then((r) => {
          if (r && r.gated) { handleGated(root, r); return; }
          pf.done = null;
          toast('탈퇴 요청을 보냈습니다. 매니저가 확인합니다.'); renderProfile(root);
        })
        .catch((err) => toast((err && err.message) || '요청하지 못했습니다.', true));
    }
  }

  function rerenderAreas() {
    const box = document.getElementById('pf-area');
    if (box) box.innerHTML = areaHtml();
  }

  return { pageRespond: pageRespond, pageDeposit: pageDeposit, pageProfile: pageProfile };
})();
