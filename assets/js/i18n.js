/* =========================================================
   레슨나라 — KO/EN 전환 (i18n)
   · 원문(한국어)을 키로 쓰는 사전 방식이라 app.js에서 T('한국어')만 감싸면 된다.
   · 사전에 없는 문장은 한국어 그대로 나온다(빠뜨린 곳이 있어도 화면이 깨지지 않음).
   · 선택 언어는 localStorage에 남는다.
   ========================================================= */
(function () {
  'use strict';

  const KEY = 'ln_lang_v1';

  /* ---------------- 한국어 원문 → 영어 ---------------- */
  const EN = {
    /* ---- 공통 내비게이션 ---- */
    '레슨안내': 'Lessons',
    '사용안내': 'Guide',
    '레슨신청': 'Request',
    '레슨나라선생님': 'Teachers',
    '고객지원': 'Support',
    '레슨나라': 'About',
    '과목안내 및 레슨비': 'Subjects & Fees',
    '레슨가능지역': 'Service Areas',
    '선생님안내': 'For Teachers',
    '학생안내': 'For Students',
    '연결절차': 'How It Works',
    '레슨신청 (학생·학부모)': 'Request a Lesson',
    '선생님 등록': 'Join as Teacher',
    '새로 들어온 레슨': 'Open Lessons',
    '공지사항': 'Notices',
    '자주 묻는 질문': 'FAQ',
    '광고 및 제휴문의': 'Partnerships',
    '악기구입안내': 'Instruments',
    '지사개설안내': 'Branch Program',
    '인사말': 'About Us',
    '레슨나라 약속': 'Our Promise',
    '홈': 'Home',
    '전체메뉴': 'Menu',
    '사이트맵': 'Sitemap',
    '선생님 이용약관': 'Teacher Terms',
    '바로가기': 'Shortcuts',
    '전체 메뉴': 'Menu',
    '주 메뉴': 'Main menu',
    '레슨나라 홈': 'Lessonnara home',
    '전국 음악 방문레슨': 'Music lessons at home',
    '모바일 주요 메뉴': 'Mobile menu',
    '레슨 찾기': 'Find lessons',
    '선생님 찾기': 'Find teachers',
    '이용 안내': 'Guide',
    '회사 소개': 'About',
    '레슨신청하기': 'Request a lesson',

    /* ---- 헤더 ---- */
    '레슨 신청': 'Request',
    '전체 메뉴 열기': 'Open menu',
    '메뉴 닫기': 'Close menu',
    '언어 선택': 'Language',

    /* ---- 히어로 ---- */
    '{n}년째 전국 1:1 방문레슨': '{n} years of 1:1 home lessons',
    '가장 편안한 공간에서<br>음악을 배우는 일': 'Learning music<br>in the space you love',
    '레슨나라는 {n}년째 이어온 1:1 방문레슨 매칭 서비스로<br>학생과 선생님 모두의 일상을 더 특별하게 만듭니다.':
      'Lessonnara has matched students with vetted teachers for {n} years — lessons that come to your home.',
    '레슨 신청하기': 'Request a lesson',
    '선생님 등록하기': 'Join as a teacher',
    '전담 매니저가 성향과 목표에 맞는 선생님을 직접 배정하고, 15분 무료 방문상담 후 만족하실 때 수업을 시작합니다.':
      'A dedicated manager assigns the teacher who fits your child, and lessons begin only after a free 15-minute visit.',
    '따뜻한 햇살이 드는 거실, 안락의자와 악보대가 놓인 편안한 홈 레슨 공간': 'A sunlit living room set up for lessons at home',

    /* ---- 01·02·03 약속 ---- */
    '전담 매니저 1:1 케어': 'Dedicated 1:1 care',
    '레슨 상담부터 수업 진행까지<br>전담 매니저가 1:1로 세심하게 케어해요.': 'From the first call to every lesson,<br>one manager looks after you.',
    '15분 무료 방문상담': 'Free 15-min visit',
    '레슨 연결 전, 선생님과 직접 전화상담과 무료방문 상담 진행 후 결정할 수 있어요.': 'Before lessons begin, you can talk with the teacher by phone and have a free visit, then decide.',
    '12월 첫 달 1만 원 지원': '₩10,000 off in December',
    '12월에 레슨을 시작하면<br>첫 달 수업료 1만 원을 지원해 드려요.': 'Start lessons in December<br>and we take ₩10,000 off the first month.',
    /* 2027-01-01 이후 12월 이벤트가 끝나면 03번 약속 자리에 나오는 기본 문구 */
    '첫 달 안심결제': 'First month, paid safely',
    '첫 달 레슨비는 레슨나라로 안전하게 결제하고,<br>첫 수업 확인 후 선생님께 정산해 드려요.':
      'Pay the first month safely to Lessonnara,<br>and we settle with your teacher after the first lesson.',

    /* ---- 선생님 섹션 ---- */
    'OUR TEACHERS': 'OUR TEACHERS',
    '함께하는 전공 선생님': 'Teachers who majored in music',
    '전공과 교육 경력을 깐깐히 검증한 선생님과 함께합니다.': 'Every teacher is screened for major and teaching experience.',
    '전체 선생님': 'All teachers',
    '전공 인증 배지 운영': 'Verified major badge',
    '선생님 프로필을 불러오는 중…': 'Loading teacher profiles…',
    '✓ 인증 선생님': '✓ Verified',
    ' 선생님': '',
    '대학 ': 'B.A. ',
    '대학원 ': 'M.A. ',
    '추가 악기: ': 'Also teaches: ',
    ' 레슨 가능: ': 'Available in: ',
    '지역 협의': 'Region to be agreed',
    '전체': 'all',

    /* ---- 레슨 목록 ---- */
    'OUR LESSONS': 'OUR LESSONS',
    '지금 열려 있는 레슨': 'Lessons open now',
    '선생님들은 원하는 레슨에 지원할 수 있습니다.': 'Teachers can apply to the lessons they want.',
    '전체 레슨 보기': 'All lessons',
    '레슨 목록을 불러오는 중…': 'Loading lessons…',
    '등록된 레슨이 없습니다.': 'No lessons yet.',
    '레슨': 'Lesson',
    '학생': 'Student',
    '상태': 'Status',
    '지원': 'Applied',
    '지원 ': 'Applied ',
    ' 레슨': ' lesson',
    '모집중': 'Recruiting',
    '상담 진행': 'In consultation',
    '매칭 조율 중': 'Matching',
    '방문상담 예정': 'Visit scheduled',
    '수업 시작': 'In lessons',
    '매칭완료': 'Matched',
    '마감': 'Closed',
    '성인': 'Adult',

    /* ---- 12월 혜택 ---- */
    '12월 개편 기념': 'DECEMBER RENEWAL',
    '12월 개편 혜택': 'December benefits',
    '12월 한 달 동안 레슨을 신청하시면 특별한 혜택을 드립니다.': 'Start in December and we add a little extra.',
    '첫 달 레슨비 1만 원 지원': '₩10,000 off the first month',
    '12월 중 신청 후 정규 수업을 시작하면': 'When a regular lesson starts in December',
    '동반 신청 두 번째 분 2만 원 지원': '₩20,000 for a second student',
    '가족·친구와 함께 신청할 때': 'When you apply together with family or a friend',
    '선생님 등록 수수료 50% → 40%': 'Teacher fee 50% → 40%',
    '12월 내 등록·인증 완료 시': 'For teachers who register and verify in December',
    '이벤트 기간': 'Event period',
    '평일 10:00 ~ 17:00': 'Weekdays 10:00 – 17:00',
    '주말·공휴일 휴무': 'Closed weekends and holidays',

    /* ---- 인라인 신청 폼 ---- */
    '레슨을 요청해 주세요': 'Tell us about the lesson',
    '전담 매니저가 확인 후 연락드립니다.': 'A manager will get back to you shortly.',
    '이름': 'Name',
    '성별': 'Gender',
    '출생연도': 'Birth year',
    '연락처 (휴대폰 번호)': 'Phone number',
    '수강생 이름': 'Student name',
    '남자': 'Male',
    '여자': 'Female',
    '다음 →': 'Next →',
    '다음': 'Next',
    '← 이전': '← Back',
    '다시 쓰기': 'Reset',
    '레슨신청 접수하기': 'Submit request',
    '입력한 내용은 이 자리에서 신청서 2단계로 그대로 이어지고, 사이트에는 공개되지 않습니다.':
      'Your details carry over to step 2 right here, and are never shown publicly.',

    /* ---- 신청서 단계 ---- */
    '레슨 장소와 과목': 'Place & subject',
    '연락·장소·과목': 'Contact & place',
    '수업 조건·의': 'Details & consent',
    '수정': 'Edit',
    '주 {n}회': '{n}× a week',
    '{n}분': '{n} min',
    '레슨횟수를 선택해주세요.': 'Please choose how often lessons run.',
    '수업시간을 선택해주세요.': 'Please choose a lesson length.',
    '희망 레슨시간을 선택해주세요.': 'Please choose a preferred time.',
    '12월 개편 기념 이벤트': 'December renewal event',
    '<b>12월 중 레슨 신청 후 정규 수업을 시작하면 첫 달 레슨비 1만 원</b>을 지원합니다. 가족·친구와 <b>동반 신청</b>하면 두 번째 분 첫 달 레슨비는 <b>2만 원</b> 지원.':
      '<b>₩10,000 off your first month</b> when a regular lesson starts in December. Apply with family or a friend and the second student gets <b>₩20,000</b>.',
    '<b>12월 내 등록 + 학력 인증</b> 완료 시 신규 매칭 1순위 추천과 ‘✓ 인증 선생님’ 배지를 우선 부여합니다. 전공자 친구를 추천하면 추천인·친구 모두 <b>첫 매칭 수수료 50% → 40%</b>.':
      'Register and verify your major in December to get first priority matching and the ‘✓ Verified’ badge. Refer a fellow music graduate and both of you pay <b>40% instead of 50%</b> on the first match.',
    '수업 조건': 'Lesson details',
    '신청자 정보': 'Your details',
    '10초면 끝나는 신청자 정보입니다. 다음 단계에서 레슨 장소와 과목을 고릅니다.':
      'Takes ten seconds. Next you choose the place and the instrument.',
    '입력한 내용은 그대로 남아 있어요. [← 이전]으로 언제든 고칠 수 있습니다.':
      'Nothing is lost — use [← Back] to change anything.',
    '학부모님이 대리 신청하시는 경우, 레슨을 받을 <b>학생(자녀)</b>의 정보를 적어주세요.':
      'If you are applying for your child, please enter the <b>student\'s</b> details.',
    '이름을 입력해주세요.': 'Please enter a name.',
    '성별을 선택해주세요.': 'Please choose a gender.',
    '출생연도를 선택해주세요.': 'Please choose a birth year.',
    '연락처': 'Phone',
    '휴대폰 번호 형식을 확인해주세요. (예: 010-0000-0000)': 'Please check the phone number. (e.g. 010-0000-0000)',
    '레슨 안내는 이 번호로 연락드립니다. 사이트에는 공개되지 않아요.': 'We contact you on this number. It is never shown publicly.',
    '카카오톡 아이디': 'KakaoTalk ID',
    '선택 입력 · 예: jenna_mom': 'Optional · e.g. jenna_mom',
    '매니저가 카카오톡 메시지로 연락드립니다': 'Your manager can message you on KakaoTalk',
    '카카오톡으로 안내받으시려면 아이디를 적어주세요. 사이트에는 공개되지 않아요.':
      'Add your ID if you prefer KakaoTalk. It is never shown publicly.',
    '레슨받을 장소 주소': 'Lesson address',
    '우편번호': 'Postcode',
    '우편번호 검색': 'Find postcode',
    '도로명 주소': 'Street address',
    '상세주소 (동·호수)': 'Detail (building, unit)',
    '우편번호와 도로명 주소를 입력해주세요.': 'Please enter the postcode and street address.',
    '‘우편번호 검색’을 누르면 주소 검색창이 열리고, 선택하면 우편번호와 기본주소가 자동 입력됩니다. 검색이 안 되면 직접 입력해도 됩니다.':
      'Press “Find postcode” to search; the postcode and address fill in automatically. You can also type them in.',
    '희망레슨과목': 'Instrument',
    '희망레슨과목 2 (선택)': 'Second instrument (optional)',
    '희망레슨과목을 선택해주세요.': 'Please choose an instrument.',
    '추가 악기': 'Additional instrument',
    '레슨횟수': 'Lessons per week',
    '수업시간': 'Lesson length',
    '선택': 'Select',
    '원하는 요일': 'Preferred days',
    '원하는 요일을 하나 이상 선택해주세요.': 'Please pick at least one day.',
    '희망 레슨시간': 'Preferred time',
    '연락가능시간대': 'Best time to call',
    '예: 평일 오후 / 오후 3시 이후 / 상관없음': 'e.g. weekday afternoons / after 3pm / anytime',
    '연락가능시간대를 입력해주세요.': 'Please enter a time to call.',
    '희망사항 (선생님께 바라는 점)': 'Anything else for the teacher',
    '희망사항': 'Notes',
    '선택 입력 · 예: 아이가 처음 배우는 거라 천천히 알려주셨으면 합니다. 집에 업라이트 피아노가 있습니다.':
      'Optional · e.g. our child is a beginner, please go slowly. We have an upright piano at home.',
    '적지 않으셔도 접수됩니다. 가족·친구와 함께 신청하시면 이곳에 함께 적어 주세요.':
      'Optional. If you apply together with family or a friend, mention it here.',
    '적지 않으셔도 접수됩니다.': 'Optional — you can leave this blank.',
    '레슨 연결을 위한 개인정보 수집·이용에 동의합니다. (이름, 성별·출생연도, 연락처, 주소, 레슨 정보)':
      'I agree to the collection and use of my details for lesson matching (name, gender and birth year, contact, address, lesson details).',
    '개인정보 수집 동의': 'Privacy consent',
    '접수 내용은 레슨나라 데이터베이스에 안전하게 저장되고, 새로 들어온 레슨 게시판(마스킹 처리)에 바로 등록됩니다. 조건에 맞는 선생님들께는 매니저가 연락드립니다.':
      'Your request is stored securely and posted to the open-lessons board with names masked. Your manager contacts matching teachers.',
    '오전 9시~12시': '9am–12pm',
    '오후 1시~3시': '1pm–3pm',
    '오후 3시~6시': '3pm–6pm',
    '오후 6시~9시': '6pm–9pm',
    '저녁 9시 이후': 'After 9pm',
    '시간 협의': 'Flexible',
    '입력하지 않았거나 형식이 맞지 않는 항목이 있습니다.': 'Some fields are missing or in the wrong format.',
    '월': 'Mon', '화': 'Tue', '수': 'Wed', '목': 'Thu', '금': 'Fri', '토': 'Sat', '일': 'Sun',

    /* ---- 푸터 ---- */
    '피아노·클래식악기·국악·실용음악·음악이론, 전국 어디나 방문하는 음악레슨 매칭. 2014년부터 선생님과 학생의 입장에서 연결해 왔습니다.':
      'Piano, classical instruments, Korean traditional music, contemporary music and theory — home music lessons matched nationwide since 2014.',
    '상호': 'Company',
    '대표자': 'CEO',
    '사업자등록번호': 'Business No.',
    '카카오톡 아이디': 'KakaoTalk ID',
    '이메일': 'Email',
    '상담시간': 'Hours',
    '평일': 'Weekdays',
    '관리자': 'Admin',
    '로그아웃': 'Log out',
    '로그아웃되었습니다.': 'Logged out.',
    '카카오톡': 'KakaoTalk',

    /* ---- 직거래 방지 필수 동의 (2026-12-25) ---- */
    '첫 달 정상 횟수 기준, 12개월 내 개별 직거래 금지': 'No private direct arrangements for 12 months (based on the first month\'s standard lesson count)',
    '첫 달 정상 횟수 기준, 12개월 내 개별 직거래 금지에 동의해주세요.': 'Please agree to no private direct arrangements for 12 months (based on the first month\'s standard lesson count).',
    '첫 달 레슨비가 레슨나라를 통해 결제·정산되는 레슨을 기준으로, 첫 달 정상 횟수 기준 12개월 내에는 학부모님·학생과 개별 직거래하지 않습니다.': 'Applies to lessons whose first-month fee is paid and settled through Lessonnara: for 12 months from the first month\'s standard lesson count, you do not arrange lessons privately with the parent or student.',

    /* ---- 영문 번역 안내 ---- */
    '영문 번역은 준비 중입니다. 홈 화면은 영문으로 볼 수 있어요.':
      'English is being added — the home page is already available in English.',
  };

  /* ---------------- 로마자 표기 ---------------- */
  const CHO = ['g', 'kk', 'n', 'd', 'tt', 'r', 'm', 'b', 'pp', 's', 'ss', '', 'j', 'jj', 'ch', 'k', 't', 'p', 'h'];
  const JUNG = ['a', 'ae', 'ya', 'yae', 'eo', 'e', 'yeo', 'ye', 'o', 'wa', 'wae', 'oe', 'yo', 'u', 'wo', 'we', 'wi', 'yu', 'eu', 'ui', 'i'];
  const JONG = ['', 'k', 'k', 'ks', 'n', 'nj', 'nh', 't', 'l', 'lk', 'lm', 'lb', 'ls', 'lt', 'lp', 'lh', 'm', 'p', 'ps', 't', 't', 'ng', 't', 't', 'k', 't', 'p', 'h'];

  function romanize(str) {
    let out = '';
    String(str == null ? '' : str).split('').forEach((ch) => {
      const c = ch.charCodeAt(0);
      if (c >= 0xAC00 && c <= 0xD7A3) {
        const i = c - 0xAC00;
        out += CHO[Math.floor(i / 588)] + JUNG[Math.floor((i % 588) / 28)] + JONG[i % 28];
      } else {
        out += ch;
      }
    });
    return out;
  }
  const cap = (s) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : s);

  const SIDO = {
    '서울': 'Seoul', '부산': 'Busan', '대구': 'Daegu', '인천': 'Incheon', '광주': 'Gwangju',
    '대전': 'Daejeon', '울산': 'Ulsan', '세종': 'Sejong', '경기': 'Gyeonggi', '경기도': 'Gyeonggi-do',
    '강원': 'Gangwon', '충북': 'Chungbuk', '충남': 'Chungnam', '전북': 'Jeonbuk', '전남': 'Jeonnam',
    '경북': 'Gyeongbuk', '경남': 'Gyeongnam', '제주': 'Jeju', '전국': 'Nationwide',
  };

  function place(tok) {
    const s = String(tok).trim();
    if (!s) return '';
    if (SIDO[s]) return SIDO[s];
    const m = s.match(/^(.*?)(구|시|군|도|동|읍|면)$/);
    if (m && m[1]) return cap(romanize(m[1])) + '-' + romanize(m[2]);
    return cap(romanize(s));
  }

  const INSTRUMENTS = {
    '피아노': 'Piano', '바이올린': 'Violin', '비올라': 'Viola', '첼로': 'Cello', '더블베이스': 'Double bass',
    '플룻': 'Flute', '플루트': 'Flute', '클라리넷': 'Clarinet', '색소폰': 'Saxophone', '오보에': 'Oboe',
    '바순': 'Bassoon', '호른': 'Horn', '트럼펫': 'Trumpet', '트롬본': 'Trombone', '튜바': 'Tuba',
    '성악': 'Vocal', '보컬': 'Vocal', '실용음악': 'Contemporary music', '드럼': 'Drums', '기타': 'Guitar',
    '베이스': 'Bass', '우쿨렐레': 'Ukulele', '칼림바': 'Kalimba', '오카리나': 'Ocarina', '리코더': 'Recorder',
    '단소': 'Danso', '가야금': 'Gayageum', '거문고': 'Geomungo', '해금': 'Haegeum', '대금': 'Daegeum',
    '아쟁': 'Ajaeng', '판소리': 'Pansori', '장구': 'Janggu', '국악': 'Korean traditional', '음악이론': 'Music theory',
    '작곡': 'Composition', '미디': 'MIDI', '재즈': 'Jazz', '뮤지컬': 'Musical', '클래식악기': 'Classical instrument',
    '반주': 'Accompaniment', '오르간': 'Organ', '하모니카': 'Harmonica', '만돌린': 'Mandolin',
    /* DB에 붙어서 들어오는 복합 표기 */
    '실용음악피아노': 'Contemporary piano', '클래식피아노': 'Classical piano', '실용피아노': 'Contemporary piano',
    '실용보컬': 'Contemporary vocal', '클래식기타': 'Classical guitar', '실용기타': 'Electric guitar',
    '관현악과': 'Orchestral instruments', '관현악': 'Orchestral music', '피아노과': 'Piano',
    '성악과': 'Vocal', '작곡과': 'Composition', '국악과': 'Korean traditional music',
    '음악교육과': 'Music education', '음악교육': 'Music education', '기악과': 'Instrumental music',
    '교회음악과': 'Church music', '뮤지컬과': 'Musical theatre',
  };

  const INSTR_KEYS = Object.keys(INSTRUMENTS).sort((a, b) => b.length - a.length);

  function term(k) {
    if (!k) return '';
    if (INSTRUMENTS[k]) return INSTRUMENTS[k];
    if (k === '등') return 'etc.';
    if (k === '외') return 'and others';
    /* 긴 이름부터 앞에서 붙는지 본다 — '실용음악피아노' 같은 DB 복합 표기 대응 */
    for (let i = 0; i < INSTR_KEYS.length; i += 1) {
      const key = INSTR_KEYS[i];
      if (key.length >= 2 && k.indexOf(key) === 0) {
        const rest = k.slice(key.length);
        const head = INSTRUMENTS[key];
        const tail = term(rest);
        return tail ? head + ' ' + tail.charAt(0).toLowerCase() + tail.slice(1) : head;
      }
    }
    return k;
  }

  function instrument(text) {
    if (lang !== 'en') return text;
    return String(text == null ? '' : text).split(/(\s*·\s*|\s*,\s*|\s*\/\s*|\s+-\s+)/).map((tok) => {
      const k = tok.trim();
      if (!k || /^[·,\/-]$/.test(k)) return tok;
      return term(k);
    }).join('');
  }

  const AGES = {
    '성인': 'Adult', '유아': 'Preschool', '미취학': 'Preschool',
    '초등 저학년': 'Lower elementary', '초등 고학년': 'Upper elementary',
    '초등': 'Elementary', '중등': 'Middle school', '중학교': 'Middle school',
    '고등': 'High school', '고등학교': 'High school', '대학생': 'University',
    '주부': 'Homemaker', '직장인': 'Office worker',
  };

  function age(text) {
    if (lang !== 'en') return text;
    let s = String(text == null ? '' : text).trim();
    if (AGES[s]) return AGES[s];
    if (AGES[s.replace(/\s*\(.*\)$/, '')]) return AGES[s.replace(/\s*\(.*\)$/, '')] + (s.match(/\(.*\)$/) ? ' ' + s.match(/\(.*\)$/)[0] : '');
    if (s === '성인') return 'Adult';
    s = s.replace(/초(\d)/g, (m, n) => 'Grade ' + n);
    s = s.replace(/중(\d)/g, (m, n) => 'Grade ' + (Number(n) + 6));
    s = s.replace(/고(\d)/g, (m, n) => 'Grade ' + (Number(n) + 9));
    s = s.replace(/(\d+)세/g, 'Age $1');
    s = s.replace(/\(자매\)/g, ' (siblings)').replace(/\(남매\)/g, ' (siblings)');
    return s;
  }

  function region(text) {
    if (lang !== 'en') return text;
    let s = String(text == null ? '' : text);
    if (!s.trim()) return s;
    if (/^지역 협의$/.test(s.trim())) return 'Region to be agreed';
    s = s.replace(/ 외 (\d+)곳/g, ' +$1');
    return s.split(/(\s+|·|\/)/).map((tok) => {
      if (!tok || /^\s+$/.test(tok) || tok === '·' || tok === '/') return tok;
      return place(tok);
    }).join('');
  }

  /* ---------------- 언어 상태 ---------------- */
  let lang = 'ko';
  try {
    const saved = localStorage.getItem(KEY);
    if (saved === 'en' || saved === 'ko') lang = saved;
  } catch (e) { /* 저장소를 못 쓰면 기본 한국어 */ }

  function t(ko, vars) {
    let out = ko;
    if (lang === 'en') {
      const v = EN[ko];
      if (v != null) out = v;
    }
    if (vars) {
      Object.keys(vars).forEach((k) => { out = out.split('{' + k + '}').join(String(vars[k])); });
    }
    return out;
  }

  function setLang(next) {
    const n = next === 'en' ? 'en' : 'ko';
    if (n === lang) return;
    lang = n;
    try { localStorage.setItem(KEY, n); } catch (e) { /* noop */ }
    document.documentElement.lang = n;
    try { window.dispatchEvent(new CustomEvent('ln:lang', { detail: n })); } catch (e) { /* noop */ }
  }

  document.documentElement.lang = lang;

  window.LNI18N = {
    t: t, lang: () => lang, setLang: setLang, dict: EN,
    romanize: romanize, place: place, region: region, instrument: instrument, age: age,
    has: (k) => Object.prototype.hasOwnProperty.call(EN, k),
  };
  window.T = t;
})();
