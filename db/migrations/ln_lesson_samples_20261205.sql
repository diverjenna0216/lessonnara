-- 레슨나라 2026-12-05: 2025년 이하 레슨 상태 일괄 정리 + 2026-11~12 예시(샘플) 레슨 글 등록
-- 백업: work/lessonnara-db-export/backup_lessons_stage_20261205.json (1,507행)
begin;

-- 1) 관리자 전용 메모 컬럼 (공개 뷰에는 포함하지 않는다)
alter table public.t_bbs_type_formail add column if not exists bd_admin_memo text;
comment on column public.t_bbs_type_formail.bd_admin_memo is '관리자 전용 메모. 샘플/예시 글이면 [예시/샘플 글] 로 시작한다. public_lessons_view 에는 포함하지 않는다.';
grant select (bd_admin_memo), update (bd_admin_memo) on public.t_bbs_type_formail to authenticated;

-- 2) 2025년 및 그 이전 레슨 글(1,507건)을 완료 상태로 정리
update public.t_bbs_type_formail
   set bd_stage = '완료', bd_etc = '연결완료'
 where bd_reg_date <= timestamp '2025-12-31 23:59:59'
   and (bd_stage is distinct from '완료' or bd_etc is distinct from '연결완료');

-- 3) 예시 글: 실시간 알림(ln_notify_new_lesson → ln_post_notify) 건너뛰기
select set_config('ln.notify', 'off', true);

-- 4) 2026-11 ~ 2026-12-05 예시 레슨 12건 (bd_admin_memo 로 관리자만 구분)
insert into public.t_bbs_type_formail (
  bd_idx, bm_bbs_code, bd_subject, bd_writer, bd_content, bd_etc_data, bd_read_yn, bd_reg_date,
  bd_sex, bd_birth_year, bd_post_1, bd_addr_1, bd_addr_2, bd_email, bd_tell, bd_cell,
  bd_scholarship, bd_purpose, bd_subject_1, bd_subject_kind_1, bd_subject_2, bd_subject_kind_2,
  bd_hope_place, bd_hope_place_etc, bd_lesson_form, bd_lesson_cnt, bd_lesson_min,
  bd_start_type, bd_start_hour, bd_end_type, bd_end_hour, bd_hope_day, bd_study_level,
  bd_contact_time, bd_kakao_id, bd_hidden, bd_stage, bd_etc, bd_inst_owned, bd_start_when,
  bd_selected_teacher, bd_companion_yn, bd_companion_note, bd_user_ip, bd_admin_memo
) values (
  1606, 9, '김민서 님의 레슨신청 입니다.', '김민서', '7살 여자아이입니다. 피아노를 처음 시작하는데 놀이처럼 흥미를 붙여 주셨으면 해요. 집에 업라이트 피아노가 있고 평일 4시 반 이후면 집에 있습니다. 아직 한글을 다 떼지 못해서 그림 악보로 같이 시작하면 좋겠습니다. 칭찬을 많이 해 주시는 선생님이었으면 좋겠어요.', '{"subject_name1": "클래식피아노"}', 'N',
  timestamp '2026-12-05 09:12:24',
  2, '2019', '06236', '서울특별시 강남구 대치동', '101동', null, '-', '010-0000-0001',
  1, 2, 1, 3, null, null,
  '학생 집', null, '개인레슨', 2, 1,
  2, 4, 2, 6, '월, 수', 1,
  '평일 오후', null, false, '신규문의', '대기', '보유', '즉시',
  null, false, null, null, '[예시/샘플 글] 2026-12-05 등록 · 실제 학부모 신청 아님 (공개 화면 비노출)'
);

insert into public.t_bbs_type_formail (
  bd_idx, bm_bbs_code, bd_subject, bd_writer, bd_content, bd_etc_data, bd_read_yn, bd_reg_date,
  bd_sex, bd_birth_year, bd_post_1, bd_addr_1, bd_addr_2, bd_email, bd_tell, bd_cell,
  bd_scholarship, bd_purpose, bd_subject_1, bd_subject_kind_1, bd_subject_2, bd_subject_kind_2,
  bd_hope_place, bd_hope_place_etc, bd_lesson_form, bd_lesson_cnt, bd_lesson_min,
  bd_start_type, bd_start_hour, bd_end_type, bd_end_hour, bd_hope_day, bd_study_level,
  bd_contact_time, bd_kakao_id, bd_hidden, bd_stage, bd_etc, bd_inst_owned, bd_start_when,
  bd_selected_teacher, bd_companion_yn, bd_companion_note, bd_user_ip, bd_admin_memo
) values (
  1609, 9, '이서윤 님의 레슨신청 입니다.', '이서윤', '초2 여자아이, 학교 방과후 바이올린을 1년 했는데 소리가 잘 안 나서 개인레슨을 알아보고 있습니다. 1/2 사이즈 악기는 집에 있어요. 화·목 5시 이후 50분 수업을 희망하고 첫 수업은 제가 옆에 있어도 될까요.', '{"subject_name1": "바이올린"}', 'N',
  timestamp '2026-12-04 19:37:51',
  2, '2017', '06591', '서울특별시 서초구 반포동', '112동', null, '-', '010-0000-0002',
  2, 2, 2, 7, null, null,
  '학생 집', null, '개인레슨', 2, 2,
  2, 5, 2, 7, '화, 목', 2,
  '평일 저녁', null, false, '신규문의', '대기', '보유', '상담 후 결정',
  null, false, null, null, '[예시/샘플 글] 2026-12-05 등록 · 실제 학부모 신청 아님 (공개 화면 비노출)'
);

insert into public.t_bbs_type_formail (
  bd_idx, bm_bbs_code, bd_subject, bd_writer, bd_content, bd_etc_data, bd_read_yn, bd_reg_date,
  bd_sex, bd_birth_year, bd_post_1, bd_addr_1, bd_addr_2, bd_email, bd_tell, bd_cell,
  bd_scholarship, bd_purpose, bd_subject_1, bd_subject_kind_1, bd_subject_2, bd_subject_kind_2,
  bd_hope_place, bd_hope_place_etc, bd_lesson_form, bd_lesson_cnt, bd_lesson_min,
  bd_start_type, bd_start_hour, bd_end_type, bd_end_hour, bd_hope_day, bd_study_level,
  bd_contact_time, bd_kakao_id, bd_hidden, bd_stage, bd_etc, bd_inst_owned, bd_start_when,
  bd_selected_teacher, bd_companion_yn, bd_companion_note, bd_user_ip, bd_admin_memo
) values (
  1611, 9, '정하늘 님의 레슨신청 입니다.', '정하늘', '초등학교 때 첼로를 배운 기억이 있어 마흔이 넘어 다시 시작하려 합니다. 악기는 아직 없어서 렌탈 방법도 함께 알려 주시면 좋겠어요. 주말 오전 한 시간, 주 1회 원합니다.', '{"subject_name1": "첼로"}', 'N',
  timestamp '2026-12-04 10:05:13',
  2, '1989', '13561', '경기 성남시 분당구 정자동', '205동', null, '-', '010-0000-0003',
  11, 2, 2, 13, null, null,
  '학생 집', null, '개인레슨', 1, 3,
  1, 10, 1, 12, '토', 1,
  '주말 오전', null, false, '상담완료', '상담중', '미보유', '상담 후 결정',
  null, false, null, null, '[예시/샘플 글] 2026-12-05 등록 · 실제 학부모 신청 아님 (공개 화면 비노출)'
);

insert into public.t_bbs_type_formail (
  bd_idx, bm_bbs_code, bd_subject, bd_writer, bd_content, bd_etc_data, bd_read_yn, bd_reg_date,
  bd_sex, bd_birth_year, bd_post_1, bd_addr_1, bd_addr_2, bd_email, bd_tell, bd_cell,
  bd_scholarship, bd_purpose, bd_subject_1, bd_subject_kind_1, bd_subject_2, bd_subject_kind_2,
  bd_hope_place, bd_hope_place_etc, bd_lesson_form, bd_lesson_cnt, bd_lesson_min,
  bd_start_type, bd_start_hour, bd_end_type, bd_end_hour, bd_hope_day, bd_study_level,
  bd_contact_time, bd_kakao_id, bd_hidden, bd_stage, bd_etc, bd_inst_owned, bd_start_when,
  bd_selected_teacher, bd_companion_yn, bd_companion_note, bd_user_ip, bd_admin_memo
) values (
  1612, 9, '박준호 님의 레슨신청 입니다.', '박준호', '중2 남학생이고 밴드부에서 드럼을 맡으면서 제대로 배우고 싶어 합니다. 집에 전자드럼과 방음 매트가 있어요. 토요일 오후 50분 수업을 희망하고, 남자 선생님이면 아이가 편해할 것 같습니다.', '{"subject_name1": "드럼"}', 'N',
  timestamp '2026-12-03 16:22:39',
  1, '2012', '05510', '서울특별시 송파구 잠실동', '218동', null, '-', '010-0000-0004',
  5, 2, 4, 1, null, null,
  '학생 집', null, '개인레슨', 1, 2,
  2, 2, 2, 4, '토', 1,
  '주말 오후', null, false, '신규문의', '대기', '보유', '즉시',
  null, false, null, null, '[예시/샘플 글] 2026-12-05 등록 · 실제 학부모 신청 아님 (공개 화면 비노출)'
);

insert into public.t_bbs_type_formail (
  bd_idx, bm_bbs_code, bd_subject, bd_writer, bd_content, bd_etc_data, bd_read_yn, bd_reg_date,
  bd_sex, bd_birth_year, bd_post_1, bd_addr_1, bd_addr_2, bd_email, bd_tell, bd_cell,
  bd_scholarship, bd_purpose, bd_subject_1, bd_subject_kind_1, bd_subject_2, bd_subject_kind_2,
  bd_hope_place, bd_hope_place_etc, bd_lesson_form, bd_lesson_cnt, bd_lesson_min,
  bd_start_type, bd_start_hour, bd_end_type, bd_end_hour, bd_hope_day, bd_study_level,
  bd_contact_time, bd_kakao_id, bd_hidden, bd_stage, bd_etc, bd_inst_owned, bd_start_when,
  bd_selected_teacher, bd_companion_yn, bd_companion_note, bd_user_ip, bd_admin_memo
) values (
  1614, 9, '최유진 님의 레슨신청 입니다.', '최유진', '교회 성가대에서 노래를 하고 있는데 발성과 호흡을 제대로 배우고 싶습니다. 40대 주부이고 평일 저녁 7시 반 이후나 일요일 오후면 시간이 됩니다. 무리하게 소리를 내지 않게 지도해 주세요.', '{"subject_name1": "성악"}', 'N',
  timestamp '2026-12-02 11:48:07',
  2, '1984', '06590', '서울특별시 서초구 서초동', '103동', null, '-', '010-0000-0005',
  11, 2, 2, 9, null, null,
  '학생 집', null, '개인레슨', 1, 3,
  2, 7, 2, 9, '수, 금', 1,
  '평일 저녁 7시 이후', null, false, '방문상담 예정', '상담중', null, '상담 후 결정',
  null, false, null, null, '[예시/샘플 글] 2026-12-05 등록 · 실제 학부모 신청 아님 (공개 화면 비노출)'
);

insert into public.t_bbs_type_formail (
  bd_idx, bm_bbs_code, bd_subject, bd_writer, bd_content, bd_etc_data, bd_read_yn, bd_reg_date,
  bd_sex, bd_birth_year, bd_post_1, bd_addr_1, bd_addr_2, bd_email, bd_tell, bd_cell,
  bd_scholarship, bd_purpose, bd_subject_1, bd_subject_kind_1, bd_subject_2, bd_subject_kind_2,
  bd_hope_place, bd_hope_place_etc, bd_lesson_form, bd_lesson_cnt, bd_lesson_min,
  bd_start_type, bd_start_hour, bd_end_type, bd_end_hour, bd_hope_day, bd_study_level,
  bd_contact_time, bd_kakao_id, bd_hidden, bd_stage, bd_etc, bd_inst_owned, bd_start_when,
  bd_selected_teacher, bd_companion_yn, bd_companion_note, bd_user_ip, bd_admin_memo
) values (
  1616, 9, '한지우 님의 레슨신청 입니다.', '한지우', '고1 여학생이고 실용음악과 입시를 생각하고 있습니다. 학교가 끝나면 6시쯤 집에 도착해요. 월·목 50분 주 2회, 발성과 곡 해석을 같이 봐 주실 선생님을 찾습니다.', '{"subject_name1": "실용음악보컬"}', 'N',
  timestamp '2026-12-01 20:15:46',
  2, '2010', '21984', '인천 연수구 송도동', '301동', null, '-', '010-0000-0006',
  7, 1, 4, 6, null, null,
  '학생 집', null, '개인레슨', 2, 2,
  2, 6, 2, 8, '월, 목', 2,
  '평일 저녁', null, false, '상담완료', '상담중', null, '상담 후 결정',
  null, false, null, null, '[예시/샘플 글] 2026-12-05 등록 · 실제 학부모 신청 아님 (공개 화면 비노출)'
);

insert into public.t_bbs_type_formail (
  bd_idx, bm_bbs_code, bd_subject, bd_writer, bd_content, bd_etc_data, bd_read_yn, bd_reg_date,
  bd_sex, bd_birth_year, bd_post_1, bd_addr_1, bd_addr_2, bd_email, bd_tell, bd_cell,
  bd_scholarship, bd_purpose, bd_subject_1, bd_subject_kind_1, bd_subject_2, bd_subject_kind_2,
  bd_hope_place, bd_hope_place_etc, bd_lesson_form, bd_lesson_cnt, bd_lesson_min,
  bd_start_type, bd_start_hour, bd_end_type, bd_end_hour, bd_hope_day, bd_study_level,
  bd_contact_time, bd_kakao_id, bd_hidden, bd_stage, bd_etc, bd_inst_owned, bd_start_when,
  bd_selected_teacher, bd_companion_yn, bd_companion_note, bd_user_ip, bd_admin_memo
) values (
  1621, 9, '오세린 님의 레슨신청 입니다.', '오세린', '20대 후반 직장인이고 코드 몇 개만 아는 수준입니다. 주말 오후에 50분씩 주 1회, 좋아하는 노래를 반주할 수 있을 만큼만 배우고 싶어요. 집에서 조용히 연습하는 방법도 알려 주세요.', '{"subject_name1": "통기타"}', 'N',
  timestamp '2026-11-29 14:03:58',
  2, '1996', '06210', '서울특별시 강남구 역삼동', '102동', null, '-', '010-0000-0007',
  11, 2, 4, 14, null, null,
  '학생 집', null, '개인레슨', 1, 2,
  2, 3, 2, 5, '일', 1,
  '주말 오후', null, false, '상담완료', '상담중', '보유', '상담 후 결정',
  null, false, null, null, '[예시/샘플 글] 2026-12-05 등록 · 실제 학부모 신청 아님 (공개 화면 비노출)'
);

insert into public.t_bbs_type_formail (
  bd_idx, bm_bbs_code, bd_subject, bd_writer, bd_content, bd_etc_data, bd_read_yn, bd_reg_date,
  bd_sex, bd_birth_year, bd_post_1, bd_addr_1, bd_addr_2, bd_email, bd_tell, bd_cell,
  bd_scholarship, bd_purpose, bd_subject_1, bd_subject_kind_1, bd_subject_2, bd_subject_kind_2,
  bd_hope_place, bd_hope_place_etc, bd_lesson_form, bd_lesson_cnt, bd_lesson_min,
  bd_start_type, bd_start_hour, bd_end_type, bd_end_hour, bd_hope_day, bd_study_level,
  bd_contact_time, bd_kakao_id, bd_hidden, bd_stage, bd_etc, bd_inst_owned, bd_start_when,
  bd_selected_teacher, bd_companion_yn, bd_companion_note, bd_user_ip, bd_admin_memo
) values (
  1630, 9, '윤도현 님의 레슨신청 입니다.', '윤도현', '중3 아들이 예고 진학을 목표로 바이올린을 계속 배우고 있습니다. 지금 학원 선생님과 방향이 달라 실기 위주로 봐 주실 분을 찾습니다. 금요일 저녁 60분, 주 1회 가능합니다.', '{"subject_name1": "바이올린"}', 'N',
  timestamp '2026-11-27 09:41:22',
  1, '2011', '21984', '인천 연수구 송도동', '105동', null, '-', '010-0000-0008',
  6, 1, 2, 7, null, null,
  '학생 집', null, '개인레슨', 1, 3,
  2, 5, 2, 7, '금', 3,
  '평일 저녁', null, false, '방문상담 예정', '상담중', '보유', '상담 후 결정',
  null, false, null, null, '[예시/샘플 글] 2026-12-05 등록 · 실제 학부모 신청 아님 (공개 화면 비노출)'
);

insert into public.t_bbs_type_formail (
  bd_idx, bm_bbs_code, bd_subject, bd_writer, bd_content, bd_etc_data, bd_read_yn, bd_reg_date,
  bd_sex, bd_birth_year, bd_post_1, bd_addr_1, bd_addr_2, bd_email, bd_tell, bd_cell,
  bd_scholarship, bd_purpose, bd_subject_1, bd_subject_kind_1, bd_subject_2, bd_subject_kind_2,
  bd_hope_place, bd_hope_place_etc, bd_lesson_form, bd_lesson_cnt, bd_lesson_min,
  bd_start_type, bd_start_hour, bd_end_type, bd_end_hour, bd_hope_day, bd_study_level,
  bd_contact_time, bd_kakao_id, bd_hidden, bd_stage, bd_etc, bd_inst_owned, bd_start_when,
  bd_selected_teacher, bd_companion_yn, bd_companion_note, bd_user_ip, bd_admin_memo
) values (
  1640, 9, '강수민 님의 레슨신청 입니다.', '강수민', '초1 여자아이 피아노 학원을 다니다가 방문레슨으로 바꾸려고 합니다. 40분 주 1회, 화·금 3시 이후면 집에 있습니다. 바이엘 2권 정도 진행 중이고 칭찬을 많이 해 주시면 좋겠어요.', '{"subject_name1": "클래식피아노"}', 'N',
  timestamp '2026-11-24 18:26:05',
  2, '2018', '05805', '서울특별시 송파구 문정동', '110동', null, '-', '010-0000-0009',
  2, 2, 1, 3, null, null,
  '학생 집', null, '개인레슨', 1, 1,
  2, 3, 2, 5, '화, 금', 1,
  '상관없음', null, false, '완료', '연결완료', '보유', '상담 후 결정',
  null, false, null, null, '[예시/샘플 글] 2026-12-05 등록 · 실제 학부모 신청 아님 (공개 화면 비노출)'
);

insert into public.t_bbs_type_formail (
  bd_idx, bm_bbs_code, bd_subject, bd_writer, bd_content, bd_etc_data, bd_read_yn, bd_reg_date,
  bd_sex, bd_birth_year, bd_post_1, bd_addr_1, bd_addr_2, bd_email, bd_tell, bd_cell,
  bd_scholarship, bd_purpose, bd_subject_1, bd_subject_kind_1, bd_subject_2, bd_subject_kind_2,
  bd_hope_place, bd_hope_place_etc, bd_lesson_form, bd_lesson_cnt, bd_lesson_min,
  bd_start_type, bd_start_hour, bd_end_type, bd_end_hour, bd_hope_day, bd_study_level,
  bd_contact_time, bd_kakao_id, bd_hidden, bd_stage, bd_etc, bd_inst_owned, bd_start_when,
  bd_selected_teacher, bd_companion_yn, bd_companion_note, bd_user_ip, bd_admin_memo
) values (
  1641, 9, '임현우 님의 레슨신청 입니다.', '임현우', '초1·초3 남매가 함께 우쿨렐레를 배우고 싶어 합니다. 두 아이 같이 40분 그룹레슨으로 주 1회, 토요일 오전이면 좋겠어요. 집에 우쿨렐레 두 개가 있습니다.', '{"subject_name1": "우쿨렐레"}', 'N',
  timestamp '2026-11-20 11:09:37',
  1, '2018', '13561', '경기 성남시 분당구 서현동', '121동', null, '-', '010-0000-0010',
  2, 2, 4, 10, null, null,
  '학생 집', null, '그룹레슨(2~3인)', 1, 1,
  1, 10, 1, 12, '토', 1,
  '주말 오전', null, false, '완료', '연결완료', '보유', '상담 후 결정',
  null, false, null, null, '[예시/샘플 글] 2026-12-05 등록 · 실제 학부모 신청 아님 (공개 화면 비노출)'
);

insert into public.t_bbs_type_formail (
  bd_idx, bm_bbs_code, bd_subject, bd_writer, bd_content, bd_etc_data, bd_read_yn, bd_reg_date,
  bd_sex, bd_birth_year, bd_post_1, bd_addr_1, bd_addr_2, bd_email, bd_tell, bd_cell,
  bd_scholarship, bd_purpose, bd_subject_1, bd_subject_kind_1, bd_subject_2, bd_subject_kind_2,
  bd_hope_place, bd_hope_place_etc, bd_lesson_form, bd_lesson_cnt, bd_lesson_min,
  bd_start_type, bd_start_hour, bd_end_type, bd_end_hour, bd_hope_day, bd_study_level,
  bd_contact_time, bd_kakao_id, bd_hidden, bd_stage, bd_etc, bd_inst_owned, bd_start_when,
  bd_selected_teacher, bd_companion_yn, bd_companion_note, bd_user_ip, bd_admin_memo
) values (
  1646, 9, '배소율 님의 레슨신청 입니다.', '배소율', '초5 여자아이, 학교 오케스트라에서 플룻을 2년 했습니다. 겨울방학 동안 기초를 다시 잡고 싶어 해요. 화·목 4시 이후 50분 수업 원하고 악기는 학교 것을 쓰고 있습니다.', '{"subject_name1": "플룻"}', 'N',
  timestamp '2026-11-18 15:52:11',
  2, '2015', '03925', '서울특별시 마포구 망원동', '108동', null, '-', '010-0000-0011',
  3, 2, 2, 22, null, null,
  '학생 집', null, '개인레슨', 1, 2,
  2, 4, 2, 6, '화, 목', 2,
  '평일 오후', null, false, '완료', '연결완료', '보유', '상담 후 결정',
  null, false, null, null, '[예시/샘플 글] 2026-12-05 등록 · 실제 학부모 신청 아님 (공개 화면 비노출)'
);

insert into public.t_bbs_type_formail (
  bd_idx, bm_bbs_code, bd_subject, bd_writer, bd_content, bd_etc_data, bd_read_yn, bd_reg_date,
  bd_sex, bd_birth_year, bd_post_1, bd_addr_1, bd_addr_2, bd_email, bd_tell, bd_cell,
  bd_scholarship, bd_purpose, bd_subject_1, bd_subject_kind_1, bd_subject_2, bd_subject_kind_2,
  bd_hope_place, bd_hope_place_etc, bd_lesson_form, bd_lesson_cnt, bd_lesson_min,
  bd_start_type, bd_start_hour, bd_end_type, bd_end_hour, bd_hope_day, bd_study_level,
  bd_contact_time, bd_kakao_id, bd_hidden, bd_stage, bd_etc, bd_inst_owned, bd_start_when,
  bd_selected_teacher, bd_companion_yn, bd_companion_note, bd_user_ip, bd_admin_memo
) values (
  1654, 9, '서지우 님의 레슨신청 입니다.', '서지우', '중1 아들이 관악부에서 클라리넷을 시작했습니다. 소리내기부터 기초를 잡아 주실 선생님을 찾고 있어요. 수요일 5시 이후 50분, 주 1회 희망합니다. 아래층이 조금 예민해서 늦은 시간은 어렵습니다.', '{"subject_name1": "클라리넷"}', 'N',
  timestamp '2026-11-16 10:34:49',
  1, '2013', '03925', '서울특별시 마포구 성산동', '115동', null, '-', '010-0000-0012',
  4, 2, 2, 15, null, null,
  '학생 집', null, '개인레슨', 1, 2,
  2, 5, 2, 7, '수', 1,
  '상관없음', null, false, '완료', '연결완료', '보유', '상담 후 결정',
  null, false, null, null, '[예시/샘플 글] 2026-12-05 등록 · 실제 학부모 신청 아님 (공개 화면 비노출)'
);

commit;
