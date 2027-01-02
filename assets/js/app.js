/* =========================================================
   레슨나라 리뉴얼 프로토타입 — app
   순수 HTML/CSS/JS. 빌드 도구·외부 라이브러리 없이 동작합니다.
   ========================================================= */
(function () {
  'use strict';

  const D = window.LN;
  const API = window.LNApi;   /* Supabase(공개키) 연동 — assets/js/api.js */
  /* 2026-12-14 킨포크·에디토리얼 디자인 — KO/EN 전환(i18n.js). 사전에 없는 문장은 한국어 그대로 나온다. */
  const T = window.T || ((s) => s);
  const I18N = window.LNI18N || { lang: () => 'ko', setLang: () => {}, region: (s) => s, instrument: (s) => s, age: (s) => s };
  const app = document.getElementById('app');
  const headerEl = document.getElementById('site-header');
  const footerEl = document.getElementById('site-footer');
  const bottomEl = document.getElementById('bottom-nav');
  const modalRoot = document.getElementById('modal-root');
  const toastRoot = document.getElementById('toast-root');

  /* ---------- helpers ---------- */
  const esc = (s) => String(s == null ? '' : s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  const num = (n) => Number(n).toLocaleString('ko-KR');
  const pad = (n) => (n < 10 ? '0' + n : '' + n);
  const today = () => {
    const d = new Date();
    return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  };
  const won = (n) => num(n) + '원';

  const ICON = {
    note: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/></svg>',
    piano: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="16" rx="2"/><path d="M7 4v9M12 4v9M17 4v9M3 13h18"/></svg>',
    chat: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M21 11.5a8.4 8.4 0 0 1-9 8.4 9.5 9.5 0 0 1-3.2-.6L3 21l1.7-4.8A8.4 8.4 0 0 1 12 3.1a8.4 8.4 0 0 1 9 8.4Z"/><path d="M8.5 11h.01M12 11h.01M15.5 11h.01"/></svg>',
    tag: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M20.6 13.4 12 22l-9-9V4a1 1 0 0 1 1-1h9l7.6 7.6a2 2 0 0 1 0 2.8Z"/><circle cx="7.5" cy="7.5" r="1.4"/></svg>',
    map: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 21s7-5.6 7-11a7 7 0 1 0-14 0c0 5.4 7 11 7 11Z"/><circle cx="12" cy="10" r="2.6"/></svg>',
    pin: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 21s7-5.6 7-11a7 7 0 1 0-14 0c0 5.4 7 11 7 11Z"/><circle cx="12" cy="10" r="2.6"/></svg>',
    users: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="9" cy="8" r="3.4"/><path d="M2.5 20a6.5 6.5 0 0 1 13 0"/><path d="M16.5 5.2a3.2 3.2 0 0 1 0 6.1M18 14.4a6 6 0 0 1 3.5 5.6"/></svg>',
    user: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="8" r="3.6"/><path d="M4.5 20a7.5 7.5 0 0 1 15 0"/></svg>',
    check: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="m5 12.5 4.5 4.5L19 7"/></svg>',
    checkCircle: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="m8 12.4 2.8 2.8L16.5 9"/></svg>',
    arrow: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12h14M13 6l6 6-6 6"/></svg>',
    chevron: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m9 6 6 6-6 6"/></svg>',
    chevronDown: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m6 9 6 6 6-6"/></svg>',
    close: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M6 6l12 12M18 6 6 18"/></svg>',
    menu: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M4 7h16M4 12h16M4 17h16"/></svg>',
    home: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M3.5 10.5 12 3.8l8.5 6.7V20a1 1 0 0 1-1 1h-15a1 1 0 0 1-1-1Z"/><path d="M9.5 21v-6h5v6"/></svg>',
    search: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>',
    headset: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 13a8 8 0 0 1 16 0"/><rect x="2.8" y="13" width="4.4" height="6.4" rx="2"/><rect x="16.8" y="13" width="4.4" height="6.4" rx="2"/><path d="M20 19.4v.6a2 2 0 0 1-2 2h-3"/></svg>',
    clock: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M12 7.5V12l3 2"/></svg>',
    shield: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3 5 6v6c0 4.4 3 7.8 7 9 4-1.2 7-4.6 7-9V6Z"/><path d="m9 12 2.2 2.2L15.4 10"/></svg>',
    badge: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="9" r="5.6"/><path d="m9.4 5.9 2.6 2.8 2.6-2.8"/><path d="M9 14.2 7.8 21l4.2-2.3 4.2 2.3-1.2-6.8"/></svg>',
    spark: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3v4M12 17v4M3 12h4M17 12h4M5.6 5.6l2.8 2.8M15.6 15.6l2.8 2.8M18.4 5.6l-2.8 2.8M8.4 15.6l-2.8 2.8"/></svg>',
    doc: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M14 3H7a1 1 0 0 0-1 1v16a1 1 0 0 0 1 1h10a1 1 0 0 0 1-1V7Z"/><path d="M14 3v4h4M9 13h6M9 17h4"/></svg>',
    bell: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M18 8.5a6 6 0 1 0-12 0c0 5-2 6.5-2 6.5h16s-2-1.5-2-6.5Z"/><path d="M10.3 19a2 2 0 0 0 3.4 0"/></svg>',
    mail: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="5" width="18" height="14" rx="2"/><path d="m3.5 7 8.5 6 8.5-6"/></svg>',
    reply: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M21 11.5a8.4 8.4 0 0 1-9 8.4 9.5 9.5 0 0 1-3.2-.6L3 21l1.7-4.8A8.4 8.4 0 0 1 12 3.1a8.4 8.4 0 0 1 9 8.4Z"/></svg>',
    copy: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="9" width="12" height="12" rx="2"/><path d="M5 15V4a1 1 0 0 1 1-1h9"/></svg>',
    filter: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 6h16M7 12h10M10 18h4"/></svg>',
    leaf: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M12 22V9"/><path d="M12 13c-3.4 0-5.2-1.8-5.2-4.2 3 0 5.2 1.4 5.2 4.2Z"/><path d="M12 13c3.4 0 5.2-1.8 5.2-4.2-3 0-5.2 1.4-5.2 4.2Z"/><path d="M12 8.6c-2.5 0-3.9-1.4-3.9-3.2 2.4 0 3.9 1.1 3.9 3.2Z"/><path d="M12 8.6c2.5 0 3.9-1.4 3.9-3.2-2.4 0-3.9 1.1-3.9 3.2Z"/></svg>',
  };

  /* ---------- state ---------- */
  const LS_KEY = 'ln_state_v1';
  function loadState() {
    try {
      const raw = localStorage.getItem(LS_KEY);
      if (!raw) return null;
      const s = JSON.parse(raw);
      if (!s || typeof s !== 'object') return null;
      return Object.assign({ user: null, requests: [], teacherApps: [], inquiries: [], comments: {}, seq: 0 }, s);
    } catch (e) { return null; }
  }
  let S = loadState() || { user: null, requests: [], teacherApps: [], inquiries: [], comments: {}, seq: 0 };
  function save() {
    try { localStorage.setItem(LS_KEY, JSON.stringify(S)); } catch (e) { /* private mode */ }
  }

  /* ---------- toast ---------- */
  function toast(msg) {
    const el = document.createElement('div');
    el.className = 'toast';
    el.textContent = msg;
    toastRoot.appendChild(el);
    requestAnimationFrame(() => el.classList.add('show'));
    setTimeout(() => {
      el.classList.remove('show');
      setTimeout(() => el.remove(), 240);
    }, 2600);
  }

  /* ---------- modal ---------- */
  let lastFocus = null;
  function openModal(html, opts) {
    opts = opts || {};
    lastFocus = document.activeElement;
    modalRoot.innerHTML =
      '<div class="modal-backdrop" data-modal-close></div>' +
      '<div class="modal' + (opts.wide ? ' wide' : '') + '" role="dialog" aria-modal="true" aria-label="' + esc(opts.label || '안내') + '">' +
      html + '</div>';
    modalRoot.hidden = false;
    document.body.classList.add('no-scroll');
    requestAnimationFrame(() => modalRoot.classList.add('open'));
    const focusTarget = modalRoot.querySelector('[data-autofocus]') || modalRoot.querySelector('.modal-close');
    if (focusTarget) setTimeout(() => focusTarget.focus({ preventScroll: true }), 60);
  }
  function closeModal() {
    if (modalRoot.hidden) return;
    modalRoot.classList.remove('open');
    document.body.classList.remove('no-scroll');
    setTimeout(() => {
      modalRoot.hidden = true;
      modalRoot.innerHTML = '';
      if (lastFocus && lastFocus.focus) lastFocus.focus();
    }, 200);
  }
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      closeModal();
      closeDrawer();
    }
  });

  /* ---------- nav data ----------
     2026-12-11 제이(@jei338) 님 피클 요청 — 질문과답변(#/qna)·이용후기(#/reviews)·뮤직쉐프(#/musicchef)
     세 게시판은 공개 메뉴·화면에서 숨긴다. 페이지 함수와 DB 데이터는 지우지 않고 그대로 두었다
     (다시 노출하려면 HIDDEN_PAGES 에서 항목만 빼면 메뉴·사이드 메뉴·사이트맵·라우트가 함께 살아난다). */
  const HIDDEN_PAGES = ['#/qna', '#/reviews', '#/musicchef'];
  function isHiddenPage(href) { return HIDDEN_PAGES.indexOf(String(href || '').split('?')[0]) >= 0; }
  const NAV = [
    { label: '레슨안내', links: [['과목안내 및 레슨비', '#/fees'], ['레슨가능지역', '#/areas']] },
    { label: '사용안내', links: [['선생님안내', '#/guide/teacher'], ['학생안내', '#/guide/student'], ['연결절차', '#/process']] },
    { label: '레슨신청', links: [['레슨신청 (학생·학부모)', '#/request'], ['선생님 등록', '#/teacher-register'], ['새로 들어온 레슨', '#/lessons']] },
    { label: '레슨나라선생님', links: [], href: '#/teachers' },
    { label: '고객지원', links: [['공지사항', '#/notices'], ['질문과답변', '#/qna'], ['이용후기', '#/reviews'], ['자주 묻는 질문', '#/faq'], ['광고 및 제휴문의', '#/contact'], ['악기구입안내', '#/instruments'], ['지사개설안내', '#/governor']] },
    { label: '레슨나라', links: [['인사말', '#/about'], ['레슨나라 약속', '#/promise'], ['뮤직쉐프', '#/musicchef']] },
  ]
    .map((g) => (g.href ? g : { label: g.label, links: g.links.filter((l) => !isHiddenPage(l[1])) }))
    .filter((g) => g.href || (g.links && g.links.length));

  function currentPath() {
    const h = location.hash || '#/home';
    return h.split('?')[0];
  }
  function currentQuery() {
    const h = location.hash || '';
    const i = h.indexOf('?');
    const q = {};
    if (i < 0) return q;
    h.slice(i + 1).split('&').forEach((pair) => {
      if (!pair) return;
      const [k, v] = pair.split('=');
      q[decodeURIComponent(k)] = decodeURIComponent(v || '');
    });
    return q;
  }

  function navActive(path) {
    if (path === '#/home' || path === '#/') return -1;
    if (/^#\/(fees|areas)/.test(path)) return 0;
    if (/^#\/(guide|process)/.test(path)) return 1;
    if (/^#\/(request|teacher-register|teacher-join|lessons|lesson)/.test(path)) return 2;
    if (/^#\/teachers/.test(path)) return 3;
    if (/^#\/(notices|notice|faq|qna|reviews|contact|instruments|governor)/.test(path)) return 4;
    if (/^#\/(about|promise|musicchef|terms|sitemap)/.test(path)) return 5;
    return -1;
  }

  /* KO | EN 토글 — 헤더 우측·모바일 헤더·서랍에서 같은 마크업을 쓴다. */
  function langToggle() {
    const l = I18N.lang();
    return '<div class="lang-toggle" role="group" aria-label="' + esc(T('언어 선택')) + '">' +
      '<button type="button" class="lang-btn' + (l === 'ko' ? ' on' : '') + '" data-lang="ko" aria-pressed="' + (l === 'ko') + '">KO</button>' +
      '<span class="lang-bar" aria-hidden="true"></span>' +
      '<button type="button" class="lang-btn' + (l === 'en' ? ' on' : '') + '" data-lang="en" aria-pressed="' + (l === 'en') + '">EN</button>' +
    '</div>';
  }

  function renderHeader() {
    const path = currentPath();
    const active = navActive(path);
    const links = NAV.map((item, i) => {
      if (item.href) {
        return '<div class="nav-item"><a class="nav-link' + (active === i ? ' active' : '') + '" href="' + item.href + '">' + esc(T(item.label)) + '</a></div>';
      }
      return (
        '<div class="nav-item">' +
          '<a class="nav-link' + (active === i ? ' active' : '') + '" href="' + item.links[0][1] + '">' + esc(T(item.label)) + '<span class="caret">' + ICON.chevronDown + '</span></a>' +
          '<div class="dropdown">' + item.links.map((l) => '<a href="' + l[1] + '">' + esc(T(l[0])) + '</a>').join('') + '</div>' +
        '</div>'
      );
    }).join('');

    /* 일반 방문자 로그인·회원가입 UI는 두지 않습니다. (관리자는 푸터의 ‘관리자’ 링크/#/admin) */
    const auth = '';

    headerEl.innerHTML =
      '<header class="site-header"><div class="container header-inner">' +
        '<a class="logo" href="#/home" aria-label="' + esc(T('레슨나라 홈')) + '">' +
          '<span class="logo-mark">' + ICON.note + '</span>' +
          '<span class="logo-text"><b>레슨나라</b><span>' + esc(T('전국 음악 방문레슨')) + '</span></span>' +
        '</a>' +
        '<nav class="main-nav" aria-label="' + esc(T('주 메뉴')) + '">' + links + '</nav>' +
        '<div class="header-actions">' +
          auth +
          langToggle() +
          '<a class="btn btn-primary btn-sm header-request" href="#/request">' + esc(T('레슨 신청')) + '</a>' +
          '<button class="hamburger" data-action="open-drawer" aria-label="' + esc(T('전체 메뉴 열기')) + '" aria-expanded="false">' + ICON.menu + '</button>' +
        '</div>' +
      '</div></header>';
  }

  function renderBottomNav() {
    const path = currentPath();
    const items = [
      { href: '#/home', label: T('홈'), icon: ICON.home, on: path === '#/home' || path === '#/' || path === '' },
      { href: '#/request', label: T('레슨신청'), icon: ICON.doc, on: path === '#/request' },
      { href: '#/lessons', label: T('새로 들어온 레슨'), icon: ICON.bell, on: path === '#/lessons' || /^#\/lesson\//.test(path) },
      { href: '#/teachers', label: T('레슨나라선생님'), icon: ICON.users, on: path === '#/teachers' },
    ];
    bottomEl.innerHTML = '<div class="bottom-nav-inner">' + items.map((it) => (
      '<a class="bottom-link' + (it.on ? ' active' : '') + '" href="' + it.href + '"' + (it.on ? ' aria-current="page"' : '') + '>' + it.icon + '<span>' + it.label + '</span></a>'
    )).join('') +
    '<button class="bottom-link" data-action="open-drawer">' + ICON.menu + '<span>' + T('전체메뉴') + '</span></button>' +
    '</div>';
  }

  /* 2026-12-18(v=20261218h): 관리자 로그인 세션이 있을 때만 푸터에 [로그아웃] 버튼을 보여 준다.
     세션 상태와 로그아웃은 window.LNAdmin(admin.js)과 공유한다. */
  function adminSessionActive() {
    try { return !!(window.LNAdmin && typeof window.LNAdmin.hasSession === 'function' && window.LNAdmin.hasSession()); }
    catch (e) { return false; }
  }

  function renderFooter() {
    const c = D.company;
    const footerLogout = adminSessionActive()
      ? '<button class="footer-logout-btn" type="button" data-action="footer-logout">' + esc(T('로그아웃')) + '</button>'
      : '';
    footerEl.innerHTML =
      '<footer class="site-footer"><div class="container">' +
        '<div class="footer-top">' +
          '<div>' +
            '<div class="footer-brand"><span class="logo-mark">' + ICON.note + '</span><b>레슨나라</b></div>' +
            '<p class="footer-desc">' + esc(T('피아노·클래식악기·국악·실용음악·음악이론, 전국 어디나 방문하는 음악레슨 매칭. 2014년부터 선생님과 학생의 입장에서 연결해 왔습니다.')) + '</p>' +
            '<div class="footer-contact">' +
              '<a href="' + esc(c.kakaoUrl) + '" target="_blank" rel="noopener">' + ICON.chat + esc(T('카카오톡')) + ' ' + esc(c.kakaoId) + '</a>' +
              '<a href="mailto:' + esc(c.email) + '">' + ICON.mail + esc(c.email) + '</a>' +
            '</div>' +
          '</div>' +
        '</div>' +
        '<div class="footer-bottom">' +
          '<div class="biz"><span>' + esc(T('상호')) + ' <b>' + esc(c.name) + '</b></span><span>' + esc(T('대표자')) + ' <b>' + esc(c.ceo) + '</b></span>' +
          '<span>' + esc(T('사업자등록번호')) + ' <b>' + esc(c.bizNo) + '</b></span><span>' + esc(T('카카오톡 아이디')) + ' <b>' + esc(c.kakaoId) + '</b></span>' +
          '<span>' + esc(T('이메일')) + ' <b>' + esc(c.email) + '</b></span></div>' +
          '<div class="biz" style="margin-top:6px"><span>' + esc(T('상담시간')) + ' <b>' + esc(T(c.hours)) + '</b> (' + esc(T(c.hoursNote)) + ')</span></div>' +
          '<div class="footer-links"><a href="#/terms">' + esc(T('선생님 이용약관')) + '</a><span aria-hidden="true">·</span><a href="#/privacy">' + esc(T('개인정보 처리방침')) + '</a></div>' +
          '<div class="footer-legal">© ' + new Date().getFullYear() + ' 레슨나라. <a class="footer-admin-link" href="#/admin">' + esc(T('관리자')) + '</a>' + footerLogout + '</div>' +
        '</div>' +
      '</div></footer>';
  }

  /* ---------- drawer ---------- */
  let drawerEl = null;
  function openDrawer() {
    if (drawerEl) return;
    const path = currentPath();
    const groups = NAV.map((item) => {
      const all = item.href ? [[item.label, item.href]] : item.links;
      return '<div class="drawer-group"><p>' + esc(T(item.label)) + '</p>' +
        all.map((l) => '<a href="' + l[1] + '"' + (path === l[1] ? ' class="active"' : '') + '>' + esc(T(l[0])) + ICON.chevron + '</a>').join('') +
      '</div>';
    }).join('');

    drawerEl = document.createElement('div');
    drawerEl.className = 'drawer';
    drawerEl.innerHTML =
      '<div class="drawer-backdrop" data-drawer-close></div>' +
      '<div class="drawer-panel" role="dialog" aria-modal="true" aria-label="' + esc(T('전체 메뉴')) + '">' +
        '<div class="drawer-head">' +
          '<a class="logo" href="#/home"><span class="logo-mark">' + ICON.note + '</span><span class="logo-text"><b>레슨나라</b></span></a>' +
          '<button class="modal-close" data-drawer-close aria-label="' + esc(T('메뉴 닫기')) + '">' + ICON.close + '</button>' +
        '</div>' +
        '<div class="drawer-lang">' + langToggle() + '</div>' +
        '<div class="drawer-body">' + groups +
          '<div class="drawer-group"><p>' + esc(T('바로가기')) + '</p>' +
            '<a href="#/home">' + esc(T('홈')) + ICON.chevron + '</a><a href="#/sitemap">' + esc(T('사이트맵')) + ICON.chevron + '</a><a href="#/terms">' + esc(T('선생님 이용약관')) + ICON.chevron + '</a><a href="#/privacy">' + esc(T('개인정보 처리방침')) + ICON.chevron + '</a>' +
          '</div>' +
        '</div>' +

      '</div>';
    document.body.appendChild(drawerEl);
    document.body.classList.add('no-scroll');
    requestAnimationFrame(() => drawerEl.classList.add('open'));
  }
  function closeDrawer() {
    if (!drawerEl) return;
    drawerEl.classList.remove('open');
    document.body.classList.remove('no-scroll');
    const el = drawerEl;
    drawerEl = null;
    setTimeout(() => el.remove(), 280);
  }

  /* ---------- shared partials ---------- */
  function breadcrumb(items) {
    return '<nav class="breadcrumb" aria-label="현재 위치"><a href="#/home">홈</a>' +
      items.map((it) => ICON.chevron + (it[1] ? '<a href="' + it[1] + '">' + esc(it[0]) + '</a>' : '<span>' + esc(it[0]) + '</span>')).join('') +
      '</nav>';
  }

  function pageHead(title, lead, crumbs, badge) {
    return '<section class="page-head"><div class="container">' + breadcrumb(crumbs) +
      '<h1>' + esc(title) + '</h1>' + (badge ? '<div class="head-badge">' + badge + '</div>' : '') +
      (lead ? '<p class="lead">' + lead + '</p>' : '') +
      '</div></section>';
  }

  /* ---------- 레슨 진행 상태 → 공개 표기 ----------
     DB(bd_stage)의 관리자 단계와 이관 데이터의 예전 값을 모두 받아,
     학부모·선생님이 바로 이해하는 말로 바꾼다. 상태를 새로 만들지 않고 실제 값만 옮긴다. */
  const LESSON_STAGE = {
    '신규문의': ['모집중', 'pill-violet'],
    '연결대기': ['모집중', 'pill-violet'],
    '상담완료': ['상담 진행', 'pill-blue'],
    '연결보류': ['상담 진행', 'pill-blue'],
    '선생님 응답대기': ['매칭 조율 중', 'pill-blue'],
    '학부모 선택대기': ['매칭 조율 중', 'pill-blue'],
    '방문상담 예정': ['방문상담 예정', 'pill-amber'],
    '예치금 대기': ['방문상담 예정', 'pill-amber'],
    '방문상담': ['방문상담 예정', 'pill-amber'],
    '첫수업/정산대기': ['수업 시작', 'pill-mint'],
    '완료': ['매칭완료', 'pill-mint'],
    '연결완료': ['매칭완료', 'pill-mint'],
    '취소': ['마감', 'pill-gray'],
    '연결취소': ['마감', 'pill-gray'],
  };
  function lessonStageLabel(status) {
    const m = LESSON_STAGE[String(status == null ? '' : status).trim()];
    return m ? m[0] : '';
  }
  function lessonStageBadge(status) {
    const m = LESSON_STAGE[String(status == null ? '' : status).trim()];
    if (!m) return '<span class="lesson-stage"></span>';
    return '<span class="lesson-stage"><span class="pill ' + m[1] + '">' + esc(T(m[0])) + '</span></span>';
  }

  /* 레슨 한 줄: 등록일 대신 진행 상태를 앞세우고, 지원이 있을 때만 ‘지원 N’을 보여 준다.
     (지원 0을 줄줄이 늘어놓지 않는다 — 실제 지원이 있는 레슨이 눈에 띄게) */
  function lessonRow(l) {
    const support = Number(l.comments || 0);
    const ins = I18N.instrument(l.instrument);
    return '<a class="lesson-row" href="#/lesson/' + l.id + '">' +
      '<span class="lesson-title">' + esc(ins) + esc(T(' 레슨')) + '<span class="sub">' + esc(I18N.region(l.region)) + (l.instrument2 ? ' · ' + esc(I18N.instrument(l.instrument2)) : '') + '</span></span>' +
      '<span class="lesson-meta"><span class="lesson-age">' + esc(I18N.age(l.age)) + '</span>' + lessonStageBadge(l.status) + '</span>' +
      (support > 0
        ? '<span class="lesson-reply has" title="' + esc(T('지원 ') + num(support)) + '">' + ICON.reply + esc(T('지원 ') + num(support)) + '</span>'
        : '<span class="lesson-reply none" aria-hidden="true"></span>') +
    '</a>';
  }

  function groupsLabel(groups, opts) {
    opts = opts || {};
    if (!groups || !groups.length) return T('지역 협의');
    const hi = opts.highlight || '';
    const fmt = (g) => {
      let gus = g.gus.slice();
      if (hi && gus.indexOf(hi) >= 0) gus = [hi].concat(gus.filter((x) => x !== hi));
      return g.sido + ' ' + (gus.length ? (opts.full ? gus.join(' · ') : gus.slice(0, 2).join(' · ')) : T('전체'));
    };
    let ordered = groups;
    if (hi) {
      const idx = groups.findIndex((g) => g.gus.indexOf(hi) >= 0);
      if (idx > 0) ordered = [groups[idx]].concat(groups.slice(0, idx)).concat(groups.slice(idx + 1));
    }
    if (opts.full) return ordered.map(fmt).join(' / ');
    const first = ordered[0];
    let text = fmt(first);
    const extra = (first.gus.length > 2 ? first.gus.length - 2 : 0) + (ordered.length - 1);
    if (extra > 0) text += ' 외 ' + extra + '곳';
    return text;
  }

  function areaLabel(t) { return groupsLabel(t.areaGroups, { highlight: teacherState.gu }); }

  function areaChips(t) {
    const out = [];
    (t.areaGroups || []).forEach((g) => {
      if (!g.gus.length) out.push(g.sido + ' 전체');
      else g.gus.forEach((gu) => out.push(g.sido + ' ' + gu));
    });
    return out;
  }

  /* 학력: 공개 화면에는 학교명 없이 전공만 — '대학 피아노 · 대학원 음악교육'
     (대학원 전공이 없으면 대학 전공만, 대학 전공이 비어 있으면 그 줄은 생략) */
  function teacherEduLine(t) {
    const clean = (v) => (API && API.eduClean ? API.eduClean(v) : String(v == null ? '' : v).trim());
    const parts = [];
    const under = clean(t.major);
    if (under) parts.push(T('대학 ') + I18N.instrument(under));
    const gMajor = clean(t.gradMajor);
    if (gMajor) parts.push(T('대학원 ') + I18N.instrument(gMajor));
    return parts.join(' · ');
  }

  function teacherCard(t, i) {
    const name = D.maskName(t.name);
    const extra = (t && t.extraInstruments) || [];
    return '<article class="teacher-card teacher-card-static">' +
      '<span class="teacher-top">' +
        '<span class="avatar-lg">' + esc(name.slice(0, 1)) + '</span>' +
        '<span><span class="teacher-name-row"><span class="teacher-name">' + esc(name) + esc(T(' 선생님')) + '</span>' + (t.verified ? regBadge(T('✓ 인증 선생님'), 'sm') : '') + '</span>' +
        '<span class="teacher-meta">' + esc(I18N.instrument(t.subject)) + '</span></span>' +
      '</span>' +
      (teacherEduLine(t) ? '<span class="teacher-edu">' + ICON.doc + '<span>' + esc(teacherEduLine(t)) + '</span></span>' : '') +
      (extra.length ? '<span class="teacher-edu teacher-extra">' + ICON.note + '<span>' + esc(T('추가 악기: ') + extra.map(I18N.instrument).join(', ')) + '</span></span>' : '') +
      '<span class="teacher-area">' + ICON.pin + esc(T(' 레슨 가능: ')) + esc(I18N.region(areaLabel(t))) + '</span>' +
    '</article>';
  }

  function subjectIcon(key) {
    if (key === 'piano') return ICON.piano;
    if (key === 'theory') return ICON.doc;
    return ICON.note;
  }

  /* ---------- 12월 개편 기념 이벤트 (~2026.12.31) ----------
     isDecEventActive()(data.js) 가 false 가 되는 2027-01-01 00:00 KST 부터는
     배너·미니 안내를 모두 비노출한다. */
  const EVENT_END = '2026.12.31';

  function eventBanner() {
    if (!isDecEventActive()) return '';
    return '<section class="event-sec"><div class="container">' +
      '<div class="event-banner">' +
        '<div class="event-top">' +
          '<span class="event-kicker">🎉 홈페이지 개편 기념</span>' +
          '<h2>레슨나라 12월 이벤트</h2>' +
          '<span class="event-period">~ ' + EVENT_END + ' 까지</span>' +
        '</div>' +
        '<div class="event-grid">' +
          '<div class="event-card">' +
            '<span class="event-tag">레슨 신청 · 학부모·학생</span>' +
            '<h3>첫 달 레슨비 <em>1만 원</em> 지원</h3>' +
            '<ul class="event-list">' +
              '<li><b>1만 원</b>12월 중 레슨을 신청하고 정규 수업을 시작하면 첫 달 레슨비 1만 원을 지원합니다.</li>' +
              '<li><b>2만 원</b>가족·친구와 함께 동반 신청하면 두 번째 분의 첫 달 레슨비 2만 원을 지원합니다.</li>' +
            '</ul>' +
            '<a class="btn btn-primary btn-sm" href="#/request">레슨 신청하기' + ICON.arrow + '</a>' +
          '</div>' +
          '<div class="event-card alt">' +
            '<span class="event-tag">선생님 등록 · 친구 추천</span>' +
            '<h3>첫 매칭 수수료 <em>50% → 40%</em></h3>' +
            '<ul class="event-list">' +
              '<li><b>추천 인하</b>전공자 친구를 추천해 그 친구가 첫 수업을 시작하면 추천인·친구 모두 첫 매칭 수수료가 50%에서 40%로 인하됩니다.</li>' +
              '<li><b>매칭 1순위</b>12월 내 등록 후 학력 인증을 완료하면 신규 매칭 1순위 추천과 ‘✓ 인증 선생님’ 배지를 우선 부여합니다.</li>' +
            '</ul>' +
            '<a class="btn btn-ghost btn-sm" href="#/teacher-register">선생님 등록하기' + ICON.arrow + '</a>' +
          '</div>' +
        '</div>' +
        '<p class="event-foot">· 12월 개편 이벤트는 ' + EVENT_END + '까지 신청·등록 건에 적용됩니다. 가족·친구와 함께 신청하실 때는 레슨 신청서의 ‘희망사항’에 함께 적어 주세요.</p>' +
      '</div>' +
    '</div></section>';
  }

  /* 레슨 신청·선생님 등록 상단에 붙는 짧은 이벤트 안내 */
  function eventMini(opts) {
    if (!isDecEventActive()) return '';
    opts = opts || {};
    const line = opts.kind === 'teacher'
      ? T('<b>12월 내 등록 + 학력 인증</b> 완료 시 신규 매칭 1순위 추천과 ‘✓ 인증 선생님’ 배지를 우선 부여합니다. 전공자 친구를 추천하면 추천인·친구 모두 <b>첫 매칭 수수료 50% → 40%</b>.')
      : T('<b>12월 중 레슨 신청 후 정규 수업을 시작하면 첫 달 레슨비 1만 원</b>을 지원합니다. 가족·친구와 <b>동반 신청</b>하면 두 번째 분 첫 달 레슨비는 <b>2만 원</b> 지원.');
    return '<div class="event-mini"><span class="event-mini-tag">' + esc(T('12월 개편 기념 이벤트')) + ' · ~' + EVENT_END + '</span>' +
      '<p>' + line + '</p></div>';
  }

  /* =========================================================
     HOME
     ========================================================= */
  function pageHome() {
    /* 홈을 새로 그리면 배너 안 인라인 신청서도 1단계부터 시작한다(값·단계 초기화) */
    rqState = { step: 1, carry: false, prefill: null, mount: 'inline' };
    const latest = D.lessons.slice(0, 5);
    const notices = D.notices.slice(0, 4);

    /* 2026-12-14 제이(@jei338) 님 시안 — 킨포크·에디토리얼 히어로.
       왼쪽 글 / 오른쪽 생활 사진 2열. 사진은 images CLI로 만든 assets/img/hero-lifestyle.jpg. */
    const years = new Date().getFullYear() - D.stats.since;
    const hero =
      '<section class="hero"><div class="container hero-ed">' +
        '<div class="hero-ed-copy">' +
          '<span class="hero-pill">' + ICON.leaf + esc(T('{n}년째 전국 1:1 방문레슨', { n: years })) + '</span>' +
          '<h1>' + T('가장 편안한 공간에서<br>음악을 배우는 일') + '</h1>' +
          '<p class="hero-ed-lead">' + T('레슨나라는 {n}년째 이어온 1:1 방문레슨 매칭 서비스로<br>학생과 선생님 모두의 일상을 더 특별하게 만듭니다.', { n: years }) + '</p>' +
          '<div class="hero-ed-cta">' +
            '<a class="btn-ink" href="#/request">' + esc(T('레슨 신청하기')) + '<span aria-hidden="true">' + ICON.chevron + '</span></a>' +
            '<a class="btn-line" href="#/teacher-register">' + esc(T('선생님 등록하기')) + '<span aria-hidden="true">' + ICON.chevron + '</span></a>' +
          '</div>' +
        '</div>' +
        '<div class="hero-ed-media">' +
          '<img class="hero-ed-img" src="assets/img/hero-lifestyle.jpg" width="1200" height="1200" ' +
            'alt="' + esc(T('따뜻한 햇살이 드는 거실, 안락의자와 악보대가 놓인 편안한 홈 레슨 공간')) + '" ' +
            'fetchpriority="high" decoding="async" />' +
        '</div>' +
      '</div></section>';

    /* 히어로 하단 01·02·03 — 번호 + 라인 아이콘 + 1px 세로 구분선 */
    const promise =
      '<section class="promise"><div class="container promise-grid">' +
        '<div class="promise-item">' +
          '<span class="promise-num">01</span>' +
          '<div class="promise-row"><span class="promise-ic">' + ICON.user + '</span>' +
            '<div><h3>' + esc(T('전담 매니저 1:1 케어')) + '</h3>' +
            '<p>' + T('레슨 상담부터 수업 진행까지<br>전담 매니저가 1:1로 세심하게 케어해요.') + '</p></div></div>' +
        '</div>' +
        '<div class="promise-item">' +
          '<span class="promise-num">02</span>' +
          '<div class="promise-row"><span class="promise-ic">' + ICON.chat + '</span>' +
            '<div><h3>' + esc(T('15분 무료 방문상담')) + '</h3>' +
            '<p>' + T('레슨 연결 전, 선생님과 직접 전화상담과 무료방문 상담 진행 후 결정할 수 있어요.') + '</p></div></div>' +
        '</div>' +
        '<div class="promise-item">' +
          '<span class="promise-num">03</span>' +
          '<div class="promise-row"><span class="promise-ic">' + ICON.tag + '</span>' +
            /* 12월 이벤트 기간에는 이벤트 문구, 2027-01-01 이후에는 첫 달 안심결제 안내 */
            (isDecEventActive()
              ? '<div><h3>' + esc(T('12월 첫 달 1만 원 지원')) + '</h3>' +
                '<p>' + T('12월에 레슨을 시작하면<br>첫 달 수업료 1만 원을 지원해 드려요.') + '</p></div></div>'
              : '<div><h3>' + esc(T('첫 달 안심결제')) + '</h3>' +
                '<p>' + T('첫 달 레슨비는 레슨나라로 안전하게 결제하고,<br>첫 수업 확인 후 선생님께 정산해 드려요.') + '</p></div></div>') +
        '</div>' +
      '</div></section>';

    /* 2026-12-14 사용자 지시 — 홈의 'OUR LESSONS / 지금 열려 있는 레슨' 섹션은 노출하지 않는다.
       레슨 목록은 상단 메뉴·전체 메뉴의 `#/lessons`에서 그대로 본다(그 화면은 종전대로 유지). */

    /* 선생님 섹션 — 실DB(public_teachers_view) 연동과 이니셜 아바타는 그대로 두고 톤만 바꾼다.
       인원수·건수는 표시하지 않는다(공개 화면 원칙). */
    const teacherSection =
      '<section class="section ed-teachers"><div class="container">' +
        '<div class="ed-head ed-head-row"><div>' +
          '<p class="ed-eyebrow">' + esc(T('OUR TEACHERS')) + '</p>' +
          '<h2>' + esc(T('함께하는 전공 선생님')) + '</h2>' +
          '<p class="ed-sub">' + esc(T('전공과 교육 경력을 깐깐히 검증한 선생님과 함께합니다.')) + '</p></div>' +
          '<div class="ed-head-side">' +
            '<span class="pill pill-verified">' + ICON.badge + esc(T('전공 인증 배지 운영')) + '</span>' +
            '<a class="arrow-link" href="#/teachers">' + esc(T('전체 선생님')) + ICON.arrow + '</a>' +
          '</div></div>' +
        '<div class="teacher-grid" id="home-teachers"><div class="list-loading" style="grid-column:1/-1">' + esc(T('선생님 프로필을 불러오는 중…')) + '</div></div>' +
      '</div></section>';

    /* 2026-12-05 제이(@jei338) 요청 — 홈 '왜 레슨나라인가요' 섹션은 노출하지 않는다.
       (통계 스트립 + 4개 특징 카드. 다시 보이게 할 때는 아래 features 를 html 에 이어 붙이면 된다.) */
    const features = '';

    /* 2026-12-11 제이(@jei338) 님 피클 요청 — 홈 첫 화면에서는 공지사항 섹션을 노출하지 않는다.
       공지는 상단 메뉴·전체 메뉴·푸터의 `#/notices`로 들어갔을 때만 보인다.
       다시 홈에 보이게 하려면 아래 원본을 주석에서 풀어 noticeSection 을 html 에 넣으면 된다.
    const noticeSection =
      '<section class="section tight" style="background:#fbfaf9"><div class="container">' +
        '<div class="section-head"><div class="head-text"><span class="eyebrow">공지사항</span><h2>레슨나라 소식</h2></div>' +
        '<a class="link-more" href="#/notices">공지 전체보기' + ICON.arrow + '</a></div>' +
        '<div class="notice-list">' + notices.map((n) => (
          '<a class="notice-row" href="#/notice/' + n.id + '">' +
            '<span class="pill ' + (n.cat === '고객지원' ? 'pill-violet' : 'pill-mint') + '">' + esc(n.cat) + '</span>' +
            '<span class="title">' + esc(n.title) + '</span>' +
            '<span class="date">' + esc(n.date) + '</span>' +
            '<span class="hits">' + num(n.hits) + '</span>' +
          '</a>'
        )).join('') + '</div>' +
      '</div></section>';
    */
    const noticeSection = '';

    /* 2026-12-06 제이(@jei338) 요청 — 홈 '함께하는 프로그램' 섹션은 홈 화면에서 노출하지 않는다.
       (상단 메뉴·전체 메뉴·푸터의 #/contact, #/musicchef, #/instruments 페이지는 그대로 열린다.)
       다시 보이게 하려면 아래 원본을 주석에서 풀어 promo 에 넣으면 된다.
    const promo =
      '<section class="section"><div class="container">' +
        '<div class="section-head"><div class="head-text"><span class="eyebrow">함께하는 프로그램</span><h2>제휴 · 뮤직쉐프 · 악기구입</h2></div></div>' +
        '<div class="promo-grid">' +
          '<a class="promo p1" href="#/contact"><span class="tag">Partner</span><div><h3>광고 및 제휴문의</h3><p>레슨나라와 함께할 광고주를 모십니다. 제휴·광고 문의를 남겨주세요.</p></div><span class="go">문의하기' + ICON.arrow + '</span></a>' +
          '<a class="promo p2" href="#/musicchef"><span class="tag">Music Chef</span><div><h3>뮤직쉐프</h3><p>어린이집·유치원 음악방문수업 교사를 모집합니다.</p></div><span class="go">자세히 보기' + ICON.arrow + '</span></a>' +
          '<a class="promo p3" href="#/instruments"><span class="tag">Instrument</span><div><h3>악기 구입 안내</h3><p>레슨나라에서 좋은 악기를 구입할 수 있습니다.</p></div><span class="go">안내 보기' + ICON.arrow + '</span></a>' +
        '</div>' +
      '</div></section>';
    */
    const promo = '';

    /* 2026-12-14 제이(@jei338) 님 시안 — 하단 CTA.
       왼쪽 따뜻한 베이지 '12월 개편 혜택' 안내 박스 + 오른쪽 순백 카드형 인라인 신청 폼.
       폼은 종전 그대로 1단계(이름·성별·출생연도·연락처)에서 [다음 →]을 누르면
       #/home 안 같은 자리(.cta-slot[data-rq-mount="inline"])에서 2·3단계로 이어진다. */
    /* 2027-01-01 00:00 KST 이후에는 왼쪽 ‘12월 개편 혜택’ 박스를 걷어내고
       신청 폼 카드만 가운데 단일 컬럼(.benefit-grid.is-solo)으로 보여 준다. */
    const decActive = isDecEventActive();
    const cta =
      '<section class="benefit-band"><div class="container benefit-grid' + (decActive ? '' : ' is-solo') + '">' +
        (decActive
          ? '<div class="benefit-card">' +
              '<p class="benefit-kicker">' + esc(T('12월 개편 기념')) + '</p>' +
              '<h2 class="benefit-title">' + esc(T('12월 개편 혜택')) + '</h2>' +
              '<p class="benefit-lead">' + esc(T('12월 한 달 동안 레슨을 신청하시면 특별한 혜택을 드립니다.')) + '</p>' +
              '<ul class="benefit-list">' +
                '<li><span class="bi">' + ICON.tag + '</span><span><b>' + esc(T('첫 달 레슨비 1만 원 지원')) + '</b><em>' + esc(T('12월 중 신청 후 정규 수업을 시작하면')) + '</em></span></li>' +
                '<li><span class="bi">' + ICON.users + '</span><span><b>' + esc(T('동반 신청 두 번째 분 2만 원 지원')) + '</b><em>' + esc(T('가족·친구와 함께 신청할 때')) + '</em></span></li>' +
                '<li><span class="bi">' + ICON.badge + '</span><span><b>' + esc(T('선생님 등록 수수료 50% → 40%')) + '</b><em>' + esc(T('12월 내 등록·인증 완료 시')) + '</em></span></li>' +
              '</ul>' +
              '<p class="benefit-period">' + esc(T('이벤트 기간')) + ' · 2026.12.1 – 12.31</p>' +
            '</div>'
          : '') +
        '<div class="benefit-form-card">' +
          '<h2>' + esc(T('레슨을 요청해 주세요')) + '</h2>' +
          '<p class="form-sub">' + esc(T('전담 매니저가 확인 후 연락드립니다.')) + '</p>' +
          '<div class="cta-slot" data-rq-mount="inline">' + homeRequestStart() + '</div>' +
        '</div>' +
      '</div></section>';

    return {
      title: I18N.lang() === 'en'
        ? 'Lessonnara | 1:1 piano & violin lessons at home (from ₩100,000 a month)'
        : '레슨나라 | 유아·성인 피아노 방문레슨 · 바이올린 1:1 개인레슨 (월 10만 원~)',
      html: hero + promise + teacherSection + features + noticeSection + promo + cta, after: initHome,
    };
  }

  /* 홈 배너 1단계(신청자 기본정보 · 4개 모두 필수) — 인라인이 시작되는 폼. [다음]은 openInlineRequest()로 이어진다.
     2026-12-11 (4차) — 이름·성별·출생연도에 연락처(휴대폰 번호)까지 1단계에서 받는다(연락처는 아래 한 줄 전체 폭). */
  function homeRequestStart() {
    return '<form class="cta-form" data-form="home-request" novalidate aria-label="' + esc(T('레슨 신청')) + ' 1">' +
      '<div class="cta-fields">' +
        '<div class="cta-field"><label class="cta-label" for="cta-name">' + esc(T('이름')) + '<span class="cta-req">*</span></label>' +
          '<input class="cta-input" id="cta-name" name="hcName" data-label="' + esc(T('이름')) + '" required autocomplete="name" placeholder="' + esc(T('수강생 이름')) + '" /></div>' +
        '<div class="cta-field"><span class="cta-label" id="cta-gender-label">' + esc(T('성별')) + '<span class="cta-req">*</span></span>' +
          '<div class="cta-choices" role="group" aria-labelledby="cta-gender-label" data-label="' + esc(T('성별')) + '">' +
            '<label class="cta-choice"><input type="radio" name="hcGender" value="남자" required /><span>' + esc(T('남자')) + '</span></label>' +
            '<label class="cta-choice"><input type="radio" name="hcGender" value="여자" /><span>' + esc(T('여자')) + '</span></label>' +
          '</div><span class="err">' + esc(T('성별을 선택해주세요.')) + '</span></div>' +
        '<div class="cta-field"><label class="cta-label" for="cta-birth">' + esc(T('출생연도')) + '<span class="cta-req">*</span></label>' +
          '<select class="cta-input" id="cta-birth" name="hcBirth" data-label="' + esc(T('출생연도')) + '" required>' + yearOptions(new Date().getFullYear(), 1960) + '</select></div>' +
        '<div class="cta-field cta-field-wide"><label class="cta-label" for="cta-phone">' + esc(T('연락처 (휴대폰 번호)')) + '<span class="cta-req">*</span></label>' +
          '<input class="cta-input" id="cta-phone" name="phone" data-label="' + esc(T('연락처')) + '" required inputmode="tel" autocomplete="tel" maxlength="15" placeholder="010-0000-0000" /></div>' +
      '</div>' +
      '<div class="cta-btns">' +
        '<button class="btn btn-lg cta-btn-primary cta-next" type="submit">' + esc(T('다음 →')) + '</button>' +
      '</div>' +
      '<p class="cta-note">' + esc(T('입력한 내용은 이 자리에서 신청서 2단계로 그대로 이어지고, 사이트에는 공개되지 않습니다.')) + '</p>' +
    '</form>';
  }

  /* 공개 화면은 성별 구분 없이 전체 선생님을 하나의 목록으로 보여 줍니다. */
  function loadHomeTeachers() {
    const wrap = document.getElementById('home-teachers');
    if (!wrap) return;
    const localCards = () => {
      wrap.innerHTML = D.teachers.slice(0, 3).map(teacherCard).join('');
    };
    if (!API || !API.select) { localCards(); return; }
    wrap.innerHTML = '<div class="list-loading" style="grid-column:1/-1">' + esc(T('선생님 프로필을 불러오는 중…')) + '</div>';
    API.select('public_teachers_view', {
      select: API.TEACHER_LIST_SELECT,
      order: 'reg_date.desc.nullslast,teacher_no.desc',
      limit: 3,
    }).then((res) => {
      if (!wrap.isConnected) return;
      wrap.innerHTML = res.rows.map((r) => teacherCard(API.teacherFromRow(r, D))).join('');
    }).catch(() => {
      if (wrap.isConnected) localCards();
    });
  }

  function initHome() {
    /* 홈에서 '지금 열려 있는 레슨' 섹션을 없앴으므로 레슨 목록 조회는 하지 않는다(2026-12-14).
       선생님 카드만 실DB에서 불러온다. */
    loadHomeTeachers();
  }

  /* =========================================================
     FEES
     ========================================================= */
  function pageFees() {
    const withM8 = (g) => g.rows.some((r) => !!r.m8);
    const groups = D.fees.map((g) => {
      const m8 = withM8(g);
      return '<div class="fee-group" id="fee-' + g.key + '">' +
        '<div class="fee-head"><span class="fee-icon">' + subjectIcon(g.key) + '</span>' +
          '<div><h3>' + esc(g.name) + '</h3><p>' + esc(g.instruments) + '</p></div>' +
          '<a class="btn btn-soft btn-sm" style="margin-left:auto" href="#/request">레슨신청</a>' +
        '</div>' +
        '<table class="fee-table"><caption class="sr-only">' + esc(g.name) + ' 레슨비</caption>' +
          '<thead><tr><th scope="col">수업기준</th><th scope="col">월 4회</th>' + (m8 ? '<th scope="col">월 8회</th>' : '') + '</tr></thead><tbody>' +
          g.rows.map((r) => '<tr><td>' + esc(r.dur) + '</td><td class="price">' + esc(r.m4) + '</td>' + (m8 ? '<td class="price">' + esc(r.m8 || '—') + '</td>' : '') + '</tr>').join('') +
          '</tbody></table>' +
        (m8 || !g.m8Note ? '' : '<div class="fee-note-group">' + esc(g.m8Note) + '</div>') +
      '</div>';
    }).join('');

    const first = D.fees[0];
    const calc =
      '<div class="card" style="padding:24px;margin-top:22px">' +
        '<h3 style="font-size:16px;font-weight:800;letter-spacing:-.02em">예상 레슨비 계산해보기</h3>' +
        '<p style="font-size:13px;color:var(--muted);margin-top:5px">과목·수업시간·횟수를 선택하면 기초·취미 과정 평균 레슨비를 보여드립니다.</p>' +
        '<div class="grid-3" style="margin-top:16px">' +
          '<div class="field" style="margin-top:0"><label for="calc-subject">과목</label><select id="calc-subject" class="input">' +
            D.fees.map((g, i) => '<option value="' + g.key + '"' + (i === 0 ? ' selected' : '') + '>' + esc(g.name) + '</option>').join('') +
          '</select></div>' +
          '<div class="field" style="margin-top:0"><label for="calc-time">수업시간</label><select id="calc-time" class="input">' +
            first.rows.map((r, i) => '<option value="' + i + '">' + esc(r.dur) + '</option>').join('') +
          '</select></div>' +
          '<div class="field" style="margin-top:0"><label for="calc-count">레슨 횟수</label><select id="calc-count" class="input">' +
            '<option value="m4">월 4회</option><option value="m8">월 8회</option><option value="consult">월 8회 이상 (협의)</option>' +
          '</select></div>' +
        '</div>' +
        '<div id="calc-result" style="margin-top:18px;background:var(--violet-50);border:1px solid #f3f0ec;border-radius:14px;padding:18px 20px;display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap">' +
          '<div><span style="font-size:12.5px;color:var(--muted);display:block">예상 월 레슨비</span><b id="calc-price" style="font-size:24px;font-weight:800;letter-spacing:-.04em;color:var(--violet-800)">' + esc(first.rows[0].m4) + '</b></div>' +
          '<span class="pill pill-mint">학부모 수수료 0원</span>' +
        '</div>' +
        '<p id="calc-consult-note" style="display:none;font-size:12.5px;color:var(--violet-700);font-weight:700;margin-top:10px;line-height:1.7">월 8회 이상은 선생님·경력에 따라 별도 조율됩니다. <a href="#/request" style="text-decoration:underline">레슨신청</a> 또는 15분 무료 방문상담으로 정확한 금액을 안내받으세요.</p>' +
        '<p style="font-size:12px;color:var(--muted);margin-top:10px">실제 금액은 선생님의 레슨 경력과 학력, 레슨 성격(취미/입시)에 따라 조정될 수 있습니다. 시작 전 15분 무료 방문상담 후 결정하실 수 있어요.</p>' +
      '</div>';

    const html = pageHead('과목안내 및 레슨비', D.fees.length + '개 과목의 평균 레슨비입니다. 아래 금액은 월 4회 기준 기초·취미 과정 평균 레슨비이며, 연결비는 0원입니다.', [['레슨안내'], ['과목안내 및 레슨비']],
        '<span class="fee-badge">' + esc(D.feeNotice.badge) + '</span>') +
      '<div class="page-body"><div class="container"><div class="layout-side">' +
        sideNav('레슨안내', [['과목안내 및 레슨비', '#/fees'], ['레슨가능지역', '#/areas'], ['연결절차', '#/process']]) +
        '<div>' +
          '<div class="fee-note" role="note"><strong>선생님의 레슨 경력과 학력에 따라 레슨비가 조정될 수 있습니다.</strong>' +
            '<span>아래 금액은 과목별 월 4회 기준 레슨비(기초·취미 과정)이며, 레슨 성격과 선생님에 따라 실제 금액은 달라질 수 있습니다.</span></div>' +
          '<div style="display:flex;flex-wrap:wrap;gap:8px;margin-bottom:20px">' +
            D.fees.map((g) => '<button type="button" class="chip" data-action="scroll-to" data-target="fee-' + g.key + '">' + esc(g.name) + '</button>').join('') +
          '</div>' +
          '<div style="display:grid;gap:16px">' + groups + '</div>' +
          '<div class="fee-notice" role="note">' + esc(D.feeNotice.note) + '</div>' +
          calc +
          '<div class="prose" style="margin-top:22px"><div class="callout">더 자세한 상담은 카카오톡 <a class="kakao-inline" href="' + esc(D.company.kakaoUrl) + '" target="_blank" rel="noopener noreferrer">레슨나라</a>로 문의주시면 친절하고 자세히 답변해 드리겠습니다.<br>상담시간 ' + esc(D.company.hours) + ' · ' + esc(D.company.hoursNote) + '</div></div>' +
        '</div>' +
      '</div></div></div>';

    return { title: '과목안내 및 레슨비 — 레슨나라', html: html, after: initFees };
  }

  function initFees() {
    const sub = document.getElementById('calc-subject');
    const time = document.getElementById('calc-time');
    const count = document.getElementById('calc-count');
    const out = document.getElementById('calc-price');
    const note = document.getElementById('calc-consult-note');
    if (!sub || !time || !count || !out) return;
    const group = () => D.fees.find((x) => x.key === sub.value) || D.fees[0];
    const update = () => {
      const g = group();
      const row = g.rows[Number(time.value)] || g.rows[0];
      const consult = count.value === 'consult';
      out.textContent = consult ? '협의 (선생님·경력에 따라 별도 조율)' : (count.value === 'm8' ? (row.m8 || row.m4) : row.m4);
      out.style.fontSize = consult ? '16.5px' : '24px';
      out.style.lineHeight = '1.35';
      if (note) note.style.display = consult ? 'block' : 'none';
    };
    const renderTimes = () => {
      const g = group();
      const m8 = g.rows.some((r) => !!r.m8);
      time.innerHTML = g.rows.map((r, i) => '<option value="' + i + '">' + esc(r.dur) + '</option>').join('');
      count.innerHTML = '<option value="m4">월 4회</option>' + (m8 ? '<option value="m8">월 8회</option>' : '') + '<option value="consult">월 8회 이상 (협의)</option>';
      update();
    };
    sub.addEventListener('change', renderTimes);
    time.addEventListener('change', update);
    count.addEventListener('change', update);
    renderTimes();
  }

  /* =========================================================
     AREAS
     ========================================================= */
  function pageAreas() {
    const html = pageHead('레슨가능지역', '레슨나라는 전국 어디나 방문 레슨이 가능합니다. 선생님과 학생을 최적의 조건으로 연결해 드립니다.', [['레슨안내'], ['레슨가능지역']]) +
      '<div class="page-body"><div class="container"><div class="layout-side">' +
        sideNav('레슨안내', [['과목안내 및 레슨비', '#/fees'], ['레슨가능지역', '#/areas'], ['연결절차', '#/process']]) +
        '<div>' +
          '<div class="card" style="padding:clamp(22px,3vw,34px)">' +
            '<span class="eyebrow">전국 방문</span>' +
            '<h2 style="font-size:clamp(23px,2.6vw,30px);font-weight:800;letter-spacing:-.04em;margin-top:10px;line-height:1.35">레슨나라는 전국 어디나<br><span style="color:var(--violet-600)">방문 레슨 가능합니다.</span></h2>' +
            '<div class="prose" style="margin-top:16px">' +
              '<p>레슨나라는 선생님과 학생을 최적의 조건으로 레슨 연결을 시켜드리고 있습니다. 다만, 선생님의 거주지에서 가능한 가까운 곳으로 배정되며 거리에 따라 일부 지역에서는 시간이 다소 걸릴 수 있습니다.</p>' +
              '<p>학부모님께서 내시는 수업료가 온전히 수업에 사용되는 그날까지 언제나 최선의 노력을 다하는 레슨나라가 되겠습니다.</p>' +
            '</div>' +
            '<div class="callout" style="margin-top:22px">더 궁금하신 사항은 카카오톡 <a class="kakao-inline" href="' + esc(D.company.kakaoUrl) + '" target="_blank" rel="noopener noreferrer">레슨나라</a>로 문의주시면 자세하고 친절히 상담해 드리겠습니다. · 상담시간 ' + esc(D.company.hours) + ' (' + esc(D.company.hoursNote) + ')</div>' +
          '</div>' +
          '<div class="stat-strip" style="margin-top:16px">' +
            '<div class="stat"><b>' + D.stats.regions + '개</b><span>시·도 방문</span></div>' +
            /* 2026-12-06 제이(@jei338) 요청 — 등록 선생님 인원수는 공개 화면에 표시하지 않는다. */
            '<div class="stat"><b>1:1</b><span>과목·지역 맞춤 매칭</span></div>' +
            '<div class="stat"><b>15분</b><span>무료 방문상담</span></div>' +
            '<div class="stat"><b>0원</b><span>학부모 수수료</span></div>' +
          '</div>' +
        '</div>' +
      '</div></div></div>';
    return { title: '레슨가능지역 — 레슨나라', html: html };
  }

  function sideNav(title, links) {
    const path = currentPath();
    return '<aside class="side-nav" aria-label="' + esc(title) + ' 하위 메뉴"><p class="side-title">' + esc(title) + '</p>' +
      links.filter((l) => !isHiddenPage(l[1])).map((l) => '<a href="' + l[1] + '"' + (path === l[1] ? ' class="active"' : '') + '>' + esc(l[0]) + '</a>').join('') +
    '</aside>';
  }

  /* =========================================================
     GUIDES / PROCESS
     ========================================================= */
  function pageGuideTeacher() {
    const items = D.teacherSettlement.map((x) => (
      '<div class="feature"><span class="ic">' + ICON.checkCircle + '</span><div><h3>' + esc(x.title) + '</h3><p>' + esc(x.desc) + '</p></div></div>'
    )).join('');
    const html = pageHead('선생님안내', '레슨나라에 선생님 등록을 원하신다면 선생님 등록 란에 들어가서 양식에 따라 작성해 주세요. 원하는 비용과 레슨경력, 레슨요일, 레슨시간, 원하는 학생의 학년·과목·교육스타일 등을 자세히 적어야 레슨의 성사가 빠르고 정확하게 진행됩니다.', [['사용안내'], ['선생님안내']]) +
      '<div class="page-body"><div class="container"><div class="layout-side">' +
        sideNav('사용안내', [['선생님안내', '#/guide/teacher'], ['학생안내', '#/guide/student'], ['연결절차', '#/process']]) +
        '<div>' +
          '<div class="feature-list">' + items + '</div>' +
          '<div class="callout" style="margin-top:20px">레슨나라 선생님 등록을 완료하신 후, 새로 들어온 레슨 게시판에서 원하시는 레슨에 댓글(리플)을 달아주세요. 프로필 확인 후 연락 드립니다.</div>' +
          '<div style="display:flex;gap:10px;flex-wrap:wrap;margin-top:24px">' +
            '<a class="btn btn-primary" href="#/teacher-register">선생님 등록 바로가기' + ICON.arrow + '</a>' +
          '</div>' +
          '<div class="prose" style="margin-top:26px"><h3 style="font-size:16px;font-weight:800;margin-bottom:8px">등록 전 확인해주세요</h3>' +
            '<p>· 등록은 이름(실명)·휴대폰 번호·카카오톡 아이디·과목·가능 지역·자기소개만으로 1분 만에 끝납니다. 이름은 전공 인증 서류 확인과 방문 상담을 위해 본명(한글 실명)으로 적어 주세요. 주민등록번호·상세주소·증명서는 처음부터 요구하지 않습니다.</p>' +
            '<p>· 프로필에 ‘전공 인증’ 배지를 받고 싶을 때만, 졸업·재학증명서 사진 / 대학교 웹메일(.ac.kr) / 연주·레슨 영상 링크 / 카카오톡 채널 중 한 가지로 선택 인증하세요. 서류 사진은 주민등록번호 뒷자리·상세주소를 가려서 올려주세요.</p>' +
            '<p>· 첫 달 레슨비는 학부모님이 첫 수업 전날까지 레슨나라로 안전하게 결제(계좌이체·카드)하시고, 레슨나라가 보관 후 첫 수업이 확인되면 수수료 50%를 제외한 정산액을 선생님께 보내드립니다. 둘째 달부터는 학부모님께 직접 안내해 주세요. (카드 결제 수수료 약 3.74%는 레슨나라가 부담합니다.)</p>' +
            '<p>· 방문상담은 무료(약 15분)이고 레슨 횟수에 포함되지 않습니다.</p>' +
            '<p>· 댓글에는 핸드폰번호 등 개인정보를 절대 입력하지 마세요.</p>' +
          '</div>' +
        '</div>' +
      '</div></div></div>';
    return { title: '선생님안내 — 레슨나라', html: html };
  }

  function pageGuideStudent() {
    const html = pageHead('학생안내', '레슨나라에서 레슨신청 안내 드립니다. 원하시는 레슨시간, 선생님의 레슨 스타일 등을 말씀해 주세요. 학생에게 가장 적합한 선생님을 연결해 드립니다.', [['사용안내'], ['학생안내']]) +
      '<div class="page-body"><div class="container"><div class="layout-side">' +
        sideNav('사용안내', [['선생님안내', '#/guide/teacher'], ['학생안내', '#/guide/student'], ['연결절차', '#/process']]) +
        '<div>' +
          '<div class="step-grid">' +
            '<div class="step-card"><span class="no">01</span><h3>레슨 정보 입력</h3><p>희망 악기, 지역, 학생 연령·수준, 레슨 횟수와 시간을 적어주세요. 3분이면 충분합니다.</p></div>' +
            '<div class="step-card"><span class="no">02</span><h3>매니저 상담</h3><p>접수 후 매니저가 연락드려 자세한 상담과 방문상담 일정을 조율합니다.</p></div>' +
            '<div class="step-card"><span class="no">03</span><h3>무료 방문상담</h3><p>선생님이 방문해 약 15분간 상담합니다. 레슨 횟수에 포함되지 않습니다.</p></div>' +
            '<div class="step-card"><span class="no">04</span><h3>레슨 시작</h3><p>상담 후 결정하시면 레슨이 시작됩니다. 학부모 수수료는 없습니다.</p></div>' +
          '</div>' +
          '<div class="prose" style="margin-top:22px"><h3 style="font-size:16px;font-weight:800;margin-bottom:8px">레슨 신청 전에 알려드려요</h3>' +
            '<p>· 첫 달 레슨비는 첫 수업 전날까지 레슨나라로 안전하게 결제(계좌이체·카드)하며, 첫 수업 불만족 시 선생님 무료 교체가 가능합니다. (단, 진행된 1회 수업료는 제외하고 적용)</p>' +
            '<p>· 계좌이체 : 카카오뱅크 3333-39-3515442 (예금주 : 레슨나라) · 카드 결제 : 레슨나라에서 안내드리는 카드 결제 링크</p>' +
            '<p>· 결제하신 첫 달 레슨비는 레슨나라가 보관하며, 첫 수업 확인 후 수수료 50%를 제외한 정산액을 선생님께 보내드립니다. 둘째 달부터는 선생님께 직접 입금하시면 됩니다.</p>' +
            '<p>· 레슨비 외 입회비 등 추가 비용은 발생하지 않습니다.</p>' +
          '</div>' +
          '<div style="display:flex;gap:10px;flex-wrap:wrap;margin-top:24px">' +
            '<a class="btn btn-primary" href="#/request">레슨신청 바로가기' + ICON.arrow + '</a>' +
            '<a class="btn btn-ghost" href="#/process">연결절차 보기' + ICON.arrow + '</a>' +
          '</div>' +
        '</div>' +
      '</div></div></div>';
    return { title: '학생안내 — 레슨나라', html: html };
  }

  function pageProcess() {
    const steps = D.processSteps.map((s) => (
      '<div class="step-card"><span class="no">' + esc(s.no) + '</span><h3>' + esc(s.title) + '</h3><p>' + esc(s.desc) + '</p></div>'
    )).join('');
    const html = pageHead('연결절차', '음악 방문레슨 매칭 연결 업체 레슨나라의 레슨연결절차를 안내드립니다. 선생님과 학생의 입장을 고려하여 서로에게 가장 맞는 조건으로 연결해 드립니다.', [['사용안내'], ['연결절차']]) +
      '<div class="page-body"><div class="container"><div class="layout-side">' +
        sideNav('사용안내', [['선생님안내', '#/guide/teacher'], ['학생안내', '#/guide/student'], ['연결절차', '#/process']]) +
        '<div>' +
          '<div class="step-grid">' + steps + '</div>' +
          '<div class="prose" style="margin-top:20px"><h3 style="font-size:16px;font-weight:800;margin-bottom:8px">레슨비 안내</h3>' +
            '<p>· 첫 달 레슨비는 첫 수업 전날까지 레슨나라로 안전하게 결제(계좌이체·카드)하며, 첫 수업 불만족 시 선생님 무료 교체가 가능합니다. (단, 진행된 1회 수업료는 제외하고 적용)</p>' +
            '<p>· 계좌이체 : 카카오뱅크 3333-39-3515442 (예금주 : 레슨나라) · 카드 결제 : 레슨나라에서 안내드리는 카드 결제 링크</p>' +
            '<p>· 결제하신 첫 달 레슨비는 레슨나라가 보관하며, 첫 수업 확인 후 수수료 50%를 제외한 정산액을 선생님께 보내드립니다. 둘째 달부터는 선생님께 직접 입금하시면 됩니다.</p>' +
            '<p>· 레슨나라 수수료는 선생님이 첫 달에만 부담하며, 두 번째 달부터는 수수료가 없습니다.</p>' +
          '</div>' +
          '<div style="display:flex;gap:10px;flex-wrap:wrap;margin-top:22px">' +
            '<a class="btn btn-primary" href="#/request">레슨신청' + ICON.arrow + '</a>' +
          '</div>' +
        '</div>' +
      '</div></div></div>';
    return { title: '연결절차 — 레슨나라', html: html };
  }

  /* =========================================================
     ABOUT / PROMISE / TERMS
     ========================================================= */
  function pageAbout() {
    const c = D.company;
    const html = pageHead('레슨나라 인사말', '음악 방문레슨 매칭, 레슨나라는 선생님과 학부모님 입장에서 생각합니다.', [['레슨나라'], ['인사말']]) +
      '<div class="page-body"><div class="container"><div class="layout-side">' +
        sideNav('레슨나라', [['인사말', '#/about'], ['레슨나라 약속', '#/promise'], ['뮤직쉐프', '#/musicchef'], ['사이트맵', '#/sitemap']]) +
        '<div>' +
          '<div class="card" style="padding:clamp(22px,3vw,36px)">' +
            '<span class="eyebrow">Since ' + D.stats.since + '</span>' +
            '<h2 style="font-size:clamp(22px,2.6vw,28px);font-weight:800;letter-spacing:-.04em;margin-top:10px;line-height:1.4">레슨나라 홈페이지를 방문해주셔서 감사합니다.</h2>' +
            '<div class="prose" style="margin-top:16px">' +
              '<p>나에게 맞는 선생님을 찾지 못해서 힘드신 경험은 없으셨습니까? 혹은 나에게 맞는 학생을 찾지 못해서 어려우신 경험은 없으신지요?</p>' +
              '<p><strong>레슨나라에서 원하시는 학생과 선생님을 찾아드리겠습니다.</strong></p>' +
              '<p>언제나 선생님과 학부모 입장에서 생각하는 레슨나라가 되겠습니다. 감사합니다.</p>' +
            '</div>' +
          '</div>' +
          '<div class="step-grid" style="margin-top:16px">' +
            '<div class="step-card"><span class="no">CONTACT</span><h3>카카오톡 상담</h3><p>채널 아이디 <strong>' + esc(c.kakaoId) + '</strong><br>카카오톡에서 ‘레슨나라’를 검색해 주세요.</p><button class="btn btn-soft btn-sm" style="margin-top:14px" type="button" data-action="kakao">카톡 채널 열기</button></div>' +
            '<div class="step-card"><span class="no">HOURS</span><h3>상담 시간</h3><p>' + esc(c.hours) + '<br>' + esc(c.hoursNote) + '</p><a class="btn btn-soft btn-sm" style="margin-top:14px" href="#/notices">공지 확인' + ICON.arrow + '</a></div>' +
          '</div>' +
          '<div class="card" style="padding:22px 24px;margin-top:16px">' +
            '<h3 style="font-size:15px;font-weight:800">사업자 정보</h3>' +
            '<dl class="kv" style="grid-template-columns:110px 1fr;margin-top:12px">' +
              '<dt>상호</dt><dd>' + esc(c.name) + '</dd>' +
              '<dt>대표자</dt><dd>' + esc(c.ceo) + '</dd>' +
              '<dt>사업자등록번호</dt><dd>' + esc(c.bizNo) + '</dd>' +
              '<dt>카카오톡 아이디</dt><dd>' + esc(c.kakaoId) + '</dd>' +
              '<dt>이메일</dt><dd><a href="mailto:' + esc(c.email) + '" style="color:var(--violet-700);font-weight:600">' + esc(c.email) + '</a></dd>' +
            '</dl>' +
          '</div>' +
        '</div>' +
      '</div></div></div>';
    return { title: '레슨나라 인사말 — 레슨나라', html: html };
  }

  function pagePromise() {
    const icons = [ICON.users, ICON.tag, ICON.headset, ICON.shield, ICON.doc, ICON.spark];
    const html = pageHead('레슨나라 약속', '레슨나라는 이런 약속을 지킵니다. 선생님과 학부모님 모두의 입장에서 생각합니다.', [['레슨나라'], ['레슨나라 약속']]) +
      '<div class="page-body"><div class="container"><div class="layout-side">' +
        sideNav('레슨나라', [['인사말', '#/about'], ['레슨나라 약속', '#/promise'], ['뮤직쉐프', '#/musicchef'], ['사이트맵', '#/sitemap']]) +
        '<div><div class="feature-list">' + D.promises.map((p, i) => (
          '<div class="feature"><span class="ic">' + icons[i % icons.length] + '</span><div><h3>' + esc(p.title) + '</h3><p>' + esc(p.desc) + '</p></div></div>'
        )).join('') + '</div>' +
        '<div style="display:flex;gap:10px;flex-wrap:wrap;margin-top:22px"><a class="btn btn-primary" href="#/request">레슨 신청하기' + ICON.arrow + '</a><a class="btn btn-ghost" href="#/fees">레슨비 보기' + ICON.arrow + '</a></div>' +
        '</div>' +
      '</div></div></div>';
    return { title: '레슨나라 약속 — 레슨나라', html: html };
  }

  function pageTerms() {
    const items = [
      '개인정보를 허위로 기재해서는 안 됩니다. 허위정보기재 시 모든 책임은 본인에게 돌아가며 회사에 손해를 끼쳤다고 판단될 경우 회사는 손해배상을 청구할 수 있습니다.',
      '방문상담은 무료(약 15분)이며 레슨 횟수에 포함되지 않습니다.',
      '상담 후 레슨이 시작되면 첫 달 레슨비는 학부모님이 첫 수업 전날까지 레슨나라로 결제(계좌이체·카드)하고, 레슨나라가 보관 후 첫 수업이 확인되면 첫 달 수수료(레슨비의 50%)를 제외한 정산액을 선생님께 지급합니다. 두 번째 달부터는 수수료가 없습니다.',
      '둘째 달부터의 레슨비는 선생님이 학생(학부모)에게 직접 받으며, 이후 선생님의 귀책사유 등으로 학생에게 손해를 끼친 경우는 레슨비를 학생에게 환급해 줄 의무가 있습니다. 때에 따라 회사의 이미지 등 손실을 입힐 경우 회사는 선생님에게 손해배상을 청구할 수 있습니다.',
    ];
    const html = pageHead('선생님 이용약관 · 개인정보 안내', '선생님 등록과 레슨 연결에 적용되는 안내입니다.', [['고객지원'], ['선생님 이용약관']]) +
      '<div class="page-body"><div class="container narrow"><div class="form-card">' +
        '<ol style="counter-reset:none;display:grid;gap:14px;list-style:none">' +
          items.map((t, i) => '<li style="display:flex;gap:12px"><span class="num" style="width:26px;height:26px;border-radius:9px;background:var(--violet-100);color:var(--violet-700);font-size:12px;font-weight:800;display:grid;place-items:center;flex:none">' + (i + 1) + '</span><span class="prose" style="font-size:14px">' + esc(t) + '</span></li>').join('') +
        '</ol>' +
        '<div class="callout" style="margin-top:22px">이 페이지는 기존 사이트의 선생님 유의사항을 그대로 옮긴 것입니다. 개인정보의 수집·이용·보관·파기와 정보주체의 권리 행사 방법은 <a class="notice-link" href="#/privacy">개인정보 처리방침</a>에서 확인하실 수 있습니다.</div>' +
      '</div></div></div>';
    return { title: '선생님 이용약관 — 레슨나라', html: html };
  }

  /* =========================================================
     개인정보 처리방침 (#/privacy) — 2026-12-22 신설 (제이 님 요청)
     「개인정보 보호법」 제30조 기준. 실제 사용 서비스(Supabase·솔라피·GitHub Pages 등) 기준.
     ※ 옛 대표번호·개인 휴대폰 번호는 넣지 않는다.
     ========================================================= */
  function pagePrivacy() {
    const c = D.company;
    const sec = (no, title, body) =>
      '<section class="privacy-sec"><h2><span class="privacy-no">' + no + '</span>' + esc(title) + '</h2>' + body + '</section>';
    const html = pageHead('개인정보 처리방침',
      '레슨나라는 「개인정보 보호법」 제30조에 따라 레슨 매칭 서비스 이용자의 개인정보를 안전하게 처리하고, 그 내용을 아래와 같이 공개합니다.',
      [['고객지원'], ['개인정보 처리방침']]) +
      '<div class="page-body"><div class="container narrow"><div class="form-card"><div class="privacy-doc">' +
        '<div class="privacy-meta"><span>시행일자 <b>2026년 12월 22일</b></span><span>운영 <b>' + esc(c.name) + '</b> (대표 ' + esc(c.ceo) + ')</span></div>' +
        sec('1', '개인정보의 처리 목적',
          '<p>레슨나라는 다음 목적으로만 개인정보를 처리합니다. 목적이 바뀌는 경우에는 별도로 동의를 받겠습니다.</p>' +
          '<ul class="privacy-list">' +
            '<li><b>레슨 매칭·상담</b> — 학부모·레슨생의 레슨 신청 접수, 상담, 조건에 맞는 선생님 소개·연결</li>' +
            '<li><b>선생님 등록·프로필 안내·전공 인증</b> — 선생님 등록 접수, 프로필 현행화 안내, 전공 인증 서류 확인 및 인증 배지 부여</li>' +
            '<li><b>알림톡·안내 발송</b> — 레슨 신청 접수·배정 안내, 선생님 응답 요청, 프로필 업데이트 안내 등을 카카오 알림톡·문자·이메일로 발송</li>' +
            '<li><b>문의·민원 처리</b> — 문의 접수, 본인 확인, 답변 및 불만 처리</li>' +
            '<li><b>서비스 운영·통계</b> — 비식별 방문 집계 등 서비스 개선을 위한 최소한의 통계</li>' +
          '</ul>') +
        sec('2', '처리하는 개인정보 항목',
          '<ul class="privacy-list">' +
            '<li><b>학부모·레슨생 신청 정보(필수)</b> — 신청자 이름, 성별, 출생연도, 휴대폰 번호, 희망 악기·과목, 레슨 희망 지역, 가능 요일·시간대, 레슨 장소·형태, 자녀 연령·학년, 문의 내용</li>' +
            '<li><b>선생님 등록 정보(필수)</b> — 성함(실명), 성별, 생년월일(출생연도), 휴대폰 번호, 과목·세부 악기·추가 악기, 방문 가능 지역, 레슨 가능 요일, 레슨 경력, 학력 구분·대학교·전공, 자기소개</li>' +
            '<li><b>선생님 등록 정보(선택)</b> — 카카오톡 ID, 프로필 사진, 추천인 성함·전공·연락처, 경력 사항</li>' +
            '<li><b>전공 인증 서류(선택)</b> — 졸업·재학증명서, 학생증 등 증빙 사진. 비공개 저장소에 보관하며 관리자만 서명된 임시 주소로 열람하고, 확인 후 원본은 파기합니다.</li>' +
            '<li><b>자동 수집 정보</b> — 접속 일자(비식별 방문 집계), 접속 기기·브라우저·IP 등 호스팅 서버 로그</li>' +
          '</ul>' +
          '<p class="privacy-note">공개 화면에는 성함을 ‘김*’처럼 마스킹하고, 연락처·상세 주소는 표시하지 않습니다.</p>') +
        sec('3', '개인정보의 보유 및 이용 기간',
          '<p>수집·이용 목적이 달성되거나 회원 탈퇴·삭제 요청이 있으면 <b>지체 없이 파기</b>합니다. 탈퇴·삭제 요청은 접수 후 지체 없이(최대 10일 이내) 처리합니다.</p>' +
          '<p>다만 관계 법령에 따라 보존이 필요한 경우에는 해당 기간 동안 다른 개인정보와 분리하여 보관합니다.</p>' +
          '<ul class="privacy-list">' +
            '<li>계약 또는 청약철회 등에 관한 기록 — 5년 (전자상거래 등에서의 소비자보호에 관한 법률)</li>' +
            '<li>대금결제 및 재화 등의 공급에 관한 기록 — 5년 (같은 법)</li>' +
            '<li>소비자 불만 또는 분쟁처리에 관한 기록 — 3년 (같은 법)</li>' +
            '<li>웹사이트 접속에 관한 기록 — 3개월 (통신비밀보호법)</li>' +
          '</ul>') +
        sec('4', '개인정보의 제3자 제공 및 처리위탁',
          '<p><b>제3자 제공</b> — 레슨 매칭을 위해서만 학부모·레슨생에게 선생님의 성함(마스킹)·과목·경력·레슨 가능 지역 등 프로필을, 매칭이 확정되면 서로 필요한 최소한의 연락처를 제공합니다. 그 외에는 정보주체의 동의 없이 제3자에게 제공하지 않습니다.</p>' +
          '<p style="margin-top:14px"><b>처리위탁</b> — 원활한 서비스 제공을 위해 다음 업무를 위탁하고 있습니다.</p>' +
          '<div class="privacy-table-wrap"><table class="privacy-table">' +
            '<thead><tr><th>수탁자</th><th>위탁 업무</th><th>비고</th></tr></thead>' +
            '<tbody>' +
              '<tr><td>Supabase Inc.</td><td>데이터베이스·파일 저장소 운영 (회원·신청·상담 기록, 인증 서류 보관)</td><td>클라우드 인프라(해외 보관)</td></tr>' +
              '<tr><td>솔라피(Solapi)</td><td>카카오 알림톡·문자 안내 발송</td><td>수신자 성함(마스킹)·연락처·안내 내용 전달</td></tr>' +
              '<tr><td>GitHub, Inc.</td><td>GitHub Pages 웹사이트 호스팅</td><td>공개 웹 화면 제공</td></tr>' +
              '<tr><td>카카오</td><td>카카오톡 채널 상담 응대</td><td>이용자가 직접 문의한 경우</td></tr>' +
              '<tr><td>Google</td><td>Gmail 안내 메일 발송</td><td>선생님 등록·전공 인증 안내</td></tr>' +
            '</tbody>' +
          '</table></div>' +
          '<p class="privacy-note">위탁 계약 시 개인정보 보호 관련 법규 준수, 안전성 확보 조치, 재위탁 제한, 관리·감독에 관한 사항을 정하고 관리·감독합니다.</p>') +
        sec('5', '정보주체의 권리 행사 및 탈퇴·삭제 절차',
          '<p>이용자는 언제든지 자신의 개인정보에 대해 <b>열람·정정·삭제·처리 정지·회원 탈퇴</b>를 요청할 수 있습니다.</p>' +
          '<p><b>로그인이나 프로필 업데이트 없이도</b> 이메일(<a class="notice-link" href="mailto:' + esc(c.email) + '">' + esc(c.email) + '</a>) 또는 카카오톡 채널(<a class="notice-link" href="' + esc(c.kakaoUrl) + '" target="_blank" rel="noopener noreferrer">' + esc(c.kakaoUrl) + '</a>)로 <b>성함·연락처 등 최소한의 본인 확인 정보</b>만 남겨 주시면, 열람(최초 등록일·현재 등록 프로필 포함)·정정·회원 탈퇴·개인정보 삭제를 <b>지체 없이(최대 10일 이내)</b> 처리합니다.</p>' +
          '<p>선생님께는 매니저가 보내 드린 <b>개별 본인 확인 링크</b>(프로필 현행화 링크)를 통한 탈퇴 요청도 가능합니다.</p>' +
          '<p>법정대리인이나 위임을 받은 대리인을 통해서도 권리를 행사할 수 있으며, 이 경우 위임 여부를 확인할 수 있는 서류를 요청할 수 있습니다.</p>') +
        sec('6', '개인정보의 파기 절차 및 방법',
          '<ul class="privacy-list">' +
            '<li><b>파기 절차</b> — 파기 사유가 발생한 개인정보는 내부 방침에 따라 파기 계획을 세우고 담당자의 확인을 거쳐 파기합니다.</li>' +
            '<li><b>파기 방법</b> — 전자적 파일(DB·저장소)은 복구·재생이 불가능한 방법으로 영구 삭제하고, 종이 문서는 분쇄하거나 소각합니다.</li>' +
            '<li><b>인증 서류</b> — 전공 인증 서류 사진은 확인이 끝나면 원본을 보관하지 않고 파기하며, 공개 화면에는 ‘✓ 인증 선생님’ 배지만 표시합니다.</li>' +
          '</ul>') +
        sec('7', '안전성 확보 조치',
          '<ul class="privacy-list">' +
            '<li><b>HTTPS 암호화</b> — SSL/TLS 암호화 통신으로 전송 구간을 보호합니다.</li>' +
            '<li><b>관리자 접근 제한</b> — 인증된 관리자 계정만 접근할 수 있으며, 인증 서류는 비공개 저장소에 보관하고 임시 열람 방식으로만 확인합니다.</li>' +
            '<li><b>공개 화면 보호</b> — 공개 화면에는 연락처·상세 주소를 노출하지 않고 성함을 마스킹합니다.</li>' +
            '<li><b>최소 수집</b> — 서비스 제공에 필요한 최소한의 정보만 수집하고 접근 권한을 최소화합니다.</li>' +
          '</ul>') +
        sec('8', '개인정보 보호책임자',
          '<div class="privacy-table-wrap"><table class="privacy-table"><tbody>' +
            '<tr><th>성명</th><td>송지애 (레슨나라 대표)</td></tr>' +
            '<tr><th>이메일</th><td><a class="notice-link" href="mailto:' + esc(c.email) + '">' + esc(c.email) + '</a></td></tr>' +
            '<tr><th>카카오톡 채널</th><td><a class="notice-link" href="' + esc(c.kakaoUrl) + '" target="_blank" rel="noopener noreferrer">레슨나라 악기방문레슨</a> (' + esc(c.kakaoUrl) + ')</td></tr>' +
            '<tr><th>상담시간</th><td>' + esc(c.hours) + ' (' + esc(c.hoursNote) + ')</td></tr>' +
          '</tbody></table></div>' +
          '<p class="privacy-note">개인정보 처리에 관한 문의·불만·피해 구제는 위 개인정보 보호책임자에게 연락해 주세요.</p>') +
        sec('9', '권익침해 구제방법',
          '<p>개인정보 침해로 인한 구제를 받으실 수 있도록 다음 기관을 안내합니다.</p>' +
          '<ul class="privacy-list">' +
            '<li><b>개인정보침해신고센터</b> — 국번없이 118 (privacy.kisa.or.kr)</li>' +
            '<li><b>개인정보분쟁조정위원회</b> — 1833-6972 (www.kopico.go.kr)</li>' +
            '<li><b>대검찰청</b> — 1301 (www.spo.go.kr)</li>' +
            '<li><b>경찰청</b> — 182 (ecrm.cyber.go.kr)</li>' +
          '</ul>') +
        sec('10', '개인정보 처리방침의 변경',
          '<p>이 개인정보 처리방침은 <b>2026년 12월 22일</b>부터 시행합니다. 개정하는 경우 시행일자와 변경 내용을 이 페이지에 게시합니다.</p>' +
          '<p class="privacy-note">시행일자: 2026년 12월 22일</p>') +
        '<div class="privacy-foot"><a class="notice-link" href="#/terms">선생님 이용약관 보기</a><span aria-hidden="true">·</span><a class="notice-link" href="#/request">레슨 신청하기</a></div>' +
      '</div></div></div></div>';
    return { title: '개인정보 처리방침 — 레슨나라', html: html };
  }

  /* =========================================================
     LESSONS
     ========================================================= */
  const lessonState = { sido: '', instrument: '', status: '', sort: 'new', q: '', page: 1, per: 10 };

  function filterLessons() {
    const list = D.lessons.filter((l) => {
      if (lessonState.sido && l.sido !== lessonState.sido) return false;
      if (lessonState.instrument && l.instrument !== lessonState.instrument) return false;
      const stage = lessonStageLabel(l.status);
      if (lessonState.status === 'done' && stage !== '매칭완료') return false;
      if (lessonState.status === 'active' && (stage === '매칭완료' || stage === '마감')) return false;
      if (lessonState.q) {
        const q = lessonState.q.replace(/\s/g, '');
        const hay = (l.raw + l.age + l.region + l.instrument).replace(/\s/g, '');
        if (hay.indexOf(q) < 0) return false;
      }
      return true;
    });
    if (lessonState.sort === 'support') list.sort((a, b) => (b.comments || 0) - (a.comments || 0));
    return list;
  }

  const lessonLive = { rows: [], total: 0, fallback: false, loading: false, reqId: 0 };

  function lessonFilter() {
    const f = [];
    if (lessonState.sido) f.push(API.eq('sido', lessonState.sido));
    if (lessonState.instrument) API.instrumentFilters(lessonState.instrument).forEach((x) => f.push(x));
    if (lessonState.status === 'active') { f.push('stage.neq.완료'); f.push('stage.neq.취소'); }
    if (lessonState.status === 'done') f.push(API.eq('stage', '완료'));
    if (lessonState.q) {
      const q = API.clean(lessonState.q);
      if (q) {
        const items = [API.ilike('title', q), API.ilike('sido', q), API.ilike('sigungu', q), API.ilike('writer_masked', q)];
        const c = API.codesFor(q);
        if (c) {
          items.push(API.exAnd([API.eq('subject_code_1', c.s), API.eq('subject_kind_code_1', c.k)]));
          items.push(API.exAnd([API.eq('subject_code_2', c.s), API.eq('subject_kind_code_2', c.k)]));
        }
        f.push(API.exOr(items));
      }
    }
    return API.topAnd(f);
  }

  function lessonOrder() {
    return lessonState.sort === 'support'
      ? 'comment_count.desc.nullslast,reg_date.desc.nullslast,lesson_no.desc'
      : 'reg_date.desc.nullslast,lesson_no.desc';
  }

  function pageLessons() {
    lessonState.page = 1;
    /* 2026-12-12 제이(@jei338) 요청 — 검색 바·시·도·악기별 필터를 걷어냈다.
       남은 필터(상태·정렬)만으로 전체 목록을 보여 주므로 세 값은 항상 빈 문자열로 둔다. */
    lessonState.q = '';
    lessonState.sido = '';
    lessonState.instrument = '';
    const statusChips = [['', '전체' ], ['active', '진행 중'], ['done', '매칭완료']];
    const html = pageHead('새로 들어온 레슨', '학생·학부모님이 신청한 레슨입니다. 마음에 맞는 레슨을 열어 [지원하기]로 바로 지원할 수 있습니다.', [['레슨신청'], ['새로 들어온 레슨']]) +
      '<div class="page-body"><div class="container">' +
        '<div class="lesson-tools">' +
          '<div class="chip-row" id="lesson-status">' +
            statusChips.map(([v, label]) => '<button class="chip' + (lessonState.status === v ? ' active' : '') + '" data-action="lesson-status" data-value="' + v + '">' + esc(label) + '</button>').join('') +
          '</div>' +
          '<div class="lesson-tool-end">' +
            '<label class="lesson-sort"><select class="input" id="lesson-sort" aria-label="레슨 정렬">' +
              '<option value="new"' + (lessonState.sort === 'new' ? ' selected' : '') + '>최신 등록순</option>' +
              '<option value="support"' + (lessonState.sort === 'support' ? ' selected' : '') + '>지원 많은 순</option>' +
            '</select></label>' +
            '<a class="btn btn-primary btn-sm" href="#/request">레슨 신청하기</a>' +
          '</div>' +
        '</div>' +
        '<div id="lesson-list"><div class="list-card"><div class="list-loading">레슨 목록을 불러오는 중…</div></div></div>' +
        '<div class="callout" style="margin-top:18px">지원할 때는 이름·휴대폰 번호·가능한 요일과 시간만 남겨주세요. 연락처는 레슨나라 매니저만 확인하며 사이트에는 공개되지 않습니다.</div>' +
      '</div></div>';

    return { title: '새로 들어온 레슨 — 레슨나라', html: html, after: initLessons };
  }

  function renderLessonList() {
    const wrap = document.getElementById('lesson-list');
    if (!wrap) return;
    if (!API || !API.select) { localLessonList(wrap); return; }
    const rid = ++lessonLive.reqId;
    lessonLive.loading = true;
    wrap.innerHTML = '<div class="list-card"><div class="list-loading">레슨 목록을 불러오는 중…</div></div>';
    const offset = (lessonState.page - 1) * lessonState.per;
    API.select('public_lessons_view', {
      select: API.LESSON_LIST_SELECT,
      filter: lessonFilter(),
      order: lessonOrder(),
      limit: lessonState.per,
      offset: offset,
      count: true,
    }).then((res) => {
      if (rid !== lessonLive.reqId) return;
      lessonLive.loading = false;
      lessonLive.fallback = false;
      lessonLive.total = res.total == null ? res.rows.length : res.total;
      lessonLive.rows = res.rows.map((r) => API.lessonFromRow(r, D));
      paintLessonList(wrap);
    }).catch(() => {
      if (rid !== lessonLive.reqId) return;
      lessonLive.loading = false;
      localLessonList(wrap);
    });
  }

  /* DB 연결 실패 시: 화면 확인용 예시 데이터로 대체 (실제 DB 데이터가 있으면 항상 DB 우선) */
  function localLessonList(wrap) {
    lessonLive.fallback = true;
    const all = filterLessons();
    const pages = Math.max(1, Math.ceil(all.length / lessonState.per));
    if (lessonState.page > pages) lessonState.page = pages;
    const start = (lessonState.page - 1) * lessonState.per;
    lessonLive.rows = all.slice(start, start + lessonState.per);
    lessonLive.total = all.length;
    paintLessonList(wrap);
  }

  function paintLessonList(wrap) {
    if (wrap) {
      if (!lessonLive.rows.length) {
        wrap.innerHTML = '<div class="empty"><span class="ic">' + ICON.search + '</span><h3>조건에 맞는 레슨이 없습니다</h3><p>다른 상태를 선택해서 다시 찾아보세요.</p></div>';
      } else {
        wrap.innerHTML = '<div class="list-card">' +
          '<div class="list-head"><span>레슨</span><span>학생</span><span>상태</span><span>지원</span></div>' +
          lessonLive.rows.map(lessonRow).join('') + '</div>' +
          (lessonLive.fallback ? '<p style="font-size:12px;color:var(--muted);margin-top:10px">실시간 목록을 불러오지 못해 예시 데이터를 보여드리고 있습니다.</p>' : '');
      }
    }
    /* 2026-12-11 제이(@jei338) 요청 — 레슨 건수(N건)·진행/매칭 현황은 공개 화면에 표시하지 않는다.
       정렬 상태는 바로 위 셀렉트에 그대로 보이므로 건수 자리 문구는 두지 않는다. */

    const pages = Math.max(1, Math.ceil(lessonLive.total / lessonState.per));
    let pager = document.getElementById('lesson-pager');
    if (!pager) {
      const holder = document.getElementById('lesson-list');
      if (!holder) return;
      pager = document.createElement('div');
      pager.id = 'lesson-pager';
      pager.className = 'pager';
      holder.parentNode.insertBefore(pager, holder.nextSibling);
    }
    if (pages <= 1) { pager.innerHTML = ''; return; }
    let btns = '<button data-action="lesson-page" data-page="' + (lessonState.page - 1) + '"' + (lessonState.page === 1 ? ' disabled' : '') + ' aria-label="이전 페이지">‹</button>';
    const from = Math.max(1, lessonState.page - 2);
    const to = Math.min(pages, from + 4);
    for (let i = from; i <= to; i++) btns += '<button data-action="lesson-page" data-page="' + i + '" class="' + (i === lessonState.page ? 'active' : '') + '">' + i + '</button>';
    btns += '<button data-action="lesson-page" data-page="' + (lessonState.page + 1) + '"' + (lessonState.page === pages ? ' disabled' : '') + ' aria-label="다음 페이지">›</button>';
    pager.innerHTML = btns;
  }

  function initLessons() {
    renderLessonList();
    const sort = document.getElementById('lesson-sort');
    /* 검색·시·도·악기 칩은 2026-12-12 걷어냈으므로 그 입력의 리스너도 두지 않는다(null 참조 없음). */
    if (sort) sort.addEventListener('change', () => { lessonState.sort = sort.value; lessonState.page = 1; renderLessonList(); });
  }

  function pageLessonDetail(id) {
    const shell = pageHead('레슨 상세', '새로 들어온 레슨 상세입니다. 지원은 레슨나라 매니저가 확인합니다.', [['레슨신청'], ['새로 들어온 레슨', '#/lessons'], ['#' + id]]) +
      '<div class="page-body"><div class="container narrow">' +
        '<div class="card" id="lesson-detail" style="padding:clamp(20px,3vw,30px)"><div class="list-loading">레슨 정보를 불러오는 중…</div></div>' +
      '</div></div>';
    return { title: '레슨 상세 — 레슨나라', html: shell, after: () => loadLessonDetail(id) };
  }

  function loadLessonDetail(id) {
    const box = document.getElementById('lesson-detail');
    if (!box) return;
    if (!API || !API.select) { box.innerHTML = localLessonDetail(id); return; }
    API.select('public_lessons_view', {
      select: API.LESSON_FULL_SELECT,
      filter: 'lesson_no=eq.' + Number(id),
      limit: 1,
    }).then((res) => {
      if (!box.isConnected) return;
      if (!res.rows.length) {
        box.innerHTML = '<div class="empty"><span class="ic">' + ICON.search + '</span><h3>레슨을 찾을 수 없습니다</h3><p>이미 마감되었거나 삭제된 레슨일 수 있습니다.</p><a class="btn btn-ghost" href="#/lessons">레슨 목록으로</a></div>';
        return;
      }
      /* 로그인 토큰이 살아 있는지 먼저 확인하고 그린다(만료면 로그인 폼이 나온다) */
      verifyTeacherSession().then(() => {
        if (!box.isConnected) return;
        box.innerHTML = lessonDetailHtml(res.rows[0]);
        document.title = API.lessonFromRow(res.rows[0], D).instrument + ' 레슨 — 레슨나라';
        initApplyBox(id);
      });
    }).catch(() => {
      if (!box.isConnected) return;
      box.innerHTML = localLessonDetail(id);
    });
  }

  function lessonDetailHtml(r) {
    const l = API.lessonFromRow(r, D);
    const timeText = (r.start_type && r.start_hour)
      ? API.label(API.DAYPART, r.start_type) + ' ' + r.start_hour + '시 ~ ' + API.label(API.DAYPART, r.end_type) + ' ' + r.end_hour + '시'
      : '시간 협의';
    const kv = [
      ['희망 과목', esc(l.instrument) + (l.instrument2 ? ' / ' + esc(l.instrument2) : '')],
      ['지역', esc(l.region)],
      ['학생', esc(API.label(API.SCHOLARSHIP, r.scholarship_code) || l.age)],
      ['희망 요일', r.hope_day ? esc(r.hope_day) : '협의'],
      ['희망 시간', esc(timeText)],
      ['레슨 횟수·시간', esc((API.label(API.LESSON_CNT, r.lesson_cnt) || '협의') + (r.lesson_min ? ' · ' + API.label(API.LESSON_MIN, r.lesson_min) : ''))],
      ['레슨 형태', r.lesson_form ? esc(r.lesson_form) : '협의'],
      ['희망 장소', esc(r.hope_place || '협의') + (r.hope_place_etc ? ' (' + esc(r.hope_place_etc) + ')' : '')],
      ['수업 수준', esc(API.label(API.STUDY_LEVEL, r.study_level) || '협의')],
      ['연락 가능 시간', esc(r.contact_time || '협의')],
      ['등록일', esc(l.date)],
      ['선생님 지원', '<span id="lesson-support-count">' + (Number(l.comments) > 0 ? num(l.comments) + '명' : '아직 없음') + '</span>'],
    ].map(([k, v]) => '<dt>' + k + '</dt><dd>' + v + '</dd>').join('');

    return '<div style="display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap">' +
        '<div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap"><span class="pill pill-violet">No.' + l.id + '</span>' + lessonStageBadge(l.status) + '<span class="pill pill-gray">' + esc(l.writer || '신청자') + '</span></div>' +
        '<span style="font-size:12.5px;color:var(--muted)">등록 ' + esc(l.date) + '</span>' +
      '</div>' +
      '<h2 style="font-size:clamp(21px,2.6vw,27px);font-weight:800;letter-spacing:-.035em;margin-top:14px">' + esc(l.instrument) + ' 레슨 · ' + esc(l.region) + '</h2>' +
      '<dl class="kv" style="grid-template-columns:96px 1fr;margin-top:16px">' + kv + '</dl>' +
      '<div class="callout" style="margin-top:18px">레슨 상세 요청사항(성향·교재·악기 상태 등)과 신청자 연락처는 개인정보 보호를 위해 공개하지 않습니다. 조건에 맞는 선생님께는 레슨나라 매니저가 직접 안내드립니다.</div>' +
      '<div class="thread" style="margin-top:22px" id="lesson-apply-wrap">' +
        '<h3 style="font-size:16px;font-weight:800">이 레슨에 지원하기</h3>' +
        '<p style="font-size:13px;color:var(--muted);margin:6px 0 0;line-height:1.7">레슨나라에 등록된 선생님은 <b>이름·휴대폰 번호로 로그인</b>하면 바로 지원할 수 있습니다. 연락처와 가능 시간은 <b>레슨나라 매니저만</b> 확인하며 사이트에는 공개되지 않습니다.</p>' +
        '<div id="lesson-apply-box">' + lessonApplyForm(l.id) + '</div>' +
        '<div style="margin-top:16px;display:flex;gap:8px;align-items:center;flex-wrap:wrap">' +
          '<button class="btn btn-ghost btn-sm" type="button" data-action="kakao">' + ICON.chat + '카톡으로 지원하기</button>' +
          '<span style="font-size:12.5px;color:var(--muted);line-height:1.6">카카오톡 채널 ‘레슨나라’로 <b>레슨번호 ' + l.id + '</b>와 레슨 가능한 요일·시간을 보내셔도 됩니다.</span>' +
        '</div>' +
        '<div class="form-actions" style="margin-top:14px"><a class="btn btn-ghost btn-sm" href="#/lessons">목록으로</a></div>' +
      '</div>';
  }

  /* ---------- 레슨 상세 · 웹 지원 접수 결과 / 본인 확인·수정·삭제 ---------- */
  const lastApply = {};   // 레슨번호 → 방금 입력한 값(비밀번호는 저장하지 않음)

  function applyDoneHtml(lessonNo, o) {
    o = o || {};
    const count = (o.count != null) ? Number(o.count) : null;
    const session = !!o.session;
    const meta = [
      '<span>레슨번호 <b>#' + esc(lessonNo) + '</b></span>',
      (count != null ? '<span>선생님 지원 <b>' + count + '명</b></span>' : ''),
      (o.verified ? '<span>전공 인증 <b>✓ 인증 선생님</b></span>' : ''),
    ].filter(Boolean);
    if (session && o.days) meta.push('<span>가능 요일·시간 <b>' + esc(o.days) + '</b></span>');
    if (session && o.note) meta.push('<span>한 줄 어필 <b>' + esc(o.note) + '</b></span>');
    const actions = session
      ? ((o.editable === false ? '' : '<button class="btn btn-soft" type="button" data-action="apply-edit" data-lesson="' + esc(lessonNo) + '" data-days="' + esc(o.days || '') + '" data-note="' + esc(o.note || '') + '">' + ICON.doc + '내용 수정</button>') +
        (o.deletable === false ? '' : '<button class="btn btn-ghost" type="button" data-action="apply-cancel" data-lesson="' + esc(lessonNo) + '">지원 취소</button>') +
        '<a class="btn btn-primary" href="#/lessons">다른 레슨 보기</a>')
      : ('<button class="btn btn-soft" type="button" data-action="apply-manage" data-lesson="' + esc(lessonNo) + '">' + ICON.doc + '지원 내용 수정·삭제</button>' +
        '<a class="btn btn-primary" href="#/lessons">다른 레슨 보기</a>');
    return successView({
      title: o.dup ? '이미 지원이 접수되어 있습니다' : '지원이 접수되었습니다',
      desc: o.dup
        ? (session
          ? '같은 레슨에 이미 지원하셨습니다. 레슨나라 매니저 확인 후 안내드립니다. 아래에서 지원 내용을 바로 고치거나 취소할 수 있습니다.'
          : '같은 레슨에 이미 지원하셨습니다. 레슨나라 매니저 확인 후 안내드립니다. 지원할 때 정한 휴대폰 번호와 숫자 4자리 비밀번호로 아래에서 바로 고치거나 지울 수 있습니다.')
        : '레슨나라 매니저가 지원 내용을 확인한 뒤 조건에 맞으면 연락드립니다. 입력하신 이름·연락처는 사이트에 공개되지 않습니다.',
      meta: meta,
      actions: actions,
    }) +
      (o.verified
        ? '<div class="vn-done" style="margin-top:16px"><span class="ic">' + ICON.badge + '</span><div><b>✓ 인증 선생님으로 우선 추천 대상이에요!</b><p>이번 매칭에서 학부모님께 1순위로 먼저 소개됩니다. 좋은 결과 있길 바라요.</p></div></div>'
        : '') +
      (session ? teacherSessionChip(lessonNo) : '') +
      (o.verifyToken
        ? verifyNudgeCard(null, {
          token: o.verifyToken,
          id: 'apply-nudge',
          uploadId: 'apply-vn-upload',
          openAction: 'apply-verify-now',
          uploadAction: 'apply-verify-upload',
          copy: false,
        })
        : '');
  }

  /* 지원 완료 영역을 현재 기억한 값으로 다시 그린다(수정 직후 반영). */
  function applyRerender(lessonNo) {
    const box = document.getElementById('lesson-apply-box');
    if (!box) return;
    const o = lastApply[lessonNo];
    if (!o) return;
    box.innerHTML = applyDoneHtml(lessonNo, { count: o.count, verified: o.verified });
  }

  function openApplyManage(lessonNo, preset) {
    preset = preset || {};
    openModal(
      '<div class="modal-head"><div><h2>지원 내용 수정·삭제</h2><p>지원할 때 입력한 휴대폰 번호와 숫자 4자리 비밀번호로 본인 확인합니다.</p></div><button class="modal-close" data-modal-close aria-label="닫기">' + ICON.close + '</button></div>' +
      '<div class="modal-body">' +
        '<form id="apply-manage-form" data-form="apply-manage" data-lesson="' + esc(lessonNo) + '" novalidate>' +
          '<div class="field"><label for="am-phone">휴대폰 번호' + req() + '</label><input class="input" id="am-phone" name="phone" data-label="휴대폰 번호" inputmode="tel" autocomplete="tel" maxlength="15" value="' + esc(preset.phone || '') + '" placeholder="010-0000-0000" /></div>' +
          '<div class="field"><label for="am-pin">비밀번호 (숫자 4자리)' + req() + '</label><input class="input" id="am-pin" name="pin" data-label="비밀번호" inputmode="numeric" autocomplete="off" maxlength="4" placeholder="지원할 때 정한 4자리" /></div>' +
          '<div id="am-edit" hidden>' +
            '<div class="field"><label for="am-days">가능한 요일·시간' + req() + '</label><input class="input" id="am-days" name="days" data-label="가능한 요일·시간" maxlength="80" placeholder="예: 월·수 저녁 7시 이후" /></div>' +
            '<div class="field"><label for="am-note">한 줄 어필 <span style="font-weight:600;color:var(--muted);font-size:12px">(선택)</span></label><input class="input" id="am-note" name="note" maxlength="200" /></div>' +
            '<p class="field-help" id="am-state" style="margin-top:10px"></p>' +
          '</div>' +
          '<div class="form-actions" id="am-actions" style="margin-top:18px;display:flex;gap:8px;flex-wrap:wrap">' +
            '<button class="btn btn-primary" type="submit" id="am-submit">지원 내용 확인</button>' +
          '</div>' +
        '</form>' +
      '</div>'
    , { label: '지원 내용 수정·삭제' });
  }

  /* =========================================================
     TEACHER LOGIN — 이름 + 휴대폰 번호 (2026-12-11 제이 요청)
     · 예전에는 지원할 때마다 이름·번호·4자리 비밀번호·동의를 새로 받았다.
     · 이제 t_member 에 등록된 선생님은 이름·번호가 맞으면 90일 토큰을 받아
       브라우저(localStorage)에 보관한다 → 새로고침·재방문에도 로그인 유지.
     · 지원 수정·취소도 같은 토큰으로 본인 확인한다. (예전 PIN 지원 건은 PIN 모달 유지)
     ========================================================= */
  const TS_KEY = 'ln_teacher_session_v1';
  function readTS() {
    try {
      const s = JSON.parse(localStorage.getItem(TS_KEY) || 'null');
      return (s && s.token) ? s : null;
    } catch (e) { return null; }
  }
  let TS = readTS();
  function writeTS(s) {
    TS = s;
    try { localStorage.setItem(TS_KEY, JSON.stringify(s)); } catch (e) { /* private mode */ }
  }
  function clearTS() {
    TS = null;
    try { localStorage.removeItem(TS_KEY); } catch (e) { /* noop */ }
  }
  /* 저장된 토큰이 아직 살아 있는지 확인 — 만료·로그아웃됐으면 지운다 */
  function verifyTeacherSession() {
    if (!TS || !TS.token || !API || !API.rpc) return Promise.resolve(false);
    const tok = TS.token;
    return API.rpc('ln_teacher_session', { p_token: tok }).then((r) => {
      if (r && r.ok) {
        writeTS({ token: tok, name: r.name, verified: !!r.verified });
        return true;
      }
      clearTS();
      return false;
    }).catch(() => true);   /* 네트워크 오류로 로그인을 지우지는 않는다 */
  }

  function teacherSessionChip(id) {
    return '<div class="apply-user"><span class="ic">' + ICON.user + '</span>' +
      '<span><b>' + esc((TS && TS.name) || '선생님') + ' 선생님</b>으로 로그인됨' +
      (TS && TS.verified ? ' <span class="pill pill-verified sm">✓ 인증</span>' : '') + '</span>' +
      '<button class="btn btn-ghost btn-sm" type="button" data-action="teacher-logout" data-lesson="' + esc(id) + '">로그아웃</button>' +
      '</div>';
  }

  function notRegisteredCard(lessonNo, message) {
    return '<div class="success-card"><div class="success-icon vn-warn-icon">' + ICON.user + '</div>' +
      '<h2>레슨나라에 등록된 선생님만 신청할 수 있습니다</h2>' +
      '<p>' + esc(message || '입력하신 번호로 등록된 선생님 정보를 찾지 못했습니다.') +
        ' <b>등록된 선생님만 지원할 수</b> 있으니, 1분이면 끝나는 선생님 등록을 먼저 해 주세요. 서류 사진 1장으로 ‘✓ 인증 선생님’ 배지를 받으면 1순위 우선 추천돼요.</p>' +
      '<div style="display:flex;gap:8px;justify-content:center;margin-top:24px;flex-wrap:wrap">' +
        '<a class="btn btn-primary" href="#/teacher-register">1분 선생님 등록하기</a>' +
        '<button class="btn btn-ghost" type="button" data-action="apply-retry" data-lesson="' + esc(lessonNo) + '">다시 입력</button>' +
      '</div>' +
      '<p style="font-size:12.5px;color:var(--muted);margin-top:14px;line-height:1.7">이미 등록한 선생님인데 이 안내가 보이면, 등록할 때 쓴 <b>이름</b>과 <b>휴대폰 번호</b>가 다를 수 있어요. 카카오톡 채널 ‘레슨나라’로 알려주시면 바로 연결해 드립니다.</p>' +
    '</div>';
  }

  /* 로그인 폼 — 이름 + 휴대폰 번호만 */
  function teacherLoginForm(id) {
    return '<form class="form-card" data-form="teacher-login" data-lesson="' + esc(id) + '" novalidate style="margin-top:14px;padding:clamp(16px,2.4vw,24px);box-shadow:none">' +
      '<div class="apply-login-head"><span class="pill pill-violet">선생님 로그인</span>' +
        '<p>이름과 휴대폰 번호만 확인하면 바로 지원할 수 있어요. 레슨나라에 등록된 선생님만 지원할 수 있습니다.</p></div>' +
      '<div class="grid-2">' +
        '<div class="field"><label for="tl-name">이름' + req() + '</label><input class="input" id="tl-name" name="name" data-label="이름" required maxlength="20" autocomplete="name" placeholder="등록할 때 쓴 이름" /><span class="err">이름을 입력해주세요.</span></div>' +
        '<div class="field"><label for="tl-phone">휴대폰 번호' + req() + '</label><input class="input" id="tl-phone" name="phone" data-label="휴대폰 번호" required inputmode="tel" autocomplete="tel" maxlength="15" placeholder="010-0000-0000" /><span class="err">휴대폰 번호를 확인해주세요. (예: 010-0000-0000)</span></div>' +
      '</div>' +
      '<div class="form-actions" style="margin-top:16px"><button class="btn btn-primary" type="submit">' + ICON.check + '로그인하고 지원하기</button></div>' +
      '<p class="field-help" style="margin-top:10px">등록할 때 쓴 <b>이름 그대로</b> 입력해 주세요. 번호는 지원 내용 확인용으로만 쓰고 사이트에 공개하지 않습니다.</p>' +
      '<p class="login-alt">아직 등록 전이면 <a href="#/teacher-register">1분 선생님 등록</a>' +
        '<span class="dot">·</span><button class="link-btn" type="button" data-action="apply-manage" data-lesson="' + esc(id) + '">예전에 비밀번호로 지원했다면 수정·삭제</button></p>' +
    '</form>';
  }

  /* 로그인 후 지원 폼 — 가능한 요일·시간과 한 줄 어필만 */
  function teacherApplyForm(id) {
    return '<form class="form-card" data-form="lesson-apply" data-lesson="' + esc(id) + '" novalidate style="margin-top:14px;padding:clamp(16px,2.4vw,24px);box-shadow:none">' +
      teacherSessionChip(id) +
      '<div class="apply-verify-hint"><span class="ic">' + ICON.badge + '</span><p><b>아직 미인증 상태이신가요?</b> 서류 사진 1장만 올리면 <b>✓ 인증 선생님</b> 배지로 학부모님께 1순위 우선 추천돼요. 지원을 마치면 그 자리에서 바로 인증할 수 있어요.</p></div>' +
      '<div class="field"><label for="la-days">가능한 요일·시간' + req() + '</label><input class="input" id="la-days" name="days" data-label="가능한 요일·시간" required maxlength="80" placeholder="예: 월·수 저녁 7시 이후, 토요일 오전" /><span class="err">가능한 요일·시간을 입력해주세요.</span><p class="field-help">레슨 가능한 요일과 시간대를 편하게 적어주세요. (80자 이내)</p></div>' +
      '<div class="field" style="margin-top:14px"><label for="la-note">한 줄 어필 <span style="font-weight:600;color:var(--muted);font-size:12px">(선택)</span></label><input class="input" id="la-note" name="note" maxlength="200" placeholder="예: 송도까지 방문 가능하고 초등 저학년 지도 경험이 많습니다" /><p class="field-help">경력·전공·스타일을 한 줄로 적어주세요. (200자 이내)</p></div>' +
      '<div class="agree-box"><label><input type="checkbox" name="directDealAgree" data-label="12개월 내 개별 직거래 금지 동의" required />' + esc(T('첫 달 정상 횟수 기준, 12개월 내 개별 직거래 금지')) + ' <span style="color:var(--rose-500);font-weight:700">(필수)</span></label><span class="err">' + esc(T('첫 달 정상 횟수 기준, 12개월 내 개별 직거래 금지에 동의해주세요.')) + '</span><p class="field-help" style="margin:8px 0 0 27px">' + esc(T('첫 달 레슨비가 레슨나라를 통해 결제·정산되는 레슨을 기준으로, 첫 달 정상 횟수 기준 12개월 내에는 학부모님·학생과 개별 직거래하지 않습니다.')) + '</p></div>' +
      '<div class="form-actions" style="margin-top:16px"><button class="btn btn-primary" type="submit">' + ICON.check + '지원하기</button></div>' +
      '<p class="field-help" style="margin-top:10px">이름·연락처는 등록 정보로 자동 입력됩니다. 지원한 뒤에도 <b>' + esc((TS && TS.name) || '내') + ' 선생님</b>으로 로그인하면 언제든 고치거나 취소할 수 있어요.</p>' +
    '</form>';
  }

  /* 레슨 상세 — 로그인 상태에 따라 로그인 폼 또는 지원 폼 */
  function lessonApplyForm(id) {
    return (TS && TS.token) ? teacherApplyForm(id) : teacherLoginForm(id);
  }

  /* 로그인 상태면 '이미 지원했는지'를 확인해 지원 완료 카드로 바꾼다 */
  function initApplyBox(id) {
    const box = document.getElementById('lesson-apply-box');
    if (!box || !TS || !TS.token || !API || !API.rpc) return;
    API.rpc('ln_lesson_apply_session_get', { p_lesson_no: Number(id), p_token: TS.token }).then((r) => {
      if (!box.isConnected) return;
      if (!r || !r.ok) {
        if (r && r.expired) { clearTS(); box.innerHTML = lessonApplyForm(id); }
        return;
      }
      if (r.applied) {
        box.innerHTML = applyDoneHtml(id, {
          dup: true, days: r.days, note: r.note, session: true,
          verified: r.verified, editable: r.editable, deletable: r.deletable,
        });
      }
    }).catch(() => { /* 확인 실패는 지원 폼을 그대로 둔다 */ });
  }

  function openApplyEditSession(lessonNo, days, note) {
    openModal(
      '<div class="modal-head"><div><h2>지원 내용 수정</h2><p>' + esc((TS && TS.name) || '') + ' 선생님으로 로그인되어 있습니다.</p></div><button class="modal-close" data-modal-close aria-label="닫기">' + ICON.close + '</button></div>' +
      '<div class="modal-body">' +
        '<form id="apply-edit-form" data-form="apply-edit-session" data-lesson="' + esc(lessonNo) + '" novalidate>' +
          '<div class="field"><label for="ae-days">가능한 요일·시간' + req() + '</label><input class="input" id="ae-days" name="days" data-label="가능한 요일·시간" required maxlength="80" value="' + esc(days || '') + '" /><span class="err">가능한 요일·시간을 입력해주세요.</span></div>' +
          '<div class="field"><label for="ae-note">한 줄 어필 <span style="font-weight:600;color:var(--muted);font-size:12px">(선택)</span></label><input class="input" id="ae-note" name="note" maxlength="200" value="' + esc(note || '') + '" /></div>' +
          '<div class="form-actions" style="margin-top:16px;display:flex;gap:8px;flex-wrap:wrap"><button class="btn btn-primary" type="submit">수정 저장</button><button class="btn btn-ghost" type="button" data-modal-close>닫기</button></div>' +
        '</form>' +
      '</div>'
    , { label: '지원 내용 수정' });
  }

  function localLessonDetail(id) {
    const l = D.lessons.find((x) => String(x.id) === String(id));
    if (!l) {
      return '<div class="empty"><span class="ic">' + ICON.search + '</span><h3>레슨을 찾을 수 없습니다</h3><p>레슨 목록에서 다시 확인해 주세요.</p><a class="btn btn-ghost" href="#/lessons">레슨 목록으로</a></div>';
    }
    return '<div style="display:flex;align-items:center;gap:8px"><span class="pill pill-violet">No.' + l.id + '</span><span class="pill pill-gray">예시 데이터</span></div>' +
      '<h2 style="font-size:clamp(21px,2.6vw,27px);font-weight:800;letter-spacing:-.035em;margin-top:14px">' + esc(l.instrument) + ' 레슨 · ' + esc(l.region) + '</h2>' +
      '<dl class="kv" style="grid-template-columns:96px 1fr;margin-top:16px"><dt>희망 과목</dt><dd>' + esc(l.instrument) + '</dd><dt>지역</dt><dd>' + esc(l.region) + '</dd><dt>학생</dt><dd>' + esc(l.age) + '</dd><dt>등록일</dt><dd>' + esc(l.date) + '</dd></dl>' +
      '<div class="callout" style="margin-top:18px">실시간 레슨 정보를 불러오지 못해 예시 데이터를 보여드리고 있습니다.</div>';
  }

  /* =========================================================
     TEACHERS
     ========================================================= */
  /* 공개 화면은 성별 구분 없이 전체 선생님을 통합 목록으로 보여 줍니다.
     (관리자 페이지 #/admin 과 등록 폼 #/teacher-register 의 성별 입력·필터는 매칭 관리용으로 유지) */
  const teacherState = { subject: '', q: '', sido: '', gu: '', instrument: '', shown: 12 };
  const teacherLive = { rows: [], total: 0, loading: false, reqId: 0, fallback: false };

  function teacherFilter() {
    const f = [];
    if (teacherState.subject) API.subjectFilters(teacherState.subject).forEach((x) => f.push(x));
    if (teacherState.instrument) API.instrumentFilters(teacherState.instrument).forEach((x) => f.push(x));
    if (teacherState.sido) f.push(API.eq('sido', teacherState.sido));
    if (teacherState.gu) f.push(API.exOr([API.eq('sigungu', teacherState.gu), API.ilike('lesson_area', teacherState.gu)]));
    if (teacherState.q) {
      const q = API.clean(teacherState.q);
      if (q) {
        const items = [API.ilike('lesson_area', q), API.ilike('sido', q), API.ilike('sigungu', q), API.ilike('instrument_name', q), API.ilike('extra_instruments_text', q)];
        const c = API.codesFor(q);
        if (c) {
          items.push(API.exAnd([API.eq('subject_code_1', c.s), API.eq('subject_kind_code_1', c.k)]));
          items.push(API.exAnd([API.eq('subject_code_2', c.s), API.eq('subject_kind_code_2', c.k)]));
        }
        f.push(API.exOr(items));
      }
    }
    return API.topAnd(f);
  }

  function pageTeachers() {
    /* 예전 성별 목록 주소(#/teachers/male, #/teachers/female, #/teachers?gender=M)·검색 파라미터는
       통합 목록 주소로 자연스럽게 보내고, 필터는 걸지 않고 전체 목록을 보여 줍니다. */
    if (location.hash !== '#/teachers') {
      try { history.replaceState(null, '', location.pathname + location.search + '#/teachers'); } catch (e) {}
    }
    /* 2026-12-12 제이(@jei338) 요청 — 검색 바·시·도/구·군/악기 셀렉트·과목 칩을 걷어냈습니다.
       값은 항상 빈 문자열로 두어 URL 에 남은 ?region=·?sido=·?gu=·?subject= 도 목록을 좁히지 않습니다. */
    teacherState.q = '';
    teacherState.subject = '';
    teacherState.sido = '';
    teacherState.gu = '';
    teacherState.instrument = '';
    teacherState.shown = 12;
    const html = pageHead('레슨나라선생님', '레슨나라에 등록된 음악 선생님 목록입니다. 전공 인증 배지와 레슨 가능 지역을 확인할 수 있습니다.', [['레슨신청'], ['레슨나라선생님']]) +
      '<div class="page-body"><div class="container">' +
        '<div class="tabs-row" style="justify-content:flex-end">' +
          '<a class="btn btn-primary btn-sm" href="#/teacher-register">선생님 등록</a>' +
        '</div>' +
        /* 2026-12-06 제이(@jei338) 요청 — 공개 선생님 목록의 인원수(전체·조건·표시)는 노출하지 않는다. */
        '<div id="teacher-list" class="teacher-grid"><div class="list-loading" style="grid-column:1/-1">선생님 목록을 불러오는 중…</div></div>' +
        '<div style="text-align:center;margin-top:22px"><button class="btn btn-ghost" id="teacher-more" data-action="teacher-more">선생님 더 보기</button></div>' +
        '<p style="font-size:12px;color:var(--muted);margin-top:14px;line-height:1.7">선생님 보호를 위해 공개 프로필에는 이름을 ‘최*’처럼 마스킹하고, 거주지 주소 대신 <b>방문 레슨이 가능한 시·도·구·군</b>만 표시합니다.</p>' +
      '</div></div>';

    return { title: '레슨나라선생님 — 레슨나라', html: html, after: initTeachers };
  }

  function filterTeachers() {
    return D.teachers.filter((t) => {
      if (teacherState.subject && t.subjectGroup !== teacherState.subject) return false;
      if (teacherState.instrument && (t.instruments || []).indexOf(teacherState.instrument) < 0) return false;
      if (teacherState.sido) {
        const gs = (t.areaGroups || []).filter((g) => g.sido === teacherState.sido);
        if (!gs.length) return false;
        if (teacherState.gu && !gs.some((g) => !g.gus.length || g.gus.indexOf(teacherState.gu) >= 0)) return false;
      }
      if (teacherState.q) {
        const kw = teacherState.q.replace(/\s/g, '');
        const hay = [D.maskName(t.name), t.subject, t.subjectGroup, t.area, areaChips(t).join(' '), (t.instruments || []).join(' '), (t.extraInstruments || []).join(' ')].join(' ').replace(/\s/g, '');
        if (hay.indexOf(kw) < 0) return false;
      }
      return true;
    });
  }

  function renderTeacherList() {
    const list = document.getElementById('teacher-list');
    if (!list) return;
    if (!API || !API.select) { localTeacherList(list); return; }
    const rid = ++teacherLive.reqId;
    teacherLive.loading = true;
    list.innerHTML = '<div class="list-loading" style="grid-column:1/-1">선생님 목록을 불러오는 중…</div>';
    API.select('public_teachers_view', {
      select: API.TEACHER_LIST_SELECT,
      filter: teacherFilter(),
      order: 'reg_date.desc.nullslast,teacher_no.desc',
      limit: teacherState.shown,
      count: true,
    }).then((res) => {
      if (rid !== teacherLive.reqId) return;
      teacherLive.loading = false;
      teacherLive.fallback = false;
      teacherLive.total = res.total == null ? res.rows.length : res.total;
      teacherLive.rows = res.rows.map((r) => API.teacherFromRow(r, D));
      paintTeacherList();
    }).catch(() => {
      if (rid !== teacherLive.reqId) return;
      teacherLive.loading = false;
      localTeacherList(document.getElementById('teacher-list'));
    });
  }

  function localTeacherList(list) {
    teacherLive.fallback = true;
    const all = filterTeachers();
    teacherLive.total = all.length;
    teacherLive.rows = all.slice(0, teacherState.shown);
    paintTeacherList(list);
  }

  function paintTeacherList(list) {
    list = list || document.getElementById('teacher-list');
    if (!list) return;
    list.innerHTML = teacherLive.rows.length
      ? teacherLive.rows.map(teacherCard).join('')
      : '<div class="empty" style="grid-column:1/-1"><span class="ic">' + ICON.users + '</span><h3>등록된 선생님이 없습니다</h3><p>잠시 후 다시 확인해 주세요.</p></div>';
    const more = document.getElementById('teacher-more');
    if (more) more.style.display = teacherLive.total > teacherLive.rows.length ? '' : 'none';
    if (teacherLive.fallback) {
      const note = document.createElement('p');
      note.style.cssText = 'grid-column:1/-1;font-size:12px;color:var(--muted);margin-top:10px';
      note.textContent = '실시간 목록을 불러오지 못해 예시 프로필을 보여드리고 있습니다.';
      list.appendChild(note);
    }
  }

  function initTeachers() {
    renderTeacherList();
    /* 검색·시·도·구·군·악기·과목 필터는 2026-12-12 걷어냈으므로 그 입력의 리스너도 두지 않습니다(null 참조 없음). */
  }

  /* =========================================================
     NOTICES / FAQ / CONTACT
     ========================================================= */
  /* 2026-12-11 제이(@jei338) 님 피클 요청 — 공지사항 목록은 한 페이지 5개씩 잘라 보여 주고
     이전/다음·페이지 번호(레슨 목록과 같은 .pager 스타일)로 넘긴다.
     2026-12-13 — 공지는 실DB(ln_notices)에서 읽는다. 관리자(#/admin)가 쓰고 고친 공지가
     새로고침·재방문하면 그대로 보인다. DB가 응답하지 않을 때 예전 정적 공지를 대신 띄우지 않고
     ‘불러오지 못했습니다 + 다시 시도’로 상태를 분명히 알린다(지운 공지가 되살아나 보이는 일 방지). */
  const NOTICE_PER = 5;
  const noticeState = { page: 1, rows: null, error: '' };
  const noticeApi = function () { return window.LNApi || null; };
  const noticePill = function (cat) { return 'pill ' + (cat === '고객지원' ? 'pill-violet' : 'pill-mint'); };

  function noticeRowHtml(n) {
    return '<a class="notice-row" href="#/notice/' + n.id + '">' +
      '<span class="' + noticePill(n.cat) + '">' + esc(n.cat) + '</span>' +
      '<span class="title">' + esc(n.title) + '</span>' +
      '<span class="date">' + esc(n.date) + '</span>' +
      '<span class="hits">' + num(n.hits) + '</span>' +
    '</a>';
  }

  /* DB를 못 읽었을 때 — 다시 시도 버튼(retryAction)이 붙은 안내 */
  function noticeErrorHtml(retryAction, title) {
    return '<div class="empty" style="padding:36px 20px">' +
      '<h3>' + esc(title || '공지사항을 불러오지 못했습니다') + '</h3>' +
      '<p>잠시 후 다시 시도해 주세요.</p>' +
      '<div style="margin-top:16px"><button class="btn btn-ghost btn-sm" type="button" data-action="' + retryAction + '">다시 시도</button></div>' +
    '</div>';
  }

  function paintNotices() {
    const list = document.getElementById('notice-list');
    if (!list) return;
    const pager = document.getElementById('notice-pager');
    if (noticeState.error) {
      list.innerHTML = noticeErrorHtml('notice-retry');
      if (pager) pager.innerHTML = '';
      return;
    }
    const all = noticeState.rows;
    if (!all) {
      list.innerHTML = '<div class="list-loading">공지사항을 불러오는 중…</div>';
      if (pager) pager.innerHTML = '';
      return;
    }
    const pages = Math.max(1, Math.ceil(all.length / NOTICE_PER));
    if (noticeState.page > pages) noticeState.page = pages;
    if (noticeState.page < 1) noticeState.page = 1;
    const start = (noticeState.page - 1) * NOTICE_PER;
    const rows = all.slice(start, start + NOTICE_PER);
    list.innerHTML = rows.length
      ? rows.map(noticeRowHtml).join('')
      : '<div class="empty"><h3>등록된 공지사항이 없습니다</h3></div>';
    if (!pager) return;
    if (pages <= 1) { pager.innerHTML = ''; return; }
    let btns = '<button type="button" data-action="notice-page" data-page="' + (noticeState.page - 1) + '"' + (noticeState.page === 1 ? ' disabled' : '') + ' aria-label="이전 페이지">‹</button>';
    const from = Math.max(1, noticeState.page - 2);
    const to = Math.min(pages, from + 4);
    for (let i = from; i <= to; i++) btns += '<button type="button" data-action="notice-page" data-page="' + i + '" class="' + (i === noticeState.page ? 'active' : '') + '">' + i + '</button>';
    btns += '<button type="button" data-action="notice-page" data-page="' + (noticeState.page + 1) + '"' + (noticeState.page === pages ? ' disabled' : '') + ' aria-label="다음 페이지">›</button>';
    pager.innerHTML = btns;
  }

  function loadNotices() {
    noticeState.error = '';
    noticeState.rows = null;
    paintNotices();
    const api = noticeApi();
    if (!api || typeof api.noticeList !== 'function') { noticeState.error = 'api'; paintNotices(); return; }
    api.noticeList().then(function (rows) {
      noticeState.rows = rows || [];
      noticeState.error = '';
      paintNotices();
    }).catch(function () {
      noticeState.error = 'fail';
      paintNotices();
    });
  }

  function pageNotices() {
    noticeState.page = 1;
    const html = pageHead('공지사항', '레슨나라의 안내와 유의사항을 확인하세요.', [['고객지원'], ['공지사항']]) +
      '<div class="page-body"><div class="container narrow">' +
        '<div class="notice-list" id="notice-list"><div class="list-loading">공지사항을 불러오는 중…</div></div>' +
        '<div class="pager" id="notice-pager"></div>' +
        '<div class="callout" style="margin-top:18px">문의는 카카오톡 채널 <a class="kakao-inline" href="' + esc(D.company.kakaoUrl) + '" target="_blank" rel="noopener noreferrer">레슨나라</a>(' + esc(D.company.kakaoId) + ')로 남겨주세요. 상담시간 ' + esc(D.company.hours) + ' · ' + esc(D.company.hoursNote) + '</div>' +
      '</div></div>';
    return { title: '공지사항 — 레슨나라', html: html, after: loadNotices };
  }

  /* 2026-12-13 (v=20261213b) 제이(@jei338) 님 피클 요청 — 공지 본문에 글자로 적힌 주소를
     누를 수 있는 링크로 바꾼다.
     · 순서가 중요하다: 원문을 URL 토큰과 나머지 글자로 먼저 나누고, 두 쪽 모두 esc() 한 뒤
       http(s):// 로 시작한 토큰만 <a> 로 감싼다. javascript:·data: 같은 다른 스킴은 글자 그대로 남는다.
     · 주소 뒤에 붙은 문장부호(.,!? 등)·닫는 괄호·한글 조사는 주소에서 떼어 본문 글자로 돌려준다.
       (URL 문자 집합에 한글이 없으므로 ‘…com입니다’ 는 …com 에서 끊긴다.) */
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
      /* ‘http://’ 만 남은 경우처럼 주소 알맹이가 없으면 링크로 만들지 않는다 */
      if (url.slice(url.indexOf('://') + 3).replace(/[^A-Za-z0-9]/g, '') === '') continue;
      out += esc(raw.slice(last, m.index)) +
        '<a class="notice-link" href="' + esc(url) + '" target="_blank" rel="noopener noreferrer">' + esc(url) + '</a>';
      last = m.index + url.length;
    }
    return out + esc(raw.slice(last));
  }

  function noticeDetailHtml(n, prev, next) {
    return '<article class="card" style="padding:clamp(20px,3vw,32px)">' +
        '<div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap"><span class="' + noticePill(n.cat) + '">' + esc(n.cat) + '</span>' +
        '<span id="notice-hits" style="font-size:12.5px;color:var(--muted)">' + esc(n.date) + ' · 조회 ' + num(n.hits) + '</span></div>' +
        '<h2 style="font-size:clamp(20px,2.5vw,26px);font-weight:800;letter-spacing:-.03em;margin-top:12px;line-height:1.45">' + esc(n.title) + '</h2>' +
        '<hr class="hr" style="margin:18px 0" />' +
        '<div class="prose">' + (n.body || []).map(function (p) { return '<p>' + linkifyNoticeText(p) + '</p>'; }).join('') + '</div>' +
      '</article>' +
      '<div style="display:grid;gap:8px;margin-top:14px">' +
        (prev ? '<a class="notice-row" style="background:#fff;border:1px solid var(--line);border-radius:12px" href="#/notice/' + prev.id + '"><span class="pill pill-gray">이전</span><span class="title">' + esc(prev.title) + '</span></a>' : '') +
        (next ? '<a class="notice-row" style="background:#fff;border:1px solid var(--line);border-radius:12px" href="#/notice/' + next.id + '"><span class="pill pill-gray">다음</span><span class="title">' + esc(next.title) + '</span></a>' : '') +
      '</div>' +
      '<div style="margin-top:18px"><a class="btn btn-ghost" href="#/notices">목록으로</a></div>';
  }

  function pageNoticeDetail(id) {
    const html = '<div id="notice-head">' + pageHead('공지사항', '레슨나라의 안내와 유의사항을 확인하세요.', [['고객지원'], ['공지사항', '#/notices']]) + '</div>' +
      '<div class="page-body"><div class="container narrow"><div id="notice-detail" data-id="' + esc(id) + '">' +
        '<div class="list-loading">공지사항을 불러오는 중…</div>' +
      '</div></div></div>';
    return { title: '공지사항 — 레슨나라', html: html, after: function () { loadNoticeDetail(id); } };
  }

  function loadNoticeDetail(id) {
    const box = document.getElementById('notice-detail');
    if (!box) return;
    box.dataset.id = String(id);
    box.innerHTML = '<div class="list-loading">공지사항을 불러오는 중…</div>';
    const api = noticeApi();
    if (!api || typeof api.noticeList !== 'function') {
      box.innerHTML = noticeErrorHtml('notice-retry-detail');
      return;
    }
    api.noticeList().then(function (list) {
      const rows = list || [];
      const idx = rows.findIndex(function (x) { return String(x.id) === String(id); });
      if (idx < 0) {
        box.innerHTML = '<div class="empty" style="padding:42px 20px">' +
            '<h3>공지사항을 찾을 수 없습니다</h3>' +
            '<p>지워졌거나 비공개로 바뀐 공지일 수 있습니다.</p>' +
            '<div style="margin-top:16px"><a class="btn btn-ghost btn-sm" href="#/notices">공지사항 목록</a></div>' +
          '</div>';
        document.title = '공지사항 — 레슨나라';
        return;
      }
      const n = rows[idx];
      box.innerHTML = noticeDetailHtml(n, rows[idx - 1], rows[idx + 1]);
      document.title = n.title + ' — 레슨나라';
      const head = document.getElementById('notice-head');
      if (head) head.innerHTML = pageHead(n.title, '', [['고객지원'], ['공지사항', '#/notices'], [n.cat]]);
      /* 조회수 +1 — 실패해도 화면은 그대로 둔다 */
      try {
        Promise.resolve(api.noticeHit(n.id)).then(function () {
          const el = document.getElementById('notice-hits');
          if (el) el.textContent = n.date + ' · 조회 ' + num(n.hits + 1);
        }).catch(function () { /* 조회수 실패는 무시 */ });
      } catch (e) { /* noop */ }
    }).catch(function () {
      box.innerHTML = noticeErrorHtml('notice-retry-detail');
    });
  }


  function pageQna() {
    const html = pageHead('질문과답변', '레슨 문의와 답변을 모아둔 게시판입니다. 개인정보가 포함된 문의는 비밀글로 처리됩니다.', [['고객지원'], ['질문과답변']]) +
      '<div class="page-body"><div class="container narrow">' +
        '<div class="notice-list">' + D.qna.map((q) => (
          '<div class="notice-row"><span class="pill ' + (q.reply ? 'pill-mint' : 'pill-gray') + '">' + (q.reply ? '답변완료' : '접수') + '</span>' +
            '<span class="title">' + esc(q.title) + '</span>' +
            '<span class="date">' + esc(q.date) + '</span><span class="hits">' + num(q.hits) + '</span></div>'
        )).join('') + '</div>' +
        '<div class="callout" style="margin-top:18px">문의 내용은 개인정보 보호를 위해 공개하지 않습니다. 궁금한 점은 아래 버튼으로 문의를 남겨주시면 매니저가 확인 후 연락드립니다.</div>' +
        '<div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:18px"><a class="btn btn-primary" href="#/contact">문의 남기기</a><button class="btn btn-ghost" data-action="kakao">카톡 상담</button><a class="btn btn-ghost" href="#/faq">자주 묻는 질문</a></div>' +
      '</div></div>';
    return { title: '질문과답변 — 레슨나라', html: html };
  }

  function pageReviews() {
    const html = pageHead('이용후기', '레슨을 마친 선생님들이 남긴 후기 게시판입니다. 개인정보 보호를 위해 비밀글로 운영됩니다.', [['고객지원'], ['이용후기']]) +
      '<div class="page-body"><div class="container narrow">' +
        '<div class="notice-list">' + D.reviews.map((r) => (
          '<div class="notice-row"><span class="pill ' + (r.cat === '안내' ? 'pill-violet' : 'pill-mint') + '">' + esc(r.cat) + '</span>' +
            '<span class="title">' + esc(r.title) + '</span>' +
            '<span class="date">' + esc(r.date) + '</span><span class="hits">' + num(r.hits) + '</span></div>'
        )).join('') + '</div>' +
        '<div class="callout" style="margin-top:18px">후기는 선생님 개인정보 보호를 위해 비밀글로 남기며, 본문은 공개되지 않습니다.</div>' +
        '<div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:18px"><a class="btn btn-ghost" href="#/guide/teacher">선생님안내</a><a class="btn btn-ghost" href="#/notices">공지사항</a></div>' +
      '</div></div>';
    return { title: '이용후기 — 레슨나라', html: html };
  }

  function pageGovernor() {
    const icons = [ICON.spark, ICON.users, ICON.doc, ICON.checkCircle, ICON.map];
    const html = pageHead('지사개설안내', '레슨나라와 함께 지사를 운영하실 분을 모십니다. 별도 사무실 없이도 시작할 수 있습니다.', [['고객지원'], ['지사개설안내']]) +
      '<div class="page-body"><div class="container">' +
        '<div class="card" style="padding:clamp(24px,4vw,40px);background:linear-gradient(140deg,#fbfaf8,#f6f4f2);border-color:#f2eeea">' +
          '<span class="eyebrow">Franchise</span>' +
          '<h2 style="font-size:clamp(23px,3vw,32px);font-weight:800;letter-spacing:-.04em;margin-top:10px;line-height:1.35">지사 운영으로<br>안정적인 수익을 만들어 가세요</h2>' +
          '<p style="color:var(--ink-2);font-size:15px;margin-top:12px;max-width:640px">레슨나라는 차별화된 콘텐츠로 학생과 선생님 모두 만족할 수 있는 시스템을 갖추고 있습니다.</p>' +
        '</div>' +
        '<div class="feature-list" style="margin-top:16px">' + D.governor.map((g, i) => (
          '<div class="feature"><span class="ic">' + icons[i % icons.length] + '</span><div><h3>' + esc(g.title) + '</h3><p>' + esc(g.desc) + '</p></div></div>'
        )).join('') + '</div>' +
        '<div class="callout" style="margin-top:18px">지사 개설 상담은 광고·제휴 문의로 남겨주시면 담당자가 연락드립니다. 상담시간 ' + esc(D.company.hours) + ' (' + esc(D.company.hoursNote) + ')</div>' +
        '<div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:18px"><a class="btn btn-primary" href="#/contact">지사 개설 상담 신청</a><button class="btn btn-ghost" data-action="kakao">카톡 상담</button></div>' +
      '</div></div>';
    return { title: '지사개설안내 — 레슨나라', html: html };
  }

  function pageFaq() {
    const html = pageHead('자주 묻는 질문', '레슨비, 방문상담, 환불 등 자주 묻는 질문을 모았습니다.', [['고객지원'], ['자주 묻는 질문']]) +
      '<div class="page-body"><div class="container narrow">' +
        '<div style="display:grid;gap:10px">' + D.faqs.map((f, i) => (
          '<details class="card" style="padding:0;overflow:hidden"' + (i === 0 ? ' open' : '') + '>' +
            '<summary style="cursor:pointer;list-style:none;padding:18px 20px;font-weight:700;font-size:15px;display:flex;align-items:center;justify-content:space-between;gap:10px">' +
              '<span>Q. ' + esc(f.q) + '</span><span style="color:var(--violet-500)">' + ICON.chevronDown + '</span>' +
            '</summary>' +
            '<div style="padding:0 20px 18px;color:var(--ink-2);font-size:14px;line-height:1.8">' + esc(f.a) +
              '<div style="margin-top:10px"><a class="pill pill-violet" href="#/notices">' + esc(f.src) + '</a></div>' +
            '</div>' +
          '</details>'
        )).join('') + '</div>' +
        '<div class="callout" style="margin-top:18px">원하는 답을 찾지 못하셨다면 카카오톡 채널 <a class="kakao-inline" href="' + esc(D.company.kakaoUrl) + '" target="_blank" rel="noopener noreferrer">레슨나라</a>로 문의해 주세요.</div>' +
      '</div></div>';
    return { title: '자주 묻는 질문 — 레슨나라', html: html };
  }

  function pageContact() {
    const html = pageHead('광고 및 제휴문의', '레슨나라와 함께할 광고주·제휴사를 기다립니다.', [['고객지원'], ['광고 및 제휴문의']]) +
      '<div class="page-body"><div class="container">' +
        '<div class="layout-side">' +
          '<aside class="side-nav"><p class="side-title">고객지원</p>' +
            '<a href="#/notices">공지사항</a><a href="#/faq">자주 묻는 질문</a><a href="#/contact" class="active">광고 및 제휴문의</a><a href="#/instruments">악기구입안내</a><a href="#/governor">지사개설안내</a>' +
          '</aside>' +
          '<div>' +
            '<form class="form-card" data-form="contact" novalidate>' +
              '<div class="grid-2">' +
                '<div class="field" style="margin-top:0"><label for="ct-company">회사·기관명</label><input class="input" id="ct-company" name="company" placeholder="예: 00음악학원" /></div>' +
                '<div class="field" style="margin-top:0"><label for="ct-name">담당자 이름<span class="req">*</span></label><input class="input" id="ct-name" name="name" data-label="담당자 이름" required placeholder="이름" /></div>' +
              '</div>' +
              '<div class="grid-2">' +
                '<div class="field"><label for="ct-phone">연락처<span class="req">*</span></label><input class="input" id="ct-phone" name="phone" data-label="연락처" required inputmode="tel" placeholder="010-0000-0000" /></div>' +
                '<div class="field"><label for="ct-email">이메일</label><input class="input" id="ct-email" name="email" type="email" placeholder="name@example.com" /></div>' +
              '</div>' +
              '<div class="field"><label for="ct-type">문의 유형<span class="req">*</span></label>' +
                '<select class="input" id="ct-type" name="type" data-label="문의 유형" required>' +
                  '<option value="">선택해주세요</option><option>광고</option><option>제휴</option><option>악기구입</option><option>기타</option>' +
                '</select></div>' +
              '<div class="field"><label for="ct-body">문의 내용<span class="req">*</span></label><textarea class="input" id="ct-body" name="body" data-label="문의 내용" required placeholder="문의하실 내용을 자세히 적어주세요."></textarea></div>' +
              '<div class="agree-box"><label><input type="checkbox" name="agree" data-label="개인정보 수집 동의" required />문의 처리를 위한 개인정보(이름·연락처·이메일) 수집에 동의합니다.</label></div>' +
              '<div class="form-actions"><button class="btn btn-primary" type="submit">' + ICON.mail + '문의 접수하기</button><button class="btn btn-ghost" type="reset">다시 쓰기</button></div>' +
            '</form>' +
            '<a class="card contact-kakao" href="' + esc(D.company.kakaoUrl) + '" target="_blank" rel="noopener noreferrer" style="padding:20px 22px;margin-top:16px;display:flex;gap:14px;align-items:flex-start">' +
              '<span class="quick-icon" style="background:#fff3d6;color:#b06d00;width:40px;height:40px">' + ICON.chat + '</span>' +
              '<div style="flex:1"><b style="font-size:14px">카카오톡으로도 문의하실 수 있습니다</b><p style="font-size:13px;color:var(--muted);margin-top:4px">채널 아이디 lessonnara · 카카오톡에서 ‘레슨나라’ 검색 · 상담시간 ' + esc(D.company.hours) + '</p></div>' +
              '<span class="contact-kakao-go">채널 열기' + ICON.arrow + '</span>' +
            '</a>' +
          '</div>' +
        '</div>' +
      '</div></div>';
    return { title: '광고 및 제휴문의 — 레슨나라', html: html };
  }

  function pageInstruments() {
    const html = pageHead('악기구입안내', '레슨나라에서 좋은 악기를 구입할 수 있습니다.', [['고객지원'], ['악기구입안내']]) +
      '<div class="page-body"><div class="container narrow">' +
        '<div class="empty"><span class="ic">' + ICON.piano + '</span><h3>등록된 악기 구입 안내가 없습니다</h3><p>악기 구입 문의는 카카오톡 채널 ‘레슨나라’ 또는 제휴 문의로 남겨주세요. 상담 후 구입 가능한 모델과 조건을 안내드립니다.</p>' +
          '<div style="display:flex;gap:8px;justify-content:center;margin-top:18px;flex-wrap:wrap"><a class="btn btn-primary" href="#/contact">악기구입 문의하기</a><button class="btn btn-ghost" data-action="kakao">카톡 상담</button></div></div>' +
      '</div></div>';
    return { title: '악기구입안내 — 레슨나라', html: html };
  }

  function pageMusicchef() {
    const html = pageHead('뮤직쉐프', '어린이집·유치원 음악방문수업 교사를 모집합니다.', [['레슨나라'], ['뮤직쉐프']]) +
      '<div class="page-body"><div class="container">' +
        '<div class="card" style="padding:clamp(24px,4vw,44px);background:linear-gradient(140deg,#fbfaf8,#f7f5f2);border-color:#f3efeb">' +
          '<span class="eyebrow" style="color:#a28a6e">Music Chef</span>' +
          '<h2 style="font-size:clamp(24px,3vw,34px);font-weight:800;letter-spacing:-.04em;margin-top:10px;line-height:1.3">어린이집·유치원<br>음악방문수업 교사를 모집합니다</h2>' +
          '<p style="color:var(--ink-2);font-size:15px;margin-top:12px;max-width:640px">아이들과 음악으로 만나는 일, 레슨나라 뮤직쉐프에서 시작해 보세요. 음악 전공자·경력자 모두 지원할 수 있습니다.</p>' +
          '<div class="feature-list" style="margin-top:24px;max-width:720px">' +
            '<div class="feature"><span class="ic">' + ICON.users + '</span><div><h3>어린이집·유치원 방문수업</h3><p>기관과 일정을 조율해 정기 방문 수업을 진행합니다.</p></div></div>' +
            '<div class="feature"><span class="ic">' + ICON.doc + '</span><div><h3>지원 방법</h3><p>아래 제휴·문의 폼에서 유형을 ‘뮤직쉐프 지원’으로 선택해 연락처와 경력을 남겨주세요. 매니저가 확인 후 연락드립니다.</p></div></div>' +
          '</div>' +
          '<div style="display:flex;gap:10px;flex-wrap:wrap;margin-top:24px"><a class="btn btn-primary" href="#/contact">뮤직쉐프 지원하기' + ICON.arrow + '</a><button class="btn btn-ghost" data-action="kakao">카톡 상담</button></div>' +
        '</div>' +
      '</div></div>';
    return { title: '뮤직쉐프 — 레슨나라', html: html };
  }

  function pageSitemap() {
    const html = pageHead('사이트맵', '레슨나라의 전체 메뉴입니다.', [['사이트맵']]) +
      '<div class="page-body"><div class="container">' +
        '<div class="grid-3" style="gap:16px">' + D.sitemap.map((g) => {
          const items = g.items.filter((it) => !isHiddenPage(it[1]));
          if (!items.length) return '';
          return '<div class="card" style="padding:22px"><h3 style="font-size:14px;font-weight:800;color:var(--violet-700);letter-spacing:.02em">' + esc(g.group) + '</h3>' +
            '<div style="margin-top:10px;display:grid;gap:2px">' + items.map((it) => '<a href="' + it[1] + '" style="padding:7px 0;font-size:14px;color:var(--ink-2)">' + esc(it[0]) + '</a>').join('') + '</div></div>';
        }).join('') + '</div>' +
        '<div class="grid-2" style="margin-top:16px">' +
          '<a class="promo p1" href="#/request"><span class="tag">Apply</span><div><h3>레슨 신청</h3><p>학생·학부모 레슨 신청서 작성</p></div><span class="go">바로가기' + ICON.arrow + '</span></a>' +
          '<a class="promo p2" href="#/teacher-register"><span class="tag">Register</span><div><h3>선생님 등록</h3><p>선생님 등록 신청서 작성</p></div><span class="go">바로가기' + ICON.arrow + '</span></a>' +
        '</div>' +
      '</div></div>';
    return { title: '사이트맵 — 레슨나라', html: html };
  }

  function pageNotFound() {
    return {
      title: '페이지를 찾을 수 없습니다 — 레슨나라',
      html: '<div class="container" style="padding:80px 0"><div class="empty"><span class="ic">' + ICON.search + '</span><h3>페이지를 찾을 수 없습니다</h3><p>주소가 바뀌었거나 삭제된 페이지입니다.</p><div style="margin-top:18px"><a class="btn btn-primary" href="#/home">홈으로</a></div></div></div>',
    };
  }

  /* =========================================================
     FORMS: 레슨신청 / 선생님 등록
     ========================================================= */
  function yearOptions(from, to, selected) {
    let out = '<option value="">' + esc(T('선택')) + '</option>';
    for (let y = from; y >= to; y--) {
      out += '<option value="' + y + '"' + (selected && String(selected) === String(y) ? ' selected' : '') + '>' + y + '</option>';
    }
    return out;
  }
  function instrumentOptions() {
    let out = '<option value="">' + esc(T('선택')) + '</option>';
    Object.keys(D.instruments).forEach((group) => {
      out += '<optgroup label="' + esc(I18N.instrument(group)) + '">' + D.instruments[group].map((i) => '<option value="' + esc(i) + '">' + esc(I18N.instrument(i)) + '</option>').join('') + '</optgroup>';
    });
    return out;
  }
  /* 선생님 등록 — 과목(대분류) → 세부 전공 악기 2단 선택 */
  const SUBJECT_GROUPS = [['1', '피아노'], ['2', '클래식악기'], ['3', '국악'], ['4', '실용음악'], ['5', '음악이론']];
  function subjectGroupOptions(selected) {
    return '<option value="">선택</option>' + SUBJECT_GROUPS.map((g) => '<option value="' + g[0] + '"' + (g[0] === String(selected) ? ' selected' : '') + '>' + esc(g[1]) + '</option>').join('');
  }
  /* 피아노는 등록 선택지를 3개로 단순화(기존 코드: 1 반주·2 오르간·3 피아노·4 실용·5 재즈·6 CCM) */
  const PIANO_CHOICES = [
    { code: 3, label: '클래식피아노' },
    { code: 4, label: '실용음악피아노 (재즈)' },
    { code: 2, label: '오르간' },
  ];
  function kindLabelByCode(group, code) {
    if (Number(group) === 1) {
      const hit = PIANO_CHOICES.filter((c) => c.code === Number(code))[0];
      if (hit) return hit.label;
      return API.kindLabel(1, code) || '';
    }
    return API.kindLabel(Number(group), Number(code)) || '';
  }
  function kindOptionsByGroup(group, selected) {
    if (!group) return '<option value="">과목을 먼저 선택</option>';
    if (Number(group) === 1) {
      return '<option value="">세부 악기 선택</option>' + PIANO_CHOICES.map((c) =>
        '<option value="' + c.code + '"' + (String(c.code) === String(selected) ? ' selected' : '') + '>' + esc(c.label) + '</option>').join('');
    }
    return '<option value="">세부 악기 선택</option>' + Object.keys(API.KIND[group] || {}).map((k) => {
      const label = API.KIND[group][k];
      return '<option value="' + k + '"' + (String(k) === String(selected) ? ' selected' : '') + '>' + esc(label) + '</option>';
    }).join('');
  }
  function req(label) { return '<span class="req">*</span>'; }
  /* 추천인 전공 악기 입력 도움말 (전체 악기 목록) */
  function instrumentDatalistOptions() {
    const seen = {};
    const out = [];
    Object.keys(D.instruments).forEach((group) => {
      (D.instruments[group] || []).forEach((name) => {
        if (seen[name]) return;
        seen[name] = 1;
        out.push('<option value="' + esc(name) + '"></option>');
      });
    });
    return out.join('');
  }

  /* ---------- 우편번호 검색 (카카오/다음 Postcode — 모달 안 embed, 팝업 차단 없음) ---------- */
  let postcodePromise = null;
  const POSTCODE_SRC = 'https://t1.kakaocdn.net/mapjsapi/bundle/postcode/prod/postcode.v2.js';
  function loadPostcode() {
    if (window.daum && window.daum.Postcode) return Promise.resolve();
    if (postcodePromise) return postcodePromise;
    postcodePromise = new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = POSTCODE_SRC;
      s.async = true;
      s.onload = () => { (window.daum && window.daum.Postcode) ? resolve() : reject(new Error('no-daum')); };
      s.onerror = () => reject(new Error('script-error'));
      document.head.appendChild(s);
    });
    return postcodePromise;
  }
  function openPostcode() {
    openModal(
      '<div class="modal-head"><div><h2>우편번호 검색</h2><p>도로명·지번 주소로 찾으면 주소가 자동으로 입력됩니다.</p></div><button class="modal-close" data-modal-close aria-label="닫기">' + ICON.close + '</button></div>' +
      '<div class="modal-body">' +
        '<div class="postcode-body" id="postcode-embed"><div class="postcode-loading">주소 검색을 불러오는 중…</div></div>' +
        '<p class="postcode-foot">카카오(다음) 우편번호 서비스 · 선택 후 상세주소(동·호수)를 입력해 주세요.</p>' +
      '</div>',
      { label: '우편번호 검색', wide: true }
    );
    const box = document.getElementById('postcode-embed');
    loadPostcode().then(() => {
      if (!box) return;
      box.innerHTML = '';
      new window.daum.Postcode({
        width: '100%',
        height: '100%',
        oncomplete: function (data) {
          const zip = document.getElementById('rq-zip');
          const base = document.getElementById('rq-addr2');
          const detail = document.getElementById('rq-addr3');
          if (zip) { zip.value = data.zonecode || ''; setFieldError(zip, false); }
          if (base) { base.value = data.roadAddress || data.jibunAddress || data.address || ''; setFieldError(base, false); }
          closeModal();
          setTimeout(() => {
            if (detail) { detail.focus({ preventScroll: true }); detail.scrollIntoView({ behavior: 'smooth', block: 'center' }); }
          }, 240);
        },
      }).embed(box);
    }).catch(() => {
      if (box) box.innerHTML = '<div class="postcode-error">주소 검색을 불러오지 못했습니다.<br>잠시 후 다시 시도하거나 우편번호·주소를 직접 입력해 주세요.</div>';
    });
  }

  /* =========================================================
     레슨신청 — 3단계 스텝 폼 (2026-12-11 제이(@jei338) 님 피클 요청)
     ---------------------------------------------------------
     · 홈 하단 보라색 배너에서는 1단계(이름·성별·출생연도·연락처)를 넣고 [다음]을 누르면
       페이지 이동 없이 그 배너 자리(.cta-slot[data-rq-mount="inline"])에
       이 3단계 폼이 그대로 마운트되어 2단계 → 3단계 → 접수 완료까지 이어진다.
     · `#/request` 화면은 같은 폼을 .container 안(#request-wrap)에 마운트한다.
       같은 마크업·같은 핸들러를 쓰되 두 화면에 동시에 존재하지 않으므로
       rq-* / step-panel ID·이벤트 리스너가 중복되지 않는다.
     · 모든 입력칸은 한 <form> 안의 step-panel 로 존재하고 hidden 만
       토글하므로 FormData 수집과 buildRequestPayload 스키마는 그대로다.
     · 2026-12-11 (4차) — 이메일·동반신청·희망레슨장소·레슨형태·학력/수준·레슨목적·
       학업수준정도·악기보유·시작희망시기를 덜어내고 1/3·2/3·3/3 세 단계로 축소했다.
     ========================================================= */
  const RQ_STEP_TITLES = ['신청자 정보', '연락·장소·과목', '수업 조건·동의'];
  /* 2026-12-22(v=20261222c) 제이(@jei338) 님 요청 — 레슨 신청 유입 경로(선택).
     이 값은 관리자(#/admin) 레슨 신청 상세·목록·집계에서만 보이고,
     공개 게시판(#/lessons)·상세·선생님 응답 화면·알림톡·메일에는 절대 나오지 않는다. */
  const RQ_REFERRAL_OPTIONS = ['네이버 검색', '네이버 블로그', '인스타그램', '당근마켓', '지인 추천', '구글 검색', '카페·커뮤니티', '기타'];
  /* 신청서에 적힌 유입 경로를 DB에 넣을 값으로 — '기타'는 직접 입력을 '기타: 상세'로 붙인다 */
  function rqReferralValue(data) {
    const raw = String((data && data.referralSource) || '').trim();
    if (RQ_REFERRAL_OPTIONS.indexOf(raw) < 0) return null;
    if (raw === '기타') {
      const detail = String((data && data.referralDetail) || '').replace(/\s+/g, ' ').trim().slice(0, 60);
      return detail ? '기타: ' + detail : '기타';
    }
    return raw;
  }
  let rqState = { step: 1, carry: false, prefill: null, mount: 'page' };

  function rqProgress(step) {
    const help = step === 1
      ? T('10초면 끝나는 신청자 정보입니다. 다음 단계에서 레슨 장소와 과목을 고릅니다.')
      : T('입력한 내용은 그대로 남아 있어요. [← 이전]으로 언제든 고칠 수 있습니다.');
    return '<div class="req-progress">' +
      '<div class="req-segs" aria-hidden="true">' + RQ_STEP_TITLES.map((t, i) =>
        '<span class="req-seg' + (i + 1 === step ? ' active' : (i + 1 < step ? ' done' : '')) + '"></span>').join('') + '</div>' +
      '<div class="req-progress-top">' +
        '<span class="req-progress-count"><b>' + step + '</b> / ' + RQ_STEP_TITLES.length + '</span>' +
        '<h3 class="req-progress-title">' + esc(T(RQ_STEP_TITLES[step - 1])) + '</h3>' +
      '</div>' +
      '<p class="req-progress-help">' + help + '</p>' +
    '</div>';
  }

  function rqNav(step) {
    const prev = step > 1 ? '<button type="button" class="btn btn-ghost btn-lg" data-action="rq-prev">' + esc(T('← 이전')) + '</button>' : '';
    if (step < RQ_STEP_TITLES.length) {
      return '<div class="rq-nav' + (step === 1 ? ' one' : '') + '">' + prev +
        '<button type="button" class="btn btn-primary btn-lg rq-next" data-action="rq-next">' + esc(T('다음 →')) + '</button></div>';
    }
    return '<div class="rq-nav last">' + prev +
      '<button type="reset" class="btn btn-ghost btn-lg">' + esc(T('다시 쓰기')) + '</button>' +
      '<button type="submit" class="btn btn-primary btn-lg rq-submit">' + ICON.check + esc(T('레슨신청 접수하기')) + '</button></div>';
  }

  /* 2단계 상단의 1단계 입력 요약 — [수정]으로 1단계에 돌아간다 (이름·성별·출생연도·연락처) */
  function rqSummaryCard(pf) {
    pf = pf || {};
    const txt = [pf.name, pf.gender, pf.birth ? pf.birth + '년생' : '', pf.phone].filter(Boolean).join(' · ');
    return '<div class="rq-summary" id="rq-summary"' + (txt ? '' : ' hidden') + '>' +
      '<span class="rq-summary-ic">' + ICON.user + '</span>' +
      '<span class="rq-summary-text" data-role="rq-summary-text">' + esc(txt) + '</span>' +
      '<button type="button" class="rq-summary-edit" data-action="rq-goto" data-step="1">' + esc(T('수정')) + '</button>' +
    '</div>';
  }

  function pageRequest() {
    /* 어떤 경로로 들어와도 1단계부터 — 홈 배너의 인라인 신청은 #/home 안에서만 진행된다 */
    const entering = lastPath !== '#/request';
    if (entering && !rqState.carry) rqState = { step: 1, carry: false, prefill: null, mount: 'page' };
    rqState.carry = false;
    rqState.mount = 'page';
    const html = pageHead('레슨신청 (학생·학부모)', '간단하게 레슨 정보를 입력하신 후 신청하기를 눌러주세요. 레슨 매니저가 연락드려 더 자세한 상담 및 신청을 도와드립니다.', [['레슨신청'], ['레슨신청 (학생·학부모)']]) +
      '<div class="page-body"><div class="container">' +
        '<div class="layout-side">' +
          '<aside class="side-nav"><p class="side-title">레슨신청</p><a href="#/request" class="active">레슨신청</a><a href="#/teacher-register">선생님 등록</a><a href="#/lessons">새로 들어온 레슨</a><a href="#/teachers">레슨나라선생님</a></aside>' +
          '<div id="request-wrap" data-rq-mount="page">' + requestForm() + '</div>' +
        '</div>' +
      '</div></div>';
    return { title: '레슨신청 — 레슨나라', html: html };
  }

  /* 홈 배너 자리에서 5단계 신청서를 인라인으로 연다(해시·페이지 이동 없음) */
  function openInlineRequest(prefill) {
    const mount = document.querySelector('[data-rq-mount="inline"]');
    if (!mount) return false;
    rqState = { step: 2, carry: false, prefill: prefill || null, mount: 'inline' };
    mount.innerHTML = requestForm();
    const form = mount.querySelector('form[data-form="request"]');
    if (!form) return false;
    form.classList.add('rq-inline-card');
    const banner = mount.closest('.cta-banner');
    if (banner) banner.classList.add('is-flow');
    showRequestStep(form, 2, { scroll: false });
    rqRevealStep(form);
    return true;
  }

  /* 인라인 배너에서 단계가 바뀔 때 — 진행 막대가 화면 밖이면 그 위치로만 맞춘다(이미 보이면 그대로) */
  function rqRevealStep(form) {
    const el = (form || document).querySelector('.req-progress') || form;
    if (!el) return;
    const r = el.getBoundingClientRect();
    const pad = 84;
    if (r.top >= pad - 8 && r.top <= window.innerHeight - 120) return;
    window.scrollTo({ top: Math.max(0, window.scrollY + r.top - pad), behavior: 'smooth' });
  }

  /* 접수 완료·[다시 쓰기] → 1단계 처음 상태로 (홈 배너는 1단계 배너 폼 자리로 되돌린다) */
  function rqRestart() {
    const mount = document.querySelector('[data-rq-mount]');
    const mode = rqState.mount || 'page';
    rqState = { step: 1, carry: false, prefill: null, mount: mode };
    if (!mount) return;
    if (mode === 'inline') {
      mount.innerHTML = homeRequestStart();
      mount.classList.remove('is-done');
      const banner = mount.closest('.cta-banner');
      if (banner) banner.classList.remove('is-flow');
      const y = Math.max(0, window.scrollY + mount.getBoundingClientRect().top - 84);
      window.scrollTo({ top: y, behavior: 'smooth' });
    } else {
      mount.innerHTML = requestForm();
      scrollToEl(mount.querySelector('.req-progress') || mount);
    }
  }

  function requestForm() {
    const step = rqState.step;
    const pf = rqState.prefill || {};
    const hide = (n) => (n === step ? '' : ' hidden');
    const gchk = (v) => (pf.gender === v ? ' checked' : '');
    const times = ['오전 9시~12시', '오후 1시~3시', '오후 3시~6시', '오후 6시~9시', '저녁 9시 이후', '시간 협의'];
    return '<form class="form-card" data-form="request" novalidate>' +
      eventMini({ kind: 'request' }) +
      rqProgress(step) +

      /* ---------- 1단계 · 신청자 정보 (이름·성별·출생연도·연락처) ---------- */
      '<div class="form-section rq-panel step-panel" data-step="1"' + hide(1) + '>' +
        '<p class="hint">' + T('학부모님이 대리 신청하시는 경우, 레슨을 받을 <b>학생(자녀)</b>의 정보를 적어주세요.') + '</p>' +
        '<div class="field"><label for="rq-name">' + esc(T('이름')) + req() + '</label><input class="input" id="rq-name" name="name" data-label="' + esc(T('이름')) + '" required placeholder="' + esc(T('수강생 이름')) + '" value="' + esc(pf.name || '') + '" /><span class="err">' + esc(T('이름을 입력해주세요.')) + '</span></div>' +
        '<div class="grid-2">' +
          '<div class="field"><label>' + esc(T('성별')) + req() + '</label><div class="check-row" data-label="' + esc(T('성별')) + '" data-required-group="gender">' +
            '<label class="check"><input type="radio" name="gender" value="남자" required' + gchk('남자') + ' />' + esc(T('남자')) + '</label>' +
            '<label class="check"><input type="radio" name="gender" value="여자"' + gchk('여자') + ' />' + esc(T('여자')) + '</label></div><span class="err">' + esc(T('성별을 선택해주세요.')) + '</span></div>' +
          '<div class="field"><label for="rq-year">' + esc(T('출생연도')) + req() + '</label><select class="input" id="rq-year" name="birth" data-label="' + esc(T('출생연도')) + '" required>' + yearOptions(new Date().getFullYear(), 1960, pf.birth) + '</select><span class="err">' + esc(T('출생연도를 선택해주세요.')) + '</span></div>' +
        '</div>' +
        '<div class="field"><label for="rq-phone">' + esc(T('연락처 (휴대폰 번호)')) + req() + '</label><input class="input" id="rq-phone" name="phone" data-label="' + esc(T('연락처')) + '" required inputmode="tel" autocomplete="tel" maxlength="15" placeholder="010-0000-0000" value="' + esc(pf.phone || '') + '" /><span class="err">' + esc(T('휴대폰 번호 형식을 확인해주세요. (예: 010-0000-0000)')) + '</span>' +
          '<p class="field-help">' + esc(T('레슨 안내는 이 번호로 연락드립니다. 사이트에는 공개되지 않아요.')) + '</p></div>' +
        rqNav(1) +
      '</div>' +

      /* ---------- 2단계 · 연락·장소·과목 ---------- */
      '<div class="form-section rq-panel step-panel" data-step="2"' + hide(2) + '>' +
        rqSummaryCard(pf) +
        '<div class="field"><label for="rq-kakao">' + esc(T('카카오톡 아이디')) + '</label><input class="input" id="rq-kakao" name="kakaoId" data-label="' + esc(T('카카오톡 아이디')) + '" autocomplete="off" placeholder="' + esc(T('선택 입력 · 예: jenna_mom')) + '" /><p class="field-help"><strong>' + esc(T('매니저가 카카오톡 메시지로 연락드립니다')) + '</strong> · ' + esc(T('카카오톡으로 안내받으시려면 아이디를 적어주세요. 사이트에는 공개되지 않아요.')) + '</p></div>' +
        '<div class="field">' +
          '<label for="rq-zip">' + esc(T('레슨받을 장소 주소')) + req() + '</label>' +
          '<div class="zip-row">' +
            '<input class="input" id="rq-zip" name="zip" data-label="' + esc(T('우편번호')) + '" required inputmode="numeric" placeholder="' + esc(T('우편번호')) + '" />' +
            '<button class="btn btn-soft btn-sm" type="button" data-action="postcode-open">' + ICON.pin + esc(T('우편번호 검색')) + '</button>' +
          '</div>' +
          '<input class="input" id="rq-addr2" name="addr2" data-label="' + esc(T('도로명 주소')) + '" required placeholder="' + esc(T('도로명 주소')) + '" style="margin-top:8px" />' +
          '<input class="input" id="rq-addr3" name="addr3" placeholder="' + esc(T('상세주소 (동·호수)')) + '" style="margin-top:8px" />' +
          '<span class="err">' + esc(T('우편번호와 도로명 주소를 입력해주세요.')) + '</span>' +
          '<p class="field-help">' + esc(T('‘우편번호 검색’을 누르면 주소 검색창이 열리고, 선택하면 우편번호와 기본주소가 자동 입력됩니다. 검색이 안 되면 직접 입력해도 됩니다.')) + '</p>' +
        '</div>' +
        '<div class="grid-2">' +
          '<div class="field"><label for="rq-subject1">' + esc(T('희망레슨과목')) + req() + '</label><select class="input" id="rq-subject1" name="subject1" data-label="' + esc(T('희망레슨과목')) + '" required>' + instrumentOptions() + '</select><span class="err">' + esc(T('희망레슨과목을 선택해주세요.')) + '</span></div>' +
          '<div class="field"><label for="rq-subject2">' + esc(T('희망레슨과목 2 (선택)')) + '</label><select class="input" id="rq-subject2" name="subject2">' + instrumentOptions() + '</select></div>' +
        '</div>' +
        rqNav(2) +
      '</div>' +

      /* ---------- 3단계 · 수업 조건·동의 ---------- */
      '<div class="form-section rq-panel step-panel" data-step="3"' + hide(3) + '>' +
        '<div class="grid-2">' +
          '<div class="field"><label for="rq-freq">' + esc(T('레슨횟수')) + req() + '</label><select class="input" id="rq-freq" name="freq" data-label="' + esc(T('레슨횟수')) + '" required>' +
            '<option value="">' + esc(T('선택')) + '</option>' + [1, 2, 3, 4, 5, 6, 7].map((n) => '<option value="주 ' + n + '회">' + esc(T('주 {n}회', { n: n })) + '</option>').join('') + '</select><span class="err">' + esc(T('레슨횟수를 선택해주세요.')) + '</span></div>' +
          '<div class="field"><label for="rq-dur">' + esc(T('수업시간')) + req() + '</label><select class="input" id="rq-dur" name="duration" data-label="' + esc(T('수업시간')) + '" required>' +
            '<option value="">' + esc(T('선택')) + '</option>' + [40, 50, 60, 70, 80, 90, 100, 110, 120].map((n) => '<option value="' + n + '분">' + esc(T('{n}분', { n: n })) + '</option>').join('') + '</select><span class="err">' + esc(T('수업시간을 선택해주세요.')) + '</span></div>' +
        '</div>' +
        '<div class="field"><label>' + esc(T('원하는 요일')) + req() + '</label><div class="chip-row" data-required-group="days">' +
          ['월', '화', '수', '목', '금', '토', '일'].map((d) => '<label class="chip"><input type="checkbox" name="days" value="' + d + '" style="display:none" />' + esc(T(d)) + '</label>').join('') +
        '</div><span class="err">' + esc(T('원하는 요일을 하나 이상 선택해주세요.')) + '</span></div>' +
        '<div class="field"><label for="rq-time">' + esc(T('희망 레슨시간')) + req() + '</label><select class="input" id="rq-time" name="time" data-label="' + esc(T('희망 레슨시간')) + '" required>' +
          '<option value="">' + esc(T('선택')) + '</option>' + times.map((x) => '<option value="' + esc(x) + '">' + esc(T(x)) + '</option>').join('') + '</select><span class="err">' + esc(T('희망 레슨시간을 선택해주세요.')) + '</span></div>' +
        '<div class="field"><label for="rq-contacttime">' + esc(T('연락가능시간대')) + req() + '</label><input class="input" id="rq-contacttime" name="contactTime" data-label="' + esc(T('연락가능시간대')) + '" required placeholder="' + esc(T('예: 평일 오후 / 오후 3시 이후 / 상관없음')) + '" /><span class="err">' + esc(T('연락가능시간대를 입력해주세요.')) + '</span></div>' +
        '<div class="field"><label for="rq-note">' + esc(T('희망사항 (선생님께 바라는 점)')) + '</label><textarea class="input" id="rq-note" name="note" data-label="' + esc(T('희망사항')) + '" placeholder="' + esc(T('선택 입력 · 예: 아이가 처음 배우는 거라 천천히 알려주셨으면 합니다. 집에 업라이트 피아노가 있습니다.')) + '"></textarea><p class="field-help">' + esc(T(isDecEventActive() ? '적지 않으셔도 접수됩니다. 가족·친구와 함께 신청하시면 이곳에 함께 적어 주세요.' : '적지 않으셔도 접수됩니다.')) + '</p></div>' +
        '<div class="agree-box"><label><input type="checkbox" name="agree" data-label="' + esc(T('개인정보 수집 동의')) + '" required />' + esc(T('레슨 연결을 위한 개인정보 수집·이용에 동의합니다. (이름, 성별·출생연도, 연락처, 주소, 레슨 정보)')) + '</label></div>' +
        /* 유입 경로 (선택) — 폼 가장 마지막 항목. 답하지 않아도 접수된다. 관리자 화면에만 노출 */
        '<div class="field rq-ref-field" id="rq-ref-field">' +
          '<label>레슨나라를 어디서 알게 되셨나요? <span class="rq-ref-opt">(선택)</span></label>' +
          '<div class="chip-row rq-ref-row" role="radiogroup" aria-label="레슨나라를 어디서 알게 되셨나요?">' +
            RQ_REFERRAL_OPTIONS.map((opt) => '<label class="chip rq-ref-chip"><input type="radio" name="referralSource" value="' + esc(opt) + '" style="display:none" />' + esc(opt) + '</label>').join('') +
          '</div>' +
          '<div id="rq-ref-etc-wrap" hidden style="margin-top:8px">' +
            '<input class="input" id="rq-ref-detail" name="referralDetail" data-label="유입 경로 (기타)" maxlength="60" placeholder="직접 입력해 주세요 (예: 샤오홍슈, 네이버 카페 이름 등)" />' +
          '</div>' +
          '<p class="field-help">선택 항목이에요. 답하지 않으셔도 신청은 그대로 접수됩니다.</p>' +
        '</div>' +
        rqNav(3) +
        '<p style="font-size:12px;color:var(--muted);margin-top:12px">' + esc(T('접수 내용은 레슨나라 데이터베이스에 안전하게 저장되고, 새로 들어온 레슨 게시판(마스킹 처리)에 바로 등록됩니다. 조건에 맞는 선생님들께는 매니저가 연락드립니다.')) + '</p>' +
      '</div>' +
    '</form>';
  }

  /* ---------- 5단계 폼 이동·검증 (2026-12-11) ---------- */
  function rqForm() { return document.querySelector('form[data-form="request"]'); }

  function rqSummaryText(form) {
    const name = String((((form && form.querySelector('#rq-name')) || {}).value) || '').trim();
    const g = form && form.querySelector('input[name="gender"]:checked');
    const y = String((((form && form.querySelector('#rq-year')) || {}).value) || '');
    const phone = String((((form && form.querySelector('#rq-phone')) || {}).value) || '').trim();
    return [name, g ? g.value : '', y ? y + '년생' : '', phone].filter(Boolean).join(' · ');
  }

  function rqRefreshSummary(form) {
    const box = form && form.querySelector('#rq-summary');
    if (!box) return;
    const txt = rqSummaryText(form);
    const span = box.querySelector('[data-role="rq-summary-text"]');
    if (span) span.textContent = txt;
    box.hidden = !txt;
  }

  function showRequestStep(form, step, opts) {
    form = form || rqForm();
    if (!form) return;
    opts = opts || {};
    const last = RQ_STEP_TITLES.length;
    const n = Math.min(last, Math.max(1, Number(step) || 1));
    rqState.step = n;
    form.querySelectorAll('.step-panel').forEach((p) => { p.hidden = Number(p.dataset.step) !== n; });
    const count = form.querySelector('.req-progress-count b');
    if (count) count.textContent = n;
    const title = form.querySelector('.req-progress-title');
    if (title) title.textContent = T(RQ_STEP_TITLES[n - 1]);
    const help = form.querySelector('.req-progress-help');
    if (help) {
      help.textContent = n === 1
        ? T('10초면 끝나는 신청자 정보입니다. 다음 단계에서 레슨 장소와 과목을 고릅니다.')
        : T('입력한 내용은 그대로 남아 있어요. [← 이전]으로 언제든 고칠 수 있습니다.');
    }
    form.querySelectorAll('.req-seg').forEach((s, i) => {
      s.classList.toggle('active', i + 1 === n);
      s.classList.toggle('done', i + 1 < n);
    });
    if (n === 2) rqRefreshSummary(form);
    if (opts.scroll !== false) {
      /* 홈 배너 인라인: 보이는 자리에서만 살짝 맞춘다. #/request: 진행 카드가 헤더 아래로 오게 */
      if (rqState.mount === 'inline') rqRevealStep(form);
      else scrollToEl(form.querySelector('.req-progress') || form);
    }
  }

  /* 사용자가 고친 칸은 빨간 오류 표시를 바로 지운다(오류를 새로 띄우지는 않는다) */
  function rqRefreshFieldError(el) {
    const form = el && el.closest && el.closest('form[data-form="request"]');
    if (!form) return;
    const field = el.closest('.field') || el.closest('.agree-box');
    if (!field || !field.classList.contains('has-error')) return;
    validateForm(form, field);
  }

  /* [다음] — 지금 보이는 단계의 필수 항목만 검사한다 */
  function rqGoNext(form) {
    form = form || rqForm();
    if (!form) return;
    const step = rqState.step;
    const panel = form.querySelector('.step-panel[data-step="' + step + '"]') || form;
    const bad = validateForm(form, panel);
    if (bad) {
      toast(T('입력하지 않았거나 형식이 맞지 않는 항목이 있습니다.'));
      scrollToEl(bad.closest('.field') || bad.closest('.agree-box') || bad);
      if (bad.focus) setTimeout(() => { try { bad.focus({ preventScroll: true }); } catch (e) { /* noop */ } }, 320);
      return;
    }
    showRequestStep(form, step + 1);
  }

  /* =========================================================
     선생님 등록 — 2단계 (선(先) 간편 등록 → 후(後) 선택 인증)
     ========================================================= */
  let regState = { app: null, method: 'docs', areas: [], activeSido: '서울' };

  /* ---------- 방문 레슨 가능 지역 선택기 (시·도 → 구·군 다중 선택) ---------- */
  function regAreaHas(sido, gu) {
    return regState.areas.some((a) => a.sido === sido && (a.gu || '') === (gu || ''));
  }

  function regAreasSorted() {
    return regState.areas.slice().sort((a, b) => {
      const d = D.pickerSidos.indexOf(a.sido) - D.pickerSidos.indexOf(b.sido);
      if (d) return d;
      return String(a.gu || '').localeCompare(String(b.gu || ''), 'ko');
    });
  }

  function regAreaHtml() {
    const tags = regState.areas.length
      ? regAreasSorted().map((a) => '<button type="button" class="area-tag" data-action="reg-area-remove" data-sido="' + esc(a.sido) + '" data-gu="' + esc(a.gu || '') + '">' + esc(a.sido + ' ' + (a.gu || '전체')) + ' <span aria-hidden="true">×</span></button>').join('')
      : '<span class="area-empty">아래에서 시·도를 고르고 구·군을 탭해 추가하세요.</span>';
    const sidos = D.pickerSidos.map((s) => '<button type="button" class="chip' + (s === regState.activeSido ? ' active' : '') + '" data-action="reg-sido" data-sido="' + esc(s) + '">' + esc(s) + '</button>').join('');
    const list = D.districtList(regState.activeSido);
    const chips = '<button type="button" class="chip' + (regAreaHas(regState.activeSido, '') ? ' active' : '') + '" data-action="reg-area-all" data-sido="' + esc(regState.activeSido) + '">' + esc(regState.activeSido) + ' 전체</button>' +
      list.map((gu) => '<button type="button" class="chip' + (regAreaHas(regState.activeSido, gu) ? ' active' : '') + '" data-action="reg-area-toggle" data-sido="' + esc(regState.activeSido) + '" data-gu="' + esc(gu) + '">' + esc(gu) + '</button>').join('');
    return '<div class="reg-area-tags">' + tags + '</div>' +
      '<div class="chip-row scroll-x reg-area-sidos">' + sidos + '</div>' +
      '<div class="chip-row reg-area-gus">' + chips + '</div>';
  }

  function renderRegAreas() {
    const box = document.getElementById('reg-area-picker');
    if (box) box.innerHTML = regAreaHtml();
    const hidden = document.getElementById('tr-areas');
    if (hidden) hidden.value = regState.areas.length ? JSON.stringify(regAreasSorted()) : '';
    const field = document.getElementById('reg-area-field');
    if (field && regState.areas.length) field.classList.remove('has-error');
  }

  function mergeGroups(list) {
    const out = [];
    (list || []).forEach((g) => {
      if (!g || !g.sido) return;
      let hit = out.filter((x) => x.sido === g.sido)[0];
      if (!hit) { hit = { sido: g.sido, gus: [], whole: false }; out.push(hit); }
      if (!g.gus || !g.gus.length) hit.whole = true;
      else g.gus.forEach((gu) => { if (hit.gus.indexOf(gu) < 0) hit.gus.push(gu); });
    });
    return out.map((g) => ({ sido: g.sido, gus: g.whole ? [] : g.gus }));
  }

  function appAreaGroups(app) {
    let areas = app.areas;
    if (typeof areas === 'string') { try { areas = JSON.parse(areas || '[]'); } catch (e) { areas = []; } }
    if (areas && areas.length) return mergeGroups(areas.map((a) => ({ sido: a.sido, gus: a.gu ? [a.gu] : [] })));
    if (app.areaGroups && app.areaGroups.length) return mergeGroups(app.areaGroups);
    if (app.sido) return [{ sido: app.sido, gus: app.area ? [app.area] : [] }];
    return [];
  }

  function regBadge(text, cls) {
    return '<span class="pill pill-verified' + (cls ? ' ' + cls : '') + '">' + ICON.badge + (text || '✓ 인증 선생님') + '</span>';
  }

  /* =========================================================
     전공 인증 30초 넛지 (2026-12-05, 제이 님 피클 요청)
     - 등록 완료 화면·레슨 지원 완료 화면에서 서류 사진 1장 업로드
     ========================================================= */
  function siteBaseUrl() { return location.href.split('#')[0].split('?')[0]; }
  function verifyProfileLink(app) {
    const token = app && app.profileToken;
    return token ? siteBaseUrl() + '#/profile-update?token=' + encodeURIComponent(token) : '';
  }

  function legacyCopy(text, done) {
    const prev = document.activeElement;
    try {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.setAttribute('readonly', '');
      ta.style.position = 'fixed'; ta.style.top = '-1000px'; ta.style.opacity = '0';
      document.body.appendChild(ta); ta.focus(); ta.select();
      document.execCommand('copy'); ta.remove();
      if (prev && prev.focus) { try { prev.focus({ preventScroll: true }); } catch (e) { /* noop */ } }
      done();
    } catch (e) {
      toast('복사가 차단되었습니다. 링크 칸의 주소를 길게 눌러 직접 복사해 주세요.');
    }
  }
  function copyText(text, okMsg) {
    const done = () => toast(okMsg || '복사했습니다.');
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(done, () => legacyCopy(text, done));
    } else {
      legacyCopy(text, done);
    }
  }

  /* 미인증 선생님에게 보여 주는 인증 유도 카드 */
  function verifyNudgeCard(app, opts) {
    opts = opts || {};
    const token = opts.token || (app && app.profileToken) || '';
    const link = token ? siteBaseUrl() + '#/profile-update?token=' + encodeURIComponent(token) : '';
    const uploadId = opts.uploadId || 'vn-upload';
    const openAction = opts.openAction || 'reg-verify-now';
    const uploadAction = opts.uploadAction || 'reg-verify-upload';
    const showCopy = opts.copy !== false;
    return '<section class="verify-nudge" id="' + esc(opts.id || 'verify-nudge') + '" aria-label="전공 인증 안내">' +
      '<span class="vn-badge">' + ICON.badge + '✓ 인증 선생님</span>' +
      '<h3>서류 사진 <em>1장</em>이면 30초 만에<br>‘✓ 인증 선생님’ 배지를 받아요</h3>' +
      '<p class="vn-lead">' + (isDecEventActive()
        ? '배지가 붙으면 학부모님께 <b>1순위로 우선 추천</b>되고, <b>12월 개편 이벤트</b>의 신규 매칭 우선 추천 대상이 돼요.'
        : '배지가 붙으면 학부모님께 <b>1순위로 우선 추천</b>돼요.') + '</p>' +
      '<ul class="vn-benefits">' +
        '<li><span class="ic">' + ICON.user + '</span><span><b>학부모 1순위 우선 추천</b><span>같은 조건이면 인증 선생님이 먼저 소개됩니다.</span></span></li>' +
        (isDecEventActive()
          ? '<li><span class="ic">' + ICON.spark + '</span><span><b>12월 개편 이벤트 우선 추천</b><span>12월 내 등록 + 학력 인증 완료 시 신규 매칭 1순위 추천과 배지를 우선 부여해요.</span></span></li>'
          : '') +
        '<li><span class="ic">' + ICON.shield + '</span><span><b>민감정보는 가린 사진 1장만</b><span>주민등록번호 뒷자리·상세주소는 가린 뒤 올려주세요. 확인 후 원본은 바로 파기합니다.</span></span></li>' +
      '</ul>' +
      '<div class="vn-actions">' +
        '<button class="btn btn-primary btn-lg vn-primary" type="button" data-action="' + openAction + '" data-target="' + uploadId + '">' + ICON.doc + '지금 바로 30초 인증하기</button>' +
        (showCopy
          ? '<button class="btn btn-ghost btn-lg" type="button" data-action="reg-copy-verify-link"' + (link ? '' : ' disabled') + '>' + ICON.copy + '내 전용 인증 링크 복사해 두기</button>'
          : '') +
      '</div>' +
      (showCopy ? '<div class="vn-copy-out" id="vn-copy-out" hidden><input type="text" readonly id="vn-copy-url" aria-label="내 전용 인증 링크" value="" /></div>' : '') +
      '<div class="vn-upload" id="' + uploadId + '" hidden>' +
        '<p class="vn-upload-title">서류 사진 1장 선택</p>' +
        '<p>졸업·재학증명서, 학생증, 졸업장 중 1장이면 충분해요. 휴대폰 사진 그대로 올리면 자동으로 줄여서 저장합니다.</p>' +
        '<label class="vn-file"><input type="file" id="' + uploadId + '-file" accept="image/*" /><span>주민등록번호 뒷자리·상세주소는 가린 사진으로 올려주세요.</span></label>' +
        '<button class="btn btn-primary" type="button" data-action="' + uploadAction + '" data-target="' + uploadId + '-file" data-token="' + esc(token) + '">' + ICON.shield + '사진 올리고 인증 신청</button>' +
      '</div>' +
      '<p class="vn-note">' + ICON.shield + '<span>확인 후 원본 서류는 보관하지 않고 즉시 파기하며, 사이트에는 ‘✓ 인증 선생님’ 배지만 남깁니다.</span></p>' +
    '</section>';
  }

  function verifyDoneCard(text, desc) {
    return '<div class="vn-done"><span class="ic">' + ICON.checkCircle + '</span><div>' +
      '<b>' + esc(text || '전공 인증 신청이 접수되었습니다') + '</b>' +
      '<p>' + esc(desc || '매니저가 서류를 확인한 뒤 ‘✓ 인증 선생님’ 배지를 등록합니다. 보통 1~2 영업일 걸려요.') + '</p>' +
    '</div></div>';
  }

  /* 서류 사진 1장 업로드 → 인증 신청 (등록 완료·레슨 지원 완료 화면 공용) */
  async function uploadVerifyNow(btn, opts) {
    opts = opts || {};
    const input = document.getElementById(opts.fileInputId);
    const file = input && input.files && input.files[0];
    if (!file) {
      toast('서류 사진 1장을 선택해 주세요.');
      if (input) { input.scrollIntoView({ behavior: 'smooth', block: 'center' }); input.focus({ preventScroll: true }); }
      return;
    }
    if (!opts.token) { toast('인증 링크를 찾지 못했습니다. 매니저(카카오톡 채널 ‘레슨나라’)에게 문의해 주세요.'); return; }
    const old = btn.innerHTML;
    btn.disabled = true;
    btn.innerHTML = '사진 올리는 중…';
    try {
      const path = await API.uploadVerifyPhoto(file);
      btn.innerHTML = '신청 접수 중…';
      await API.rpc('ln_profile_update', {
        p_token: opts.token,
        p_action: 'verify',
        p_payload: { method: 'docs', note: '서류 사진 제출' + (file.name ? ' · ' + file.name : ''), photo_path: path },
        p_name: opts.name || null,
        p_birth_year: opts.birthYear || null,
      });
      if (opts.onDone) opts.onDone(path);
    } catch (err) {
      btn.disabled = false;
      btn.innerHTML = old;
      toast((err && err.message) || '인증 신청을 접수하지 못했습니다. 잠시 후 다시 시도해주세요.');
    }
  }

  function regBanner(step) {
    let s1, s2;
    if (step === 2) {
      s1 = '<li class="done"><span class="n">' + ICON.check + '</span><span>간편 기본 등록<span class="tag">완료</span></span></li>';
      s2 = '<li class="active"><span class="n">2</span><span>전공 인증 배지<span class="tag">선택</span></span></li>';
    } else if (step === 'done') {
      s1 = '<li class="done"><span class="n">' + ICON.check + '</span><span>간편 기본 등록<span class="tag">완료</span></span></li>';
      s2 = '<li class="done"><span class="n">' + ICON.check + '</span><span>전공 인증 배지<span class="tag">신청 완료</span></span></li>';
    } else if (step === 'skipped') {
      s1 = '<li class="done"><span class="n">' + ICON.check + '</span><span>간편 기본 등록<span class="tag">완료</span></span></li>';
      s2 = '<li><span class="n">2</span><span>전공 인증 배지<span class="tag">나중에 신청 가능</span></span></li>';
    } else {
      s1 = '<li class="active"><span class="n">1</span><span>간편 기본 등록<span class="tag">필수 · 1분</span></span></li>';
      s2 = '<li><span class="n">2</span><span>전공 인증 배지<span class="tag">선택</span></span></li>';
    }
    return '<div class="reg-banner">' +
      '<div class="reg-copy">' +
        '<span class="reg-eyebrow">' + ICON.spark + '선생님 등록</span>' +
        '<h2>1분 만에 <em>간편 등록</em>하고,<br>전공 인증은 <em>나중에 선택</em>하세요</h2>' +
        '<p>이름(실명)·연락처·과목·지역만 입력하면 바로 프로필이 등록됩니다. 주민등록번호·상세주소·증명서는 처음부터 요구하지 않아요.</p>' +
      '</div>' +
      '<ol class="reg-steps">' + s1 + s2 + '</ol>' +
    '</div>';
  }

  function regResumeBar() {
    const list = S.teacherApps || [];
    if (!list.length) return '';
    const app = list[list.length - 1];
    const status = app.verified === 'pending' ? '전공 인증 검토 중' : '전공 인증 미신청';
    return '<div class="reg-resume">' +
      '<span class="ic">' + ICON.user + '</span>' +
      '<div><b>최근 등록한 프로필: ' + esc(app.name) + ' <span style="font-weight:700;color:var(--muted)">(공개 표시 ' + esc(D.maskName(app.name)) + ')</span> · ' + esc(app.subject) + '</b>' +
      '<p>접수번호 ' + esc(app.id) + ' · ' + status + '</p></div>' +
      '<button class="btn btn-soft btn-sm" type="button" data-action="reg-resume" data-id="' + esc(app.id) + '">전공 인증 이어서 하기</button>' +
    '</div>';
  }

  function pageTeacherRegister() {
    regState = { app: null, method: 'docs', areas: [], activeSido: '서울' };
    const html = pageHead('선생님 등록', '이름·연락처·과목·지역만 있으면 1분 만에 등록됩니다. 전공 인증은 등록 후 원할 때 선택하세요.', [['레슨신청'], ['선생님 등록']]) +
      '<div class="page-body"><div class="container">' +
        '<div class="layout-side">' +
          '<aside class="side-nav"><p class="side-title">레슨신청</p><a href="#/request">레슨신청</a><a href="#/teacher-register" class="active">선생님 등록</a><a href="#/lessons">새로 들어온 레슨</a><a href="#/teachers">레슨나라선생님</a></aside>' +
          '<div id="register-wrap">' + regBanner(1) + regResumeBar() + eventMini({ kind: 'teacher' }) + teacherQuickForm() + '</div>' +
        '</div>' +
      '</div></div>';
    return { title: '선생님 등록 — 레슨나라', html: html };
  }

  function teacherQuickForm() {
    return '<form class="form-card" data-form="teacher-quick" novalidate>' +
      '<div class="reg-card-head">' +
        '<span class="reg-step-no">STEP 1</span>' +
        '<h3>간편 기본 등록 <span class="reg-opt">필수</span></h3>' +
        '<p class="hint">아래 항목만 채우면 끝나요. 나머지 확인은 레슨 매니저가 연결 과정에서 도와드립니다.</p>' +
      '</div>' +
      '<div class="privacy-box" style="margin-top:0;margin-bottom:18px"><b>' + ICON.shield + '이름과 지역은 이렇게 보호해요</b><ul>' +
        '<li>이름은 <strong>‘김*’</strong>처럼 마스킹되고, 상세 거주 지역(집 주소)은 공개되지 않아요.</li>' +
        '<li>주소 대신 <strong>방문 레슨이 가능한 구·군</strong>만 선택해 주세요. 공개 프로필에는 이 지역만 표시되고, 조건에 맞는 레슨을 찾는 데 쓰입니다.</li>' +
      '</ul></div>' +
      '<div class="grid-2">' +
        '<div class="field"><label for="tr-name">이름 (실명)' + req() + '</label><input class="input" id="tr-name" name="name" data-label="이름 (실명)" required maxlength="10" autocomplete="name" placeholder="예: 김하늘" /><span class="err">한글 실명 2~5자(예: 김하늘)를 입력해 주세요. 닉네임·영문·‘쌤’ 호칭은 사용할 수 없습니다.</span><p class="field-help"><span>전공 인증 서류 확인과 방문 상담을 위해 <strong>반드시 본명(한글 실명)</strong>을 입력해 주세요. 영문·닉네임·‘쌤’ 같은 호칭은 쓸 수 없어요.</span><br /><span data-role="name-mask">공개 프로필에는 ‘김*’처럼 마스킹되어 표시됩니다.</span></p></div>' +
        '<div class="field"><label for="tr-subject">과목' + req() + '</label><select class="input" id="tr-subject" name="subjectGroup" data-label="과목" required>' + subjectGroupOptions('') + '</select><span class="err">과목을 선택해주세요.</span></div>' +
      '</div>' +
      '<div class="field"><label for="tr-kind">세부 전공 악기' + req() + '</label><select class="input" id="tr-kind" name="instrument" data-label="세부 전공 악기" required>' + kindOptionsByGroup('', '') + '</select><span class="err">세부 전공 악기를 선택해주세요.</span><p class="field-help"><strong>바이올린·첼로·플루트·리코더·칼림바·오카리나</strong>처럼 실제 레슨 악기를 골라주세요. 관리자 검색과 레슨 매칭이 이 악기로 바로 이루어집니다.</p></div>' +
      '<div class="field"><label>레슨 가능한 추가 악기 <span style="font-weight:600;color:var(--muted);font-size:12px">(선택 · 중복 선택 가능)</span></label>' +
        '<div class="chip-row" id="tr-extra" data-role="tr-extra">' +
          D.extraInstruments.map((n) => '<label class="chip"><input type="checkbox" name="extraInstruments" value="' + esc(n) + '" style="display:none" />' + esc(n) + '</label>').join('') +
        '</div>' +
        '<p class="field-help">세부 전공 악기 외에 <strong>더 가르칠 수 있는 악기</strong>가 있으면 골라 주세요. 여러 개를 고를 수 있고, 고르지 않아도 됩니다. 고른 악기는 공개 프로필에 ‘추가 악기’로 표시되고 학부모 검색에도 잡힙니다.</p></div>' +
      '<div class="grid-2">' +
        '<div class="field"><label>성별' + req() + '</label><div class="check-row" data-required-group="tr-gender">' +
          '<label class="check"><input type="radio" name="gender" value="남자" required />남자</label>' +
          '<label class="check"><input type="radio" name="gender" value="여자" />여자</label></div><span class="err">성별을 선택해주세요.</span><p class="field-help">선생님 매칭 상담에만 활용됩니다.</p></div>' +
        '<div class="field"><label for="tr-career">레슨 경력</label><select class="input" id="tr-career" name="career"><option value="">선택 (나중에 입력 가능)</option>' +
          [1, 2, 3, 4, 5, 6, 7, 8].map((n) => '<option value="' + n + '">' + (n === 1 ? '1년 이하' : n + '년 이상') + '</option>').join('') +
        '</select><p class="field-help">경력을 선택하면 프로필에 표시됩니다.</p></div>' +
      '</div>' +
      '<div class="field"><label>생년월일' + req() + '</label>' +
        '<div class="grid-3" id="tr-birth">' +
          '<select class="input" id="tr-birth-year" name="birthYear" data-label="출생연도" aria-label="출생연도" required>' + yearOptions(new Date().getFullYear() - 18, 1930) + '</select>' +
          '<select class="input" id="tr-birth-month" name="birthMonth" data-label="출생월" aria-label="출생월" required><option value="">월</option>' +
            Array.from({ length: 12 }, (_, i) => '<option value="' + (i + 1) + '">' + (i + 1) + '월</option>').join('') + '</select>' +
          '<select class="input" id="tr-birth-day" name="birthDay" data-label="출생일" aria-label="출생일" required><option value="">일</option>' +
            Array.from({ length: 31 }, (_, i) => '<option value="' + (i + 1) + '">' + (i + 1) + '일</option>').join('') + '</select>' +
        '</div>' +
        '<span class="err">생년월일을 모두 선택해주세요. (연·월·일)</span>' +
        '<p class="field-help">공개 프로필·학부모 전달 자료에는 표시되지 않아요(관리자 확인용). 추후 로그인 없이 프로필 수정·현행화 시 본인 확인용으로 사용되니 정확히 입력해 주세요.</p></div>' +
      '<div class="field"><label for="tr-edu">학력 구분' + req() + '</label><select class="input" id="tr-edu" name="teacherType" data-label="학력 구분" required><option value="">선택</option><option value="1">대학교 재학</option><option value="2">대학교 졸업</option><option value="3">대학원 재학</option><option value="4">대학원 졸업</option><option value="6">휴학(대학교)</option><option value="5">기타</option></select><span class="err">학력 구분을 선택해주세요.</span><p class="field-help">관리자 검색의 ‘학력·구분’ 필터에 그대로 반영됩니다.</p></div>' +
      '<div class="grid-2">' +
        '<div class="field"><label for="tr-school">대학교' + req() + '</label><input class="input" id="tr-school" name="school" data-label="대학교" required maxlength="60" placeholder="예: 한국예술종합학교" /><span class="err">대학교를 입력해주세요. (없으면 ‘해당없음’)</span><p class="field-help">해당 사항이 없는 경우 <strong>‘해당없음’</strong>으로 입력해 주세요.</p></div>' +
        '<div class="field"><label for="tr-major">대학교 전공' + req() + '</label><input class="input" id="tr-major" name="major" data-label="대학교 전공" required maxlength="60" placeholder="예: 바이올린" /><span class="err">대학교 전공을 입력해주세요. (없으면 ‘해당없음’)</span><p class="field-help">대학교에서 전공한 학과·악기를 적어주세요.</p></div>' +
      '</div>' +
      '<div class="field" id="tr-edu-etc-field" hidden><label for="tr-edu-etc">학력 구분 직접 입력' + req() + '</label><input class="input" id="tr-edu-etc" name="eduEtc" maxlength="40" data-label="학력 구분 직접 입력" placeholder="예: 유학·평생교육원 수료" /><span class="err">학력 구분을 입력해주세요.</span></div>' +
      '<div class="field" id="tr-grade-field" hidden><label for="tr-grade">학년' + req() + '</label><select class="input" id="tr-grade" name="grade" data-label="학년"><option value="">학년 선택</option>' +
        [1, 2, 3, 4].map((n) => '<option value="' + n + '">' + n + '학년</option>').join('') +
      '</select><span class="err">학년을 선택해주세요.</span><p class="field-help" id="tr-grade-help">대학교 재학·휴학일 때만 입력합니다. 저장 시 <b>올해 기준</b>으로 함께 기록됩니다. (예: 2026년 기준 3학년)</p></div>' +
      '<div class="grid-2">' +
        '<div class="field"><label for="tr-grad">대학원 <span style="font-weight:600;color:var(--muted);font-size:12px">(선택)</span></label><input class="input" id="tr-grad" name="gradSchool" data-label="대학원" maxlength="60" placeholder="예: 동 대학원 음악학과" /><p class="field-help">대학원이 없으면 비워 두세요. (또는 ‘해당없음’)</p></div>' +
        '<div class="field"><label for="tr-grad-major">대학원 전공 <span style="font-weight:600;color:var(--muted);font-size:12px">(선택)</span></label><input class="input" id="tr-grad-major" name="gradMajor" data-label="대학원 전공" maxlength="60" placeholder="예: 음악교육" /><p class="field-help">대학원 전공이 대학교 전공과 다르면 여기에 따로 적어주세요. 공개 프로필에는 ‘대학원 ○○ 전공’으로 따로 표시됩니다.</p></div>' +
      '</div>' +
      '<div class="grid-2">' +
        '<div class="field"><label for="tr-phone">휴대폰 번호' + req() + '</label><input class="input" id="tr-phone" name="phone" data-label="휴대폰 번호" required inputmode="tel" autocomplete="tel" placeholder="010-0000-0000" /><span class="err">휴대폰 번호를 확인해주세요. (예: 010-0000-0000)</span><p class="field-help">레슨 연결 안내에만 사용하고, 사이트에는 공개되지 않아요.</p></div>' +
        '<div class="field"><label for="tr-kakao">카카오톡 아이디' + req() + '</label><input class="input" id="tr-kakao" name="kakaoId" data-label="카카오톡 아이디" required placeholder="예: jenna_piano" /><span class="err">카카오톡 아이디를 입력해주세요.</span><p class="field-help"><strong>레슨 연결 시 카톡으로 상담을 진행하니 정확하게 입력해 주세요.</strong> · 사이트에는 공개되지 않아요.</p></div>' +
      '</div>' +
      /* 추천인 입력 — 12월 개편 이벤트(친구 추천 50% → 40%) 기간에만 노출. 2027-01-01 이후 자동 비노출 */
      (isDecEventActive()
        ? '<div class="field ref-field" style="border-top:1px dashed var(--line);padding-top:16px">' +
            '<label>추천인 선생님 <span style="font-weight:600;color:var(--muted);font-size:12px">(선택)</span></label>' +
            '<p class="field-help" style="margin:-2px 0 10px">전공자 친구의 추천을 받아 등록하셨다면 적어주세요. 추천받은 친구가 첫 수업을 시작하면 <b>추천인·친구 모두 첫 매칭 수수료 50% → 40%</b> 혜택이 적용됩니다. 동명이인 구분을 위해 <b>전공 악기</b>를 함께 적어주세요.</p>' +
            '<div class="grid-3">' +
              '<div class="field" style="margin-top:0"><label for="tr-ref-name">추천인 성함</label><input class="input" id="tr-ref-name" name="referrerName" maxlength="20" autocomplete="off" placeholder="예: 김하늘" /><span class="err">추천인 성함을 입력해주세요.</span></div>' +
              '<div class="field" style="margin-top:0"><label for="tr-ref-major">추천인 전공 악기</label><input class="input" id="tr-ref-major" name="referrerMajor" maxlength="40" list="tr-ref-major-list" autocomplete="off" placeholder="예: 바이올린" /><span class="err">추천인 전공 악기를 입력해주세요.</span></div>' +
              '<div class="field" style="margin-top:0"><label for="tr-ref-phone">추천인 연락처 <span style="font-weight:600;color:var(--muted);font-size:12px">(선택)</span></label><input class="input" id="tr-ref-phone" name="referrerPhone" inputmode="tel" maxlength="20" placeholder="010-0000-0000" /><span class="err">추천인 연락처 형식을 확인해주세요.</span></div>' +
            '</div>' +
            '<datalist id="tr-ref-major-list">' + instrumentDatalistOptions() + '</datalist>' +
          '</div>'
        : '') +
      '<div class="field" id="reg-area-field">' +
        '<label>방문 레슨 가능 지역' + req() + '</label>' +
        '<p class="field-help" style="margin:-2px 0 10px">거주지 주소가 아닌 <strong>방문 레슨이 가능한 구·군</strong>만 선택해 주세요. 이름도 ‘김*’처럼 마스킹되어 노출됩니다.</p>' +
        '<div id="reg-area-picker">' + regAreaHtml() + '</div>' +
        '<input type="hidden" name="areas" id="tr-areas" value="" />' +
        '<span class="err">방문 레슨 가능 지역을 하나 이상 선택해주세요.</span>' +
      '</div>' +
      '<div class="field"><label>레슨 가능 요일 <span style="font-weight:600;color:var(--muted);font-size:12px">(선택)</span></label>' +
        '<div class="chip-row" data-role="tr-days">' +
          ['월', '화', '수', '목', '금', '토', '일'].map((d) => '<label class="chip"><input type="checkbox" name="tdays" value="' + d + '" style="display:none" />' + d + '</label>').join('') +
        '</div><p class="field-help">레슨이 가능한 요일을 골라 두면 조건에 맞는 레슨을 먼저 추천받을 수 있어요. (나중에 수정 가능)</p></div>' +
      '<div class="field"><label for="tr-intro">자기소개 · 경력 사항' + req() + '</label><textarea class="input reg-intro" id="tr-intro" name="intro" data-label="자기소개" required maxlength="500" rows="7" placeholder="- ㅇㅇ예중, ㅇㅇ예고 피아노전공 졸업&#10;- ㅇㅇ대학교 ㅇㅇ학과 피아노전공&#10;- ㅇㅇㅇ대학원 ㅇㅇ과 ㅇㅇㅇ 전공&#10;- 레슨경력 6년이상&#10;등의 본인을 어필 할 수 있는 자격증 및 경력사항 입력"></textarea><span class="err">자기소개를 입력해주세요.</span><p class="field-help">전공·경력·자격증·레슨 스타일을 줄을 나눠 편하게 적어주세요. (500자 이내)</p></div>' +
      '<div class="field" style="margin-top:14px"><label for="tr-photo">프로필 사진 <span style="font-weight:600;color:var(--muted);font-size:12px">(선택 · 관리자 확인용)</span></label>' +
        '<input class="input" id="tr-photo" name="photo" type="file" accept="image/*" />' +
        '<p class="field-help">' + ICON.shield + ' 학부모·외부에 <b>공개되지 않으며</b>, 매칭 상담 시 담당 매니저 확인용으로만 사용됩니다. 휴대폰 사진 그대로 올리면 자동으로 줄여서 저장합니다.</p>' +
        '<div id="tr-photo-preview" hidden style="margin-top:10px"><img alt="프로필 사진 미리보기" style="max-width:132px;max-height:132px;border-radius:14px;border:1px solid var(--line)" /></div></div>' +
      '<div class="agree-box"><label><input type="checkbox" name="agree" data-label="최소 정보 수집 동의" required />프로필 등록을 위한 최소 정보(이름·연락처·과목·지역·소개·프로필 사진) 수집에 동의합니다.</label><span class="err">최소 정보 수집에 동의해주세요.</span><p class="field-help" style="margin:8px 0 0 27px">수집한 정보는 레슨 연결 목적으로만 사용하며, 레슨나라 데이터베이스에 안전하게 저장됩니다. 연락처는 공개되지 않습니다.</p></div>' +
      '<div class="agree-box"><label><input type="checkbox" name="directDealAgree" data-label="12개월 내 개별 직거래 금지 동의" required />' + esc(T('첫 달 정상 횟수 기준, 12개월 내 개별 직거래 금지')) + ' <span style="color:var(--rose-500);font-weight:700">(필수)</span></label><span class="err">' + esc(T('첫 달 정상 횟수 기준, 12개월 내 개별 직거래 금지에 동의해주세요.')) + '</span><p class="field-help" style="margin:8px 0 0 27px">' + esc(T('첫 달 레슨비가 레슨나라를 통해 결제·정산되는 레슨을 기준으로, 첫 달 정상 횟수 기준 12개월 내에는 학부모님·학생과 개별 직거래하지 않습니다.')) + '</p></div>' +
      '<div class="form-actions"><button class="btn btn-primary btn-lg" type="submit">' + ICON.check + '간편 등록 완료하기</button><a class="btn btn-ghost btn-lg" href="#/guide/teacher">선생님안내 보기</a></div>' +
      '<p class="reg-note">' + ICON.shield + '<span>주민등록번호·상세주소·증명서는 이 단계에서 받지 않습니다. 전공 인증을 신청할 때만, 그것도 민감정보를 가린 사진으로 받아요.</span></p>' +
    '</form>';
  }

  const VERIFY_METHODS = [
    { key: 'docs', icon: 'doc', title: '졸업·재학증명서 / 학생증·졸업장 사진', desc: '민감정보를 가린 사진 1장이면 충분해요.' },
    { key: 'mail', icon: 'mail', title: '대학교 웹메일(.ac.kr) 인증', desc: '학교 메일로 온 인증만 누르면 서류 없이 끝나요.' },
    { key: 'link', icon: 'note', title: '연주·레슨 영상 또는 SNS 링크', desc: '유튜브·인스타그램에 올린 연주나 레슨 영상으로 확인해요.' },
    { key: 'kakao', icon: 'chat', title: '카카오톡 채널로 편하게 보내기', desc: '채널 1:1 채팅으로 사진을 보내면 매니저가 확인해요.' },
  ];

  function verifyOptions(selected) {
    return '<div class="verify-options">' + VERIFY_METHODS.map((m) => (
      '<label class="verify-option">' +
        '<input type="radio" name="verifyMethod" value="' + m.key + '"' + (m.key === selected ? ' checked' : '') + ' />' +
        '<span class="ic">' + ICON[m.icon] + '</span>' +
        '<span><b>' + esc(m.title) + '</b><span class="d">' + esc(m.desc) + '</span></span>' +
        '<span class="radio" aria-hidden="true"></span>' +
      '</label>'
    )).join('') + '</div>';
  }

  function verifyPanel(key) {
    if (key === 'mail') {
      return '<p class="verify-title">대학교 웹메일 인증</p>' +
        '<div class="field"><label for="tr-acmail">학교 웹메일' + req() + '</label><input class="input" id="tr-acmail" name="acmail" type="email" data-label="학교 웹메일" required placeholder="hong@xxx.ac.kr" /><p class="field-help">.ac.kr 주소로 인증 링크를 보내드립니다. (시연 화면에서는 실제 발송되지 않아요)</p></div>';
    }
    if (key === 'link') {
      return '<p class="verify-title">연주·레슨 영상 링크</p>' +
        '<div class="field"><label for="tr-link">유튜브·인스타그램 링크' + req() + '</label><input class="input" id="tr-link" name="link" type="url" data-label="영상 링크" required placeholder="https://www.youtube.com/watch?v=..." /><p class="field-help">공개 링크여야 확인할 수 있어요. 1~2분짜리 연주 영상이나 레슨 현장 영상이면 충분합니다.</p></div>';
    }
    if (key === 'kakao') {
      return '<p class="verify-title">카카오톡 채널로 사진 보내기</p>' +
        '<div class="kakao-row"><span class="ic">' + ICON.chat + '</span><div><b>채널 ‘레슨나라’ 1:1 채팅</b><p>채팅을 열고 증명서·학생증 사진(민감정보 가림)을 보내주세요. 매니저가 확인 후 배지를 등록해 드립니다.</p></div></div>' +
        '<a class="btn btn-soft btn-sm" style="margin-top:12px" href="' + esc(D.company.kakaoUrl) + '" target="_blank" rel="noopener">' + ICON.chat + '카카오톡 채널 열기</a>' +
        '<label class="check" style="margin-top:12px"><input type="checkbox" name="kakaoSent" data-label="카톡 사진 전송 확인" required />카카오톡으로 인증 사진을 보냈어요</label>';
    }
    return '<p class="verify-title">증명서 · 학생증 사진</p>' +
      '<div class="field"><label for="tr-proof">서류 사진 1장' + req() + '</label><input class="input file-input" id="tr-proof" name="proof" type="file" accept="image/*" data-label="서류 사진" required /><p class="field-help">주민등록번호 뒷자리·상세주소는 꼭 가린 뒤 올려주세요. 확인 후 원본은 즉시 파기합니다.</p></div>';
  }

  function regProfilePreview(app, state) {
    const name = D.maskName(app.name);
    const groups = appAreaGroups(app);
    return '<div class="reg-preview">' +
      '<p class="reg-preview-label">내 프로필 미리보기</p>' +
      '<div class="teacher-card reg-preview-card">' +
        '<span class="teacher-top">' +
          '<span class="avatar-lg">' + esc(name.slice(0, 1)) + '</span>' +
          '<span><span class="teacher-name-row"><span class="teacher-name">' + esc(name) + ' 선생님</span>' + (state === 'pending' ? regBadge('인증 심사 중', 'sm') : '') + '</span>' +
          '<span class="teacher-meta">' + esc(app.subject) + ' 레슨 · ' + esc(groupsLabel(groups, { full: true })) + '</span></span>' +
        '</span>' +
        ((app.extraInstruments && app.extraInstruments.length) ? '<span class="teacher-edu teacher-extra">' + ICON.note + '<span>추가 악기: ' + esc(app.extraInstruments.join(', ')) + '</span></span>' : '') +
        '<span class="teacher-area">' + ICON.pin + ' 레슨 가능: ' + esc(groupsLabel(groups, { full: true })) + '</span>' +
        (app.intro ? '<span class="teacher-intro">' + esc(app.intro) + '</span>' : '') +
        (state === 'pending' ? '' : '<span class="reg-badge-slot">' + ICON.badge + '전공 인증을 신청하면 이 자리에 배지가 표시됩니다</span>') +
      '</div>' +
      '<div class="reg-later" style="margin-top:12px"><b>이렇게 보여요</b><p>이름은 <strong>‘' + esc(name) + '’</strong>으로 마스킹되고, 상세 거주 지역(집 주소)은 공개되지 않아요. 주소 대신 고른 <strong>방문 레슨 가능 구·군</strong>만 표시됩니다.</p></div>' +      '<div class="reg-later" style="margin-top:12px"><b>전공 인증 배지란?</b><p>졸업·재학 사실이나 전공을 확인한 선생님에게만 붙는 배지예요. 서류 1장, 학교 웹메일, 영상 링크, 카카오톡 중 편한 방법 하나로 신청할 수 있습니다.</p></div>' +
    '</div>';
  }

  function scrollToEl(el) {
    if (!el) { window.scrollTo({ top: 0, behavior: 'smooth' }); return; }
    const top = window.scrollY + el.getBoundingClientRect().top - 84;
    window.scrollTo({ top: Math.max(0, top), behavior: 'smooth' });
  }

  function renderRegisterStep2(app) {
    regState.app = app;
    regState.method = 'docs';
    const wrap = document.getElementById('register-wrap');
    if (!wrap) return;
    wrap.innerHTML = regBanner(2) +
      '<div class="reg-done">' +
        '<span class="reg-done-ic">' + ICON.checkCircle + '</span>' +
        '<div><b>간편 등록 완료! 프로필이 등록되었습니다</b>' +
          '<p>등록번호 <b style="color:var(--violet-800)">' + esc(app.id) + '</b> · 레슨나라선생님 목록에 프로필이 바로 올라갑니다. 새로 들어온 레슨에 지원하려면 매니저에게 레슨번호를 알려주세요.</p>' +
          '<div class="reg-summary">' +
            '<span><b>공개 표시명</b>' + esc(D.maskName(app.name)) + '</span>' +
            '<span><b>과목</b>' + esc(app.subject) + '</span>' +
            '<span><b>레슨 가능</b>' + esc(groupsLabel(appAreaGroups(app))) + '</span>' +
            '<span><b>휴대폰 번호</b>' + esc(app.phone || app.contact || '') + '</span>' +
            '<span><b>카카오톡 아이디</b>' + esc(app.kakaoId || '') + '</span>' +
            (app.extraInstruments && app.extraInstruments.length ? '<span><b>추가 악기</b>' + esc(app.extraInstruments.join(', ')) + '</span>' : '') +
            (app.referrerName ? '<span><b>추천인</b>' + esc(app.referrerName + (app.referrerMajor ? ' · ' + app.referrerMajor : '')) + '</span>' : '') +
          '</div>' +
        '</div>' +
      '</div>' +
      '<div class="reg-layout">' +
        '<form class="form-card" data-form="teacher-verify" novalidate>' +
          '<div class="reg-card-head">' +
            '<span class="reg-step-no opt">STEP 2</span>' +
            '<h3>전공 인증 배지 신청 <span class="reg-opt">선택</span></h3>' +
            '<p class="hint">지금 하지 않아도 괜찮아요. 등록은 이미 끝났고, 나중에 언제든 신청할 수 있습니다.</p>' +
          '</div>' +
          '<div class="reg-benefit"><span class="ic">' + ICON.badge + '</span><div><b>인증을 완료하면 프로필에 ‘전공 인증’ 배지가 표시돼요</b><p>배지가 있는 프로필은 레슨 매칭 시 우선 노출됩니다. 학부모님이 보기에도 신뢰가 커져요.</p></div></div>' +
          '<div class="privacy-box"><b>' + ICON.shield + '민감정보는 꼭 가려주세요</b><ul>' +
            '<li>주민등록번호 뒷자리·상세주소는 모자이크나 스티커로 가린 뒤 올려주세요.</li>' +
            '<li>확인 후 원본 서류는 보관하지 않고 즉시 파기하며, 사이트에는 ‘OO대 전공 인증됨’ 배지만 남습니다.</li>' +
          '</ul></div>' +
          '<div class="field" style="margin-top:20px"><label>인증 방법 <span style="font-weight:600;color:var(--muted);font-size:12px">(1가지만 선택)</span></label>' + verifyOptions('docs') + '</div>' +
          '<div class="verify-panel" id="verify-panel">' + verifyPanel('docs') + '</div>' +
          '<div class="form-actions"><button class="btn btn-primary btn-lg" type="submit">' + ICON.shield + '전공 인증 신청하기</button><button class="btn btn-ghost btn-lg" type="button" data-action="reg-skip">나중에 인증하고 먼저 등록 마치기</button></div>' +
          '<p style="font-size:12px;color:var(--muted);margin-top:10px">인증 서류 사진은 카카오톡 채널 ‘레슨나라’로 보내주세요. 매니저가 확인한 뒤 프로필에 배지를 등록합니다.</p>' +
        '</form>' +
        '<aside class="reg-aside">' + regProfilePreview(app, 'none') + '</aside>' +
      '</div>';
    scrollToEl(wrap.querySelector('.reg-done'));
  }

  function regNextSteps(pending) {
    return '<div class="reg-later"><b>다음에 하실 일</b><p>· 새로 들어온 레슨 게시판에서 원하시는 레슨을 열고 [지원하기]로 이름·휴대폰·가능한 요일·시간을 남겨주세요.<br>· 입력한 정보는 레슨나라 매니저만 확인하며 사이트에는 공개되지 않습니다.<br>· 방문상담은 무료(약 15분)이고 레슨 횟수에 포함되지 않습니다.</p></div>' +
      (pending ? '' : '<div class="reg-later"><b>전공 인증, 나중에 하셔도 돼요</b><p>이 페이지에서 ‘전공 인증 신청하기’ 버튼으로 언제든 다시 신청할 수 있습니다.</p></div>');
  }

  function renderRegisterFinish(app, state) {
    regState.app = app;
    const wrap = document.getElementById('register-wrap');
    if (!wrap) return;
    const pending = state === 'pending';
    wrap.innerHTML = regBanner(pending ? 'done' : 'skipped') +
      '<div class="success-card">' +
        '<div class="success-icon">' + ICON.checkCircle + '</div>' +
        '<h2>' + (pending ? '전공 인증 신청까지 접수되었습니다' : '선생님 등록을 마쳤습니다') + '</h2>' +
        '<p>' + (pending
          ? '매니저가 인증 자료를 확인한 뒤 배지를 등록해 드립니다. 보통 1~2 영업일 걸려요.'
          : '간편 등록이 끝났습니다. 아래에서 서류 사진 1장만 올리면 ‘✓ 인증 선생님’ 배지로 학부모님께 1순위 우선 추천돼요.') + '</p>' +
      '</div>' +
      (pending ? verifyDoneCard() : verifyNudgeCard(app)) +
      '<div class="reg-layout" style="margin-top:16px">' +
        '<div>' + regProfilePreview(app, pending ? 'pending' : 'none') + '</div>' +
        '<aside class="reg-aside">' + regNextSteps(pending) + '</aside>' +
      '</div>';
    scrollToEl(wrap.querySelector('.success-card'));
  }

  /* ---------- validation & submit ---------- */
  function setFieldError(control, on, msg) {
    const field = control.closest('.field') || control.closest('.agree-box') || control.closest('.cta-field');
    if (field) {
      field.classList.toggle('has-error', on);
      const err = field.querySelector('.err');
      if (err && msg) err.textContent = msg;
    }
    if (control.classList.contains('input')) control.classList.toggle('invalid', on);
  }

  /* 한글 실명 검증 — 앞뒤 공백을 빼고 완전한 한글 2~5자만, 닉네임·영문·자모·‘쌤/선생님’ 호칭 불가 */
  const REAL_NAME_MSG = '한글 실명 2~5자(예: 김하늘)를 입력해 주세요. 닉네임·영문·‘쌤’ 호칭은 사용할 수 없습니다.';
  function realNameError(raw) {
    const v = String(raw || '').trim();
    if (!/^[가-힣]{2,5}$/.test(v)) return REAL_NAME_MSG;
    if (/쌤|선생님/.test(v)) return REAL_NAME_MSG;
    return '';
  }

  /* scope 를 주면 그 안의 필수 항목만 검사한다(레슨신청 5단계 폼의 단계별 검증). */
  function validateForm(form, scope) {
    const root = scope || form;
    let firstBad = null;
    root.querySelectorAll('[required]').forEach((c) => {
      const isRadio = c.type === 'radio' || c.type === 'checkbox';
      let bad = false;
      if (isRadio) {
        if (c.type === 'radio') {
          const group = root.querySelectorAll('[name="' + c.name + '"]');
          bad = !Array.from(group).some((g) => g.checked);
        } else {
          bad = !c.checked;
        }
      } else {
        bad = !String(c.value || '').trim();
      }
      if (bad) {
        setFieldError(c, true);
        if (!firstBad) firstBad = c;
      } else {
        setFieldError(c, false);
      }
    });
    const daysGroup = root.querySelector('[data-required-group="days"]');
    if (daysGroup && !root.querySelector('input[name="days"]:checked')) {
      const f = daysGroup.closest('.field');
      if (f) f.classList.add('has-error');
      if (!firstBad) firstBad = daysGroup.querySelector('input') || daysGroup;
    }
    const phone = root.querySelector('input[name="phone"]');
    if (phone) {
      const pv = phone.value.trim();
      const pd = pv.replace(/[\s()\-]/g, '');
      if (pv && !/^0\d{8,10}$/.test(pd) && !/^\+82\d{8,10}$/.test(pd)) {
        const lb = phone.getAttribute('data-label') || '휴대폰 번호';
        setFieldError(phone, true, lb + ' 형식을 확인해주세요. (예: 010-0000-0000)');
        if (!firstBad) firstBad = phone;
      }
    }
    const pin = root.querySelector('input[name="pin"]');
    if (pin && pin.value.trim() && !/^\d{4}$/.test(pin.value.trim())) {
      setFieldError(pin, true, '수정·삭제용 비밀번호는 숫자 4자리로 입력해주세요.');
      if (!firstBad) firstBad = pin;
    }
    const email = root.querySelector('input[type="email"]');
    if (email && email.value.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email.value.trim())) {
      setFieldError(email, true, '이메일 형식을 확인해주세요.');
      if (!firstBad) firstBad = email;
    }
    return firstBad;
  }

  function formDataObj(form) {
    const fd = new FormData(form);
    const o = {};
    fd.forEach((v, k) => {
      if (k === 'days' || k === 'tdays') {
        o[k] = (o[k] || []).concat(v);
      } else if (o[k] === undefined) {
        o[k] = v;
      }
    });
    return o;
  }

  /* ---------- 레슨신청 폼 → DB 코드 매핑 ---------- */
  const LEVELS = ['미취학 아동', '초등학교 저학년', '초등학교 고학년', '중학교 1', '중학교 2', '중학교 3', '고등학교 1학년', '고등학교 2학년', '고등학교 3학년', '재수생', '일반인'];
  const TIME_SLOTS = {
    '오전 9시~12시': [1, 9, 1, 12],
    '오후 1시~3시': [2, 1, 2, 3],
    '오후 3시~6시': [2, 3, 2, 6],
    '오후 6시~9시': [2, 6, 2, 9],
    '저녁 9시 이후': [2, 9, 2, 12],
  };

  function levelCode(label) { const i = LEVELS.indexOf(label); return i >= 0 ? i + 1 : null; }
  function purposeCode(label) { return label === '진학 및 입시' ? 1 : label === '취미 (기초·전문)' ? 2 : null; }
  function skillCode(label) { return label === '기초' ? 1 : label === '중급' ? 2 : label === '상급' ? 3 : null; }
  function freqCode(label) { const m = String(label || '').match(/주\s*(\d)/); return m ? Number(m[1]) : null; }
  function minCode(label) { const m = String(label || '').match(/(\d+)분/); return m ? (Number(m[1]) / 10) - 3 : null; }

  /* ---------- 레슨신청 폼 → DB 코드 매핑 ----------
     2026-12-11 (4차) 3단계 축소 — 화면에서 덜어낸 항목(이메일·학력/수준·레슨목적·학업수준·
     희망레슨장소·레슨형태·동반신청·악기보유·시작희망시기)은 null 로 보낸다.
     RPC 의 해당 인자는 모두 nullable 이고, 필수(이름·성별·출생연도·연락처·과목·횟수·요일)만
     화면 검증과 DB 검증을 그대로 유지한다. */
  function buildRequestPayload(data, c1, c2) {
    const slot = TIME_SLOTS[data.time] || null;
    const payload = {
      p_name: data.name,
      p_sex: data.gender === '남자' ? 1 : 2,
      p_birth_year: data.birth,
      p_phone: data.phone,
      p_kakao: data.kakaoId || null,
      p_post1: data.zip || null,
      p_addr1: data.addr2 || null,
      p_addr2: data.addr3 || null,
      p_email: null,
      p_scholarship: null,
      p_purpose: null,
      p_subject1: c1.s,
      p_kind1: c1.k,
      p_subject2: c2 ? c2.s : null,
      p_kind2: c2 ? c2.k : null,
      p_hope_place: null,
      p_hope_place_etc: null,
      p_lesson_form: null,
      p_lesson_cnt: freqCode(data.freq),
      p_lesson_min: minCode(data.duration),
      p_start_type: slot ? slot[0] : null,
      p_start_hour: slot ? slot[1] : null,
      p_end_type: slot ? slot[2] : null,
      p_end_hour: slot ? slot[3] : null,
      p_hope_day: (data.days || []).join(', '),
      p_study_level: null,
      p_contact_time: data.contactTime,
      p_content: String(data.note || '').trim() || null,
      p_subject_name1: data.subject1,
      p_subject_name2: data.subject2 || null,
      p_inst_owned: null,
      p_start_when: null,
      p_companion_yn: false,
      p_companion_note: null,
    };
    /* 유입 경로(선택) — 값이 있을 때만 마지막 optional 파라미터로 보낸다.
       (아직 새 파라미터가 없는 RPC라도 오류 없이 기존 인자만으로 접수되게) */
    const referral = rqReferralValue(data);
    if (referral) payload.p_referral_source = referral;
    return payload;
  }

  /* ln_submit_lesson_request 호출 — p_referral_source 파라미터가 아직 배포되지 않은 DB에서는
     PostgREST 가 PGRST202(함수를 찾지 못함)로 거절하므로, 그 경우에는 유입 경로를 빼고 한 번 더 접수한다.
     (유입 경로 문구가 원인일 때만 재시도 — 다른 오류는 그대로 보여 준다.) */
  async function submitLessonRequest(payload) {
    try {
      return await API.rpc('ln_submit_lesson_request', payload);
    } catch (err) {
      const msg = String((err && err.message) || '');
      const code = String((err && err.code) || '');
      const referralCause = ('p_referral_source' in payload) && (
        code === 'PGRST202' || /p_referral_source|referral_source/i.test(msg)
        || (/ln_submit_lesson_request/i.test(msg) && /find the function|not find|schema cache/i.test(msg))
      );
      if (referralCause) {
        const fallback = Object.assign({}, payload);
        delete fallback.p_referral_source;
        return API.rpc('ln_submit_lesson_request', fallback);
      }
      throw err;
    }
  }

  function nextSeq(prefix) {
    S.seq = (S.seq || 0) + 1;
    const d = new Date();
    return prefix + d.getFullYear() + pad(d.getMonth() + 1) + pad(d.getDate()) + '-' + String(S.seq).padStart(3, '0');
  }

  function successView(opts) {
    return '<div class="success-card">' +
      '<div class="success-icon">' + ICON.checkCircle + '</div>' +
      '<h2>' + esc(opts.title) + '</h2>' +
      '<p>' + opts.desc + '</p>' +
      '<div class="success-meta">' + opts.meta.map((m) => '<span>' + m + '</span>').join('') + '</div>' +
      '<div style="display:flex;gap:8px;justify-content:center;margin-top:26px;flex-wrap:wrap">' + opts.actions + '</div>' +
    '</div>';
  }

  /* ---------- 신청 완료 화면 — 추가 상담 정보 카드 (2027-01-02, v=20270102a) ----------
     제이(@jei338) 님 요청: 접수 직후 완료 화면(successView) 아래에 1탭 선택 질문 5개 + 선택 메모.
     · 이미 접수는 끝난 상태 — 답하지 않고 나가도 신청은 그대로다(안내 문구 포함).
     · 저장은 접수 응답(ln_submit_lesson_request)이 준 토큰으로만 가능
       (ln_save_lesson_extra_info 가 토큰을 검증 — 다른 사람의 접수 건은 못 건드린다). */
  const RQ_EXTRA_Q = [
    ['experience', '악기 경험', ['처음이에요', '1년 미만(초급)', '1~2년 이상(중급)', '3년 이상', '어릴 때 배움']],
    ['timing', '희망 시작 시기', ['최대한 빨리', '다음 달부터', '상담 후 결정']],
    ['owned', '악기 보유 여부', ['가지고 있어요', '구매 예정', '상담 후 결정']],
    ['gender', '선생님 성별 선호', ['상관없어요', '여성 선호', '남성 선호']],
    ['place', '방문 여부', ['선생님 방문(우리 집)', '선생님 작업실·학원', '상담 후 결정']],
  ];
  function requestExtraCardHtml(lessonNo, token) {
    if (!lessonNo || !token) return '';
    const qs = RQ_EXTRA_Q.map((q) => {
      const k = q[0], title = q[1], opts = q[2];
      return '<div class="rq-ex-q" data-rq-ex-group="' + k + '">' +
        '<div class="rq-ex-label">' + esc(title) + '</div>' +
        '<div class="rq-ex-opts" role="group" aria-label="' + esc(title) + '">' +
          opts.map((o) => '<button type="button" class="rq-ex-opt" data-action="rq-extra-pick" data-key="' + k + '" data-val="' + esc(o) + '" aria-pressed="false">' + esc(o) + '</button>').join('') +
        '</div></div>';
    }).join('');
    return '<div class="rq-extra" id="rq-extra-card" data-lesson="' + esc(lessonNo) + '" data-token="' + esc(token) + '">' +
      '<div class="rq-ex-head">' +
        '<span class="rq-ex-kicker">추가 상담 정보 <em>선택</em></span>' +
        '<h3>몇 가지만 더 알려주시면 선생님 매칭이 더 정확해져요</h3>' +
        '<p>모두 선택 사항이에요. 답하지 않고 나가셔도 <b>레슨 신청은 그대로 접수</b>되어 있습니다.</p>' +
      '</div>' +
      qs +
      '<div class="rq-ex-q" data-rq-ex-group="memo">' +
        '<label class="rq-ex-label" for="rq-extra-memo">레슨 목적·메모 <span>선택</span></label>' +
        '<textarea class="input rq-ex-memo" id="rq-extra-memo" rows="2" maxlength="300" placeholder="예: 취미·완전 입문, 스즈키 3권까지 배움, 방학 중엔 오전도 가능"></textarea>' +
      '</div>' +
      '<div class="rq-ex-foot">' +
        '<button type="button" class="btn btn-primary rq-ex-save" id="rq-extra-save" data-action="rq-extra-save">추가 정보 저장하기</button>' +
        '<span class="rq-ex-msg" id="rq-extra-msg" role="status" aria-live="polite"></span>' +
      '</div>' +
    '</div>';
  }
  function requestExtraPick(btn) {
    const card = btn.closest('#rq-extra-card');
    if (!card) return;
    const key = btn.dataset.key;
    const was = btn.getAttribute('aria-pressed') === 'true';
    card.querySelectorAll('.rq-ex-opt[data-key="' + key + '"]').forEach((b) => {
      b.classList.remove('is-on'); b.setAttribute('aria-pressed', 'false');
    });
    if (!was) { btn.classList.add('is-on'); btn.setAttribute('aria-pressed', 'true'); }
    const msg = document.getElementById('rq-extra-msg');
    if (msg && msg.classList.contains('is-err')) { msg.textContent = ''; msg.className = 'rq-ex-msg'; }
  }
  function requestExtraPayload(card) {
    const payload = {};
    RQ_EXTRA_Q.forEach((q) => {
      const on = card.querySelector('.rq-ex-opt[data-key="' + q[0] + '"].is-on');
      payload[q[0]] = on ? on.dataset.val : '';
    });
    const memo = card.querySelector('#rq-extra-memo');
    payload.memo = memo ? String(memo.value || '').trim() : '';
    return payload;
  }
  async function saveRequestExtra(btn) {
    const card = btn.closest('#rq-extra-card') || document.getElementById('rq-extra-card');
    if (!card) return;
    const msg = document.getElementById('rq-extra-msg');
    const payload = requestExtraPayload(card);
    const any = Object.keys(payload).some((k) => String(payload[k] || '').trim() !== '');
    if (!any) {
      if (msg) { msg.textContent = '항목을 하나 이상 선택하거나 메모를 적어 주세요.'; msg.className = 'rq-ex-msg is-err'; }
      return;
    }
    const old = btn.innerHTML;
    btn.disabled = true; btn.innerHTML = '저장 중…';
    try {
      await API.rpc('ln_save_lesson_extra_info', {
        p_lesson_no: Number(card.dataset.lesson),
        p_token: card.dataset.token || '',
        p_payload: payload,
      });
      if (msg) { msg.textContent = '추가 정보가 저장되었습니다. 감사합니다!'; msg.className = 'rq-ex-msg is-ok'; }
      toast('추가 상담 정보를 저장했습니다.');
      btn.innerHTML = '저장 완료 ✓';
      setTimeout(() => { btn.disabled = false; btn.innerHTML = '추가 정보 수정 저장'; }, 1400);
    } catch (err) {
      if (msg) { msg.textContent = (err && err.message) || '저장하지 못했습니다. 잠시 후 다시 시도해 주세요.'; msg.className = 'rq-ex-msg is-err'; }
      btn.disabled = false; btn.innerHTML = old;
    }
  }

  async function handleSubmit(form) {
    const kind = form.dataset.form;
    const bad = validateForm(form);
    if (bad) {
      /* 레슨신청 5단계: 오류가 앞 단계(숨김 패널)에 있으면 그 단계로 먼저 이동한다 */
      if (kind === 'request') {
        const panel = bad.closest('.step-panel');
        const s = panel ? Number(panel.dataset.step) : 0;
        if (s && s !== rqState.step) showRequestStep(form, s, { scroll: false });
      }
      toast(T('입력하지 않았거나 형식이 맞지 않는 항목이 있습니다.'));
      if (kind === 'request') {
        scrollToEl(bad.closest('.field') || bad.closest('.agree-box') || bad);
      } else {
        bad.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }
      if (bad.focus) setTimeout(() => bad.focus({ preventScroll: true }), 350);
      return;
    }
    const data = formDataObj(form);

    /* 홈 하단 보라색 배너의 신청 1단계 → 페이지 이동 없이 그 배너 자리에서 2단계로 */
    if (kind === 'home-request') {
      openInlineRequest({
        name: String(data.hcName || '').trim(),
        gender: String(data.hcGender || ''),
        birth: String(data.hcBirth || ''),
        phone: String(data.phone || '').trim(),
      });
      return;
    }

    /* 레슨 지원 전 선생님 로그인 — 이름 + 휴대폰 번호만 확인 */
    if (kind === 'teacher-login') {
      const lessonNo = Number(form.dataset.lesson);
      const btn = form.querySelector('button[type="submit"]');
      const old = btn ? btn.innerHTML : '';
      if (btn) { btn.disabled = true; btn.innerHTML = '확인 중…'; }
      let r = null;
      try {
        r = await API.rpc('ln_teacher_login', {
          p_name: String(data.name || '').trim(),
          p_phone: String(data.phone || '').trim(),
        });
      } catch (err) {
        if (btn) { btn.disabled = false; btn.innerHTML = old; }
        toast((err && err.message) || '로그인하지 못했습니다. 잠시 후 다시 시도해 주세요.');
        return;
      }
      if (btn) { btn.disabled = false; btn.innerHTML = old; }
      if (!r || r.ok !== true) {
        if (r && r.not_registered) {
          const nb = document.getElementById('lesson-apply-box');
          if (nb) nb.innerHTML = notRegisteredCard(lessonNo, r.message);
          toast(r.message || '레슨나라에 등록된 선생님만 신청할 수 있습니다');
          return;
        }
        toast((r && r.message) || '이름 또는 휴대폰 번호를 확인해 주세요.');
        return;
      }
      writeTS({ token: r.token, name: r.name, verified: !!r.verified });
      const lb = document.getElementById('lesson-apply-box');
      if (lb) {
        lb.innerHTML = lessonApplyForm(lessonNo);
        initApplyBox(lessonNo);
        scrollToEl(lb);
      }
      toast((r.name || '선생님') + ' 선생님, 로그인되었습니다. 가능한 요일·시간을 적고 지원해 주세요.');
      return;
    }

    if (kind === 'apply-manage') {
      const lessonNo = Number(form.dataset.lesson);
      const phoneEl = form.querySelector('input[name="phone"]');
      const pinEl = form.querySelector('input[name="pin"]');
      const phone = String((phoneEl && phoneEl.value) || '').trim();
      const pin = String((pinEl && pinEl.value) || '').trim();
      if (!/^0\d{8,10}$/.test(phone.replace(/[^\d]/g, ''))) {
        toast('휴대폰 번호를 확인해주세요. (예: 010-0000-0000)');
        if (phoneEl) phoneEl.focus();
        return;
      }
      if (!/^\d{4}$/.test(pin)) {
        toast('비밀번호는 숫자 4자리입니다.');
        if (pinEl) pinEl.focus();
        return;
      }
      const ibtn = form.querySelector('button[type="submit"]');
      const iold = ibtn ? ibtn.innerHTML : '';

      /* 2단계: 수정 저장 */
      if (form.dataset.phase === 'edit') {
        const daysEl = form.querySelector('#am-days');
        const noteEl = form.querySelector('#am-note');
        const days = String((daysEl && daysEl.value) || '').trim();
        const note = String((noteEl && noteEl.value) || '').trim();
        if (!days) {
          toast('가능한 요일·시간을 입력해주세요.');
          if (daysEl) daysEl.focus();
          return;
        }
        if (ibtn) { ibtn.disabled = true; ibtn.innerHTML = '저장 중…'; }
        let r2 = null;
        try {
          r2 = await API.rpc('ln_lesson_apply_update', {
            p_lesson_no: lessonNo, p_phone: phone, p_pin: pin,
            p_days: days, p_note: note || null,
          });
        } catch (err) {
          if (ibtn) { ibtn.disabled = false; ibtn.innerHTML = iold; }
          toast((err && err.message) || '수정에 실패했습니다. 잠시 후 다시 시도해주세요.');
          return;
        }
        if (ibtn) { ibtn.disabled = false; ibtn.innerHTML = iold; }
        if (!r2 || !r2.ok) { toast((r2 && r2.error) || '수정에 실패했습니다.'); return; }
        if (lastApply[lessonNo]) {
          lastApply[lessonNo].days = days;
          lastApply[lessonNo].note = note;
          lastApply[lessonNo].phone = phone;
        }
        closeModal();
        applyRerender(lessonNo);
        toast('지원 내용을 수정했습니다. 레슨나라 매니저 화면에도 바로 반영됩니다.');
        return;
      }

      /* 1단계: 휴대폰 + 비밀번호로 본인 확인 → 수정 폼 열기 */
      if (ibtn) { ibtn.disabled = true; ibtn.innerHTML = '확인 중…'; }
      let r1 = null;
      try {
        r1 = await API.rpc('ln_lesson_apply_get', { p_lesson_no: lessonNo, p_phone: phone, p_pin: pin });
      } catch (err) {
        if (ibtn) { ibtn.disabled = false; ibtn.innerHTML = iold; }
        toast((err && err.message) || '확인에 실패했습니다. 잠시 후 다시 시도해주세요.');
        return;
      }
      if (ibtn) { ibtn.disabled = false; ibtn.innerHTML = iold; }
      if (!r1 || !r1.ok) { toast((r1 && r1.error) || '휴대폰 번호 또는 비밀번호가 맞지 않습니다.'); return; }
      form.dataset.phase = 'edit';
      const editBox = document.getElementById('am-edit');
      if (editBox) editBox.hidden = false;
      const dEl = form.querySelector('#am-days');
      const nEl = form.querySelector('#am-note');
      if (dEl) dEl.value = r1.days || '';
      if (nEl) nEl.value = r1.note || '';
      if (ibtn) ibtn.innerHTML = '수정 저장';
      const stateEl = document.getElementById('am-state');
      if (stateEl) {
        stateEl.innerHTML = r1.editable
          ? (r1.deletable
            ? '수정하거나 삭제할 수 있습니다. 삭제하면 지원이 취소되어 레슨나라 매니저 화면에서도 사라집니다.'
            : '수정은 언제든지 가능합니다. 매칭이 진행되어 삭제는 매니저에게 알려주셔야 합니다.')
          : '이미 매칭이 확정된 지원입니다. 내용 변경은 레슨나라 매니저에게 알려주세요.';
        if (!r1.editable && dEl) dEl.setAttribute('readonly', 'readonly');
        if (!r1.editable && nEl) nEl.setAttribute('readonly', 'readonly');
        if (!r1.editable && ibtn) ibtn.hidden = true;
      }
      const acts = document.getElementById('am-actions');
      if (acts && !document.getElementById('am-del')) {
        const del = document.createElement('button');
        del.type = 'button';
        del.id = 'am-del';
        del.className = 'btn btn-ghost';
        del.setAttribute('data-action', 'apply-manage-delete');
        del.setAttribute('data-lesson', String(lessonNo));
        del.textContent = '지원 삭제';
        if (!r1.deletable) del.disabled = true;
        acts.appendChild(del);
        const close = document.createElement('button');
        close.type = 'button';
        close.className = 'btn btn-ghost';
        close.setAttribute('data-modal-close', '');
        close.textContent = '닫기';
        acts.appendChild(close);
      }
      return;
    }

    if (kind === 'lesson-apply') {
      const lessonNo = Number(data.lessonNo || form.dataset.lesson);
      const btn = form.querySelector('button[type="submit"]');
      const old = btn ? btn.innerHTML : '';
      const box = document.getElementById('lesson-apply-box');
      if (!TS || !TS.token) {
        if (box) box.innerHTML = lessonApplyForm(lessonNo);
        toast('로그인이 만료되었습니다. 이름과 휴대폰 번호로 다시 로그인해 주세요.');
        return;
      }
      const days = String(data.days || '').trim();
      const note = String(data.note || '').trim();
      if (!days) {
        toast('가능한 요일·시간을 입력해주세요.');
        return;
      }
      if (btn) { btn.disabled = true; btn.innerHTML = '지원 접수 중…'; }
      let res = null;
      try {
        /* 로그인 토큰으로 본인 확인 — 이름·번호·비밀번호를 다시 받지 않는다.
           ln_match_candidates(apply_source='web')에 저장되어 실시간 메일 알림이 그대로 나간다. */
        res = await API.rpc('ln_lesson_apply_session', {
          p_lesson_no: lessonNo,
          p_token: TS.token,
          p_days: days,
          p_note: note || null,
        });
      } catch (err) {
        if (btn) { btn.disabled = false; btn.innerHTML = old; }
        toast((err && err.message) || '지원 접수에 실패했습니다. 잠시 후 다시 시도해주세요.');
        return;
      }
      if (btn) { btn.disabled = false; btn.innerHTML = old; }
      if (res && res.expired) {
        clearTS();
        if (box) box.innerHTML = lessonApplyForm(lessonNo);
        toast((res && res.message) || '로그인이 만료되었습니다. 다시 로그인해 주세요.');
        return;
      }
      if (!res || res.ok !== true) {
        toast((res && (res.message || res.error)) || '지원 접수에 실패했습니다. 잠시 후 다시 시도해주세요.');
        return;
      }
      const count = (res.count != null) ? Number(res.count) : null;
      const dup = !!res.duplicate;
      const cntEl = document.getElementById('lesson-support-count');
      if (cntEl && count != null) cntEl.textContent = count + '명';
      const unverified = !!(res.verified === false && res.verify_token);
      const verified = !!(res.verified === true);
      lastApply[lessonNo] = { days: days, note: note, count: count, verified: verified };
      if (box) {
        box.innerHTML = applyDoneHtml(lessonNo, {
          dup: dup,
          count: count,
          verified: verified,
          session: true,
          days: days,
          note: note,
          editable: true,
          deletable: true,
          verifyToken: unverified ? res.verify_token : null,
        });
        if (unverified) scrollToEl(box.querySelector('#apply-nudge'));
      }
      toast(dup ? '이미 접수된 지원입니다. 아래에서 수정·취소할 수 있어요.' : '지원이 접수되었습니다.');
      return;
    }

    /* 로그인한 선생님이 지원 내용을 고칠 때 */
    if (kind === 'apply-edit-session') {
      const lessonNo = Number(form.dataset.lesson);
      const btn = form.querySelector('button[type="submit"]');
      const old = btn ? btn.innerHTML : '';
      const days = String(data.days || '').trim();
      const note = String(data.note || '').trim();
      if (!TS || !TS.token) { toast('로그인이 만료되었습니다. 다시 로그인해 주세요.'); return; }
      if (btn) { btn.disabled = true; btn.innerHTML = '저장 중…'; }
      let r = null;
      try {
        r = await API.rpc('ln_lesson_apply_session', {
          p_lesson_no: lessonNo, p_token: TS.token, p_days: days, p_note: note || null,
        });
      } catch (err) {
        if (btn) { btn.disabled = false; btn.innerHTML = old; }
        toast((err && err.message) || '수정에 실패했습니다.');
        return;
      }
      if (btn) { btn.disabled = false; btn.innerHTML = old; }
      if (r && r.expired) {
        clearTS(); closeModal();
        const box2 = document.getElementById('lesson-apply-box');
        if (box2) box2.innerHTML = lessonApplyForm(lessonNo);
        toast('로그인이 만료되었습니다. 다시 로그인해 주세요.');
        return;
      }
      if (!r || r.ok !== true) { toast((r && r.message) || '수정에 실패했습니다.'); return; }
      closeModal();
      const box3 = document.getElementById('lesson-apply-box');
      if (box3) {
        box3.innerHTML = applyDoneHtml(lessonNo, {
          dup: true, count: (r.count != null ? Number(r.count) : null), verified: !!r.verified,
          session: true, days: days, note: note, editable: true, deletable: true,
        });
      }
      toast('지원 내용을 수정했습니다.');
      return;
    }

    if (kind === 'request') {
      const c1 = API.codesFor(data.subject1);
      const c2 = data.subject2 ? API.codesFor(data.subject2) : null;
      if (!c1) { toast('희망레슨과목을 다시 선택해주세요.'); return; }
      const btn = form.querySelector('button[type="submit"]');
      const oldBtn = btn ? btn.innerHTML : '';
      if (btn) { btn.disabled = true; btn.innerHTML = '접수 중…'; }
      let lessonNo = null;
      let extraToken = '';
      try {
        const res = await submitLessonRequest(buildRequestPayload(data, c1, c2));
        /* 2027-01-02(v=20270102a) — ln_submit_lesson_request가 { ok, lesson_no, extra_token } 을 돌려준다.
           (구버전 함수·모의 응답처럼 숫자만 오는 경우도 그대로 받는다) */
        if (res && typeof res === 'object') {
          lessonNo = Number(res.lesson_no != null ? res.lesson_no : res.lessonNo);
          extraToken = String(res.extra_token || res.extraToken || '');
        } else {
          lessonNo = Number(res);
        }
      } catch (err) {
        if (btn) { btn.disabled = false; btn.innerHTML = oldBtn; }
        toast((err && err.message) || '접수에 실패했습니다. 잠시 후 다시 시도해주세요.');
        return;
      }
      S.requests.push(Object.assign({ id: lessonNo, at: today() }, (function () {
        const saved = Object.assign({}, data);
        delete saved.referralSource; delete saved.referralDetail;   /* 유입 경로는 DB(관리자 전용)에만 남긴다 */
        return saved;
      })()));
      save();
      const inline = rqState.mount === 'inline';
      const wrap = document.querySelector('[data-rq-mount]');
      if (wrap) {
        wrap.innerHTML = successView({
          title: '레슨 신청이 접수되었습니다',
          desc: '레슨 매니저가 확인 후 입력하신 연락처로 안내드립니다. 접수 내용은 새로 들어온 레슨 게시판에 바로 등록되었습니다.',
          meta: [
            '<span>접수번호 <b>' + lessonNo + '</b></span>',
            '<span>희망과목 <b>' + esc(data.subject1) + '</b>' + ((data.days && data.days.length) ? ' · ' + esc([].concat(data.days).join('·')) : '') + '</span>',
            '<span>연락처 <b>' + esc(data.phone) + '</b></span>',
            (String(data.kakaoId || '').trim() ? '<span>카카오톡 아이디 <b>' + esc(String(data.kakaoId).trim()) + '</b></span>' : ''),
            (String(data.companion) === 'Y' ? '<span>동반 신청 <b>접수</b>' + (String(data.companionNote || '').trim() ? ' · ' + esc(String(data.companionNote).trim()) : '') + '</span>' : ''),
            '<span>상담시간 <b>' + esc(D.company.hours) + '</b> (' + esc(D.company.hoursNote) + ')</span>',
          ].filter(Boolean),
          actions: inline
            ? '<a class="btn btn-primary btn-lg" href="#/lessons">새로 들어온 레슨 보기</a><button class="btn btn-ghost btn-lg" type="button" data-action="rq-restart">다시 쓰기</button>'
            : '<a class="btn btn-primary" href="#/lessons">새로 들어온 레슨 보기</a><a class="btn btn-ghost" href="#/home">홈으로</a>',
        }) + requestExtraCardHtml(lessonNo, extraToken);
        if (inline) {
          /* 배너 안에서 완료 화면만 보이게 — 페이지 맨 위로 튀지 않는다 */
          wrap.classList.add('is-done');
          const card = wrap.querySelector('.success-card');
          if (card) {
            const r = card.getBoundingClientRect();
            if (r.top < 84 || r.top > window.innerHeight - 160) {
              window.scrollTo({ top: Math.max(0, window.scrollY + r.top - 84), behavior: 'smooth' });
            }
          }
        } else {
          window.scrollTo({ top: 0, behavior: 'smooth' });
        }
      }
      toast('레슨 신청이 접수되었습니다. 접수번호 ' + lessonNo);
    } else if (kind === 'teacher-quick') {
      /* 이름은 본명(한글 실명)만 — 앞뒤 공백을 빼고 2~5자, 닉네임·영문·‘쌤’ 호칭은 차단 */
      const nameEl = form.querySelector('#tr-name');
      const nameErr = realNameError(data.name);
      if (nameErr) {
        if (nameEl) {
          setFieldError(nameEl, true, nameErr);
          nameEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
          nameEl.focus({ preventScroll: true });
        }
        toast(nameErr);
        return;
      }
      data.name = String(data.name || '').trim();
      const phone = String(data.phone || '').trim();
      const kakaoId = String(data.kakaoId || '').trim();
      const kInput = form.querySelector('#tr-kakao');
      if (!kakaoId) {
        const cMsg = '카카오톡 아이디를 입력해주세요. 레슨안내 및 소통 시 필요해요.';
        if (kInput) {
          setFieldError(kInput, true, cMsg);
          kInput.scrollIntoView({ behavior: 'smooth', block: 'center' });
          kInput.focus({ preventScroll: true });
        }
        toast(cMsg);
        return;
      }
      if (/\s/.test(kakaoId) || kakaoId.length < 2) {
        const cMsg = '카카오톡 아이디를 정확히 입력해주세요. (공백 없이 2자 이상)';
        if (kInput) {
          setFieldError(kInput, true, cMsg);
          kInput.scrollIntoView({ behavior: 'smooth', block: 'center' });
        }
        toast(cMsg);
        return;
      }
      let areaSel = [];
      try { areaSel = JSON.parse(data.areas || '[]'); } catch (err) { areaSel = []; }
      if (!Array.isArray(areaSel) || !areaSel.length) {
        const areaField = document.getElementById('reg-area-field');
        if (areaField) { areaField.classList.add('has-error'); scrollToEl(areaField); }
        toast('방문 레슨 가능 지역을 하나 이상 선택해주세요.');
        return;
      }
      const subj = Number(data.subjectGroup);
      const kindNo = Number(data.instrument);
      const kindName = kindLabelByCode(subj, kindNo);
      if (!subj || !kindName) { toast('과목과 세부 전공 악기를 선택해주세요.'); return; }
      /* 레슨 가능한 추가 악기(선택 · 중복 선택) — 고른 것만, 보기 순서대로 보낸다 */
      const extraSel = Array.from(form.querySelectorAll('input[name="extraInstruments"]:checked')).map((c) => c.value);
      const refName = String(data.referrerName || '').trim();
      const refMajor = String(data.referrerMajor || '').trim();
      const refPhone = String(data.referrerPhone || '').trim();
      if (refName || refMajor || refPhone) {
        const flagRef = (sel, msg) => {
          const el = form.querySelector(sel);
          if (el) {
            setFieldError(el, true, msg);
            el.scrollIntoView({ behavior: 'smooth', block: 'center' });
            el.focus({ preventScroll: true });
          }
          toast(msg);
        };
        if (!refName) { flagRef('#tr-ref-name', '추천인 성함을 입력해주세요. (추천인 정보를 지우려면 전부 비워주세요)'); return; }
        if (!refMajor) { flagRef('#tr-ref-major', '동명이인 구분을 위해 추천인 전공 악기를 함께 적어주세요.'); return; }
        if (refPhone && !/^0\d{8,10}$/.test(refPhone.replace(/[\s()\-]/g, ''))) {
          flagRef('#tr-ref-phone', '추천인 연락처 형식을 확인해주세요. (예: 010-0000-0000)'); return;
        }
      }
      const needGrade = Number(data.teacherType) === 1 || Number(data.teacherType) === 6;
      if (needGrade && !String(data.grade || '').trim()) {
        const gField = form.querySelector('#tr-grade');
        if (gField) { setFieldError(gField, true); gField.scrollIntoView({ behavior: 'smooth', block: 'center' }); }
        toast('학년을 선택해주세요. (대학교 재학·휴학)');
        return;
      }
      /* 생년월일(필수) — 연·월·일 모두 선택 + 실제 존재하는 날짜 + 강사 가능 연령(만 18세 이상) */
      const bYear = String(data.birthYear || '').trim();
      const bMonth = String(data.birthMonth || '').trim();
      const bDay = String(data.birthDay || '').trim();
      const bBox = form.querySelector('#tr-birth');
      const bField = bBox ? bBox.closest('.field') : null;
      const birthFail = (msg, sel) => {
        if (bField) bField.classList.add('has-error');
        const errEl = bField ? bField.querySelector('.err') : null;
        if (errEl && msg) errEl.textContent = msg;
        const el = sel ? form.querySelector(sel) : null;
        if (el) el.classList.add('invalid');
        if (bBox) bBox.scrollIntoView({ behavior: 'smooth', block: 'center' });
        if (el && el.focus) setTimeout(() => el.focus({ preventScroll: true }), 350);
        toast(msg);
      };
      if (!bYear || !bMonth || !bDay) {
        const missing = !bYear ? '#tr-birth-year' : (!bMonth ? '#tr-birth-month' : '#tr-birth-day');
        birthFail(bYear && !bMonth ? '출생월을 함께 선택해주세요.' : (bYear && bMonth && !bDay ? '출생일을 함께 선택해주세요.' : '생년월일을 모두 선택해주세요. (연·월·일)'), missing);
        return;
      }
      const bY = Number(bYear); const bM = Number(bMonth); const bD = Number(bDay);
      const bMaxYear = new Date().getFullYear() - 18;
      if (!(bY >= 1930 && bY <= bMaxYear)) {
        birthFail('출생연도를 확인해주세요. (1930~' + bMaxYear + '년)', '#tr-birth-year');
        return;
      }
      const bDt = new Date(bY, bM - 1, bD);
      if (bDt.getFullYear() !== bY || bDt.getMonth() !== bM - 1 || bDt.getDate() !== bD) {
        birthFail(bY + '년 ' + bM + '월에는 ' + bD + '일이 없어요. 생년월일을 다시 확인해주세요.', '#tr-birth-day');
        return;
      }
      /* 통과하면 안내 문구를 기본값으로 돌려 둔다(다음 회차에 이전 오류 문구가 남지 않게) */
      if (bField) {
        bField.classList.remove('has-error');
        const okErr = bField.querySelector('.err');
        if (okErr) okErr.textContent = '생년월일을 모두 선택해주세요. (연·월·일)';
      }
      const gBtn = form.querySelector('button[type="submit"]');
      const gOld = gBtn ? gBtn.innerHTML : '';
      const photoInput = form.querySelector('#tr-photo');
      const photoFile = photoInput && photoInput.files && photoInput.files[0];
      let photoPath = null;
      if (gBtn) { gBtn.disabled = true; gBtn.innerHTML = photoFile ? '사진 올리는 중…' : '등록 중…'; }
      if (photoFile) {
        try {
          photoPath = await API.uploadTeacherPhoto(photoFile);
        } catch (err) {
          if (gBtn) { gBtn.disabled = false; gBtn.innerHTML = gOld; }
          toast((err && err.message) || '프로필 사진을 올리지 못했습니다.');
          return;
        }
        if (gBtn) gBtn.innerHTML = '등록 중…';
      }
      let teacherNo = null;
      let profileToken = '';
      try {
        const reg = await API.rpc('ln_register_teacher', {
          p_name: data.name,
          p_sex: data.gender === '남자' ? 1 : 2,
          p_phone: phone,
          p_kakao: kakaoId,
          p_subject: subj,
          p_kind: kindNo,
          p_instrument_name: kindName,
          p_career: data.career ? Number(data.career) : null,
          p_areas: areaSel.map((a) => ({ sido: a.sido, gu: a.gu || '' })),
          p_intro: data.intro,
          p_teacher_type: data.teacherType ? Number(data.teacherType) : null,
          p_school: (data.school || '').trim() || null,
          p_major: (data.major || '').trim() || null,
          p_major_2: (data.gradMajor || '').trim() || null,
          p_grad_school: (data.gradSchool || '').trim() || null,
          p_edu_etc: data.teacherType === '5' ? ((data.eduEtc || '').trim() || null) : null,
          p_grade: needGrade && data.grade ? Number(data.grade) : null,
          p_birth_year: bYear || null,
          p_birth_month: bMonth || null,
          p_birth_day: bDay || null,
          p_photo_path: photoPath,
          p_referrer_name: refName || null,
          p_referrer_major: refName ? (refMajor || null) : null,
          p_referrer_phone: refName ? (refPhone || null) : null,
          p_extra_instruments: extraSel.length ? extraSel : null,
        });
        teacherNo = reg && reg.teacher_no;
        profileToken = (reg && reg.token) || '';
        const tdays = (data.tdaysList && data.tdaysList.length) ? data.tdaysList : data.tdays;
        const dayList = Array.isArray(tdays) ? tdays : (tdays ? [tdays] : []);
        if (profileToken && dayList.length) {
          try {
            await API.rpc('ln_profile_update', {
              p_token: profileToken, p_action: 'activate', p_payload: { days: dayList.join(', ') },
              p_name: data.name, p_birth_year: bYear || null,
            });
          } catch (e) { /* 요일 저장은 실패해도 등록은 유지 */ }
        }
      } catch (err) {
        if (gBtn) { gBtn.disabled = false; gBtn.innerHTML = gOld; }
        toast((err && err.message) || '등록에 실패했습니다. 잠시 후 다시 시도해주세요.');
        return;
      }
      const rec = Object.assign({ id: 'TR' + teacherNo, teacherNo: teacherNo, profileToken: profileToken, at: today(), verified: '' }, data, {
        subject: kindName,
        subjectGroup: API.SUBJECT[subj] || '',
        phone: phone,
        kakaoId: kakaoId,
        contactType: 'phone',
        contact: phone,
        areas: areaSel,
        areaGroups: areaSel.map((a) => ({ sido: a.sido, gus: a.gu ? [a.gu] : [] })),
        sido: areaSel[0].sido,
        area: areaSel.map((a) => a.sido + ' ' + (a.gu || '전체')).join(', '),
        extraInstruments: extraSel,
      });
      S.teacherApps.push(rec);
      save();
      toast('선생님 프로필이 등록되었습니다. 등록번호 ' + teacherNo);
      renderRegisterFinish(rec, 'registered');
    } else if (kind === 'teacher-verify') {
      const app = regState.app;
      if (!app) { toast('등록 정보를 찾지 못했습니다. 다시 등록해 주세요.'); return; }
      const m = data.verifyMethod || 'docs';
      const flag = (sel, msg) => {
        const el = form.querySelector(sel);
        if (el) {
          setFieldError(el, true, msg);
          el.scrollIntoView({ behavior: 'smooth', block: 'center' });
        }
        toast(msg);
      };
      if (m === 'mail' && !/\.ac\.kr$/i.test(String(data.acmail || '').trim())) {
        flag('#tr-acmail', '.ac.kr 학교 웹메일 주소를 입력해주세요.');
        return;
      }
      if (m === 'link' && !/^https?:\/\//i.test(String(data.link || '').trim())) {
        flag('#tr-link', 'http로 시작하는 링크를 입력해주세요.');
        return;
      }
      const vNote = m === 'mail' ? String(data.acmail || '').trim()
        : m === 'link' ? String(data.link || '').trim()
        : m === 'kakao' ? '카카오톡 채널로 사진 전송'
        : ('서류 사진 제출' + (data.proof && data.proof.name ? ' · ' + data.proof.name : ''));
      const pBtn = form.querySelector('button[type="submit"]');
      const proofFile = (m === 'docs' && data.proof && data.proof.size) ? data.proof : null;
      if (pBtn) { pBtn.disabled = true; pBtn.innerHTML = proofFile ? '사진 올리는 중…' : '접수 중…'; }
      let proofPath = null;
      if (proofFile) {
        try {
          proofPath = await API.uploadVerifyPhoto(proofFile);
        } catch (err) {
          if (pBtn) { pBtn.disabled = false; pBtn.innerHTML = '전공 인증 신청하기'; }
          toast((err && err.message) || '인증 서류 사진을 올리지 못했습니다. 사진 없이 다시 시도해 주세요.');
          return;
        }
        if (pBtn) pBtn.innerHTML = '접수 중…';
      }
      if (app.profileToken) {
        try {
          await API.rpc('ln_profile_update', {
            p_token: app.profileToken, p_action: 'verify', p_payload: { method: m, note: vNote, photo_path: proofPath },
            p_name: app.name || null, p_birth_year: app.birthYear || null,
          });
          app.verifySent = true;
        } catch (err) {
          if (pBtn) { pBtn.disabled = false; pBtn.innerHTML = '전공 인증 신청하기'; }
          toast((err && err.message) || '인증 신청을 접수하지 못했습니다. 잠시 후 다시 시도해주세요.');
          return;
        }
      } else {
        toast('등록 정보를 다시 확인할 수 없어 인증 신청은 매니저에게 카카오톡으로 보내 주세요.');
      }
      app.verified = 'pending';
      app.verifyMethod = m;
      app.verifyAt = today();
      save();
      renderRegisterFinish(app, 'pending');
    } else if (kind === 'contact') {
      const id = nextSeq('Q');
      S.inquiries.push(Object.assign({ id: id, at: today() }, data));
      save();
      const card = form.closest('.form-card');
      if (card) {
        card.innerHTML = successView({
          title: '문의가 접수되었습니다',
          desc: '담당자가 확인 후 연락드립니다. 급한 문의는 카카오톡 채널 ‘레슨나라’를 이용해 주세요.',
          meta: ['<span>접수번호 <b>' + id + '</b></span>', '<span>문의 유형 <b>' + esc(data.type) + '</b></span>', '<span>연락처 <b>' + esc(data.phone) + '</b></span>'],
          actions: '<a class="btn btn-primary" href="#/home">홈으로</a><button class="btn btn-ghost" data-action="kakao">카톡 상담</button>',
        });
      }
      toast('문의가 접수되었습니다.');
    } else if (kind === 'lesson-comment') {
      const id = form.dataset.id;
      const name = (data.name || '').trim();
      const text = (data.text || '').trim() || '레슨 가능합니다. ' + (data.time || '');
      const privacy = /01[016789][-\s]?\d{3,4}[-\s]?\d{4}/.test(text + ' ' + (data.time || ''));
      if (privacy) {
        toast('개인정보 보호를 위해 연락처는 남길 수 없습니다.');
        return;
      }
      S.comments = S.comments || {};
      S.comments[id] = S.comments[id] || [];
      S.comments[id].push({
        name: name,
        text: text + ' · ' + (data.time || ''),
        when: today(),
      });
      save();
      toast('지원 댓글이 등록되었습니다.');
      render();
    }
  }

  document.addEventListener('submit', (e) => {
    const form = e.target.closest('form[data-form]');
    if (!form) return;
    e.preventDefault();
    handleSubmit(form);
  });

  /* 레슨신청 [다시 쓰기] — 모든 칸을 지우고 1단계로 돌아간다(홈 배너는 1단계 배너 폼 자리로) */
  document.addEventListener('reset', (e) => {
    const form = e.target.closest && e.target.closest('form[data-form="request"]');
    if (!form) return;
    e.preventDefault();
    rqRestart();
    toast('입력한 내용을 지우고 1단계로 돌아왔습니다.');
  });

  /* 레슨신청 폼: 칸을 고치면 그 칸의 빨간 오류 표시를 지운다 */
  document.addEventListener('input', (e) => {
    const el = e.target;
    if (!el || !el.closest || !el.closest('form[data-form="request"]')) return;
    rqRefreshFieldError(el);
  });

  /* 이름(실명)을 입력하면 공개 표시명(마스킹)을 바로 보여줌 + 형식에 맞으면 오류 표시를 지움 */
  document.addEventListener('input', (e) => {
    const el = e.target;
    if (!el || el.id !== 'tr-name') return;
    const field = el.closest('.field');
    if (field && field.classList.contains('has-error') && !realNameError(el.value)) setFieldError(el, false);
    const hint = document.querySelector('[data-role="name-mask"]');
    if (!hint) return;
    const v = String(el.value || '').trim();
    hint.textContent = v
      ? '공개 프로필에는 ‘' + D.maskName(v) + '’처럼 마스킹되어 표시됩니다.'
      : '공개 프로필에는 ‘김*’처럼 마스킹되어 표시됩니다.';
  });

  /* chip day toggling + 선생님 등록 위저드 */
  document.addEventListener('change', (e) => {
    const cb = e.target;
    if (cb.closest && cb.closest('form[data-form="request"]')) rqRefreshFieldError(cb);
    /* .chip 안의 체크박스(희망요일 days·선생님 등록 tdays·현행화 pf-days)는 모두 선택 표시를 맞춰 준다 */
    if (cb.matches && cb.matches('input[type="checkbox"]')) {
      const chipLabel = cb.closest('.chip');
      if (chipLabel) chipLabel.classList.toggle('active', cb.checked);
    }
    if (cb.matches('input[name="verifyMethod"]')) {
      regState.method = cb.value;
      const panel = document.getElementById('verify-panel');
      if (panel) panel.innerHTML = verifyPanel(cb.value);
    }
    /* 레슨 신청 유입 경로(선택) — 라디오 선택 표시를 맞추고 '기타'일 때만 직접 입력칸을 연다 */
    if (cb.matches && cb.matches('input[name="referralSource"]')) {
      const row = cb.closest('.rq-ref-row');
      if (row) row.querySelectorAll('.rq-ref-chip').forEach((lab) => {
        const inp = lab.querySelector('input');
        lab.classList.toggle('active', !!(inp && inp.checked));
      });
      const wrap = document.getElementById('rq-ref-etc-wrap');
      if (wrap) wrap.hidden = cb.value !== '기타';
      if (cb.value === '기타') {
        const d = document.getElementById('rq-ref-detail');
        if (d) setTimeout(() => { try { d.focus({ preventScroll: true }); } catch (e) { /* noop */ } }, 60);
      } else {
        const d = document.getElementById('rq-ref-detail');
        if (d) d.value = '';
      }
    }
    if (cb.id === 'tr-subject') {
      const k = document.getElementById('tr-kind');
      if (k) { k.innerHTML = kindOptionsByGroup(cb.value, ''); setFieldError(k, false); }
    }
    if (cb.id === 'tr-birth-year' || cb.id === 'tr-birth-month') {
      const dEl = document.getElementById('tr-birth-day');
      if (dEl) {
        const y = Number((document.getElementById('tr-birth-year') || {}).value || 0);
        const m = Number((document.getElementById('tr-birth-month') || {}).value || 0);
        const max = m ? new Date(y || 2000, m, 0).getDate() : 31;
        const cur = Number(dEl.value || 0);
        dEl.innerHTML = '<option value="">일</option>' +
          Array.from({ length: max }, (_, i) => '<option value="' + (i + 1) + '">' + (i + 1) + '일</option>').join('');
        dEl.value = cur && cur <= max ? String(cur) : '';
      }
    }
    if (cb.id === 'rq-companion') {
      const box = document.getElementById('rq-companion-box');
      if (box) box.hidden = !cb.checked;
      if (!cb.checked) {
        const note = document.getElementById('rq-companion-note');
        if (note) note.value = '';
      }
    }
    if (cb.id === 'tr-photo') {
      const box = document.getElementById('tr-photo-preview');
      const img = box && box.querySelector('img');
      const f = cb.files && cb.files[0];
      if (box && img) {
        if (f) { img.src = URL.createObjectURL(f); box.hidden = false; } else { img.removeAttribute('src'); box.hidden = true; }
      }
    }
    if (cb.id === 'tr-edu') {
      const wrap = document.getElementById('tr-edu-etc-field');
      const etc = document.getElementById('tr-edu-etc');
      const custom = cb.value === '5';
      if (wrap) wrap.hidden = !custom;
      if (etc) {
        if (custom) { etc.setAttribute('required', 'required'); }
        else { etc.removeAttribute('required'); etc.value = ''; setFieldError(etc, false); }
      }
      const gradeWrap = document.getElementById('tr-grade-field');
      const grade = document.getElementById('tr-grade');
      const needGrade = cb.value === '1' || cb.value === '6';
      if (gradeWrap) gradeWrap.hidden = !needGrade;
      if (grade) {
        if (needGrade) { grade.setAttribute('required', 'required'); }
        else { grade.removeAttribute('required'); grade.value = ''; setFieldError(grade, false); }
      }
    }
  });

  /* =========================================================
     카카오톡 채널 열기
     ---------------------------------------------------------
     [카톡 상담] 등 data-action="kakao" 버튼의 공통 핸들러.
     PC·모바일 모두 새 탭으로 열고, 팝업이 차단되어 window.open이
     null을 돌려주면 현재 창에서 바로 이동한다. (noopener 적용)
     ========================================================= */
  function openKakao(url) {
    const target = String(url || (D.company && D.company.kakaoUrl) || 'https://pf.kakao.com/_ljyyb/chat');
    let win = null;
    try { win = window.open(target, '_blank'); } catch (err) { win = null; }
    if (win) {
      try { win.opener = null; } catch (err) { /* noop */ }
      return;
    }
    /* 팝업 차단 → 현재 창 이동 */
    try {
      window.location.href = target;
    } catch (err) {
      toast('카카오톡 채널 주소: ' + target);
    }
  }

  /* =========================================================
     AUTH MODALS
     ========================================================= */
  /* =========================================================
     actions
     ========================================================= */
  document.addEventListener('click', (e) => {
    const closer = e.target.closest('[data-modal-close]');
    if (closer) {
      const isLink = closer.tagName === 'A';
      closeModal();
      if (isLink) return; // let hash navigation continue
    }
    if (e.target.closest('[data-drawer-close]')) {
      closeDrawer();
      return;
    }
    const sameLink = e.target.closest('a[href]');
    if (sameLink && sameLink.getAttribute('href') === location.hash && /^#\/teacher-(register|join)$/.test(currentPath())) {
      e.preventDefault();
      render();
      return;
    }
    const el = e.target.closest('[data-action]');
    if (!el) return;
    const action = el.dataset.action;

    switch (action) {
      case 'open-drawer': openDrawer(); break;
      case 'kakao': openKakao(); break;
      case 'logout':
        S.user = null; save(); renderHeader(); render(); toast('로그아웃되었습니다.');
        break;
      case 'footer-logout': {
        let was = false;
        if (window.LNAdmin && typeof window.LNAdmin.logout === 'function') was = window.LNAdmin.logout();
        renderFooter();
        if (was) toast(T('로그아웃되었습니다.'));
        break;
      }
      case 'copy-kakao':
        if (navigator.clipboard && navigator.clipboard.writeText) {
          navigator.clipboard.writeText(D.company.kakaoId).then(() => toast('채널 아이디를 복사했습니다.'),
            () => toast('복사가 차단되었습니다. 아이디: ' + D.company.kakaoId));
        } else { toast('채널 아이디: ' + D.company.kakaoId); }
        break;
      case 'teacher-more':
        teacherState.shown += 12;
        renderTeacherList();
        break;
      case 'postcode-open':
        openPostcode();
        break;
      case 'rq-extra-pick': requestExtraPick(el); break;
      case 'rq-extra-save': saveRequestExtra(el); break;
      case 'rq-next':
        rqGoNext(el.closest('form[data-form="request"]'));
        break;
      case 'rq-restart':
        rqRestart();
        break;
      case 'rq-prev':
        showRequestStep(el.closest('form[data-form="request"]'), rqState.step - 1);
        break;
      case 'rq-goto':
        showRequestStep(el.closest('form[data-form="request"]'), Number(el.dataset.step) || 1);
        break;
      case 'scroll-to': {
        const tgt = document.getElementById(el.dataset.target);
        if (tgt) tgt.scrollIntoView({ behavior: 'smooth', block: 'start' });
        break;
      }
      case 'lesson-status':
        lessonState.status = el.dataset.value || '';
        lessonState.page = 1;
        document.querySelectorAll('[data-action="lesson-status"]').forEach((t) => t.classList.toggle('active', t.dataset.value === lessonState.status));
        renderLessonList();
        break;
      case 'lesson-page':
        lessonState.page = Number(el.dataset.page) || 1;
        renderLessonList();
        document.querySelector('.pager') && document.querySelector('.pager').scrollIntoView({ behavior: 'smooth', block: 'center' });
        break;
      case 'notice-page': {
        noticeState.page = Number(el.dataset.page) || 1;
        paintNotices();
        const list = document.getElementById('notice-list');
        if (list) scrollToEl(list);
        break;
      }
      case 'notice-retry':
        loadNotices();
        break;
      case 'notice-retry-detail': {
        const box = document.getElementById('notice-detail');
        if (box && box.dataset.id) loadNoticeDetail(box.dataset.id);
        break;
      }
      case 'reg-skip':
        if (regState.app) renderRegisterFinish(regState.app, 'skipped');
        break;
      case 'reg-sido':
        regState.activeSido = el.dataset.sido;
        renderRegAreas();
        break;
      case 'reg-area-toggle': {
        const sido = el.dataset.sido;
        const gu = el.dataset.gu;
        const exists = regState.areas.some((a) => a.sido === sido && a.gu === gu);
        regState.areas = regState.areas.filter((a) => !(a.sido === sido && (a.gu === gu || (gu && !a.gu))));
        if (!exists) regState.areas.push({ sido: sido, gu: gu });
        renderRegAreas();
        break;
      }
      case 'reg-area-all': {
        const sido = el.dataset.sido;
        const on = regState.areas.some((a) => a.sido === sido && !a.gu);
        regState.areas = regState.areas.filter((a) => a.sido !== sido);
        if (!on) regState.areas.push({ sido: sido, gu: '' });
        renderRegAreas();
        break;
      }
      case 'reg-area-remove': {
        const sido = el.dataset.sido;
        const gu = el.dataset.gu || '';
        regState.areas = regState.areas.filter((a) => !(a.sido === sido && (a.gu || '') === gu));
        renderRegAreas();
        break;
      }
      case 'reg-verify-later':
        if (regState.app) renderRegisterStep2(regState.app);
        break;
      case 'reg-verify-now': {
        const box = document.getElementById(el.dataset.target || 'vn-upload');
        if (box) {
          box.hidden = false;
          box.scrollIntoView({ behavior: 'smooth', block: 'center' });
          const file = box.querySelector('input[type="file"]');
          if (file) setTimeout(() => { try { file.focus({ preventScroll: true }); } catch (e) { /* noop */ } }, 280);
        }
        break;
      }
      case 'reg-copy-verify-link': {
        const link = verifyProfileLink(regState.app);
        if (!link) { toast('인증 링크를 만들지 못했습니다. 매니저에게 문의해 주세요.'); break; }
        const out = document.getElementById('vn-copy-out');
        const inp = document.getElementById('vn-copy-url');
        if (out) out.hidden = false;
        if (inp) { inp.value = link; try { inp.select(); } catch (e) { /* noop */ } }
        copyText(link, '내 전용 인증 링크를 복사했습니다. 메모·카카오톡 ‘나에게 보내기’에 붙여넣어 두세요.');
        break;
      }
      case 'reg-verify-upload': {
        const app = regState.app;
        uploadVerifyNow(el, {
          fileInputId: el.dataset.target || 'vn-upload-file',
          token: el.dataset.token || (app && app.profileToken) || '',
          name: (app && app.name) || '',
          birthYear: (app && app.birthYear) || '',
          onDone: () => {
            if (app) {
              app.verified = 'pending';
              app.verifyMethod = 'docs';
              app.verifyAt = today();
              save();
              renderRegisterFinish(app, 'pending');
            }
            toast('서류 사진이 접수되었습니다. 매니저 확인 후 배지가 등록돼요.');
            scrollToEl(document.querySelector('.vn-done') || document.getElementById('register-wrap'));
          },
        });
        break;
      }
      case 'apply-verify-now': {
        const box = document.getElementById(el.dataset.target || 'apply-vn-upload');
        if (box) {
          box.hidden = false;
          box.scrollIntoView({ behavior: 'smooth', block: 'center' });
          const file = box.querySelector('input[type="file"]');
          if (file) setTimeout(() => { try { file.focus({ preventScroll: true }); } catch (e) { /* noop */ } }, 280);
        }
        break;
      }
      case 'apply-verify-upload': {
        uploadVerifyNow(el, {
          fileInputId: el.dataset.target || 'apply-vn-upload-file',
          token: el.dataset.token || '',
          onDone: () => {
            const box = document.getElementById('lesson-apply-box');
            if (box) {
              box.innerHTML = successView({
                title: '전공 인증 신청이 접수되었습니다',
                desc: '매니저가 서류를 확인한 뒤 ‘✓ 인증 선생님’ 배지를 등록합니다. 보통 1~2 영업일 걸려요.',
                meta: ['<span>인증 방법 <b>서류 사진 1장</b></span>'],
                actions: '<a class="btn btn-primary" href="#/lessons">다른 레슨 보기</a>',
              });
            }
            toast('서류 사진이 접수되었습니다. 매니저 확인 후 배지가 등록돼요.');
          },
        });
        break;
      }
      case 'teacher-logout': {
        const loLesson = Number(el.dataset.lesson);
        el.disabled = true;
        API.rpc('ln_teacher_logout', { p_token: (TS && TS.token) || '' }).catch(() => null).then(() => {
          clearTS();
          const loBox = document.getElementById('lesson-apply-box');
          if (loBox && loLesson) loBox.innerHTML = lessonApplyForm(loLesson);
          toast('로그아웃했습니다.');
        });
        break;
      }
      case 'apply-edit': {
        if (!TS || !TS.token) { toast('로그인이 만료되었습니다. 다시 로그인해 주세요.'); break; }
        openApplyEditSession(Number(el.dataset.lesson), el.dataset.days || '', el.dataset.note || '');
        break;
      }
      case 'apply-cancel': {
        if (!TS || !TS.token) { toast('로그인이 만료되었습니다. 다시 로그인해 주세요.'); break; }
        if (el.dataset.confirm !== '1') {
          el.dataset.confirm = '1';
          el.innerHTML = '한 번 더 누르면 지원이 취소됩니다';
          break;
        }
        const cLesson = Number(el.dataset.lesson);
        el.disabled = true;
        el.innerHTML = '취소 중…';
        API.rpc('ln_lesson_apply_session_delete', { p_lesson_no: cLesson, p_token: TS.token }).then((r) => {
          if (!r || !r.ok) {
            el.disabled = false;
            el.innerHTML = '지원 취소';
            el.dataset.confirm = '';
            if (r && r.expired) {
              clearTS();
              const expBox = document.getElementById('lesson-apply-box');
              if (expBox) expBox.innerHTML = lessonApplyForm(cLesson);
            }
            toast((r && r.message) || '지원을 취소하지 못했습니다.');
            return;
          }
          const cnt = document.getElementById('lesson-support-count');
          if (cnt && r.count != null) cnt.textContent = Number(r.count) + '명';
          const cBox = document.getElementById('lesson-apply-box');
          if (cBox) cBox.innerHTML = lessonApplyForm(cLesson);
          delete lastApply[cLesson];
          toast('지원을 취소했습니다.');
        }).catch((err) => {
          el.disabled = false;
          el.innerHTML = '지원 취소';
          el.dataset.confirm = '';
          toast((err && err.message) || '지원을 취소하지 못했습니다.');
        });
        break;
      }
      case 'apply-manage':
        openApplyManage(Number(el.dataset.lesson), lastApply[Number(el.dataset.lesson)]);
        break;
      case 'apply-retry': {
        const rb = document.getElementById('lesson-apply-box');
        if (rb) rb.innerHTML = lessonApplyForm(Number(el.dataset.lesson));
        break;
      }
      case 'apply-manage-delete': {
        const dlForm = document.getElementById('apply-manage-form');
        if (!dlForm) break;
        const dlLesson = Number(el.dataset.lesson || dlForm.dataset.lesson);
        const dlPhoneEl = dlForm.querySelector('input[name="phone"]');
        const dlPinEl = dlForm.querySelector('input[name="pin"]');
        const dlPhone = String((dlPhoneEl && dlPhoneEl.value) || '').trim();
        const dlPin = String((dlPinEl && dlPinEl.value) || '').trim();
        if (!/^\d{4}$/.test(dlPin) || !/^0\d{8,10}$/.test(dlPhone.replace(/[^\d]/g, ''))) {
          toast('휴대폰 번호와 비밀번호를 먼저 확인해주세요.');
          break;
        }
        if (el.dataset.confirm !== '1') {
          el.dataset.confirm = '1';
          el.innerHTML = '한 번 더 누르면 지원이 삭제됩니다';
          break;
        }
        el.disabled = true;
        el.innerHTML = '삭제 중…';
        API.rpc('ln_lesson_apply_delete', { p_lesson_no: dlLesson, p_phone: dlPhone, p_pin: dlPin }).then((r) => {
          if (!r || !r.ok) {
            el.disabled = false;
            el.innerHTML = '지원 삭제';
            el.dataset.confirm = '';
            toast((r && r.error) || '삭제하지 못했습니다.');
            return;
          }
          delete lastApply[dlLesson];
          closeModal();
          const cnt = document.getElementById('lesson-support-count');
          if (cnt && r.count != null) cnt.textContent = Number(r.count) + '명';
          const rb2 = document.getElementById('lesson-apply-box');
          if (rb2) rb2.innerHTML = lessonApplyForm(dlLesson);
          toast('지원을 삭제했습니다.');
        }).catch((err) => {
          el.disabled = false;
          el.innerHTML = '지원 삭제';
          el.dataset.confirm = '';
          toast((err && err.message) || '삭제하지 못했습니다.');
        });
        break;
      }
      case 'reg-resume': {
        const rec = (S.teacherApps || []).filter((a) => a.id === el.dataset.id)[0];
        if (rec) renderRegisterStep2(rec); else toast('등록 정보를 찾지 못했습니다.');
        break;
      }
      default: break;
    }
  });

  /* KO | EN — 헤더·서랍 어디서 눌러도 같은 언어로 바뀌고, 화면을 다시 그린다 */
  document.addEventListener('click', (e) => {
    const b = e.target.closest('[data-lang]');
    if (!b) return;
    e.preventDefault();
    const next = b.getAttribute('data-lang');
    if (next !== I18N.lang()) I18N.setLang(next);
  });
  window.addEventListener('ln:lang', () => {
    closeDrawer();
    render();
  });

  /* auth tab toggles (inside modal) */
  document.addEventListener('click', (e) => {
    const t1 = e.target.closest('[data-auth-type]');
    if (t1) {
      document.querySelectorAll('[data-auth-type]').forEach((b) => b.classList.toggle('active', b === t1));
      const form = t1.closest('form');
      if (form) form.querySelector('input[name="userType"]').value = t1.dataset.authType;
    }
    const t2 = e.target.closest('[data-join-type]');
    if (t2) {
      document.querySelectorAll('[data-join-type]').forEach((b) => b.classList.toggle('active', b === t2));
      const form = t2.closest('form');
      if (form) {
        form.querySelector('input[name="joinType"]').value = t2.dataset.joinType;
        const teacherOnly = form.querySelector('[data-role="teacher-only"]');
        if (teacherOnly) teacherOnly.hidden = t2.dataset.joinType !== 'teacher';
      }
    }
  });

  /* =========================================================
     ROUTER
     ========================================================= */
  function route() {
    const path = currentPath();
    /* 숨긴 게시판(#/qna·#/reviews·#/musicchef)으로 직접 들어오면 홈으로 돌린다(히스토리 추가 없이). */
    if (isHiddenPage(path)) {
      try { history.replaceState(null, '', location.pathname + location.search + '#/home'); } catch (e) { /* noop */ }
      return pageHome();
    }
    if (path === '#/home' || path === '#/' || path === '') return pageHome();
    if (path === '#/fees' || path === '#/subjects') return pageFees();
    if (path === '#/areas') return pageAreas();
    if (path === '#/guide/teacher') return pageGuideTeacher();
    if (path === '#/guide/student') return pageGuideStudent();
    if (path === '#/process') return pageProcess();
    if (path === '#/about') return pageAbout();
    if (path === '#/promise') return pagePromise();
    if (path === '#/terms') return pageTerms();
    if (path === '#/privacy') return pagePrivacy();
    if (path === '#/request') return pageRequest();
    if (path === '#/teacher-register' || path === '#/teacher-join') return pageTeacherRegister();
    if (path === '#/lessons') return pageLessons();
    const lm = path.match(/^#\/lesson\/(\d+)$/);
    if (lm) return pageLessonDetail(lm[1]);
    if (path === '#/teachers' || /^#\/teachers\/./.test(path)) return pageTeachers();
    if (path === '#/notices') return pageNotices();
    const nm = path.match(/^#\/notice\/(\d+)$/);
    if (nm) return pageNoticeDetail(nm[1]);
    if (path === '#/faq') return pageFaq();
    if (path === '#/qna') return pageQna();
    if (path === '#/reviews') return pageReviews();
    if (path === '#/governor') return pageGovernor();
    if (path === '#/contact') return pageContact();
    if (path === '#/instruments') return pageInstruments();
    if (path === '#/musicchef') return pageMusicchef();
    if (path === '#/sitemap') return pageSitemap();
    if (path === '#/respond' || path === '#/match-report') return (window.LNMatch) ? window.LNMatch.pageRespond(currentQuery()) : pageNotFound();
    if (path === '#/deposit') return (window.LNMatch) ? window.LNMatch.pageDeposit(currentQuery()) : pageNotFound();
    if (path === '#/profile-update') return (window.LNMatch) ? window.LNMatch.pageProfile(currentQuery()) : pageNotFound();
    if (path === '#/admin') return (window.LNAdmin && window.LNAdmin.page) ? window.LNAdmin.page() : pageNotFound();
    return pageNotFound();
  }

  let lastPath = null;
  function render() {
    const v = route();
    const path = currentPath();
    /* 영문 번역은 지금 홈 화면까지 되어 있다 — 다른 화면에 들어왔을 때만 짧게 알린다 */
    const scopeNote = (I18N.lang() === 'en' && path !== '#/home' && path !== '#/' && path !== '')
      ? '<div class="lang-scope-note">' + esc(T('영문 번역은 준비 중입니다. 홈 화면은 영문으로 볼 수 있어요.')) + '</div>'
      : '';
    app.innerHTML = scopeNote + v.html;
    document.title = v.title;
    renderHeader();
    renderFooter();
    renderBottomNav();
    if (path !== lastPath) {
      window.scrollTo(0, 0);
    }
    lastPath = path;
    if (v.after) v.after();
    const activeBottom = document.querySelector('.bottom-link.active');
    if (activeBottom) activeBottom.setAttribute('aria-current', 'page');
  }

  window.addEventListener('hashchange', () => {
    closeModal();
    closeDrawer();
    render();
  });

  /* =========================================================
     방문 집계 — 공개 화면에는 아무것도 표시하지 않고 하루 1회만 기록
     · 관리자 화면(#/admin)과 자동화 브라우저(navigator.webdriver)는 세지 않는다
     · 한국 시간(Asia/Seoul) 날짜 기준, 같은 날 새로고침은 다시 세지 않는다
     · 개인정보·IP는 보내지 않고, 실패해도 화면 동작에 영향이 없도록 조용히 넘긴다
     ========================================================= */
  const VISIT_KEY = 'ln_visit_day_v1';
  function kstDateKey() {
    const n = new Date();
    const k = new Date(n.getTime() + (n.getTimezoneOffset() + 540) * 60000);
    const m = '0' + (k.getMonth() + 1);
    const d = '0' + k.getDate();
    return k.getFullYear() + '-' + m.slice(-2) + '-' + d.slice(-2);
  }
  function trackVisit() {
    if (navigator.webdriver) return;
    if (currentPath() === '#/admin') return;
    const day = kstDateKey();
    try {
      if (localStorage.getItem(VISIT_KEY) === day) return;
      localStorage.setItem(VISIT_KEY, day);
    } catch (e) { /* 저장소를 쓸 수 없으면 이번 한 번만 시도한다 */ }
    if (!API || typeof API.rpc !== 'function') return;
    API.rpc('ln_track_visit', {}).catch(() => { /* 집계 실패는 무시 */ });
  }

  /* initial */
  /* #/admin에서 로그인·로그아웃·세션 만료가 일어나면 푸터 [로그아웃] 버튼도 즉시 맞춘다 */
  if (window.LNAdmin && typeof window.LNAdmin.onSessionChange === 'function') {
    window.LNAdmin.onSessionChange(function () { renderFooter(); });
  }
  renderFooter();
  if (!location.hash) location.hash = '#/home';
  render();
  trackVisit();
})();
