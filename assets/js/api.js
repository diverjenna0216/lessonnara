/* =========================================================
   레슨나라 — Supabase 연동 (공개 조회 + 등록 RPC)
   공개 배포용: 프로젝트 URL과 publishable(anon) 키만 사용합니다.
   비밀 키(service_role)·DB 비밀번호는 이 파일에 절대 넣지 않습니다.
   ========================================================= */
window.LNApi = (function () {
  'use strict';

  const BASE = 'https://krppmcjwydgjluwnctlv.supabase.co';
  const KEY = 'sb_publishable_nj8-tZfDta3ckX9r3WtgiQ_EVoJ4B-N';
  const enc = encodeURIComponent;

  /* ---------- 코드 → 한글 라벨 (원본 ASP 폼/DB 값 대조표) ---------- */
  const SUBJECT = { 1: '피아노', 2: '클래식악기', 3: '국악', 4: '실용음악', 5: '음악이론' };

  const KIND = {
    1: { 1: '반주', 2: '오르간', 3: '피아노', 4: '실용음악피아노', 5: '재즈피아노', 6: 'CCM피아노' },
    2: {
      1: '금관', 2: '더블베이스', 3: '리코더', 4: '마린바', 5: '만돌린', 6: '바순', 7: '바이올린', 8: '비올라',
      9: '성악', 10: '오보에', 11: '오카리나', 12: '지휘', 13: '첼로', 14: '콘트라바순', 15: '클라리넷', 16: '클래식기타',
      17: '타악기', 18: '트럼본', 19: '트럼펫', 20: '팬플룻', 21: '퍼커션', 22: '플룻', 23: '하프', 24: '칼림바',
    },
    3: {
      1: '가야금', 2: '거문고', 3: '국악', 4: '단소', 5: '대금', 6: '민요', 7: '사물놀이', 8: '소금',
      9: '아쟁', 10: '장구', 11: '태평소', 12: '판소리', 13: '피리', 14: '해금',
    },
    4: {
      1: '드럼', 2: '랩', 3: '뮤지컬', 4: '미디', 5: '베이스기타', 6: '보컬', 7: '색소폰', 8: '실용음악작곡',
      9: '아코디언', 10: '우쿨렐레', 11: '일렉기타', 12: '전자바이올린', 13: '컴퓨터음악', 14: '통기타', 15: '하모니카',
    },
    5: { 1: '시창청음', 2: '작곡', 3: '재즈화성', 4: '전통화성' },
  };

  const CAREER = { 1: '1년 이하', 2: '2년 이상', 3: '3년 이상', 4: '4년 이상', 5: '5년 이상', 6: '6년 이상', 7: '7년 이상', 8: '8년 이상' };
  /* 레슨 가능한 추가 악기(선택·중복 선택) 5종 — data.js 의 D.extraInstruments 와 같은 목록·순서 */
  const EXTRA_INSTRUMENTS = ['오카리나', '칼림바', '리코더', '단소', '우쿨렐레'];
  const TEACHER_TYPE = { 1: '대학교 재학', 2: '대학교 졸업', 3: '대학원 재학', 4: '대학원 졸업', 5: '기타', 6: '휴학(대학교)' };
  const SCHOLARSHIP = { 1: '미취학 아동', 2: '초등학교 저학년', 3: '초등학교 고학년', 4: '중학교 1', 5: '중학교 2', 6: '중학교 3', 7: '고등학교 1학년', 8: '고등학교 2학년', 9: '고등학교 3학년', 10: '재수생', 11: '일반인' };
  const SCHOLARSHIP_SHORT = { 1: '미취학', 2: '초등 저학년', 3: '초등 고학년', 4: '중1', 5: '중2', 6: '중3', 7: '고1', 8: '고2', 9: '고3', 10: '재수생', 11: '성인' };
  const PURPOSE = { 1: '진학 및 입시', 2: '취미 (기초·전문)' };
  const STUDY_LEVEL = { 1: '기초', 2: '중급', 3: '상급' };
  const DAYPART = { 1: '오전', 2: '오후' };
  const LESSON_CNT = { 1: '주 1회', 2: '주 2회', 3: '주 3회', 4: '주 4회', 5: '주 5회', 6: '주 6회', 7: '주 7회' };
  const LESSON_MIN = { 1: '40분', 2: '50분', 3: '60분', 4: '70분', 5: '80분', 6: '90분', 7: '100분', 8: '110분', 9: '120분' };
  const PLACES = ['선생님 집', '학생 집', '별도의 장소(레슨실)'];
  const FORMS = ['개인레슨', '그룹레슨(2~3인)', '단체레슨(5인 이상)'];

  /* 악기 이름 → 코드 */
  const KIND_OF = {};
  Object.keys(KIND).forEach(function (s) {
    Object.keys(KIND[s]).forEach(function (k) {
      const name = KIND[s][k];
      if (!KIND_OF[name]) KIND_OF[name] = { s: Number(s), k: Number(k) };
    });
  });
  KIND_OF['클래식피아노'] = { s: 1, k: 3 };
  KIND_OF['피아노'] = { s: 1, k: 3 };

  function label(map, code) { return (code != null && map[code]) ? map[code] : ''; }
  /* 학력 표기 정리: 이관 데이터의 ‘없음·x·-·.’ 같은 빈값 표기를 걸러 낸다 (DB ln_edu_clean 과 같은 규칙) */
  const EDU_EMPTY = /^(해당없음|없음|없움|앖음|없|무|x+|×+|0+|[-.·ㅡ_]+|n\/?a)$/i;
  function eduClean(v) {
    const s = String(v == null ? '' : v).replace(/\s+/g, ' ').trim();
    return EDU_EMPTY.test(s) ? '' : s;
  }
  function subjectLabel(s) { return SUBJECT[s] || ''; }
  function kindLabel(s, k) { return (KIND[s] && KIND[s][k]) || ''; }
  function instrumentLabel(s, k) { return kindLabel(s, k) || subjectLabel(s); }
  function codesFor(name) { return KIND_OF[name] || null; }
  function kindMax(s) { return s === 1 ? 6 : s === 2 ? 24 : s === 3 ? 14 : s === 4 ? 15 : 4; }

  /* ---------- HTTP ---------- */
  function headers(extra) {
    return Object.assign({
      apikey: KEY,
      Authorization: 'Bearer ' + KEY,
      Accept: 'application/json',
    }, extra || {});
  }

  async function select(table, opts) {
    opts = opts || {};
    const params = [];
    if (opts.select) params.push('select=' + encodeURIComponent(opts.select));
    if (opts.filter) params.push(opts.filter); // 'and=...' 형태로 이미 인코딩된 문자열
    if (opts.order) params.push('order=' + opts.order);
    if (opts.limit != null) params.push('limit=' + opts.limit);
    if (opts.offset) params.push('offset=' + opts.offset);
    const h = headers(opts.count ? { Prefer: 'count=exact' } : null);
    const res = await fetch(BASE + '/rest/v1/' + table + (params.length ? '?' + params.join('&') : ''), { headers: h });
    if (!res.ok) throw new Error('HTTP ' + res.status + ' ' + table);
    const rows = await res.json();
    let total = null;
    if (opts.count) {
      const cr = res.headers.get('content-range') || '';
      const m = cr.match(/\/(\d+|\*)$/);
      if (m && m[1] !== '*') total = parseInt(m[1], 10);
    }
    return { rows: rows, total: total };
  }

  async function count(table, filter, col) {
    const res = await select(table, { select: col || '*', filter: filter, limit: 1, count: true });
    return res.total == null ? 0 : res.total;
  }

  async function rpc(fn, args) {
    const res = await fetch(BASE + '/rest/v1/rpc/' + fn, {
      method: 'POST',
      headers: headers({ 'Content-Type': 'application/json' }),
      body: JSON.stringify(args || {}),
    });
    const text = await res.text();
    let data = null;
    try { data = text ? JSON.parse(text) : null; } catch (e) { data = null; }
    if (!res.ok) {
      const err = new Error((data && (data.message || data.hint)) || ('HTTP ' + res.status));
      err.code = data && data.code;
      throw err;
    }
    return data;
  }

  /* ---------- 사진 업로드 공통 (비공개 버킷 teacher-photos) ----------
     - 경로는 uploads/<uuid32>.jpg · verify/<uuid32>.jpg 만 허용 (버킷 정책·RPC·DB CHECK 동일)
     - anon 은 업로드만 가능하고 읽기·목록·덮어쓰기는 불가. 관리자만 서명 URL 로 열람.

     2026-12-09 (v=20261209f) — 휴대폰 사진 저장 실패 대응
       예전에는 고른 사진을 그대로 올려서, ①5MB 초과(요즘 폰 사진 3~10MB)
       ②file.type 이 비어 있거나 기기·앱마다 다른 표기(image/jpg, image/heic, image/heif, 공란)
       ③세로 사진 회전(EXIF) 같은 이유로 올리기 전에 막혔다.
       → 올리기 전에 브라우저에서 한 번 디코딩해 긴 변 1600px(서류 2000px)·JPEG로 다시 만들어
         형식·용량 문제를 없앤다. 디코딩 자체가 안 되는 형식(안드로이드 크롬의 HEIC 등)만
         무엇을 하면 되는지 안내한다. */
  const MAX_UPLOAD = 5 * 1024 * 1024;      // 버킷 제한
  const TARGET_UPLOAD = 4 * 1024 * 1024;   // 압축 목표(여유 있게)
  const RAW_LIMIT = 40 * 1024 * 1024;      // 원본이 이보다 크면 처리하지 않음
  const IMG_EXT = /\.(jpe?g|png|webp|bmp|gif|heic|heif|avif)$/i;

  function isImageFile(file) {
    if (!file) return false;
    const type = String(file.type || '').toLowerCase();
    if (type.indexOf('image/') === 0) return true;
    return IMG_EXT.test(String(file.name || ''));
  }
  function photoId() {
    if (window.crypto && typeof window.crypto.randomUUID === 'function') {
      try { return window.crypto.randomUUID().replace(/-/g, ''); } catch (e) { /* 아래로 */ }
    }
    return (Date.now().toString(36) + Math.random().toString(36).slice(2) + Math.random().toString(36).slice(2))
      .replace(/[^a-zA-Z0-9]/g, '').slice(0, 32);
  }
  function photoPathFor(folder) {
    return (folder || 'uploads') + '/' + photoId() + '.jpg';
  }

  /* 사진 파일 → 캔버스에 그릴 수 있는 소스(bitmap 또는 img) */
  async function decodeImage(file) {
    if (typeof window.createImageBitmap === 'function') {
      try {
        const bmp = await window.createImageBitmap(file, { imageOrientation: 'from-image' });
        return { src: bmp, w: bmp.width, h: bmp.height, close: function () { try { bmp.close(); } catch (e) { /* noop */ } } };
      } catch (e) { /* Safari 구버전·HEIC 등 → img 로 재시도 */ }
      try {
        const bmp2 = await window.createImageBitmap(file);
        return { src: bmp2, w: bmp2.width, h: bmp2.height, close: function () { try { bmp2.close(); } catch (e) { /* noop */ } } };
      } catch (e) { /* 아래 img 시도 */ }
    }
    const url = URL.createObjectURL(file);
    try {
      const img = new Image();
      img.decoding = 'async';
      img.src = url;
      if (img.decode) {
        await img.decode();
      } else {
        await new Promise(function (resolve, reject) {
          img.onload = function () { resolve(); };
          img.onerror = function () { reject(new Error('decode')); };
        });
      }
      if (!img.naturalWidth || !img.naturalHeight) throw new Error('decode');
      return { src: img, w: img.naturalWidth, h: img.naturalHeight, close: function () { URL.revokeObjectURL(url); } };
    } catch (e) {
      URL.revokeObjectURL(url);
      throw e;
    }
  }

  function canvasToJpeg(canvas, quality) {
    return new Promise(function (resolve) {
      if (canvas.toBlob) canvas.toBlob(function (b) { resolve(b); }, 'image/jpeg', quality);
      else resolve(null);
    });
  }

  /* 사진을 읽지 못했을 때 — 기기·형식에 맞는 안내 */
  function photoDecodeError(file) {
    const type = String((file && file.type) || '').toLowerCase();
    const name = String((file && file.name) || '');
    if (type === 'image/heic' || type === 'image/heif' || /\.(heic|heif)$/i.test(name)) {
      return '아이폰 HEIC 사진은 이 브라우저에서 변환하지 못했습니다. 아이폰 [설정 > 카메라 > 포맷]에서 ‘높은 호환성’으로 바꾼 뒤 다시 찍거나, 사진을 캡처(스크린샷)해서 올려 주세요. 카카오톡으로 한 번 보낸 사진은 JPG로 저장되어 그대로 올라갑니다.';
    }
    return '사진을 읽지 못했습니다. JPG·PNG 사진으로 다시 시도해 주세요. (아이폰 HEIC 사진은 [설정 > 카메라 > 포맷 > 높은 호환성]으로 바꾸거나 스크린샷으로 올려 주세요.)';
  }

  /* 사진 1장 → 전송 가능한 JPEG Blob (긴 변 maxSide, 4MB 이하로 자동 축소) */
  async function normalizePhoto(file, maxSide, label) {
    if (!file) return null;
    label = label || '사진';
    if (file.size > RAW_LIMIT) {
      throw new Error(label + ' 용량이 너무 큽니다(40MB 초과). 다른 사진으로 다시 시도해 주세요.');
    }
    let src;
    try {
      src = await decodeImage(file);
    } catch (e) {
      throw new Error(photoDecodeError(file));
    }
    try {
      let scale = Math.min(maxSide / Math.max(src.w, src.h), 1);
      let quality = 0.86;
      let blob = null;
      for (let i = 0; i < 6; i++) {
        const w = Math.max(1, Math.round(src.w * scale));
        const h = Math.max(1, Math.round(src.h * scale));
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        ctx.fillStyle = '#ffffff';           // PNG 투명 영역은 흰색으로
        ctx.fillRect(0, 0, w, h);
        ctx.drawImage(src.src, 0, 0, w, h);
        blob = await canvasToJpeg(canvas, quality);
        if (!blob) break;
        if (blob.size <= TARGET_UPLOAD) break;
        if (quality > 0.7) quality = 0.7;
        else scale = scale * 0.8;
      }
      if (!blob) throw new Error(label + '을(를) 변환하지 못했습니다. 다른 사진으로 다시 시도해 주세요.');
      if (blob.size > MAX_UPLOAD) throw new Error(label + '을(를) 줄이지 못했습니다. 사진을 캡처(스크린샷)해서 올려 주세요.');
      return blob;
    } finally {
      try { src.close(); } catch (e) { /* noop */ }
    }
  }

  async function postPhoto(path, blob, label) {
    const res = await fetch(BASE + '/storage/v1/object/teacher-photos/' + path, {
      method: 'POST',
      headers: { apikey: KEY, Authorization: 'Bearer ' + KEY, 'Content-Type': 'image/jpeg', 'x-upsert': 'false' },
      body: blob,
    });
    if (!res.ok) {
      let msg = '';
      try { const j = await res.json(); msg = j.message || j.error || ''; } catch (e) { /* ignore */ }
      throw new Error(label + '을(를) 올리지 못했습니다.' + (msg ? ' (' + msg + ')' : '') + ' 잠시 후 다시 시도해 주세요.');
    }
    return path;
  }

  async function uploadTeacherPhoto(file) {
    if (!file) return null;
    if (!isImageFile(file)) throw new Error('프로필 사진은 JPG·PNG 사진 파일만 올릴 수 있습니다.');
    const blob = await normalizePhoto(file, 1600, '프로필 사진');
    return postPhoto(photoPathFor('uploads'), blob, '프로필 사진');
  }
  /* Step 2 전공 인증 서류 사진 — 같은 비공개 버킷의 verify/ 경로(관리자만 서명 URL로 열람) */
  async function uploadVerifyPhoto(file) {
    if (!file) return null;
    if (!isImageFile(file)) throw new Error('인증 서류는 JPG·PNG 사진 파일만 올릴 수 있습니다.');
    const blob = await normalizePhoto(file, 2000, '인증 서류 사진');
    return postPhoto(photoPathFor('verify'), blob, '인증 서류 사진');
  }

  /* ---------- 조회 컬럼 ---------- */
  /* 공개 화면은 학교명 미노출 — 뷰도 school/grad_school 을 NULL 로 내려주지만 컬럼 자체는 요청하지 않는다 */
  const TEACHER_LIST_SELECT = 'teacher_no,name_masked,sex,sido,sigungu,lesson_area,subject_code_1,subject_code_2,subject_kind_code_1,subject_kind_code_2,reg_date,instrument_name,is_verified,school_major,grad_major,extra_instruments';
  const TEACHER_FULL_SELECT = TEACHER_LIST_SELECT;
  const LESSON_LIST_SELECT = 'lesson_no,title,writer_masked,sido,sigungu,subject_code_1,subject_kind_code_1,subject_code_2,subject_kind_code_2,scholarship_code,comment_count,web_apply_count,lesson_cnt,lesson_min,hope_day,reg_date,stage';
  const LESSON_FULL_SELECT = LESSON_LIST_SELECT + ',hope_place,hope_place_etc,lesson_form,start_type,start_hour,end_type,end_hour,study_level,contact_time';

  /* ---------- PostgREST 필터식 ---------- */
  function clean(v) {
    return String(v == null ? '' : v).replace(/[(),*"\\%]/g, ' ').replace(/\s+/g, ' ').trim();
  }
  /* 값은 식 안에 그대로 쓰고, 식 전체를 한 번만 URL 인코딩한다 */
  function ilike(col, value) { return col + '.ilike.*' + clean(value) + '*'; }
  function eq(col, value) { return col + '.eq.' + String(value == null ? '' : value).trim(); }
  function inList(col, values) { return col + '.in.(' + values.join(',') + ')'; }
  const exOr = (items) => 'or(' + items.join(',') + ')';
  const exAnd = (items) => 'and(' + items.join(',') + ')';
  const topAnd = (items) => (items.length ? 'and=' + enc('(' + items.join(',') + ')') : '');

  /* 과목·악기 필터식 (공개 뷰에는 자기소개·전공 텍스트가 없어 코드 기준으로만 매칭) */
  function subjectFilters(chip) {
    if (!chip) return [];
    if (chip === '클래식피아노') return [eq('subject_code_1', 1), 'subject_kind_code_1.lte.3'];
    if (chip === '실용음악피아노') return [eq('subject_code_1', 1), inList('subject_kind_code_1', [4, 5, 6])];
    const code = { '클래식악기': 2, '국악': 3, '실용음악': 4, '음악이론': 5 }[chip];
    if (!code) return [];
    return [exOr([eq('subject_code_1', code), eq('subject_code_2', code)])];
  }

  /* 악기 → 필터식 배열 (과목1/과목2 어느 쪽이든)
     추가 악기 5종(오카리나·칼림바·리코더·단소·우쿨렐레)은 세부 전공으로 등록되지 않은 경우가 많아
     공개 뷰의 extra_instruments_text(배열을 ', ' 로 이은 글자)까지 함께 매칭한다. */
  function extraInstrumentFilter(name) {
    return EXTRA_INSTRUMENTS.indexOf(name) >= 0 ? ilike('extra_instruments_text', name) : null;
  }

  function instrumentFilters(name) {
    if (!name) return [];
    const extra = extraInstrumentFilter(name);
    if (name === '칼림바') return [exOr(extra ? [ilike('instrument_name', '칼림바'), extra] : [ilike('instrument_name', '칼림바')])];
    if (name === '실용음악피아노') return subjectFilters('실용음악피아노');
    if (name === '클래식피아노' || name === '피아노') return subjectFilters('클래식피아노');
    const c = codesFor(name);
    if (!c) return [exOr(extra ? [ilike('instrument_name', name), extra] : [ilike('instrument_name', name)])];
    const items = [
      exAnd([eq('subject_code_1', c.s), eq('subject_kind_code_1', c.k)]),
      exAnd([eq('subject_code_2', c.s), eq('subject_kind_code_2', c.k)]),
    ];
    if (extra) items.push(extra);
    return [exOr(items)];
  }

  /* ---------- 응답 → 화면 모델 ---------- */
  function fmtDate(v) { return v ? String(v).slice(0, 10) : ''; }
  function parseNames(v) {
    if (!v) return {};
    try { return typeof v === 'string' ? JSON.parse(v) : v; } catch (e) { return {}; }
  }

  function groupLabel(s, k) {
    if (s === 1) return (k != null && k >= 4) ? '실용음악피아노' : '클래식피아노';
    return SUBJECT[s] || '';
  }

  function teacherFromRow(r, D) {
    const subject = r.instrument_name || instrumentLabel(r.subject_code_1, r.subject_kind_code_1) || subjectLabel(r.subject_code_1) || '과목 미기재';
    const group = groupLabel(r.subject_code_1, r.subject_kind_code_1);
    const tags = [subject];
    if (group && tags.indexOf(group) < 0) tags.push(group);
    if (r.instrument_name) {
      const c = codesFor(r.instrument_name);
      const kl = c ? kindLabel(c.s, c.k) : '';
      if (kl && tags.indexOf(kl) < 0) tags.push(kl);
    }
    const areaText = r.lesson_area || '';
    return {
      id: r.teacher_no,
      name: r.name_masked,
      gender: r.sex === 1 ? 'M' : 'F',
      subject: subject,
      subjectGroup: group,
      instruments: tags,
      area: areaText,
      areaGroups: (D && D.parseAreas) ? D.parseAreas(areaText) : [],
      date: fmtDate(r.reg_date),
      sido: r.sido || '',
      gu: r.sigungu || '',
      verified: r.is_verified === true,
      extraInstruments: Array.isArray(r.extra_instruments) ? r.extra_instruments.slice() : [],
      school: '',          /* 공개 화면에서는 학교명을 받지 않는다 */
      major: r.school_major || '',
      gradSchool: '',      /* 공개 화면에서는 학교명을 받지 않는다 */
      gradMajor: r.grad_major || '',
      raw: r,
    };
  }

  function lessonFromRow(r, D) {
    const names = parseNames(r.subject_names);
    const instr = names.subject_name1 || instrumentLabel(r.subject_code_1, r.subject_kind_code_1) || '레슨';
    const instr2 = names.subject_name2 || (r.subject_code_2 ? instrumentLabel(r.subject_code_2, r.subject_kind_code_2) : '');
    return {
      id: r.lesson_no,
      title: r.title,
      writer: r.writer_masked,
      instrument: instr,
      instrument2: instr2,
      subjectGroup: subjectLabel(r.subject_code_1),
      region: [r.sido, r.sigungu].filter(Boolean).join(' ') || '지역 미기재',
      age: label(SCHOLARSHIP_SHORT, r.scholarship_code) || '학년 미기재',
      date: fmtDate(r.reg_date),
      status: r.stage || '',
      comments: (r.comment_count || 0) + (r.web_apply_count || 0),
      webApplies: r.web_apply_count || 0,
      cnt: r.lesson_cnt,
      min: r.lesson_min,
      days: r.hope_day || '',
      raw: r,
    };
  }

  /* =========================================================
     2026-12-13 (v=20261213a) — 공지사항 ln_notices
     · 공개 읽기: anon 키로 공개된 공지만 (RLS: is_published)
     · 관리자 쓰기: 로그인 액세스 토큰을 Authorization 으로 넘긴다
       (RLS: is_lessonnara_admin() — anon 은 INSERT/UPDATE/DELETE 권한 자체가 없다)
     · 조회수는 ln_notice_hit(id) RPC 로만 +1
     ========================================================= */
  const NOTICE_SELECT = 'id,cat,title,date,hits,body,is_published,sort_no,created_at,updated_at';

  /* DB 행 → 화면 모델. body 는 줄바꿈으로 나눈 문단 배열(예전 data.js 의 body 배열과 같은 모양) */
  function noticeFromRow(r) {
    const raw = String(r.body == null ? '' : r.body).replace(/\r\n?/g, '\n');
    return {
      id: r.id,
      cat: r.cat || '',
      title: r.title || '',
      date: r.date ? String(r.date).slice(0, 10) : '',
      hits: Number(r.hits || 0),
      body: raw.split('\n').map((line) => line.trim()).filter((line) => line.length > 0),
      published: r.is_published !== false,
      sortNo: r.sort_no == null ? null : Number(r.sort_no),
      createdAt: r.created_at || '',
      updatedAt: r.updated_at || '',
      raw: r,
    };
  }

  /* 공개 목록 — 공개된 공지만, sort_no 큰 값이 위(새 공지가 맨 위) */
  async function noticeList() {
    const res = await select('ln_notices', {
      select: NOTICE_SELECT,
      filter: 'is_published=eq.true',
      order: 'sort_no.desc,id.desc',
    });
    return res.rows.map(noticeFromRow);
  }

  /* 공개 단건 — 없거나 비공개면 null */
  async function noticeGet(id) {
    const safe = String(id == null ? '' : id).replace(/[^0-9]/g, '');
    if (!safe) return null;
    const res = await select('ln_notices', {
      select: NOTICE_SELECT,
      filter: 'is_published=eq.true&id=eq.' + safe,
      limit: 1,
    });
    return res.rows.length ? noticeFromRow(res.rows[0]) : null;
  }

  /* 조회수 +1 — 실패해도 화면 동작에는 영향이 없도록 호출부에서 조용히 넘긴다 */
  function noticeHit(id) { return rpc('ln_notice_hit', { p_id: Number(id) }); }

  /* ---------- 관리자 CRUD (액세스 토큰 필요) ---------- */
  async function noticeRequest(token, method, query, body) {
    const res = await fetch(BASE + '/rest/v1/ln_notices' + (query || ''), {
      method: method,
      headers: {
        apikey: KEY,
        Authorization: 'Bearer ' + (token || KEY),
        Accept: 'application/json',
        'Content-Type': 'application/json',
        Prefer: 'return=representation',
      },
      body: body ? JSON.stringify(body) : undefined,
    });
    const text = await res.text();
    let data = null;
    try { data = text ? JSON.parse(text) : null; } catch (e) { data = null; }
    if (!res.ok) {
      const err = new Error((data && (data.message || data.hint)) || ('HTTP ' + res.status));
      err.status = res.status;
      err.code = data && data.code;
      throw err;
    }
    return Array.isArray(data) ? data.map(noticeFromRow) : data;
  }

  /* 관리자 목록 — 비공개 공지까지 모두 */
  function noticeAdminList(token) {
    return noticeRequest(token, 'GET', '?select=' + NOTICE_SELECT + '&order=sort_no.desc,id.desc');
  }
  /* 새 공지 — id·sort_no 는 DB 가 정한다(새 번호, 맨 위) */
  function noticeCreate(token, n) {
    return noticeRequest(token, 'POST', '', {
      cat: n.cat, title: n.title, date: n.date, body: n.body, is_published: n.published !== false,
    });
  }
  function noticeUpdate(token, id, n) {
    const patch = { cat: n.cat, title: n.title, date: n.date, body: n.body, is_published: n.published !== false };
    return noticeRequest(token, 'PATCH', '?id=eq.' + Number(id), patch);
  }
  function noticeSetPublished(token, id, on) {
    return noticeRequest(token, 'PATCH', '?id=eq.' + Number(id), { is_published: on === true });
  }
  function noticeDelete(token, id) {
    return noticeRequest(token, 'DELETE', '?id=eq.' + Number(id));
  }

  return {
    BASE: BASE, KEY: KEY, select: select, count: count, rpc: rpc,
    NOTICE_SELECT: NOTICE_SELECT, noticeFromRow: noticeFromRow,
    noticeList: noticeList, noticeGet: noticeGet, noticeHit: noticeHit,
    noticeAdminList: noticeAdminList, noticeCreate: noticeCreate, noticeUpdate: noticeUpdate,
    noticeSetPublished: noticeSetPublished, noticeDelete: noticeDelete,
    SUBJECT: SUBJECT, KIND: KIND, CAREER: CAREER, TEACHER_TYPE: TEACHER_TYPE,
    SCHOLARSHIP: SCHOLARSHIP, SCHOLARSHIP_SHORT: SCHOLARSHIP_SHORT, PURPOSE: PURPOSE,
    STUDY_LEVEL: STUDY_LEVEL, DAYPART: DAYPART, LESSON_CNT: LESSON_CNT, LESSON_MIN: LESSON_MIN,
    PLACES: PLACES, FORMS: FORMS,
    label: label, subjectLabel: subjectLabel, kindLabel: kindLabel, instrumentLabel: instrumentLabel, groupLabel: groupLabel,
    codesFor: codesFor, kindMax: kindMax,
    TEACHER_LIST_SELECT: TEACHER_LIST_SELECT, TEACHER_FULL_SELECT: TEACHER_FULL_SELECT,
    LESSON_LIST_SELECT: LESSON_LIST_SELECT, LESSON_FULL_SELECT: LESSON_FULL_SELECT,
    clean: clean, ilike: ilike, eq: eq, inList: inList, topAnd: topAnd, exOr: exOr, exAnd: exAnd,
    subjectFilters: subjectFilters, instrumentFilters: instrumentFilters, EXTRA_INSTRUMENTS: EXTRA_INSTRUMENTS,
    teacherFromRow: teacherFromRow, lessonFromRow: lessonFromRow, fmtDate: fmtDate, parseNames: parseNames, eduClean: eduClean,
    uploadTeacherPhoto: uploadTeacherPhoto,
    uploadVerifyPhoto: uploadVerifyPhoto,
  };
})();
