/* 주기 달력 — 앱 화면과 저장·동기화 */
(function () {
  const C = window.Cycle;
  const CFG = window.APP_CONFIG || {};
  const $app = document.getElementById('app');
  const $tabs = document.getElementById('tabs');
  let $out = $app;   // 지금 그릴 영역 (태블릿에서는 왼쪽/오른쪽 칸)
  let lastRouteKey = '';
  let navDepth = 0;  // 앱 안에서 이동한 횟수 (돌아가기 판단용)
  function isWide() { return document.documentElement.classList.contains('wide'); }
  // 태블릿에서는 두 칸을 함께 다시 그린다 (달력 표시가 바로 바뀌도록)
  function redraw(fn, arg) { if (isWide()) render(true); else fn(arg); }
  const DOW = ['일', '월', '화', '수', '목', '금', '토'];
  const SYMPTOMS = ['복통', '허리 통증', '두통', '여드름', '붓기', '피곤함', '가슴 통증', '소화불량', '메스꺼움', '식욕 증가', '불면', '설사·변비'];
  const MOODS = ['평온해요', '행복해요', '예민해요', '우울해요', '불안해요', '피곤해요'];
  const FLOWS = ['없음', '적음', '보통', '많음'];
  const INTIMACY = ['없음', '있음', '피임함', '피임 안 함'];

  const sb = (CFG.supabaseUrl && CFG.supabaseAnonKey && window.supabase)
    ? window.supabase.createClient(CFG.supabaseUrl, CFG.supabaseAnonKey)
    : null;

  let user = null;          // Supabase 로그인 사용자
  let localOnly = (() => { try { return localStorage.getItem('cycle-localonly') === '1'; } catch (e) { return false; } })(); // 로그인 없이 쓰기로 한 선택을 기억
  let unlocked = false;
  let data = null;
  let ui = { calMonth: null, calSel: null, logDay: null };
  let pushTimer = null;

  // ---------- 저장 ----------
  function blank() {
    return {
      v: 1, updatedAt: 0, periods: [], logs: {},
      settings: { name: '', cycleLen: 28, periodLen: 5, hideMode: false, notifyDaysBefore: 2, notifyDays: [3, 0], pillMode: false, customSymptoms: [], customMoods: [], pillReminder: false, pillTime: '21:00', theme: 'white', share: { on: false, scope: 'care' } }
    };
  }
  // 가임기·배란일을 숨길지: 가림 모드 또는 피임약 모드
  function symptomList() { return SYMPTOMS.concat((data.settings.customSymptoms || []).filter(x => !SYMPTOMS.includes(x))); }
  function moodList() { return MOODS.concat((data.settings.customMoods || []).filter(x => !MOODS.includes(x))); }
  function patternText(list) {
    return list.slice(0, 3).map(p => `${esc(p.item)} (${p.total}번 중 ${p.hits}번)`).join(', ');
  }
  const $el = id => document.getElementById(id) || {};
  function isHusband() { return !!(data && data.settings.husbandMode && sb && user); }
  function startScreen() {
    const v = data && data.settings.startScreen;
    if (isHusband()) return v === 'calendar' ? 'calendar' : 'care';
    return v === 'calendar' ? 'calendar' : 'home';
  }
  // 남편 모드 챙기기: offset = 생리 예정일 며칠 전 (0 = 예정일, 음수 = 생리 시작 후, -1이면 2일째)
  // 참고: ACOG, NHS, Mayo Clinic, 질병관리청 국가건강정보포털 (일반 정보, 진료를 대신하지 않음)
  const CARE_PHASES = { ovulation: '배란일 무렵', pms: '생리 전 (배려 기간)', period_early: '생리 1~2일째', period_late: '생리 3일째~끝', after: '생리 끝난 뒤' };
  const CARE_LIB = [
    { id: 'pms_schedule', phase: 'pms', offset: 7, cat: '일정', notify: true, def: true, title: '다음 주 저녁 약속 가볍게 비워두기', detail: '피곤하고 예민해지기 쉬운 때예요. 회식·모임을 줄이고 일찍 들어가 주세요.' },
    { id: 'pms_pad', phase: 'pms', offset: 6, cat: '준비물', notify: true, def: true, title: '생리대·팬티라이너 남은 양 확인하기', detail: '평소 쓰는 브랜드와 크기(중형·대형·오버나이트)를 알아두고 미리 채워 두세요.' },
    { id: 'pms_painkiller', phase: 'pms', offset: 5, cat: '준비물', notify: true, def: true, title: '평소 먹는 진통제가 집에 있는지 확인', detail: '남은 양과 유통기한만 살펴보고, 떨어졌으면 아내에게 물어보고 사 두세요.' },
    { id: 'pms_salty', phase: 'pms', offset: 5, cat: '건강', notify: false, title: '저녁 메뉴는 짜지 않고 담백하게', detail: '짠 음식은 붓기를 더할 수 있어요. 담백한 메뉴를 먼저 제안해 보세요.' },
    { id: 'pms_snack', phase: 'pms', offset: 4, cat: '준비물', notify: false, def: true, title: '좋아하는 간식 슬쩍 사 오기', detail: '생리 전엔 단 게 당길 수 있어요. 좋아하는 간식이나 따뜻한 차를 식탁에 두세요.' },
    { id: 'pms_empathy', phase: 'pms', offset: 3, cat: '대화', notify: true, def: true, title: '해결책보다 공감 먼저', detail: '"그랬구나, 많이 속상했겠다" 한마디가 조언보다 큰 위로가 돼요.' },
    { id: 'pms_walk', phase: 'pms', offset: 2, cat: '건강', notify: false, title: '저녁 먹고 15분 산책 제안하기', detail: '가벼운 걷기는 붓기와 처지는 기분에 도움이 돼요. 싫다고 하면 바로 쉬게 해 주세요.' },
    { id: 'pms_warm', phase: 'pms', offset: 1, cat: '준비물', notify: true, def: true, title: '찜질팩·전기장판·온수매트 꺼내 두기', detail: '곧 시작될 수 있어요. 바로 쓸 수 있게 꺼내 두고, 깨끗한 수건도 곁에 두세요.' },
    { id: 'early_heat', phase: 'period_early', offset: 0, cat: '준비물', notify: true, def: true, title: '찜질팩·핫팩 건네주기', detail: '아랫배와 허리를 따뜻하게 하면 통증이 덜해요. 너무 뜨겁지 않게, 맨살에 오래 대지 않게 해 주세요.' },
    { id: 'early_dishes', phase: 'period_early', offset: 0, cat: '집안일', notify: true, def: true, title: '설거지·음식물 쓰레기 맡기', detail: '가장 아픈 날이에요. 서서 하는 일, 냄새나는 집안일은 맡아 주세요.' },
    { id: 'early_tea', phase: 'period_early', offset: 0, cat: '준비물', notify: false, title: '카페인 없는 따뜻한 차 타 주기', detail: '생강차·유자차·캐모마일처럼 따뜻한 음료를 곁에 가져다주세요.' },
    { id: 'early_dinner', phase: 'period_early', offset: 0, cat: '집안일', notify: false, def: true, title: '저녁은 배달·포장으로 해결', detail: '먹고 싶은 걸 먼저 물어보고, 따뜻한 국물이나 죽처럼 부담 없는 걸 골라요.' },
    { id: 'early_massage', phase: 'period_early', offset: -1, cat: '건강', notify: false, def: true, title: '허리·종아리 살살 주물러 주기', detail: '세게 누르지 말고, 따뜻한 손으로 쓰다듬듯 10분 정도면 충분해요.' },
    { id: 'early_laundry', phase: 'period_early', offset: -1, cat: '집안일', notify: false, title: '빨래·분리수거·청소기 돌리기', detail: '몸을 숙이거나 무거운 걸 드는 일은 남편 몫으로 해 주세요.' },
    { id: 'early_sleep', phase: 'period_early', offset: -1, cat: '일정', notify: false, title: '아침에 조금 더 자게 두기', detail: '조용히 먼저 일어나 집을 챙기고, 피곤하면 낮잠도 푹 자게 해 주세요.' },
    { id: 'early_rest_words', phase: 'period_early', offset: -1, cat: '대화', notify: true, def: true, title: '"집안일은 신경 쓰지 말고 쉬어" 말하기', detail: '미안해하지 않게 먼저 말해 주세요.' },
    { id: 'early_no_blame', phase: 'period_early', offset: -1, cat: '대화', notify: false, title: '"그날이라 예민하네"는 하지 않기', detail: '기분을 호르몬 탓으로 돌리면 더 속상해요. 있는 그대로 받아 주세요.' },
    { id: 'early_water', phase: 'period_early', offset: -1, cat: '준비물', notify: false, title: '머리맡에 물병 두기', detail: '자주 일어나지 않아도 물을 마실 수 있게 챙겨 주세요.' },
    { id: 'late_iron', phase: 'period_late', offset: -2, cat: '건강', notify: false, def: true, title: '철분 많은 저녁 메뉴 챙기기', detail: '소고기·달걀·시금치·콩 요리처럼 철분 있는 음식을 식사에 넣어 보세요.' },
    { id: 'late_bathroom', phase: 'period_late', offset: -2, cat: '집안일', notify: false, title: '화장실 휴지통 비우고 환기하기', detail: '말없이 비워 두면 그걸로 충분해요.' },
    { id: 'late_sheets', phase: 'period_late', offset: -3, cat: '집안일', notify: false, title: '묻은 침구가 있으면 먼저 빨기', detail: '핏자국은 찬물로 애벌빨래하면 잘 빠져요. 아무 일 아닌 듯 넘어가 주세요.' },
    { id: 'late_ask', phase: 'period_late', offset: -3, cat: '대화', notify: false, def: true, title: '"오늘은 어제보다 좀 괜찮아?" 묻기', detail: '통증은 줄어도 피로는 남아 있을 수 있어요.' },
    { id: 'late_stretch', phase: 'period_late', offset: -4, cat: '건강', notify: false, title: '가벼운 스트레칭 같이 하기', detail: '어깨와 골반을 천천히 풀어 주면 찌뿌둥함이 덜해요.' },
    { id: 'after_thanks', phase: 'after', offset: -6, cat: '대화', notify: false, title: '"이번 주도 고생 많았어" 말하기', detail: '지나간 며칠을 알아봐 주는 한마디예요.' },
    { id: 'after_date', phase: 'after', offset: -7, cat: '일정', notify: true, def: true, title: '주말 외식·나들이 제안하기', detail: '생리가 끝나면 컨디션이 나아지는 사람이 많아요. 그래도 먼저 컨디션을 물어보세요.' },
    { id: 'after_active', phase: 'after', offset: -9, cat: '건강', notify: false, title: '함께 운동하거나 취미 즐기기', detail: '몸이 가벼워진 때라 같이 움직이기 좋아요.' },
    { id: 'after_food', phase: 'after', offset: -10, cat: '준비물', notify: false, title: '먹고 싶다던 음식 같이 먹기', detail: '생리 중에 미뤄둔 음식으로 소소한 즐거움을 챙겨 보세요.' },
    { id: 'after_note', phase: 'after', offset: -12, cat: '건강', notify: false, title: '이번에 유난히 힘들었던 점 메모하기', detail: '통증이나 양이 평소와 달랐다면, 진료 때 말할 수 있게 같이 적어 두세요.' },
    { id: 'ov_prep', phase: 'ovulation', base: 'ov', offset: 1, cat: '준비물', notify: true, def: true, title: '내일 배란 예정일: 찜질팩 꺼내 두기', detail: '배란 무렵 아랫배 한쪽이 아플 수 있어요. 따뜻하게 할 수 있게 미리 꺼내 두세요.' },
    { id: 'ov_chores', phase: 'ovulation', base: 'ov', offset: 0, cat: '집안일', notify: true, def: true, title: '오늘 저녁 집안일 대신 맡기', detail: '배란통이 오는 날은 무리하지 않게, 서서 하는 일은 맡아 주세요.' },
    { id: 'ov_ask', phase: 'ovulation', base: 'ov', offset: 0, cat: '대화', notify: false, def: true, title: '"배 아프진 않아?" 먼저 물어보기', detail: '아프다고 하면 찜질팩과 따뜻한 물부터 챙겨 주세요.' },
    { id: 'ov_after', phase: 'ovulation', base: 'ov', offset: -1, cat: '대화', notify: false, title: '다음 날 컨디션 한 번 더 묻기', detail: '배란통은 보통 하루 이틀이면 지나가요. 오래가면 진료를 권해 주세요.' }
  ];
  const DEFAULT_CARE = CARE_LIB.filter(x => x.def).map(({ id, title, offset, notify, base }) => (base ? { id, title, offset, notify, base } : { id, title, offset, notify }));
  const careLib = id => CARE_LIB.find(x => x.id === id);
  // 항목의 기준일: 배란 항목은 배란 예정일, 나머지는 생리 예정일
  function careDay(it, c) { if (!c) return null; if (it.base === 'ov') return c.ovulation ? C.addDays(c.ovulation, -it.offset) : null; return C.addDays(c.start, -it.offset); }
  function careWhenOf(it) { return it.base === 'ov' ? (it.offset > 0 ? `배란 예정일 ${it.offset}일 전` : it.offset === 0 ? '배란 예정일' : `배란 예정일 ${-it.offset}일 뒤`) : careWhen(it.offset); }
  function phaseOf(it) { return it.base === 'ov' ? 'ovulation' : carePhase(it.offset); }
  function carePhase(offset) { return offset > 0 ? 'pms' : offset >= -1 ? 'period_early' : offset >= -5 ? 'period_late' : 'after'; }
  function careItems() {
    const cur = data.settings.careItems;
    if (!(cur && cur.length)) return DEFAULT_CARE.map(x => Object.assign({}, x));
    // 배란일 항목이 생기기 전에 목록을 고친 경우: 배란 기본 항목을 한 번만 붙인다
    if (!data.settings.careOvAdded) { data.settings.careOvAdded = true; if (!cur.some(x => x.base === 'ov')) data.settings.careItems = cur.concat(DEFAULT_CARE.filter(x => x.base === 'ov').map(x => Object.assign({}, x))); saveLocal(); }
    return data.settings.careItems;
  }
  function careWhen(offset) { return offset > 0 ? `예정일 ${offset}일 전` : offset === 0 ? '예정일 당일' : `생리 ${1 - offset}일째`; }
  function hideFertile() { return !!(data.settings.hideMode || data.settings.pillMode); }
  // 예전 설정(notifyDaysBefore 하나)을 여러 개 고르는 방식으로 옮김
  function notifyDays() {
    const s = data.settings;
    if (Array.isArray(s.notifyDays)) return s.notifyDays;
    return [s.notifyDaysBefore || 0, 0].filter((v, i, a) => a.indexOf(v) === i);
  }
  function storeKey() { return 'cycle-data-v1:' + (user ? user.id : 'local'); }
  function loadLocal() {
    try { const s = localStorage.getItem(storeKey()); if (s) return Object.assign(blank(), JSON.parse(s)); } catch (e) {}
    return blank();
  }
  function saveLocal() { try { localStorage.setItem(storeKey(), JSON.stringify(data)); } catch (e) {} }
  // PIN은 기기마다 따로 둔다 (서버로 보내지 않음)
  function pinKey() { return 'cycle-pin:' + (user ? user.id : 'local'); }
  function getPin() { try { return localStorage.getItem(pinKey()); } catch (e) { return null; } }
  function setPin(h) { try { h ? localStorage.setItem(pinKey(), h) : localStorage.removeItem(pinKey()); } catch (e) {} }

  function commit() {
    data.updatedAt = Date.now();
    saveLocal();
    if (sb && user) {
      clearTimeout(pushTimer);
      pushTimer = setTimeout(pushRemote, 1200);
    }
  }

  // 로그인 없이 쓰던 이 폰의 기록 (로그인 전 저장 공간)
  function loadLocalOnly() {
    try { const t = localStorage.getItem('cycle-data-v1:local'); return t ? JSON.parse(t) : null; } catch (e) { return null; }
  }
  async function pullRemote() {
    if (!sb || !user) return;
    const { data: row, error } = await sb.from('cycle_data').select('payload, updated_at').eq('user_id', user.id).maybeSingle();
    if (error) { if (navigator.onLine) toast('서버에서 불러오지 못했어요. 이 기기 기록으로 계속합니다.'); return; }
    // 처음 로그인한 계정이 비어 있고 이 폰에 로그인 없이 쓰던 기록이 있으면 계정으로 옮긴다
    const remoteEmpty = !row || !row.payload || !(row.payload.periods || []).length;
    const old = loadLocalOnly();
    if (remoteEmpty && !data.periods.length && old && (old.periods || []).length) {
      if (confirm(`이 폰에 로그인 없이 쓰던 기록(생리 ${old.periods.length}회)이 있어요. 이 계정으로 옮길까요?`)) {
        data = Object.assign(blank(), old);
        data.settings = Object.assign(blank().settings, old.settings || {});
        data.updatedAt = Date.now();
        saveLocal();
        try { localStorage.removeItem('cycle-localonly'); } catch (e) {}
        await pushRemote();
        toast('기록을 계정으로 옮겼어요. 원래 기록도 이 폰에 그대로 남아 있어요.');
        return;
      }
    }
    if (row && row.payload && (row.payload.updatedAt || 0) > (data.updatedAt || 0)) {
      data = Object.assign(blank(), row.payload);
      data.settings = Object.assign(blank().settings, data.settings);
      saveLocal();
    } else if (!row || (data.updatedAt || 0) > ((row.payload && row.payload.updatedAt) || 0)) {
      await pushRemote();
    }
  }
  async function pushRemote() {
    if (!sb || !user) return;
    if (!navigator.onLine) return; // 오프라인: 이 폰에 저장해 두고, 다시 연결되면 올린다
    const { error } = await sb.from('cycle_data').upsert({ user_id: user.id, payload: data, updated_at: new Date().toISOString() });
    if (error) { toast('서버 저장에 실패했어요. 다음에 다시 시도합니다.'); return; }
    await syncReminders();
    await publishSummary();
  }

  // ---------- 가족 공유 ----------
  // 공유를 켠 사람만, 이름과 날짜 몇 개만 서버의 공유 공간에 올린다
  function shareCfg() {
    const sh = data.settings.share || {};
    // 이미 공유 중이던 사람(배란 공유가 기본으로 켜져 있던 때)은 켜진 그대로 두고, 새로 켜는 사람은 기본 끔
    if (sh.on && sh.ovul === undefined) { data.settings.share = Object.assign({}, sh, { ovul: true }); saveLocal(); }
    return Object.assign({ on: false, scope: 'care', ovul: false }, data.settings.share || {});
  }
  function buildSummary() {
    const cfg = shareCfg();
    const st = C.status(data.periods, data.settings);
    const row = { owner_id: user.id, name: data.settings.name || '', scope: cfg.scope, next_start: null, care_start: null, care_end: null, past: [], updated_at: new Date().toISOString() };
    if (!st.hasData) return row;
    row.next_start = st.nextStart;
    const careLike = cfg.scope === 'care' || cfg.scope === 'care_fertile';
    // 가임기·배란일은 공유하는 사람이 고른 경우에만, 그리고 피임약·가림 모드가 꺼져 있을 때만
    const withFertile = cfg.scope === 'care_fertile' && !hideFertile();
    // 배란통 등으로 배란일만 따로 챙김받고 싶을 때: 가임기는 빼고 배란 예정일만
    const withOvul = withFertile || (!!cfg.ovul && cfg.scope !== 'period' && !hideFertile());
    const pr = C.predict(data.periods, data.settings, 3);
    const cyc = [];
    if (careLike && st.inPeriod) cyc.push({ start: st.lastStart, end: C.addDays(st.lastStart, st.stats.periodLen - 1), care_start: st.lastStart });
    for (const c of pr.cycles) {
      const o = { start: c.start };
      if (careLike) { o.end = c.end; o.care_start = C.addDays(c.start, -3); }
      if (withFertile) { o.fertile_start = c.fertileStart; o.fertile_end = c.fertileEnd; }
      if (withOvul) o.ovulation = c.ovulation;
      cyc.push(o);
    }
    row.cycles = cyc;
    // 지난 생리 날짜: 시작일·끝난 날만 (증상·기분·메모 등은 보내지 않음)
    row.past = C.sortedPeriods(data.periods).slice(-12).map(p => ({ start: p.start, end: p.end || null }));
    if (careLike) {
      if (st.inPeriod) {
        row.care_start = st.lastStart;
        row.care_end = C.addDays(st.lastStart, st.stats.periodLen - 1);
      } else {
        row.care_start = C.addDays(st.nextStart, -3);
        row.care_end = C.addDays(st.nextStart, st.stats.periodLen - 1);
      }
    }
    return row;
  }
  async function publishSummary() {
    if (!sb || !user || !shareCfg().on) return;
    await sb.from('share_summaries').upsert(buildSummary());
  }
  async function stopSharing() {
    await sb.from('shares').delete().eq('owner_id', user.id);
    await sb.from('share_invites').delete().eq('owner_id', user.id);
    await sb.from('share_summaries').delete().eq('owner_id', user.id);
  }
  function newCode() {
    const abc = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    const r = crypto.getRandomValues(new Uint8Array(6));
    return [...r].map(x => abc[x % abc.length]).join('');
  }
  function famKey() { return 'cycle-family:' + (user ? user.id : ''); }
  function hasFamily() { try { return !!(user && localStorage.getItem(famKey())); } catch (e) { return false; } }
  function setHasFamily(v) { try { v ? localStorage.setItem(famKey(), '1') : localStorage.removeItem(famKey()); } catch (e) {} updateFamilyTab(); }
  function updateFamilyTab() { const t = document.getElementById('famTab'); if (t) t.classList.toggle('hidden', !hasFamily() || isHusband()); }
  async function refreshFamilyFlag() {
    if (!sb || !user) return;
    const { data: rows } = await sb.from('shares').select('owner_id').eq('viewer_id', user.id).limit(1);
    setHasFamily(!!(rows && rows.length));
  }

  // ---------- 알림 예약 (서버에는 시간과 일반 문구만) ----------
  function at(day, hhmm) {
    const [h, m] = (hhmm || '09:00').split(':').map(Number);
    const d = C.parse(day); d.setHours(h, m, 0, 0); return d;
  }
  function buildReminders() {
    const out = [];
    const now = new Date();
    if (isHusband()) {
      // 남편 모드: 공유받은 예정일을 기준으로 챙기기 항목 알림 (이 폰 주인만 받음)
      // 같은 날 챙길 일은 사람을 섞어서 알림 하나로
      const byDay = {};
      for (const r of famList()) {
        const items = careItemsFor(r.owner_id).filter(x => x.notify);
        for (const c of (r.cycles || []).slice(0, 3)) {
          for (const it of items) { const d = careDay(it, c); if (!d) continue; (byDay[d] = byDay[d] || []).push([r.name || '가족', it.title, famRole(r.owner_id) === 'daughter']); }
        }
      }
      for (const [d, xs] of Object.entries(byDay)) {
        const names = [...new Set(xs.map(x => x[0]))];
        const body = names.length > 1
          ? `오늘 챙길 일 ${xs.length}개 · ${names.map(n => `${n} ${xs.filter(x => x[0] === n).length}`).join(', ')}`
          // 딸은 잠금 화면에 내용이 드러나지 않게 개수만
          : xs[0][2] ? `${names[0]} · 오늘 챙겨 줄 일 ${xs.length}개가 있어요` : `${names[0]} · ${xs[0][1]}${xs.length > 1 ? ` 외 ${xs.length - 1}개` : ''}`;
        out.push({ fire_at: at(d, data.settings.careTime || '19:00'), kind: 'care:' + d, body });
      }
      return out.filter(x => x.fire_at > now).map(x => ({ user_id: user.id, fire_at: x.fire_at.toISOString(), kind: x.kind, body: x.body }));
    }
    const pr = C.predict(data.periods, data.settings, 3);
    const s = data.settings;
    for (const c of pr.cycles) {
      for (const n of notifyDays()) {
        if (n > 0) out.push({ fire_at: at(C.addDays(c.start, -n), '09:00'), kind: 'before' + n, body: n + '일 뒤 일정이 있어요. 앱에서 확인해 보세요.' });
        else out.push({ fire_at: at(c.start, '09:00'), kind: 'start', body: '오늘 기록을 확인해 보세요.' });
      }
    }
    if (s.pillReminder) {
      for (let i = 0; i < 45; i++) out.push({ fire_at: at(C.addDays(C.today(), i), s.pillTime), kind: 'pill', body: '오늘 챙길 것이 있어요.' });
    }
    return out.filter(r => r.fire_at > now).map(r => ({ user_id: user.id, fire_at: r.fire_at.toISOString(), kind: r.kind, body: r.body }));
  }
  async function syncReminders() {
    if (!sb || !user || !localStorage.getItem('cycle-push:' + user.id)) return;
    await sb.from('reminders').delete().eq('user_id', user.id).gt('fire_at', new Date().toISOString());
    const rows = buildReminders();
    if (rows.length) await sb.from('reminders').insert(rows);
  }
  function b64ToU8(b64) {
    const pad = '='.repeat((4 - b64.length % 4) % 4);
    const raw = atob((b64 + pad).replace(/-/g, '+').replace(/_/g, '/'));
    return Uint8Array.from([...raw].map(c => c.charCodeAt(0)));
  }
  async function enablePush() {
    if (!sb || !user) { toast('알림은 로그인 후 쓸 수 있어요.'); return; }
    if (!CFG.vapidPublicKey) { toast('알림 키가 아직 설정되지 않았어요 (README 참고).'); return; }
    if (!('serviceWorker' in navigator) || !('PushManager' in window)) {
      toast(isIOS() ? '홈 화면에 추가한 아이콘으로 열어야 알림을 켤 수 있어요.' : '이 브라우저는 알림을 지원하지 않아요.'); return;
    }
    const perm = await Notification.requestPermission();
    if (perm !== 'granted') { toast('알림이 허용되지 않았어요. 폰 설정에서 바꿀 수 있어요.'); return; }
    const reg = await navigator.serviceWorker.ready;
    const sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64ToU8(CFG.vapidPublicKey) });
    const json = sub.toJSON();
    const { error } = await sb.from('push_subscriptions').upsert({ user_id: user.id, endpoint: json.endpoint, subscription: json }, { onConflict: 'endpoint' });
    if (error) { toast('알림 등록에 실패했어요.'); return; }
    localStorage.setItem('cycle-push:' + user.id, '1');
    await syncReminders();
    toast('알림을 켰어요.');
    render();
  }

  // ---------- 도움 함수 ----------
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }
  function md(day) { const d = C.parse(day); return `${d.getMonth() + 1}월 ${d.getDate()}일 (${DOW[d.getDay()]})`; }
  function isIOS() { return /iphone|ipad|ipod/i.test(navigator.userAgent); }
  function standalone() { return matchMedia('(display-mode: standalone)').matches || navigator.standalone; }
  async function sha(s) {
    const b = await crypto.subtle.digest('SHA-256', new TextEncoder().encode('cycle:' + s));
    return [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, '0')).join('');
  }
  function toast(msg) {
    const t = document.createElement('div'); t.className = 'toast'; t.setAttribute('role', 'status'); t.textContent = msg;
    document.body.appendChild(t); setTimeout(() => t.remove(), 2600);
  }
  function log(day) { return data.logs[day] || {}; }
  function setLog(day, patch) {
    const cur = Object.assign({}, log(day), patch);
    const empty = !cur.flow && !(cur.symptoms && cur.symptoms.length) && !cur.mood && !cur.sex && !cur.pill && !cur.temp && !cur.weight && !cur.memo;
    if (empty) delete data.logs[day]; else data.logs[day] = cur;
    commit();
  }
  const BLOSSOM = `<svg class="blossom" aria-hidden="true" viewBox="0 0 200 200"><path d="M200 20 C150 40 120 70 90 120 M140 52 C130 30 115 22 100 20 M118 84 C140 92 160 92 178 86" stroke="#B98A93" stroke-width="3" fill="none" stroke-linecap="round"/><g fill="#F6C3D3"><circle cx="100" cy="20" r="9"/><circle cx="112" cy="28" r="9"/><circle cx="108" cy="42" r="9"/><circle cx="92" cy="42" r="9"/><circle cx="88" cy="28" r="9"/></g><circle cx="100" cy="32" r="4" fill="#E0789B"/><g fill="#F9D6E1"><circle cx="178" cy="78" r="8"/><circle cx="188" cy="86" r="8"/><circle cx="184" cy="98" r="8"/><circle cx="172" cy="98" r="8"/><circle cx="168" cy="86" r="8"/></g><circle cx="178" cy="89" r="3.5" fill="#E0789B"/></svg>`;
  const THEMES = [
    { id: 'white', name: '화이트', bg: '#FFFFFF', fg: '#111111' },
    { id: 'black', name: '블랙', bg: '#000000', fg: '#F5F5F5' },
    { id: 'sakura', name: '벚꽃', bg: '#FFF6F8', fg: '#D9457A' }
  ];
  function applyTheme(id) {
    const t = THEMES.find(x => x.id === id) || THEMES[0];
    document.documentElement.dataset.theme = t.id;
    try { localStorage.setItem('cycle-theme', t.id); } catch (e) {}
    const m = document.getElementById('tc'); if (m) m.setAttribute('content', t.bg);
  }
  const ARROW_L = '<svg aria-hidden="true" viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M15 6l-6 6 6 6"/></svg>';
  const ARROW_UP = '<svg aria-hidden="true" viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 15l6-6 6 6"/></svg>';
  const ARROW_DOWN = '<svg aria-hidden="true" viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 9l6 6 6-6"/></svg>';
  const ARROW_R = '<svg aria-hidden="true" viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M9 6l6 6-6 6"/></svg>';

  // ---------- 생리 시작/종료 ----------
  function startPeriod(day) {
    const ps = C.sortedPeriods(data.periods);
    const st = C.stats(ps, data.settings);
    // 이미 그 날을 포함하는 기간이 있으면 무시
    if (ps.some(p => day >= p.start && day <= (p.end || C.addDays(p.start, st.periodLen - 1)))) { toast('이미 생리 기간으로 기록된 날이에요.'); return; }
    // 이전 기간이 열려 있으면 예상 길이로 닫는다
    ps.forEach(p => { if (!p.end && p.start < day) p.end = C.addDays(p.start, Math.min(st.periodLen, C.diffDays(p.start, day)) - 1); });
    ps.push({ start: day, end: null });
    data.periods = C.sortedPeriods(ps);
    commit();
  }
  function endPeriod(day) {
    const ps = C.sortedPeriods(data.periods);
    const p = [...ps].reverse().find(x => x.start <= day);
    if (!p || C.diffDays(p.start, day) > 12) { toast('가까운 생리 시작일이 없어요. 먼저 시작일을 기록해 주세요.'); return; }
    p.end = day; data.periods = ps; commit();
  }
  function removePeriodAt(day) {
    data.periods = data.periods.filter(p => p.start !== day); commit();
  }

  // ---------- 화면 ----------
  function route() {
    const h = location.hash.replace('#', '') || (isHusband() ? startScreen() : hasFamily() && !(data && data.periods.length) ? 'family' : startScreen());
    const [name, arg] = h.split('/');
    return { name, arg };
  }
  function arrangeTabs() {
    const H = isHusband();
    ['home', 'log', 'stats'].forEach(k => { const a = $tabs.querySelector(`[data-tab="${k}"]`); if (a) a.classList.toggle('hidden', H); });
    const fam = $tabs.querySelector('[data-tab="family"]'); if (fam) fam.classList.toggle('hidden', H || !hasFamily());
    const care = $tabs.querySelector('[data-tab="care"]'); if (care) care.classList.toggle('hidden', !H);
    const start = startScreen();
    const links = [...$tabs.querySelectorAll('a')];
    const order = ['home', 'care', 'calendar', 'log', 'stats', 'family', 'settings'];
    const visible = order.filter(k => { const a = $tabs.querySelector(`[data-tab="${k}"]`); return a && !a.classList.contains('hidden'); });
    const rest = visible.filter(k => k !== start);
    const mid = Math.floor((visible.length - 1) / 2);
    rest.splice(mid, 0, start);
    const hidden = order.filter(k => !visible.includes(k));
    rest.concat(hidden).forEach(k => { const a = $tabs.querySelector(`[data-tab="${k}"]`); if (a) $tabs.appendChild(a); });
    links.forEach(a => a.classList.toggle('primary', a.dataset.tab === start));
  }
  function setTabs(active) {
    $tabs.classList.remove('hidden');
    arrangeTabs();
    $tabs.querySelectorAll('a').forEach(a => { if (a.dataset.tab === active) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current'); });
  }

  function render(keepScroll) {
    $out = $app;
    if (data && data.settings) applyTheme(data.settings.theme || 'white');
    if (sb && !user && !localOnly) return renderLogin();
    if (getPin() && !unlocked) return renderLock();
    if (!data.periods.length && !data.settings.setupDone && !hasFamily() && !isHusband()) return renderSetup();
    updateFamilyTab();
    const r = route();
    const views = { home: renderHome, calendar: renderCalendar, log: renderLog, stats: renderStats, settings: renderSettings, family: renderFamily, care: renderCare };
    // 남편 모드에서는 챙기기·달력·설정만, 아니면 챙기기 화면은 없음
    if (isHusband() && !['care', 'calendar', 'settings'].includes(r.name)) r.name = 'care';
    if (!isHusband() && r.name === 'care') r.name = 'home';
    const name = views[r.name] ? r.name : 'home';
    // 남편 모드: 달력 탭에 들어올 때마다 오늘 날짜로
    if (name !== ui.prevView) { if (name === 'calendar' && isHusband()) { ui.calMonth = C.today().slice(0, 7); ui.calSel = C.today(); } ui.prevView = name; }
    if (isWide()) {
      // 태블릿: 왼쪽은 항상 달력, 오른쪽은 고른 화면 (달력 탭이면 고른 날의 기록)
      if (name === 'log' && /^\d{4}-\d{2}-\d{2}$/.test(r.arg || '')) { ui.calSel = r.arg; ui.calMonth = r.arg.slice(0, 7); }
      $app.innerHTML = '<div class="split"><section class="pane" id="paneL" aria-label="달력"></section><section class="pane" id="paneR"></section></div>';
      $out = document.getElementById('paneL'); renderCalendar();
      $out = document.getElementById('paneR');
      if (name === 'calendar') (isHusband() ? renderCare() : renderLog(ui.calSel || C.today())); else views[name](r.arg);
      setTabs(name);
    } else {
      views[name](r.arg);
    }
    const key = location.hash + (isWide() ? ':w' : '');
    if (!keepScroll && key !== lastRouteKey) window.scrollTo(0, 0);
    lastRouteKey = key;
  }

  function renderLogin() {
    $tabs.classList.add('hidden');
    $out.innerHTML = `${BLOSSOM}
      <div class="lock">
        <h1>${esc(CFG.appName || '주기 달력')}</h1>
        <p class="sub">내 기록은 내 계정에서만 볼 수 있어요.</p>
        ${CFG.googleLogin ? '<button class="btn wide" id="g">구글 계정으로 시작</button>' : ''}
        <div class="card" style="width:100%;text-align:left">
          <label class="f">이메일로 로그인 링크 받기<input type="email" id="em" placeholder="name@example.com" autocomplete="email"></label>
          <button class="btn soft wide" id="ml" style="margin-top:10px">링크 보내기</button>
        </div>
        <button class="btn danger" id="lo">로그인 없이 이 기기에만 저장</button>
      </div>`;
    const gb = document.getElementById('g'); if (gb) gb.onclick = () => sb.auth.signInWithOAuth({ provider: 'google', options: { redirectTo: location.origin + location.pathname } });
    document.getElementById('ml').onclick = async () => {
      const email = document.getElementById('em').value.trim();
      if (!email) return toast('이메일을 입력해 주세요.');
      const { error } = await sb.auth.signInWithOtp({ email, options: { emailRedirectTo: location.origin + location.pathname } });
      toast(error ? '보내지 못했어요. 주소를 확인해 주세요.' : '메일함에서 로그인 링크를 눌러 주세요.');
    };
    document.getElementById('lo').onclick = () => { localOnly = true; try { localStorage.setItem('cycle-localonly', '1'); } catch (e) {} data = loadLocal(); render(); };
  }

  function renderLock() {
    $tabs.classList.add('hidden');
    $out.innerHTML = `${BLOSSOM}<div class="lock"><h1>잠금 해제</h1><p class="sub">PIN 4~6자리를 입력하세요</p>
      <input class="pin" type="password" inputmode="numeric" maxlength="6" id="pin" aria-label="PIN" autocomplete="off">
      <button class="btn" id="ok">열기</button></div>`;
    const inp = document.getElementById('pin'); inp.focus();
    const go = async () => {
      if ((await sha(inp.value)) === getPin()) { unlocked = true; render(); }
      else { inp.value = ''; toast('PIN이 맞지 않아요.'); }
    };
    document.getElementById('ok').onclick = go;
    inp.onkeydown = e => { if (e.key === 'Enter') go(); };
  }

  function renderSetup() {
    $tabs.classList.add('hidden');
    $out.innerHTML = `${BLOSSOM}
      <p class="sub">처음 오셨네요</p><h1>몇 가지만 알려주세요</h1>
      <div class="card"><label class="f">이름 (홈 화면 인사에 쓰여요)<input type="text" id="nm" value="${esc(data.settings.name)}"></label></div>
      <div class="card"><h2>최근 생리 시작일</h2>
        <p class="note" style="margin-top:0">기존 앱 달력을 보면서 최근 것부터 입력하세요. 3개 이상이면 예측이 정확해져요.</p>
        <div class="list" id="pl"></div>
        <div class="row" style="margin-top:10px"><input type="date" id="pd" max="${C.today()}" aria-label="생리 시작일"><button class="btn small" id="pa">추가</button></div>
      </div>
      <div class="card grid2" style="display:grid">
        <label class="f">평소 주기 (일)<input type="number" id="cl" min="15" max="60" value="${data.settings.cycleLen}"></label>
        <label class="f">평소 생리 기간 (일)<input type="number" id="pl2" min="1" max="12" value="${data.settings.periodLen}"></label>
      </div>
      <div class="center"><button class="btn wide" id="done">시작하기</button></div>
      ${sb && user ? '<div class="center"><button class="btn soft" id="famOnly">가족 알림만 받을게요</button></div>' : ''}`;
    const fo = document.getElementById('famOnly'); if (fo) fo.onclick = () => { data.settings.setupDone = true; data.settings.husbandMode = true; data.settings.name = document.getElementById('nm').value.trim(); commit(); location.hash = '#care'; render(); };
    const draw = () => {
      const ps = C.sortedPeriods(data.periods).reverse();
      document.getElementById('pl').innerHTML = ps.length ? ps.map(p => `<div class="item"><span>${md(p.start)}</span><button class="btn danger small" data-del="${p.start}">삭제</button></div>`).join('') : '<p class="note">아직 없어요</p>';
      document.querySelectorAll('[data-del]').forEach(b => b.onclick = () => { removePeriodAt(b.dataset.del); draw(); });
    };
    draw();
    document.getElementById('pa').onclick = () => {
      const v = document.getElementById('pd').value; if (!v) return;
      if (data.periods.some(p => p.start === v)) return toast('이미 있는 날짜예요.');
      data.periods.push({ start: v, end: C.addDays(v, (data.settings.periodLen || 5) - 1) });
      data.periods = C.sortedPeriods(data.periods); commit(); draw();
      document.getElementById('pd').value = '';
    };
    document.getElementById('done').onclick = () => {
      data.settings.name = document.getElementById('nm').value.trim();
      data.settings.cycleLen = Math.min(60, Math.max(15, +document.getElementById('cl').value || 28));
      data.settings.periodLen = Math.min(12, Math.max(1, +document.getElementById('pl2').value || 5));
      data.settings.setupDone = true; commit(); location.hash = '#home'; render();
    };
  }

  function renderHome() {
    setTabs('home');
    const t = C.today();
    const s = C.status(data.periods, data.settings);
    const hide = hideFertile();
    const name = data.settings.name ? `${esc(data.settings.name)}님, ` : '';
    const hour = new Date().getHours();
    const greet = hour < 11 ? '좋은 아침이에요' : hour < 18 ? '좋은 오후예요' : '편안한 저녁이에요';
    let ringTop = '생리 예정까지', ringNum = '–', ringUnit = '', ringSub = '시작일을 기록해 주세요', frac = 0;
    if (s.hasData) {
      if (s.inPeriod) { ringTop = '생리 중'; ringNum = s.periodDay; ringUnit = '일차'; ringSub = `다음 예정 ${md(s.nextStart)}`; frac = s.periodDay / Math.max(s.stats.periodLen, 1); }
      else if (s.late) { ringTop = '예정일보다'; ringNum = -s.daysLeft; ringUnit = '일 늦어요'; ringSub = `예정일 ${md(s.nextStart)}`; frac = 1; }
      else { ringNum = s.daysLeft; ringUnit = '일'; ringSub = `${md(s.nextStart)} 예정${s.stats.variability ? ` · ±${s.stats.variability}일` : ''}`; frac = Math.min(1, (s.cycleDay - 1) / s.stats.cycleLen); }
    }
    const C2 = 704, off = Math.round(C2 * (1 - Math.min(Math.max(frac, 0), 1)));
    const phase = s.hasData ? (data.settings.pillMode && !s.inPeriod ? '피임약 복용 중' : hide && /가임|배란/.test(s.phase) ? '—' : s.phase) : '—';
    const pillToday = !!(data.logs[t] && data.logs[t].pill);
    // 생리 7일 전부터는 '직전 패턴', 생리 1~3일차에는 '초반 패턴'을 미리 알려준다
    const pats = s.hasData ? C.patterns(data.periods, data.logs) : [];
    let patCard = '';
    if (s.hasData && !s.inPeriod && s.daysLeft >= 0 && s.daysLeft <= 7) {
      const pre = pats.filter(p => p.window === 'pre');
      if (pre.length) patCard = `<div class="card"><p class="sub" style="font-size:12px">나의 패턴 · 생리 직전</p><p style="margin:4px 0 0;font-size:15px;line-height:1.5">지난 기록을 보면 생리 2~3일 전에 <b>${patternText(pre)}</b>이 자주 있었어요. 미리 챙겨 두세요.</p></div>`;
    } else if (s.hasData && s.inPeriod && s.periodDay <= 3) {
      const early = pats.filter(p => p.window === 'early');
      if (early.length) patCard = `<div class="card"><p class="sub" style="font-size:12px">나의 패턴 · 생리 초반</p><p style="margin:4px 0 0;font-size:15px;line-height:1.5">생리 첫 사흘 동안 <b>${patternText(early)}</b>이 자주 있었어요.</p></div>`;
    }
    const pillCard = data.settings.pillMode ? `<div class="card between"><span style="font-size:15px">${pillToday ? '오늘 피임약 먹었어요' : '오늘 피임약 아직이에요'}</span><button class="btn ${pillToday ? 'soft' : ''} small" id="pillBtn" aria-pressed="${pillToday}">${pillToday ? '✓ 복용 완료' : '복용 체크'}</button></div>` : '';
    const btn = s.hasData && s.inPeriod && s.openPeriod
      ? `<button class="btn line" id="pe">오늘 생리 끝</button>`
      : `<button class="btn" id="ps">오늘 생리 시작</button>`;
    const pushHint = sb && user && !localStorage.getItem('cycle-push:' + user.id)
      ? `<div class="card between"><span style="font-size:14px">예정일 알림 받기</span><button class="btn soft" id="np">알림 켜기</button></div>` : '';
    const iosHint = isIOS() && !standalone()
      ? `<p class="note">아이폰에서는 공유 버튼 → "홈 화면에 추가"로 설치하면 앱처럼 쓰고 알림도 받을 수 있어요.</p>` : '';
    $out.innerHTML = `${BLOSSOM}
      <p class="sub" style="position:relative">${md(t)}</p>
      <h1>${name}${greet}</h1>
      <div class="ring">
        <svg aria-hidden="true" viewBox="0 0 260 260" width="260" height="260" style="position:absolute;inset:0">
          <circle class="track" cx="130" cy="130" r="112" stroke-width="16"/>
          <circle class="fill" cx="130" cy="130" r="112" fill="none" stroke-width="16" stroke-linecap="round" stroke-dasharray="${C2}" stroke-dashoffset="${off}" transform="rotate(-90 130 130)"/>
        </svg>
        <div class="in"><p class="sub" style="font-size:14px">${ringTop}</p>
          <p class="num">${ringNum}<span style="font-size:22px;margin-left:4px">${ringUnit}</span></p>
          <p class="sub" style="margin-top:6px">${ringSub}</p></div>
      </div>
      <div class="center">${btn}</div>
      <div class="grid2" style="margin-top:22px">
        <div class="card"><p class="sub" style="font-size:12px">현재 주기</p><p class="big">${s.hasData ? s.cycleDay + '일차' : '–'}</p><p style="margin:2px 0 0;font-size:12px;color:var(--phase)">${phase}</p></div>
        <div class="card"><p class="sub" style="font-size:12px">평균 주기</p><p class="big">${s.stats.cycleLen}일</p><p class="sub" style="font-size:12px;margin-top:2px">${s.stats.cycleCount ? `최근 ${s.stats.cycleCount}주기 기준` : '입력한 기본값'}</p></div>
      </div>
      <a class="card linkcard" href="#log/${t}">
        <span class="plus"><svg aria-hidden="true" viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg></span>
        <span style="flex:1"><span style="display:block;font-size:15px;font-weight:500">오늘 컨디션 기록하기</span><span style="display:block;font-size:12px;color:var(--sub)">${data.logs[t] ? '오늘 기록이 있어요' : '증상 · 기분 · 메모'}</span></span>
        ${ARROW_R}
      </a>
      ${patCard}${pillCard}${pushHint}${iosHint}`;
    const ps = document.getElementById('ps'); if (ps) ps.onclick = () => { startPeriod(t); render(); toast('생리 시작을 기록했어요.'); };
    const pe = document.getElementById('pe'); if (pe) pe.onclick = () => { endPeriod(t); render(); toast('생리 종료를 기록했어요.'); };
    const np = document.getElementById('np'); if (np) np.onclick = enablePush;
    const pb = document.getElementById('pillBtn'); if (pb) pb.onclick = () => { setLog(t, { pill: !pillToday }); redraw(renderHome); };
  }

  // 달력에서 고른 날의 기록 내용
  function dayDetail(day) {
    const L = data.logs[day];
    if (!L) return '<p class="note">이 날 남긴 기록이 없어요.</p>';
    const rows = [];
    if (L.flow) rows.push(['생리량', esc(L.flow)]);
    if (L.symptoms && L.symptoms.length) rows.push(['증상', L.symptoms.map(esc).join(', ')]);
    if (L.mood) rows.push(['기분', esc(L.mood)]);
    if (L.sex && !data.settings.hideMode) rows.push(['성생활', esc(L.sex)]);
    if (L.pill) rows.push(['피임약', '복용']);
    if (L.temp) rows.push(['기초체온', esc(L.temp) + '°C']);
    if (L.weight) rows.push(['체중', esc(L.weight) + 'kg']);
    if (!rows.length && !L.memo) return '<p class="note">이 날 남긴 기록이 없어요.</p>';
    const memo = L.memo ? `<div class="item" style="display:block"><span class="sub" style="font-size:13px">메모</span><p style="margin:6px 0 0;line-height:1.6;font-size:14px;white-space:pre-wrap;word-break:break-word">${esc(L.memo)}</p></div>` : '';
    return `<div class="list" style="margin-top:10px">${rows.map(([k, v]) => `<div class="item" style="align-items:flex-start;gap:12px"><span class="sub" style="flex:0 0 64px;font-size:13px">${k}</span><span style="flex:1;text-align:right;line-height:1.5">${v}</span></div>`).join('')}${memo}</div>`;
  }

  let famCache = null;  // 남편 모드용 공유 요약
  function ensureFamily(after) {
    // 남편 모드 화면: 공유 요약을 받아오고, 달라졌으면 다시 그리고 알림도 다시 예약
    loadFamily().then(rows => {
      const changed = JSON.stringify(rows) !== JSON.stringify(famCache);
      famCache = rows;
      if (changed) { syncReminders(); after(); }
    });
  }
  function nextCycleOf(r) {
    const t = C.today();
    const cs = (r.cycles || []).filter(c => (c.end || c.start) >= t);
    return cs[0] || null;
  }
  const CARE_TIPS = [
    { phase: 'pms', h: 'PMS는 성격이 아니라 몸의 변화예요', b: '생리 전 며칠~2주 사이 호르몬 변화로 짜증, 처지는 기분, 피로, 붓기가 생길 수 있어요. 마음먹는다고 참아지는 게 아니라서, 공감과 휴식이 가장 큰 도움이 돼요.' },
    { phase: 'pms', h: '단 게 당기는 것도 흔한 일이에요', b: '생리 전에는 단 음식이나 빵·면이 유난히 당길 수 있어요. 탓하지 말고, 좋아하는 간식을 조금 챙겨 주는 정도면 충분해요.' },
    { phase: 'period_early', h: '생리통은 자궁이 수축하면서 생겨요', b: '생리 1~2일째에 자궁 근육이 수축하면서 아랫배·허리가 아파요. 따뜻한 찜질은 근육을 풀어 통증을 줄여 줘요. 저온 화상이 생기지 않게 너무 뜨겁거나 오래 대지 않게만 해 주세요.' },
    { phase: 'period_early', h: '설사·두통이 같이 올 수 있어요', b: '생리 초반엔 배탈처럼 설사나 메스꺼움, 두통이 함께 오기도 해요. 자극적인 음식보다 따뜻하고 부드러운 음식을 챙겨 주세요.' },
    { phase: 'period_early', h: '유난히 졸리고 지칠 수 있어요', b: '통증과 몸의 변화로 평소보다 쉽게 지쳐요. 게으른 게 아니라 몸이 쉬어야 하는 때예요.' },
    { phase: 'period_early', h: '심한 통증을 참을 필요는 없어요', b: '아내가 평소 먹는 약이 있다면 쉽게 찾을 수 있게 두고 물 한 잔을 챙겨 주세요. 어떤 약을 먹을지는 아내나 약사·의사에게 맡겨 주세요.' },
    { phase: 'period_late', h: '양이 많으면 철분이 부족해지기 쉬워요', b: '생리 양이 많은 편이면 어지럽거나 쉽게 피곤할 수 있어요. 소고기·달걀·시금치·콩류 같은 음식을 식사에 넣어 보세요.' },
    { phase: 'after', h: '생리가 끝나면 컨디션이 나아지는 편이에요', b: '몸이 가벼워지고 기분이 밝아지는 사람이 많아서, 미뤄둔 데이트나 나들이를 잡기 좋아요. 사람마다 다르니 먼저 물어보세요.' },
    { phase: 'ovulation', h: '배란통은 흔한 일이에요', b: '배란 무렵 아랫배 한쪽이 몇 분에서 하루 이틀 정도 콕콕 쑤시거나 묵직하게 아플 수 있어요. 따뜻한 찜질과 휴식이 도움이 돼요. 통증이 아주 심하거나, 열·구토가 같이 오거나, 며칠씩 이어지면 진료를 권해 주세요.' },
    { phase: 'all', h: '주기는 21~35일이면 보통이에요', b: '스트레스나 수면 부족으로 며칠씩 당겨지거나 늦어질 수 있어요. 앱의 예정일은 예측이라, 하루 이틀 어긋나는 건 자연스러워요.' },
    { phase: 'all', h: '감정을 호르몬 탓으로 돌리지 마세요', b: '"그날이라 예민하구나"는 진짜 고민을 가볍게 만드는 말로 들려요. 이유를 따지기보다 "오늘 많이 힘들었구나"라고 받아 주세요.' }
  ];
  const CARE_DOCTOR = [
    '생리대가 1시간마다 흠뻑 젖는 일이 몇 시간 이어질 때',
    '생리가 7일 넘게 이어지거나, 500원 동전보다 큰 핏덩이가 자주 나올 때',
    '생리통이 전보다 갑자기 심해졌거나, 평소 먹는 진통제와 휴식으로도 일상생활이 어려울 때',
    '생리 기간이 아닌데 피가 비치거나, 관계 후 출혈·통증이 있을 때',
    '냄새나는 분비물이 있거나, 생리가 끝난 뒤에도 아랫배·골반 통증이 계속될 때',
    '주기가 몇 달째 크게 불규칙하거나, 생리가 3개월 넘게 없을 때'
  ];
  const CARE_URGENT = '탐폰을 쓰는 중에 갑자기 고열·구토·발진이 생기거나, 어지러워 쓰러질 것 같으면 바로 응급실로 가세요.';
  const CARE_MYTHS = [
    ['생리 중 운동은 해롭다', '무리한 운동만 피하면 돼요. 걷기·스트레칭 같은 가벼운 운동은 오히려 생리통과 처지는 기분에 도움이 돼요.'],
    ['생리 중엔 머리 감거나 샤워하면 안 된다', '근거 없는 속설이에요. 따뜻한 물로 씻으면 개운하고 위생에도 좋아요.'],
    ['생리통은 원래 참는 거고, 출산하면 낫는다', '사람마다 달라요. 일상이 힘들 만큼 아프면 자궁내막증 같은 질환일 수 있어 진료를 받아 보는 게 좋아요.'],
    ['생리 중엔 임신이 안 된다', '가능성은 낮지만 0은 아니에요. 주기가 짧거나 불규칙하면 생길 수 있어요.']
  ];
  const CARE_SRC = '참고: ACOG(미국산부인과학회), NHS(영국 국민보건서비스, 배란통 포함), Mayo Clinic, 질병관리청 국가건강정보포털. 일반 정보이며 진료를 대신하지 않아요.';
  function careKnowledge(phase, girl) {
    const base = girl ? DAUGHTER_TIPS.concat(CARE_TIPS) : CARE_TIPS;
    const tips = phase ? base.filter(x => x.phase === phase).concat(base.filter(x => x.phase !== phase)) : base;
    const tip = x => `<p style="margin:0 0 4px;font-size:15px;font-weight:700">${x.h}</p><p class="sub" style="margin:0 0 12px;line-height:1.6;font-size:14px">${x.b}</p>`;
    return `<div class="card"><h2>알아두면 좋은 것</h2>
        ${phase ? `<p class="sub" style="margin:-4px 0 10px;font-size:12px">지금 시기(${CARE_PHASES[phase]})에 맞는 것부터 보여요</p>` : ''}
        ${tips.slice(0, 3).map(tip).join('')}
        <details><summary class="sub" style="cursor:pointer;font-size:14px;padding:6px 0">더 보기 (${tips.length - 3}개)</summary><div style="margin-top:10px">${tips.slice(3).map(tip).join('')}</div></details>
      </div>
      <div class="card"><h2>이럴 땐 병원을 권해 주세요</h2>
        <ul style="margin:0;padding-left:18px;line-height:1.6;font-size:14px">${CARE_DOCTOR.map(x => `<li style="margin-bottom:6px">${x}</li>`).join('')}</ul>
        <p style="margin:10px 0 0;font-size:14px;line-height:1.6;font-weight:700">${CARE_URGENT}</p>
      </div>
      <div class="card"><details><summary style="cursor:pointer;font-size:16px;font-weight:700">잘못 알려진 속설</summary>
        <div style="margin-top:12px">${CARE_MYTHS.map(([m, r]) => `<p style="margin:0 0 4px;font-size:14px;font-weight:700"><s>${m}</s></p><p class="sub" style="margin:0 0 12px;line-height:1.6;font-size:14px">${r}</p>`).join('')}</div>
      </details></div>
      <p class="note">${CARE_SRC}</p>`;
  }
  function careDetail(it) { const l = careLib(it.id); return it.detail || (l && l.detail) || ''; }
  // ── 여러 명 연결 (예: 아내 + 딸) ──
  // 딸용 기본 챙기기 (offset = 생리 예정일 며칠 전)
  const DAUGHTER_LIB = [
    { id: 'd_stock', phase: 'pms', offset: 6, cat: '준비물', notify: true, def: true, title: '생리대 남은 양 확인하기', detail: '딸이 쓰는 크기를 알아 두고, 떨어지기 전에 채워 두세요.' },
    { id: 'd_pouch', phase: 'pms', offset: 5, cat: '준비물', notify: true, def: true, title: '학교 가방에 생리대 파우치 챙겨 주기', detail: '생리대 몇 개와 여분 속옷, 물티슈를 작은 파우치에 넣어 두면 학교에서 당황하지 않아요.' },
    { id: 'd_pe', phase: 'pms', offset: 3, cat: '일정', notify: false, def: true, title: '이번 주 체육·수영 수업 확인하기', detail: '생리와 겹치면 어떻게 할지 미리 같이 정해 두면 마음이 편해요.' },
    { id: 'd_snack', phase: 'pms', offset: 2, cat: '준비물', notify: false, def: true, title: '좋아하는 간식 챙겨 두기', detail: '생리 전엔 단 게 당길 수 있어요. 좋아하는 간식을 슬쩍 두세요.' },
    { id: 'd_mom', phase: 'pms', offset: 1, cat: '대화', notify: false, title: '엄마와 챙길 일 나누기', detail: '아빠가 챙길 것과 엄마가 챙길 것을 나눠 두면 자연스러워요.' },
    { id: 'd_heat', phase: 'period_early', offset: 0, cat: '준비물', notify: true, def: true, title: '찜질팩·핫팩 챙겨 주기', detail: '배가 아프다고 하면 따뜻하게 해 주세요. 너무 뜨겁지 않게, 맨살에 오래 대지 않게 해 주세요.' },
    { id: 'd_drink', phase: 'period_early', offset: 0, cat: '준비물', notify: false, def: true, title: '따뜻한 음료 건네기', detail: '말없이 건네는 따뜻한 차 한 잔이면 충분해요.' },
    { id: 'd_words', phase: 'period_early', offset: -1, cat: '대화', notify: false, def: true, title: '"아프면 언제든 말해" 한마디', detail: '부끄러워하지 않게, 대수롭지 않게 말해 주는 게 좋아요.' },
    { id: 'd_sleep', phase: 'period_early', offset: -1, cat: '일정', notify: false, title: '일찍 푹 쉬게 해 주기', detail: '늦게까지 무리하지 않게, 일찍 쉬도록 도와주세요.' },
    { id: 'd_after', phase: 'after', offset: -6, cat: '대화', notify: false, title: '"이번에도 잘 지나갔네" 말해 주기', detail: '지나간 며칠을 알아봐 주는 한마디예요.' }
  ];
  const DAUGHTER_DEFAULT = DAUGHTER_LIB.filter(x => x.def).map(({ id, title, offset, notify }) => ({ id, title, offset, notify }));
  const DAUGHTER_TIPS = [
    { phase: 'all', h: '처음 몇 년은 주기가 들쑥날쑥해요', b: '초경 뒤 몇 년은 주기가 21~45일로 들쑥날쑥한 게 흔해요. 예정일이 어긋나도 괜찮아요. 3개월 넘게 없거나 한 달에 두 번 넘게 오면 진료를 받아 보세요.' },
    { phase: 'all', h: '먼저 묻기보다 편하게 해 주세요', b: '아빠에게 말하기 쑥스러울 수 있어요. 꼬치꼬치 묻기보다 필요한 걸 챙겨 두고, 언제든 말해도 된다는 것만 알려 주세요.' }
  ];
  const FAM_COLORS = ['var(--ink)', '#D9457A', '#2F80ED'];
  // 연결된 사람마다 역할(아내/딸). 새로 연결되면 첫 사람은 아내, 다음부터는 딸로 정하고 설정에서 바꿀 수 있다
  function famRoles() {
    const s = data.settings; const roles = Object.assign({}, s.famRoles || {}); let changed = false;
    for (const r of famCache || []) if (!roles[r.owner_id]) { roles[r.owner_id] = Object.values(roles).includes('partner') ? 'daughter' : 'partner'; changed = true; }
    if (changed) { s.famRoles = roles; saveLocal(); }
    return roles;
  }
  function famRole(id) { return famRoles()[id] || 'partner'; }
  function famList() {
    const R = famRoles();
    return (famCache || []).slice().sort((a, b) => ((R[a.owner_id] === 'partner' ? 0 : 1) - (R[b.owner_id] === 'partner' ? 0 : 1)) || String(a.name || '').localeCompare(String(b.name || '')));
  }
  function famColor(id) { const i = famList().findIndex(r => r.owner_id === id); return FAM_COLORS[(i < 0 ? 0 : i) % FAM_COLORS.length]; }
  function careItemsFor(id) {
    if (famRole(id) === 'partner') return careItems();
    const by = data.settings.careItemsBy || {};
    return (by[id] && by[id].length) ? by[id] : DAUGHTER_DEFAULT.map(x => Object.assign({}, x));
  }
  function setCareItemsFor(id, list) {
    const s = data.settings;
    if (famRole(id) === 'partner') s.careItems = list;
    else s.careItemsBy = Object.assign({}, s.careItemsBy || {}, { [id]: list });
  }
  function careLibFor(id) { return famRole(id) === 'partner' ? CARE_LIB : DAUGHTER_LIB; }
  // 체크 기록 열쇠: 아내는 예전 그대로 주기 시작일, 다른 사람은 "사람|시작일"
  function careDoneKey(id, start) { return famRole(id) === 'partner' ? start : id + '|' + start; }
  // 한 사람의 지금 상태
  function famState(r) {
    const t = C.today(), c = nextCycleOf(r);
    let big = '예정 정보를 기다리는 중', sub = '공유가 업데이트되면 바뀌어요', phase = null, short = '기다리는 중';
    if (c) {
      const dStart = C.diffDays(t, c.start), careS = c.care_start || c.start;
      phase = dStart > 7 ? 'after' : carePhase(dStart);
      if ((r.cycles || []).some(x => x.ovulation && Math.abs(C.diffDays(t, x.ovulation)) <= 1)) phase = 'ovulation';
      if (c.end && t >= c.start && t <= c.end) { big = '지금 생리 중이에요'; sub = `${md(c.end)}까지 · 따뜻하게 챙겨 주세요`; short = '생리 중'; }
      else if (t >= careS && t < c.start) { big = '지금 배려 기간이에요'; sub = `생리 예정 ${md(c.start)}`; short = `배려 기간 · 예정 D-${dStart}`; }
      else { big = `생리 예정 D-${dStart}`; sub = `${md(c.start)}${c.care_start ? ` · 배려 기간 ${md(c.care_start).replace(/ \(.\)$/, '')}부터` : ''}`; short = `생리 예정 D-${dStart}`; }
      if (phase === 'ovulation' && short.indexOf('생리 중') < 0) short = '배란 예정일 무렵 · ' + short;
    }
    return { c, big, sub, phase, short };
  }
  // 한 사람의 챙길 일 목록 (날짜 계산 포함)
  function famTasks(r) {
    const t = C.today(), c = nextCycleOf(r), id = r.owner_id;
    const hasOv = (r.cycles || []).some(x => x.ovulation);
    const ovC = (r.cycles || []).find(x => x.ovulation && x.ovulation >= C.addDays(t, -2)) || null;
    const key = c ? careDoneKey(id, c.start) : '';
    const done = ((data.settings.careDone || {})[key]) || (famRole(id) === 'partner' ? [] : []);
    const items = careItemsFor(id).filter(it => it.base !== 'ov' || hasOv);
    return {
      key, hasOv, allItems: careItemsFor(id),
      tasks: items.map(it => {
        const day = it.base === 'ov' ? careDay(it, ovC) : careDay(it, c);
        const dd = day ? C.diffDays(t, day) : null;
        const isDone = done.includes(it.id);
        return { it, r, day, dd, isDone, fin: isDone || (dd != null && dd < 0), key };
      })
    };
  }
  function careDetailOf(it) { const l = careLib(it.id) || DAUGHTER_LIB.find(x => x.id === it.id); return it.detail || (l && l.detail) || ''; }
  function careRow(x, tag) {
    const { it, r, day, dd, isDone } = x;
    const when = !day ? careWhenOf(it) : dd === 0 ? '오늘' : dd === 1 ? `내일 · ${md(day)}` : dd > 0 ? `${md(day)} · ${dd}일 뒤` : `${md(day)} 지남`;
    const det = careDetailOf(it);
    const o = esc(r.owner_id);
    return `<div class="item" style="align-items:flex-start;gap:10px">
        <label style="display:flex;gap:10px;align-items:flex-start;flex:1;cursor:pointer;min-height:44px">
          <input type="checkbox" data-care-done="${esc(it.id)}" data-owner="${o}" data-key="${esc(x.key)}" ${isDone ? 'checked' : ''} ${x.key ? '' : 'disabled'} style="width:22px;height:22px;margin-top:2px;accent-color:var(--accent);flex-shrink:0">
          <span style="line-height:1.45${isDone ? ';text-decoration:line-through;color:var(--sub)' : ''}">${tag ? `<span class="famtag" style="--fc:${famColor(r.owner_id)}">${esc(r.name || '가족')}</span>` : ''}${esc(it.title)}<br><span class="sub" style="font-size:12px${dd != null && dd >= 0 && dd <= 1 ? ';color:var(--accent);font-weight:700' : ''}">${when}</span>${det && !isDone && dd != null && dd >= 0 && dd <= 3 ? `<br><span class="sub" style="font-size:13px;line-height:1.5">${esc(det)}</span>` : ''}</span>
        </label>
        <button type="button" class="iconbtn" data-care-bell="${esc(it.id)}" data-owner="${o}" aria-pressed="${!!it.notify}" aria-label="${esc(it.title)} 알림 ${it.notify ? '끄기' : '켜기'}" style="flex-shrink:0;color:${it.notify ? 'var(--ink)' : 'var(--line)'}">
          <svg aria-hidden="true" viewBox="0 0 24 24" width="20" height="20" fill="${it.notify ? 'currentColor' : 'none'}" stroke="currentColor" stroke-width="2" stroke-linejoin="round"><path d="M6 16V11a6 6 0 0 1 12 0v5l2 2H4z"/><path d="M10 20a2 2 0 0 0 4 0" fill="none"/></svg>
        </button>
        <button type="button" class="iconbtn" data-care-del="${esc(it.id)}" data-owner="${o}" aria-label="${esc(it.title)} 지우기" style="flex-shrink:0">✕</button>
      </div>`;
  }
  function famChips(withAll) {
    const L = famList();
    if (L.length < 2) return '';
    return `<div class="chips" style="margin-bottom:10px">${withAll ? `<button type="button" class="chip" data-fam="all" aria-pressed="${ui.famSel === 'all'}">전체</button>` : ''}${L.map(x => `<button type="button" class="chip" data-fam="${esc(x.owner_id)}" aria-pressed="${x.owner_id === ui.famSel}"><i class="famdot" style="background:${famColor(x.owner_id)}"></i>${esc(x.name || '가족')}</button>`).join('')}</div>`;
  }
  function famPick() {
    const L = famList();
    if (!L.length) return null;
    if (ui.famSel === 'all' && L.length > 1) return 'all';
    if (!ui.famSel || !L.find(r => r.owner_id === ui.famSel)) ui.famSel = L.length > 1 ? 'all' : L[0].owner_id;
    return ui.famSel;
  }
  function renderCare() {
    setTabs('care');
    const t = C.today();
    const s = data.settings;
    const pushOn = user && localStorage.getItem('cycle-push:' + user.id);
    if (!famCache) {
      $out.innerHTML = `<h1>챙기기</h1><p class="note">불러오는 중…</p>`;
      const target = $out;
      loadFamily().then(rows => { famCache = rows; syncReminders(); if (document.body.contains(target)) render(true); });
      return;
    }
    ensureFamily(() => render(true));
    if (!famCache.length) {
      // 연결 전: 날짜 없이 시기별 할 일과 지식을 보여 준다
      const items = careItems().slice().sort((a, b) => b.offset - a.offset);
      const groups = Object.keys(CARE_PHASES).map(ph => {
        const its = items.filter(it => phaseOf(it) === ph);
        if (!its.length) return '';
        return `<p class="sub" style="margin:14px 0 4px;font-size:13px;font-weight:700">${CARE_PHASES[ph]}</p>
          <div class="list">${its.map(it => `<div class="item" style="align-items:flex-start"><span style="line-height:1.45">${esc(it.title)}<br><span class="sub" style="font-size:12px">${careWhenOf(it)}${careDetail(it) ? ' · ' + esc(careDetail(it)) : ''}</span></span></div>`).join('')}</div>`;
      }).join('');
      $out.innerHTML = `${BLOSSOM}<p class="sub" style="position:relative">챙기기</p><h1>아직 연결 전이에요</h1>
        <div class="card"><p style="margin:0;font-size:14px;line-height:1.6">아내 폰의 설정 → 가족과 공유에서 초대 코드를 받아, 이 폰의 설정 → 가족 알림 받기에 입력하면 날짜에 맞춰 알려 드려요. 그전에는 시기별로 챙길 일을 미리 봐 두세요.</p>
          <div class="center" style="margin-top:12px"><button class="btn soft" id="goFam">초대 코드 입력하기</button></div></div>
        <div class="card"><h2>시기별로 챙길 일</h2>${groups}</div>
        ${careKnowledge(null)}`;
      document.getElementById('goFam').onclick = () => { location.hash = '#settings'; render(); setTimeout(() => { const el = document.getElementById('codeIn'); if (el) { el.scrollIntoView({ block: 'center' }); el.focus(); } }, 50); };
      return;
    }
    const sel = famPick();
    const people = famList();
    const ordered = xs => xs.sort((a, b) => (a.day || '9') < (b.day || '9') ? -1 : (a.day || '9') > (b.day || '9') ? 1 : 0);
    const fbox = fin => fin.length ? `<details style="margin-top:10px"${ui.finOpen ? ' open' : ''} id="finBox"><summary class="sub" style="cursor:pointer;font-size:14px;padding:6px 0">끝난 일 ${fin.length}개 보기</summary><div class="list" style="margin-top:6px;opacity:.75">${fin.map(x => careRow(x, sel === 'all')).join('')}</div></details>` : '';
    const pushCard = sb && user && !pushOn ? '<div class="card between"><span style="font-size:14px">챙길 날 알림 받기</span><button class="btn soft" id="np">알림 켜기</button></div>' : '';
    if (sel === 'all') {
      const all = people.flatMap(r => famTasks(r).tasks);
      const act = ordered(all.filter(x => !x.fin)), fin = ordered(all.filter(x => x.fin));
      const today = act.filter(x => x.dd === 0).length;
      const girl = people.some(r => famRole(r.owner_id) === 'daughter');
      $out.innerHTML = `${BLOSSOM}${famChips(true)}
        <p class="sub" style="position:relative">가족 챙기기</p>
        <h1>${today ? `오늘 챙길 일 ${today}개` : '오늘은 챙길 일이 없어요'}</h1>
        <div class="card" style="margin-top:12px"><div class="list">${people.map(r => { const st = famState(r); return `<button type="button" class="item famrow" data-fam="${esc(r.owner_id)}" style="width:100%;text-align:left;background:none;border-left:0;border-right:0;border-top:0;color:inherit;font:inherit;cursor:pointer"><span style="display:flex;align-items:center;gap:10px;flex:1"><i class="famdot" style="background:${famColor(r.owner_id)}"></i><span><b style="font-size:15px">${esc(r.name || '가족')}</b><br><span class="sub" style="font-size:13px">${st.short}</span></span></span>${ARROW_R}</button>`; }).join('')}</div></div>
        ${pushCard}
        <div class="card"><h2>이번에 챙길 일</h2>
          <div class="list">${act.filter(x => x.dd == null || x.dd <= 7).map(x => careRow(x, true)).join('') || '<p class="sub" style="margin:8px 0;font-size:14px">일주일 안에 챙길 일은 없어요.</p>'}</div>
          ${act.some(x => x.dd > 7) ? `<details style="margin-top:10px"${ui.laterOpen ? ' open' : ''} id="laterBox"><summary class="sub" style="cursor:pointer;font-size:14px;padding:6px 0">나중에 할 일 ${act.filter(x => x.dd > 7).length}개 보기</summary><div class="list" style="margin-top:6px">${act.filter(x => x.dd > 7).map(x => careRow(x, true)).join('')}</div></details>` : ''}
          ${fbox(fin)}
          <p class="note">이름을 누르면 그 사람의 목록을 고치고 추천 항목을 더할 수 있어요. 같은 날 챙길 일은 알림 하나로 묶어서 보내요.</p>
        </div>
        ${careKnowledge(null, girl)}`;
    } else {
      const r = people.find(x => x.owner_id === sel);
      const id = r.owner_id, who = esc(r.name || '가족'), girl = famRole(id) === 'daughter';
      const st = famState(r), ft = famTasks(r);
      const act = ordered(ft.tasks.filter(x => !x.fin)), fin = ordered(ft.tasks.filter(x => x.fin));
      const have = new Set(ft.allItems.map(x => x.id));
      const more = careLibFor(id).filter(x => !have.has(x.id));
      $out.innerHTML = `${BLOSSOM}${famChips(true)}
        <p class="sub" style="position:relative">${who}님 챙기기</p>
        <h1>${st.big}</h1>
        <p class="sub" style="margin-top:4px">${st.sub}</p>
        ${pushCard}
        <div class="card"><h2>이번에 챙길 일</h2>
          <div class="list">${act.map(x => careRow(x, false)).join('') || '<p class="sub" style="margin:8px 0;font-size:14px">지금 챙길 일은 다 끝났어요.</p>'}</div>
          ${fbox(fin)}
          ${!ft.hasOv && ft.allItems.some(it => it.base === 'ov') ? `<p class="note">배란일 무렵 챙길 일은 ${who}님이 설정 → 가족과 공유에서 "배란 예정일도 알리기"를 켜 두면 날짜에 맞춰 보여요.</p>` : ''}
          ${more.length ? `<details style="margin-top:12px"><summary class="sub" style="cursor:pointer;font-size:14px;padding:6px 0">추천 목록에서 더 고르기 (${more.length}개)</summary>
            <div class="list" style="margin-top:8px">${more.map(x => `<div class="item" style="align-items:flex-start;gap:10px"><span style="flex:1;line-height:1.45">${esc(x.title)}<br><span class="sub" style="font-size:12px">${careWhenOf(x)} · ${x.cat}</span></span><button class="btn small soft" data-care-pick="${x.id}" aria-label="${esc(x.title)} 추가">추가</button></div>`).join('')}</div></details>` : ''}
          <div class="row" style="margin-top:12px;flex-wrap:wrap">
            <input type="text" id="careNew" maxlength="40" placeholder="직접 추가: 예) 핫팩 사 두기" aria-label="챙길 일 추가" style="flex:1 1 160px">
            <select id="careOff" aria-label="언제" style="width:auto;flex:0 0 auto">${[7, 5, 3, 2, 1, 0, -1, -2, -4, -7].map(n => `<option value="${n}" ${n === 2 ? 'selected' : ''}>${careWhen(n)}</option>`).join('')}</select>
            <button class="btn small" id="careAdd">추가</button>
          </div>
          <p class="note">종 모양을 누르면 그 항목의 알림을 켜고 끌 수 있어요. 같은 날 챙길 일은 알림 하나로 묶어서, 설정에서 정한 시간(기본 저녁 7시)에 보내요.</p>
        </div>
        ${careKnowledge(st.phase, girl)}`;
      const lib = careLibFor(id);
      document.querySelectorAll('[data-care-pick]').forEach(b => b.onclick = () => { const x = lib.find(z => z.id === b.dataset.carePick); setCareItemsFor(id, careItemsFor(id).concat([Object.assign({ id: x.id, title: x.title, offset: x.offset, notify: x.notify }, x.base ? { base: x.base } : {})])); commit(); syncReminders(); render(true); toast('추가했어요.'); });
      document.getElementById('careAdd').onclick = () => {
        const v = document.getElementById('careNew').value.trim().slice(0, 40); if (!v) return toast('챙길 일을 입력해 주세요.');
        setCareItemsFor(id, careItemsFor(id).concat([{ id: 'u' + Date.now().toString(36), title: v, offset: +document.getElementById('careOff').value, notify: true }]));
        commit(); syncReminders(); render(true); toast('추가했어요.');
      };
    }
    const fb = document.getElementById('finBox'); if (fb) fb.ontoggle = () => { ui.finOpen = fb.open; };
    const lb = document.getElementById('laterBox'); if (lb) lb.ontoggle = () => { ui.laterOpen = lb.open; };
    const np = document.getElementById('np'); if (np) np.onclick = enablePush;
    document.querySelectorAll('[data-fam]').forEach(b => b.onclick = () => { ui.famSel = b.dataset.fam; ui.finOpen = false; render(true); scrollTo(0, 0); });
    const saveFor = (id, list) => { setCareItemsFor(id, list); commit(); syncReminders(); render(true); };
    document.querySelectorAll('[data-care-done]').forEach(b => b.onchange = () => {
      const key = b.dataset.key; if (!key) return;
      const all = Object.assign({}, s.careDone || {}); const arr = (all[key] || []).filter(x => x !== b.dataset.careDone);
      if (b.checked) arr.push(b.dataset.careDone);
      all[key] = arr;
      // 사람마다 최근 몇 주기만 보관
      const keys = Object.keys(all), groups = {};
      keys.forEach(k => { const g = k.includes('|') ? k.split('|')[0] : ''; (groups[g] = groups[g] || []).push(k); });
      Object.values(groups).forEach(ks => ks.sort().slice(0, -4).forEach(k => delete all[k]));
      s.careDone = all; commit();
      // 위 목록에서 체크한 항목: 줄이 그어진 뒤 천천히 사라지고 나서 다시 그린다
      const row = b.closest('.item');
      if (b.checked && row && !row.closest('#finBox')) {
        document.querySelectorAll('[data-care-done]').forEach(x => x.disabled = true);
        const txt = row.querySelector('label > span'); if (txt) { txt.style.transition = 'color .3s'; txt.style.color = 'var(--sub)'; txt.style.textDecoration = 'line-through'; }
        row.style.maxHeight = row.offsetHeight + 'px'; row.style.overflow = 'hidden';
        void row.offsetHeight;
        row.classList.add('leaving');
        setTimeout(() => render(true), 1100);
      } else render(true);
    });
    document.querySelectorAll('[data-care-bell]').forEach(b => b.onclick = () => { const id = b.dataset.owner; saveFor(id, careItemsFor(id).map(x => x.id === b.dataset.careBell ? Object.assign({}, x, { notify: !x.notify }) : x)); });
    document.querySelectorAll('[data-care-del]').forEach(b => b.onclick = () => { const id = b.dataset.owner; if (confirm('이 항목을 지울까요?')) saveFor(id, careItemsFor(id).filter(x => x.id !== b.dataset.careDel)); });
  }
  async function loadFamily() {
    if (!sb || !user) return [];
    const { data: rows } = await sb.from('share_summaries').select('owner_id, name, scope, next_start, care_start, care_end, cycles, past').neq('owner_id', user.id);
    return rows || [];
  }
  function famDayType(r, d) {
    const t = C.today();
    for (const p of (r.past || [])) {
      const end = p.end || (p.start <= t ? t : p.start);   // 진행 중이면 오늘까지만 기록으로
      if (d >= p.start && d <= end) return 'period';
    }
    for (const c of (r.cycles || [])) {
      if (c.end ? (d >= c.start && d <= c.end) : d === c.start) return 'predicted';
      if (c.care_start && d >= c.care_start && d < c.start) return 'care';
      if (c.ovulation === d) return 'ovulation';
      if (c.fertile_start && d >= c.fertile_start && d <= c.fertile_end) return 'fertile';
    }
    return 'none';
  }
  function renderHusbandCalendar() {
    setTabs('calendar');
    const t = C.today();
    if (!famCache) {
      $out.innerHTML = `<h1>가족 달력</h1><p class="note">불러오는 중…</p>`;
      const target = $out;
      loadFamily().then(rows => { famCache = rows; if (document.body.contains(target)) render(true); });
      return;
    }
    // 화면을 그린 뒤 최신 정보를 한 번 더 받아와 달라졌으면 다시 그린다
    loadFamily().then(rows => { if (JSON.stringify(rows) !== JSON.stringify(famCache)) { famCache = rows; render(true); } });
    const linked = famCache.length > 0;
    const sel = linked ? famPick() : null;
    const ALL = sel === 'all';
    const people = famList();
    const r = linked ? (ALL ? people[0] : people.find(x => x.owner_id === sel)) : { cycles: [], scope: 'period', name: '' };
    if (!ui.calMonth) ui.calMonth = t.slice(0, 7);
    if (!ui.calSel) ui.calSel = t;
    const [y, m] = ui.calMonth.split('-').map(Number);
    const first = new Date(y, m - 1, 1);
    const startDay = C.addDays(C.fmt(first), -first.getDay());
    const cells = [];
    for (let i = 0; i < 42; i++) {
      const d = C.addDays(startDay, i);
      if (i >= 35 && C.parse(d).getMonth() !== m - 1) break;
      if (ALL) {
        // 전체: 칸은 칠하지 않고 사람별 색 표시 (● 생리 예정, ○ 배려 기간, ◆ 배란 예정일)
        const marks = people.map(p => { const ty = famDayType(p, d); return ty === 'none' || ty === 'fertile' ? '' : `<i class="fm-${ty}" style="--fc:${famColor(p.owner_id)}"></i>`; }).join('');
        const cls = ['day', C.parse(d).getMonth() !== m - 1 ? 'out' : '', d === t ? 'today' : '', d === ui.calSel ? 'sel' : ''].join(' ');
        const lab = people.map(p => { const ty = famDayType(p, d); return ty === 'none' ? '' : `${p.name || '가족'} ${({ period: '생리 기록', predicted: '생리 예정', care: '배려 기간', ovulation: '배란 예정일', fertile: '가임기' })[ty]}`; }).filter(Boolean).join(', ');
        cells.push(`<button type="button" class="${cls}" data-d="${d}" aria-label="${md(d)}${lab ? ', ' + esc(lab) : ''}">${C.parse(d).getDate()}${marks ? `<span class="fm" aria-hidden="true">${marks}</span>` : ''}</button>`);
        continue;
      }
      const type = famDayType(r, d);
      const cls = ['day', type !== 'none' ? type : '', C.parse(d).getMonth() !== m - 1 && type === 'none' ? 'out' : '', d === t ? 'today' : '', d === ui.calSel ? 'sel' : ''].join(' ');
      cells.push(`<button type="button" class="${cls}" data-d="${d}" aria-label="${md(d)}">${C.parse(d).getDate()}</button>`);
    }
    const hasOvul = (r.cycles || []).some(c => c.ovulation);
    const hasFert = (r.cycles || []).some(c => c.fertile_start);
    const who = esc(r.name || '가족');
    const ty = famDayType(r, ui.calSel);
    const msg = { period: ['생리 기록', '기록된 생리 기간이에요.'], predicted: ['생리 예정', '몸이 힘든 날이에요. 따뜻하게 챙겨 주세요.'], care: ['배려 기간', '생리 전이라 예민하거나 피곤할 수 있어요.'], ovulation: ['배란 예정일', '배란 무렵 아랫배가 아플 수 있어요. 따뜻하게 챙겨 주세요. (예측한 날짜라 실제와 다를 수 있어요)'], fertile: ['가임기', '예측한 기간이라 실제와 다를 수 있어요.'] }[ty] || ['평소', ''];
    $out.innerHTML = `
      ${linked ? famChips(true) : ''}
      ${linked ? `<p class="sub" style="text-align:center">${ALL ? '가족 공유 일정' : who + '님의 공유 일정'}</p>` : '<p class="sub" style="text-align:center">아직 연결 전이에요</p>'}
      <div class="between">
        <button class="iconbtn" id="calPrev" aria-label="이전 달">${ARROW_L}</button>
        <h1 style="margin:0">${y}년 ${m}월</h1>
        <button class="iconbtn" id="calNext" aria-label="다음 달">${ARROW_R}</button>
      </div>
      <div class="week"><span>일</span><span>월</span><span>화</span><span>수</span><span>목</span><span>금</span><span>토</span></div>
      <div class="days">${cells.join('')}</div>
      ${ALL ? `<div class="legend">${people.map(p => `<span><i class="famdot" style="background:${famColor(p.owner_id)}"></i>${esc(p.name || '가족')}</span>`).join('')}</div>
      <div class="legend" style="margin-top:4px">${people.some(p => (p.past || []).length) ? '<span><i class="fm-period" style="--fc:var(--sub)"></i>생리 기록</span>' : ''}<span><i class="fm-predicted" style="--fc:var(--sub)"></i>생리 예정</span><span><i class="fm-care" style="--fc:var(--sub)"></i>배려 기간</span>${people.some(p => (p.cycles || []).some(c => c.ovulation)) ? '<span><i class="fm-ovulation" style="--fc:var(--sub)"></i>배란 예정일</span>' : ''}</div>
      <div class="card" style="margin-top:16px">
        <p class="sub">${md(ui.calSel)}${ui.calSel === t ? ' · 오늘' : ''}</p>
        <div class="list" style="margin-top:6px">${people.map(p => { const ty = famDayType(p, ui.calSel); const mm = { period: '생리 기록', predicted: '생리 예정', care: '배려 기간', ovulation: '배란 예정일', fertile: '가임기' }[ty] || '평소'; return `<div class="item"><span style="display:flex;align-items:center;gap:8px"><i class="famdot" style="background:${famColor(p.owner_id)}"></i>${esc(p.name || '가족')}</span><b style="font-size:15px">${mm}</b></div>`; }).join('')}</div>
      </div>
      <p class="note">공유받은 지난 생리 날짜와 예측 날짜예요. 이름을 누르면 한 사람씩 자세히 볼 수 있어요.</p>` : ''}
      ${linked && !ALL ? `<div class="legend">
        ${r.scope !== 'period' ? '<span><i class="sw care"></i>배려 기간</span>' : ''}
        ${(r.past || []).length ? '<span><i class="sw period"></i>생리 기록</span>' : ''}<span><i class="sw pred"></i>생리 예정</span>
        ${hasFert ? '<span><i class="sw fertile"></i>가임기</span>' : ''}${hasOvul ? '<span><i class="sw ovul"></i>배란 예정일</span>' : ''}
      </div>
      ` : ''}
      ${linked && !ALL ? `<div class="card" style="margin-top:16px">
        <p class="sub">${md(ui.calSel)}${ui.calSel === t ? ' · 오늘' : ''}</p>
        <p class="big">${msg[0]}</p>
        ${msg[1] ? `<p class="sub" style="margin-top:4px">${msg[1]}</p>` : ''}
      </div>` : ''}
      ${linked ? '' : '<div class="card" style="margin-top:14px"><p style="margin:0;font-size:14px;line-height:1.6">아내 폰에서 받은 초대 코드를 설정 → 가족 알림 받기에 입력하면, 이 달력에 배려 기간과 생리 예정일이 표시돼요.</p></div>'}
      ${linked && !ALL ? `<p class="note">${who}님이 공유한 지난 생리 날짜와 예측 날짜예요. 내 기록 달력은 설정 → 남편 모드를 끄면 다시 보여요.</p>` : ''}`;
    document.getElementById('calPrev').onclick = () => { ui.calMonth = C.fmt(new Date(y, m - 2, 1)).slice(0, 7); render(true); };
    document.getElementById('calNext').onclick = () => { ui.calMonth = C.fmt(new Date(y, m, 1)).slice(0, 7); render(true); };
    document.querySelectorAll('[data-d]').forEach(b => b.onclick = () => { if (ui.swiped && Date.now() - ui.swiped < 450) return; ui.calSel = b.dataset.d; render(true); });
    document.querySelectorAll('[data-fam]').forEach(b => b.onclick = () => { ui.famSel = b.dataset.fam; render(true); });
  }

  // 달력을 좌우로 끌어서 달 넘기기 (아내·남편 달력 공용)
  // 손가락을 따라 달력이 끌려오고, 충분히 밀면 밀려 나가면서 다음 달이 반대쪽에서 들어온다
  (function () {
    let sx = null, sy = null, st = 0, lock = null, grid = null, dx = 0;
    const W = () => (grid && grid.offsetWidth) || 360;
    const set = (x, ms, ease) => {
      if (!grid) return;
      grid.style.transition = ms ? `transform ${ms}ms ${ease || 'ease-out'}, opacity ${ms}ms ${ease || 'ease-out'}` : 'none';
      grid.style.transform = x ? `translateX(${x}px)` : '';
      grid.style.opacity = x ? String(Math.max(0.35, 1 - Math.abs(x) / (W() * 1.4))) : '';
    };
    document.addEventListener('touchstart', e => {
      const g = e.target.closest && e.target.closest('.days, .week');
      if (!g || e.touches.length !== 1) { sx = null; return; }
      grid = document.querySelector('.days');
      sx = e.touches[0].clientX; sy = e.touches[0].clientY; st = Date.now(); lock = null; dx = 0;
    }, { passive: true });
    document.addEventListener('touchmove', e => {
      if (sx == null) return;
      const mx = e.touches[0].clientX - sx, my = e.touches[0].clientY - sy;
      if (!lock && (Math.abs(mx) > 8 || Math.abs(my) > 8)) lock = Math.abs(mx) > Math.abs(my) ? 'h' : 'v';
      if (lock !== 'h') return;
      if (e.cancelable) e.preventDefault();
      // 손가락보다 살짝 덜 따라오게 해서 고무줄 느낌
      dx = mx * 0.9;
      set(dx, 0);
    }, { passive: false });
    const finish = (e) => {
      if (sx == null) return;
      sx = null;
      if (lock !== 'h') { lock = null; return; }
      lock = null;
      ui.swiped = Date.now();   // 손을 뗄 때 날짜가 눌린 것으로 처리되지 않게
      if (e && e.cancelable) e.preventDefault();
      const fast = Math.abs(dx) > 30 && Math.abs(dx) / Math.max(1, Date.now() - st) > 0.45;
      if (Math.abs(dx) < W() * 0.22 && !fast) { set(0, 220, 'cubic-bezier(.2,.8,.2,1)'); return; }
      const dir = dx < 0 ? 1 : -1;   // 1: 다음 달
      const btn = document.getElementById(dir > 0 ? 'calNext' : 'calPrev');
      if (!btn) { set(0, 200); return; }
      set(-dir * W() * 1.05, 170, 'ease-in');
      setTimeout(() => {
        btn.click();
        grid = document.querySelector('.days');
        if (!grid) return;
        set(dir * W() * 0.6, 0);
        void grid.offsetWidth;
        set(0, 240, 'cubic-bezier(.2,.8,.2,1)');
        setTimeout(() => { if (grid) { grid.style.transition = ''; grid.style.opacity = ''; } }, 260);
      }, 170);
    };
    document.addEventListener('touchend', finish, { passive: false });
    document.addEventListener('touchcancel', () => { if (sx != null && lock === 'h') set(0, 200); sx = null; lock = null; });
    // 밀고 난 직후의 날짜 클릭은 무시
    document.addEventListener('click', e => {
      if (ui.swiped && Date.now() - ui.swiped < 450 && e.target.closest && e.target.closest('[data-d]')) { e.stopPropagation(); e.preventDefault(); }
    }, true);
  })();
  // 아래에서 올라오는 창 (달력 날짜 내용 등)
  function closeSheet() {
    const bg = document.querySelector('.sheet-bg'), sh = document.querySelector('.sheet');
    if (!sh) return;
    bg.classList.remove('on'); sh.classList.remove('on');
    document.removeEventListener('keydown', sheetKey);
    setTimeout(() => { bg.remove(); sh.remove(); }, 230);
  }
  function sheetKey(e) { if (e.key === 'Escape') closeSheet(); }
  function openSheet(html) {
    document.querySelectorAll('.sheet, .sheet-bg').forEach(x => x.remove());
    const bg = document.createElement('div'); bg.className = 'sheet-bg';
    const sh = document.createElement('div'); sh.className = 'sheet'; sh.setAttribute('role', 'dialog'); sh.setAttribute('aria-modal', 'true');
    sh.innerHTML = `<div class="grab" aria-hidden="true"></div><div class="between"><span></span><button type="button" class="iconbtn" id="sheetX" aria-label="닫기">✕</button></div>${html}`;
    document.body.append(bg, sh);
    bg.onclick = closeSheet; sh.querySelector('#sheetX').onclick = closeSheet;
    sh.querySelectorAll('a[href^="#"]').forEach(a => a.addEventListener('click', closeSheet));
    // 아래로 쓸어내려도 닫힘
    let y0 = null;
    sh.addEventListener('touchstart', e => { y0 = sh.scrollTop <= 0 ? e.touches[0].clientY : null; }, { passive: true });
    sh.addEventListener('touchend', e => { if (y0 != null && e.changedTouches[0].clientY - y0 > 70) closeSheet(); y0 = null; });
    document.addEventListener('keydown', sheetKey);
    requestAnimationFrame(() => { bg.classList.add('on'); sh.classList.add('on'); sh.querySelector('#sheetX').focus(); });
  }
  function renderCalendar() {
    if (data.settings.husbandMode && sb && user) return renderHusbandCalendar();
    setTabs('calendar');
    const t = C.today();
    if (!ui.calMonth) ui.calMonth = t.slice(0, 7);
    if (!ui.calSel) ui.calSel = t;
    const [y, m] = ui.calMonth.split('-').map(Number);
    const first = new Date(y, m - 1, 1);
    const startDay = C.addDays(C.fmt(first), -first.getDay());
    const hide = hideFertile();
    const cells = [];
    for (let i = 0; i < 42; i++) {
      const d = C.addDays(startDay, i);
      if (i >= 35 && C.parse(d).getMonth() !== m - 1) break;
      let type = C.dayType(data.periods, data.settings, d);
      if (hide && (type === 'fertile' || type === 'ovulation')) type = 'none';
      const cls = ['day', type !== 'none' ? type : '', C.parse(d).getMonth() !== m - 1 && type === 'none' ? 'out' : '', d === t ? 'today' : '', d === ui.calSel ? 'sel' : ''].join(' ');
      cells.push(`<button type="button" class="${cls}" data-d="${d}" aria-label="${md(d)}">${C.parse(d).getDate()}${data.logs[d] ? '<i class="dot"></i>' : ''}</button>`);
    }
    // 선택한 날 설명
    const sel = ui.calSel;
    let type = C.dayType(data.periods, data.settings, sel);
    if (hide && (type === 'fertile' || type === 'ovulation')) type = 'none';
    const ps = C.sortedPeriods(data.periods).filter(p => p.start <= sel);
    const last = ps[ps.length - 1];
    const cd = last ? C.diffDays(last.start, sel) + 1 : 0;
    const map = { period: ['생리 ' + cd + '일차', '기록된 생리 기간이에요.'], predicted: ['생리 예정', '최근 주기 평균으로 예측한 날이에요.'], ovulation: ['배란 예정일', '임신 가능성이 가장 높은 날로 예측돼요.'], fertile: ['가임기', '배란 예정일 앞뒤로 임신 가능성이 높은 기간이에요.'] };
    const info = map[type] || (last ? ['주기 ' + cd + '일차', ''] : ['기록 없음', '']);
    $out.innerHTML = `${BLOSSOM}
      <div class="between" style="position:relative">
        <button class="iconbtn" id="calPrev" aria-label="이전 달">${ARROW_L}</button>
        <h1 style="margin:0">${y}년 ${m}월</h1>
        <button class="iconbtn" id="calNext" aria-label="다음 달">${ARROW_R}</button>
      </div>
      <div class="week"><span>일</span><span>월</span><span>화</span><span>수</span><span>목</span><span>금</span><span>토</span></div>
      <div class="days">${cells.join('')}</div>
      <div class="legend">
        <span><i class="sw period"></i>생리</span>
        <span><i class="sw pred"></i>예상 생리</span>
        ${hide ? '' : '<span><i class="sw fertile"></i>가임기</span><span><i class="sw ovul"></i>배란 예정일</span>'}
      </div>
      <p class="note" style="text-align:center">날짜를 누르면 그날 내용이 보여요</p>`;
    const sheetHtml = `
        <p class="sub" style="margin:0">${md(sel)}${sel === t ? ' · 오늘' : ''}</p>
        <p class="big">${info[0]}</p>
        ${info[1] ? `<p class="sub" style="margin-top:4px">${info[1]}</p>` : ''}
        ${dayDetail(sel)}
        <div style="margin-top:16px"><a class="btn wide" style="display:flex;align-items:center;justify-content:center;text-decoration:none" href="#log/${sel}">${data.logs[sel] ? '기록 고치기' : '이 날 기록하기'}</a></div>`;
    if (ui.calOpen) { ui.calOpen = false; openSheet(sheetHtml); }
    document.getElementById('calPrev').onclick = () => { const d = new Date(y, m - 2, 1); ui.calMonth = C.fmt(d).slice(0, 7); render(true); };
    document.getElementById('calNext').onclick = () => { const d = new Date(y, m, 1); ui.calMonth = C.fmt(d).slice(0, 7); render(true); };
    document.querySelectorAll('[data-d]').forEach(b => b.onclick = () => {
      if (ui.swiped && Date.now() - ui.swiped < 450) return;
      ui.calSel = b.dataset.d;
      if (isWide()) { const h = '#log/' + b.dataset.d; if (location.hash === h) render(true); else location.hash = h; }
      else { ui.calOpen = true; renderCalendar(); }
    });
  }

  function chips(list, value, key, multi, violet) {
    return `<div class="chips">${list.map(l => {
      const on = multi ? (value || []).includes(l) : value === l;
      return `<button type="button" class="chip${violet ? ' v' : ''}" aria-pressed="${on}" data-k="${key}" data-v="${esc(l)}" data-m="${multi ? 1 : 0}">${esc(l)}</button>`;
    }).join('')}</div>`;
  }

  // 기록 화면 항목 순서 (설정에서 바꿈)
  const LOG_SECTIONS = [['sex', '성생활'], ['period', '생리'], ['symptoms', '증상'], ['mood', '기분'], ['body', '피임약·체온·체중'], ['memo', '메모']];
  function logOrder() {
    const def = LOG_SECTIONS.map(x => x[0]);
    const cur = (data.settings.logOrder || []).filter(k => def.includes(k));
    return cur.concat(def.filter(k => !cur.includes(k)));
  }
  function renderLog(arg) {
    setTabs('log');
    const t = C.today();
    const day = arg && /^\d{4}-\d{2}-\d{2}$/.test(arg) ? arg : t;
    const L = log(day);
    const st = C.status(data.periods, data.settings, day);
    const hide = data.settings.hideMode;
    const inP = C.dayType(data.periods, data.settings, day) === 'period';
    const logSec = {
      sex: hide ? '' : `<div class="card"><div class="between"><h2>성생활</h2><span class="sub" style="font-size:12px;margin-bottom:10px">가림 모드에서 숨겨져요</span></div>${chips(INTIMACY, L.sex, 'sex')}</div>`,
      period: `<div class="card"><div class="between"><h2 style="margin:0">생리</h2>
        <div class="row">${inP
          ? `<button class="btn soft small" id="pend">이 날 끝</button>${data.periods.some(p => p.start === day) ? '<button class="btn danger small" id="pdel">시작 기록 삭제</button>' : ''}`
          : '<button class="btn small" id="pst">이 날 시작</button>'}</div></div>
        <div style="margin-top:12px">${chips(FLOWS, L.flow, 'flow')}</div></div>`,
      symptoms: `<div class="card"><h2>증상 <span style="font-size:12px;font-weight:400;color:var(--sub)">여러 개 선택</span></h2>${chips(symptomList(), L.symptoms, 'symptoms', true)}</div>`,
      mood: `<div class="card"><h2>기분</h2>${chips(moodList(), L.mood, 'mood')}</div>`,
      body: `<div class="card" style="display:flex;flex-direction:column;gap:12px">
        <label class="switch">피임약 복용<input type="checkbox" id="pill" ${L.pill ? 'checked' : ''}></label>
        <div class="grid2">
          <label class="f">기초체온 (°C)<input type="text" inputmode="decimal" id="temp" value="${esc(L.temp)}" placeholder="36.5"></label>
          <label class="f">체중 (kg)<input type="text" inputmode="decimal" id="wt" value="${esc(L.weight)}" placeholder="–"></label>
        </div></div>`,
      memo: `<div class="card"><label class="f">메모<textarea rows="3" id="memo" placeholder="오늘 하루 어땠나요?">${esc(L.memo)}</textarea></label></div>`
    };
    $out.innerHTML = `
      <div class="logtop">
        <button type="button" class="backbtn" id="goBack">${ARROW_L}<span>돌아가기</span></button>
        ${day !== t ? '<button type="button" class="btn soft small" id="goToday">오늘로</button>' : ''}
      </div>
      <div class="daynav">
        <button type="button" class="iconbtn" id="prevDay" aria-label="전날 기록">${ARROW_L}</button>
        <div style="text-align:center;min-width:180px">
          <p class="sub">${st.hasData && st.cycleDay > 0 ? `주기 ${st.cycleDay}일차` : ''}${day === t ? ' · 오늘' : ''}</p>
          <h1 style="margin:0;font-size:22px">${md(day)}</h1>
        </div>
        ${day < t ? '<button type="button" class="iconbtn" id="nextDay" aria-label="다음 날 기록">' + ARROW_R + '</button>' : '<span style="width:46px"></span>'}
      </div>
      ${logOrder().map(k => logSec[k] || '').join('')}
      <p class="note" style="text-align:center">바꾸는 즉시 저장돼요</p>`;
    document.querySelectorAll('.chip').forEach(b => b.onclick = () => {
      const k = b.dataset.k, v = b.dataset.v, cur = log(day);
      if (b.dataset.m === '1') {
        const arr = (cur[k] || []).slice(); const i = arr.indexOf(v);
        i >= 0 ? arr.splice(i, 1) : arr.push(v); setLog(day, { [k]: arr });
      } else setLog(day, { [k]: cur[k] === v ? '' : v });
      redraw(renderLog, day);
    });
    const bind = (id, k, prop) => { const el = document.getElementById(id); el.onchange = () => setLog(day, { [k]: prop ? el[prop] : el.value.trim() }); };
    bind('pill', 'pill', 'checked'); bind('temp', 'temp'); bind('wt', 'weight'); bind('memo', 'memo');
    // 날짜 이동은 기록을 쌓지 않게 바꿔치기, 돌아가기는 들어오기 전 화면으로
    const go = d => location.replace('#log/' + d);
    document.getElementById('prevDay').onclick = () => go(C.addDays(day, -1));
    const nd = document.getElementById('nextDay'); if (nd) nd.onclick = () => go(C.addDays(day, 1));
    const gt = document.getElementById('goToday'); if (gt) gt.onclick = () => go(t);
    document.getElementById('goBack').onclick = () => {
      if (navDepth > 0) history.back();
      else location.replace('#' + ((data.settings.startScreen) || 'home'));
    };
    const pst = document.getElementById('pst'); if (pst) pst.onclick = () => { startPeriod(day); redraw(renderLog, day); };
    const pend = document.getElementById('pend'); if (pend) pend.onclick = () => { endPeriod(day); redraw(renderLog, day); toast('생리 종료일로 기록했어요.'); };
    const pdel = document.getElementById('pdel'); if (pdel) pdel.onclick = () => { if (confirm('이 날의 생리 시작 기록을 지울까요?')) { removePeriodAt(day); redraw(renderLog, day); } };
  }

  function renderStats() {
    setTabs('stats');
    const st = C.stats(data.periods, data.settings);
    const recent = st.history.slice(-8);
    const max = Math.max(40, ...recent);
    const counts = {};
    Object.values(data.logs).forEach(l => (l.symptoms || []).forEach(s => counts[s] = (counts[s] || 0) + 1));
    const top = Object.entries(counts).sort((a, b) => b[1] - a[1]).slice(0, 5);
    $out.innerHTML = `${BLOSSOM}<p class="sub" style="position:relative">지금까지의 기록</p><h1>통계</h1>
      <div class="grid2" style="margin-top:16px">
        <div class="card"><p class="sub" style="font-size:12px">평균 주기</p><p class="big">${st.cycleLen}일</p><p class="sub" style="font-size:12px">편차 ±${st.variability}일</p></div>
        <div class="card"><p class="sub" style="font-size:12px">평균 생리 기간</p><p class="big">${st.periodLen}일</p><p class="sub" style="font-size:12px">기록 ${data.periods.length}회</p></div>
      </div>
      <div class="card"><h2>최근 주기 길이</h2>
        ${recent.length ? `<div class="bars" role="img" aria-label="최근 주기 길이 ${recent.join(', ')}일">${recent.map(l => `<div class="${Math.abs(l - st.cycleLen) > 7 ? 'alt' : ''}" style="height:${Math.round(l / max * 100)}%"><span>${l}</span></div>`).join('')}</div>` : '<p class="note">생리 시작일이 2번 이상 기록되면 보여요.</p>'}
      </div>
      <div class="card"><h2>나의 패턴</h2>${(() => {
        const pats = C.patterns(data.periods, data.logs);
        const pre = pats.filter(p => p.window === 'pre'), early = pats.filter(p => p.window === 'early');
        if (!pats.length) return '<p class="note" style="margin-top:0">생리 앞뒤로 증상·기분을 2주기 이상 기록하면, 반복되는 것을 찾아 알려드려요.</p>';
        return (pre.length ? `<p style="margin:0;font-size:14px;line-height:1.6"><b>생리 직전</b> · ${patternText(pre)}</p>` : '') +
               (early.length ? `<p style="margin:6px 0 0;font-size:14px;line-height:1.6"><b>생리 초반</b> · ${patternText(early)}</p>` : '') +
               '<p class="note">생리 시작 3일 전~전날, 시작일~3일차 기록에서 절반 이상 반복된 것만 보여줘요.</p>';
      })()}</div>
      <div class="card"><h2>자주 기록한 증상</h2>
        ${top.length ? `<div class="list">${top.map(([k, v]) => `<div class="item"><span>${esc(k)}</span><span class="sub">${v}일</span></div>`).join('')}</div>` : '<p class="note">아직 기록이 없어요.</p>'}
      </div>
      ${st.irregular ? '<div class="card"><p style="margin:0;font-size:14px">최근 주기 편차가 커요. 이런 상태가 계속되면 산부인과 상담을 받아보는 게 좋아요.</p></div>' : ''}
      <p class="note">예측은 기록된 주기의 평균으로 계산한 추정이에요. 피임 방법으로 쓰면 안 돼요.</p>`;
  }

  function renderSettings() {
    setTabs('settings');
    const s = data.settings;
    const pushOn = user && localStorage.getItem('cycle-push:' + user.id);
    const ps = C.sortedPeriods(data.periods).reverse();
    const cur = s.theme || 'white';
    const H = isHusband();
    if (H && famCache === null && sb && user) loadFamily().then(r => { famCache = r; if (route().name === 'settings') redraw(renderSettings); });
    $out.innerHTML = `${BLOSSOM}<h1>설정</h1>
      <div class="card"><h2>앱 시작 화면</h2>
        <div class="chips">${(H ? [['care', '챙기기'], ['calendar', '달력']] : [['home', '요약'], ['calendar', '달력']]).map(([v, l]) => `<button type="button" class="chip" data-start="${v}" aria-pressed="${startScreen() === v}">${l}</button>`).join('')}</div>
        <p class="note">앱을 열 때 처음 보이는 화면이에요.</p></div>
      <div class="card"><h2>테마</h2><div class="themes">${THEMES.map(t => `<button type="button" class="theme" data-theme-id="${t.id}" aria-pressed="${cur === t.id}" style="background:${t.bg};color:${t.fg}"><i style="background:${t.fg}"></i>${cur === t.id ? '✓ ' : ''}${t.name}</button>`).join('')}</div>
        <p class="note">테마는 계정에 저장돼서 다른 폰에서 로그인해도 그대로예요.</p></div>
      <div class="card"><label class="f">이름<input type="text" id="nm" value="${esc(s.name)}"></label>
        ${H ? '' : `<div class="grid2" style="margin-top:10px">
          <label class="f">기본 주기 (일)<input type="number" id="cl" min="15" max="60" value="${s.cycleLen}"></label>
          <label class="f">기본 생리 기간 (일)<input type="number" id="pl" min="1" max="12" value="${s.periodLen}"></label>
        </div>
        <p class="note">기록이 쌓이면 평균값이 자동으로 쓰여요.</p>`}</div>

      ${H ? `<div class="card"><h2>챙기기 알림</h2>
        ${pushOn ? '<p class="sub" style="font-size:14px">이 폰으로 알림을 받고 있어요</p>' : '<div class="between"><span style="font-size:14px">알림이 꺼져 있어요</span><button class="btn soft" id="np">알림 켜기</button></div>'}
        <label class="f" style="margin-top:10px">챙길 일 알림 시간<input type="time" id="careTime" value="${esc(s.careTime || '19:00')}"></label>
        <p class="note">챙기기 목록에서 알림을 켠 항목이 그날 이 시간에 와요. 퇴근길에 살 수 있게 기본은 저녁 7시예요.</p></div>` : `
      <div class="card"><h2>생리 기록 관리</h2>
        <div class="row"><input type="date" id="pd" max="${C.today()}" aria-label="생리 시작일 추가"><button class="btn small" id="pa">추가</button></div>
        <div class="list" style="margin-top:8px">${ps.slice(0, 24).map((p, i) => `<div class="item" style="flex-wrap:wrap;gap:6px"><span style="flex:1 1 140px">${md(p.start)}${p.end ? ' ~ ' + md(p.end).replace(/^\d+월 /, '') : ' · 진행 중'}${p.excluded ? '<br><span class="sub" style="font-size:12px">이 주기는 통계에서 빠져 있어요</span>' : ''}</span><span class="row" style="gap:6px;flex:0 0 auto">${i > 0 ? `<button class="btn soft small" style="padding:0 12px" data-excl="${p.start}">${p.excluded ? '다시 넣기' : '통계 제외'}</button>` : ''}<button class="btn danger small" style="padding:0 12px" data-del="${p.start}">삭제</button></span></div>`).join('') || '<p class="note">기록이 없어요.</p>'}</div>
        <p class="note">기록이 빠졌거나 특별한 일로 길어진 주기는 "통계 제외"를 누르면 예측에 쓰이지 않아요.</p></div>

      <div class="card" id="logOrderCard"><h2>기록 화면 순서</h2>
        <p class="note" style="margin-top:0">기록 화면에서 위에 둘 항목을 고르세요. 바로 저장돼요.</p>
        <div class="list" style="margin-top:8px">${logOrder().map((k, i, arr) => `<div class="item${ui.movedSec === k ? ' moved' : ''}" style="gap:8px">
          <span style="flex:1"><span class="sub" style="display:inline-block;width:22px">${i + 1}</span>${LOG_SECTIONS.find(x => x[0] === k)[1]}${k === 'sex' && s.hideMode ? ' <span class="sub" style="font-size:12px">(가림 모드라 숨겨져 있어요)</span>' : ''}</span>
          <button type="button" class="iconbtn" data-up="${k}" aria-label="${LOG_SECTIONS.find(x => x[0] === k)[1]} 위로" ${i === 0 ? 'disabled style="opacity:.25"' : ''}>${ARROW_UP}</button>
          <button type="button" class="iconbtn" data-down="${k}" aria-label="${LOG_SECTIONS.find(x => x[0] === k)[1]} 아래로" ${i === arr.length - 1 ? 'disabled style="opacity:.25"' : ''}>${ARROW_DOWN}</button>
        </div>`).join('')}</div>
        ${(s.logOrder || []).length ? '<div style="margin-top:10px"><button class="btn soft small" id="logOrderReset">기본 순서로 되돌리기</button></div>' : ''}
      </div>

      <div class="card"><h2>기록 항목 추가</h2>
        <p class="note" style="margin-top:0">기본 목록에 없는 증상이나 기분을 직접 추가할 수 있어요.</p>
        <div class="row" style="margin-top:8px"><input type="text" id="addSym" maxlength="12" placeholder="증상 (예: 허벅지 통증)" aria-label="추가할 증상"><button class="btn small" id="addSymBtn">추가</button></div>
        ${(s.customSymptoms || []).length ? `<div class="chips" style="margin-top:8px">${s.customSymptoms.map(x => `<button type="button" class="chip" data-rmsym="${esc(x)}" aria-label="${esc(x)} 지우기">${esc(x)} ✕</button>`).join('')}</div>` : ''}
        <div class="row" style="margin-top:12px"><input type="text" id="addMood" maxlength="12" placeholder="기분 (예: 무기력해요)" aria-label="추가할 기분"><button class="btn small" id="addMoodBtn">추가</button></div>
        ${(s.customMoods || []).length ? `<div class="chips" style="margin-top:8px">${s.customMoods.map(x => `<button type="button" class="chip" data-rmmood="${esc(x)}" aria-label="${esc(x)} 지우기">${esc(x)} ✕</button>`).join('')}</div>` : ''}
        <p class="note">지워도 이미 남긴 기록은 그대로 남아요.</p></div>

      <div class="card"><h2>알림</h2>
        ${sb && user ? `<div class="between"><span style="font-size:14px">${pushOn ? '이 폰에서 알림을 받고 있어요' : '알림이 꺼져 있어요'}</span>${pushOn ? '' : '<button class="btn soft" id="np">알림 켜기</button>'}</div>` : '<p class="note" style="margin-top:0">알림은 로그인했을 때 쓸 수 있어요. 대신 아래 캘린더 내보내기를 써 보세요.</p>'}
        <p class="sub" style="margin-top:12px;font-size:12px">생리 예정일 알림 (여러 개 고를 수 있어요)</p>
        <div class="chips" style="margin-top:6px">${[7, 3, 2, 1, 0].map(n => `<button type="button" class="chip" data-nd="${n}" aria-pressed="${notifyDays().includes(n)}">${n ? n + '일 전' : '당일'}</button>`).join('')}</div>
        <p class="note">오전 9시에 와요. 잠금 화면에 내용이 드러나지 않도록 "3일 뒤 일정이 있어요"처럼 나가요.</p></div>

      <div class="card"><h2>피임약</h2>
        <label class="switch">피임약 복용 중<input type="checkbox" id="pm2" ${s.pillMode ? 'checked' : ''}></label>
        <p class="note" style="margin-top:0">켜면 홈에 매일 복용 체크가 생기고, 가임기·배란일 표시를 숨겨요. 피임약은 배란을 억제해서 배란 예측이 맞지 않기 때문이에요.</p>
        <label class="switch" style="margin-top:6px">매일 복용 알림<input type="checkbox" id="pr" ${s.pillReminder ? 'checked' : ''}></label>
        <label class="f">알림 시간<input type="time" id="pt" value="${esc(s.pillTime)}"></label></div>

      <div class="card"><h2>캘린더로 내보내기</h2>
        <p class="note" style="margin-top:0">앞으로 6번의 생리 예정일을 .ics 파일로 받아 구글·삼성 캘린더에 넣을 수 있어요. 캘린더 알림이 하루 전에 울려요.</p>
        <button class="btn soft" id="ics" style="margin-top:8px">캘린더 파일 받기</button></div>`}

      <div class="card"><h2>개인정보</h2>
        ${H ? '' : `<label class="switch">가림 모드 <span class="sub" style="flex:1;margin-left:8px;font-size:12px">가임기·배란일·성생활 숨김</span><input type="checkbox" id="hm" ${s.hideMode ? 'checked' : ''}></label>`}
        <div class="between" style="margin-top:6px"><span style="font-size:15px">PIN 잠금</span>${getPin() ? '<button class="btn danger small" id="pinoff">끄기</button>' : '<button class="btn soft small" id="pinon">설정</button>'}</div>
        <div class="row" style="margin-top:14px;flex-wrap:wrap"><button class="btn soft small" id="exp">백업 파일 받기</button><label class="btn soft small" style="display:inline-flex;align-items:center;cursor:pointer">백업 불러오기<input type="file" id="imp" accept="application/json" class="hidden"></label></div></div>

      ${sb && user ? `${H ? '' : `<div class="card"><h2>가족과 공유</h2>
        <label class="switch">내 예정일을 가족에게 알리기<input type="checkbox" id="shOn" ${shareCfg().on ? 'checked' : ''}></label>
        ${shareCfg().on ? `
        <div class="chips" style="margin-top:6px">
          <button type="button" class="chip" data-scope="care" aria-pressed="${shareCfg().scope === 'care'}">배려 기간 (예정일 3일 전 ~ 끝)</button>
          <button type="button" class="chip" data-scope="care_fertile" aria-pressed="${shareCfg().scope === 'care_fertile'}">배려 기간 + 가임기·배란 예정일</button>
          <button type="button" class="chip" data-scope="period" aria-pressed="${shareCfg().scope === 'period'}">예정일만</button>
        </div>
        ${shareCfg().scope === 'care' ? `<label class="switch" style="margin-top:8px"><span>배란 예정일도 알리기<br><span class="sub" style="font-size:12px">배란통이 있을 때 챙겨 받기용 · 가임기는 공유 안 해요</span></span><input type="checkbox" id="shOv" ${shareCfg().ovul ? 'checked' : ''}></label>` : ''}
        <p class="note">가족에게는 이름, 고른 예정 날짜, 지난 생리 날짜(시작·끝)만 보여요. 증상·기분·성생활·메모는 공유되지 않아요.${(shareCfg().scope === 'care_fertile' || shareCfg().ovul) && hideFertile() ? ' 지금은 피임약 모드나 가림 모드가 켜져 있어서 가임기·배란일은 공유되지 않아요.' : ''}</p>
        <div class="row" style="margin-top:10px"><button class="btn soft small" id="mkCode">초대 코드 만들기</button><span id="codeOut" style="font-size:22px;font-weight:700;letter-spacing:3px"></span></div>
        <p class="note" id="codeNote"></p>
        <div class="list" id="viewers" style="margin-top:6px"></div>` : '<p class="note">켜면 연결한 가족에게 배려 기간이나 예정일만 알림으로 가요. 기본은 꺼져 있어요.</p>'}
      </div>`}
      <div class="card"><h2>가족 알림 받기</h2>
        ${H && famCache && famCache.length ? `<div class="list" style="margin-bottom:10px">${famList().map(r => `<div class="item" style="flex-wrap:wrap;gap:8px"><span style="flex:1 1 120px;display:flex;align-items:center"><i class="famdot" style="background:${famColor(r.owner_id)}"></i>${esc(r.name || '가족')}님과 연결됨</span>
          <span class="chips" style="flex:0 0 auto;margin:0" role="group" aria-label="${esc(r.name || '가족')}님은">${[['partner', '아내'], ['daughter', '딸']].map(([k, n]) => `<button type="button" class="chip" style="min-height:36px" data-role="${k}" data-roleof="${esc(r.owner_id)}" aria-pressed="${famRole(r.owner_id) === k}">${n}</button>`).join('')}</span>
          <button class="btn soft small" data-hleave="${esc(r.owner_id)}">연결 끊기</button></div>`).join('')}</div>
          <p class="note" style="margin-top:0">아내·딸에 따라 챙기기 기본 목록과 팁이 달라져요.</p>` : ''}
        <p class="note" style="margin-top:0">가족이 보여준 6자리 초대 코드를 넣으면 연결돼요.</p>
        <div class="row" style="margin-top:8px"><input type="text" id="codeIn" maxlength="6" placeholder="ABC123" autocapitalize="characters" aria-label="초대 코드" style="text-transform:uppercase;letter-spacing:2px"><button class="btn small" id="redeem">연결</button></div>
      </div>` : ''}
      <div class="card"><h2>계정</h2>
        <p class="sub">${sb ? (user ? esc(user.email || '로그인됨') + ' · 서버에 동기화 중' : '이 기기에만 저장 중') : '이 기기에만 저장 중 (서버 미설정)'}</p>
        <div class="row" style="margin-top:10px">${sb ? (user ? '<button class="btn danger small" id="out">로그아웃</button>' : '<button class="btn soft small" id="in">로그인하기</button>') : ''}</div></div>

      ${sb && user ? `<div class="card"><h2>남편 모드</h2>
        <label class="switch">남편 모드 켜기<input type="checkbox" id="hbOn" ${s.husbandMode ? 'checked' : ''}></label>
        <p class="note" style="margin-top:0">켜면 내 기록 대신 가족을 챙기는 화면으로 바뀌어요. 챙기기 목록·알림과 가족의 공유 달력(배려 기간·생리 예정일)만 보여요. 배란 예정일과 가임기는 상대가 공유를 켠 경우에만 보여요. ${hasFamily() ? '' : '먼저 위의 "가족 알림 받기"로 연결해 주세요.'}</p></div>` : ''}

      <p class="note">이 앱의 예측은 평균값에 기반한 추정이며 의료적 판단을 대신하지 않아요. 피임 목적으로 믿고 쓰면 안 되고, 주기가 갑자기 크게 바뀌거나 통증이 심하면 병원 상담을 받아 주세요.</p>`;
    const num = (id, lo, hi, def) => Math.min(hi, Math.max(lo, +document.getElementById(id).value || def));
    document.querySelectorAll('[data-start]').forEach(b => b.onclick = () => { s.startScreen = b.dataset.start; commit(); redraw(renderSettings); });
    document.querySelectorAll('[data-theme-id]').forEach(b => b.onclick = () => { s.theme = b.dataset.themeId; applyTheme(s.theme); commit(); redraw(renderSettings); });
    $el('nm').onchange = e => { s.name = e.target.value.trim(); commit(); };
    $el('cl').onchange = () => { s.cycleLen = num('cl', 15, 60, 28); commit(); };
    $el('pl').onchange = () => { s.periodLen = num('pl', 1, 12, 5); commit(); };
    $el('pa').onclick = () => {
      const v = $el('pd').value; if (!v) return;
      if (data.periods.some(p => p.start === v)) return toast('이미 있는 날짜예요.');
      data.periods.push({ start: v, end: C.addDays(v, s.periodLen - 1) }); data.periods = C.sortedPeriods(data.periods); commit(); redraw(renderSettings);
    };
    document.querySelectorAll('[data-del]').forEach(b => b.onclick = () => { if (confirm(md(b.dataset.del) + ' 기록을 지울까요?')) { removePeriodAt(b.dataset.del); redraw(renderSettings); } });
    const np = $el('np'); if (np) np.onclick = enablePush;
    document.querySelectorAll('[data-nd]').forEach(b => b.onclick = () => {
      const n = +b.dataset.nd, cur = notifyDays().slice(), i = cur.indexOf(n);
      i >= 0 ? cur.splice(i, 1) : cur.push(n);
      s.notifyDays = cur.sort((a, b2) => b2 - a); commit(); redraw(renderSettings);
    });
    const addItem = (key, inputId, base) => {
      const v = document.getElementById(inputId).value.trim().slice(0, 12);
      if (!v) return;
      const list = (s[key] || []).slice();
      if (list.includes(v) || base.includes(v)) return toast('이미 있는 항목이에요.');
      list.push(v); s[key] = list; commit(); redraw(renderSettings); toast('추가했어요. 기록 화면에서 고를 수 있어요.');
    };
    const moveSec = (k, d) => {
      const o = logOrder(), i = o.indexOf(k), j = i + d;
      if (i < 0 || j < 0 || j >= o.length) return;
      [o[i], o[j]] = [o[j], o[i]];
      s.logOrder = o; ui.movedSec = k; commit(); redraw(renderSettings);
      setTimeout(() => { ui.movedSec = null; }, 50);
      const btn = document.querySelector(`[data-${d < 0 ? 'up' : 'down'}="${k}"]`);
      if (btn && !btn.disabled) btn.focus(); else { const o2 = document.querySelector(`[data-${d < 0 ? 'down' : 'up'}="${k}"]`); if (o2) o2.focus(); }
    };
    document.querySelectorAll('[data-up]').forEach(b => b.onclick = () => moveSec(b.dataset.up, -1));
    document.querySelectorAll('[data-down]').forEach(b => b.onclick = () => moveSec(b.dataset.down, 1));
    document.querySelectorAll('[data-roleof]').forEach(b => b.onclick = () => {
      const roles = famRoles(); roles[b.dataset.roleof] = b.dataset.role;
      // 아내는 한 명만: 다른 사람을 아내로 바꾸면 기존 아내는 딸로
      if (b.dataset.role === 'partner') Object.keys(roles).forEach(k => { if (k !== b.dataset.roleof && roles[k] === 'partner') roles[k] = 'daughter'; });
      s.famRoles = roles; commit(); syncReminders(); redraw(renderSettings);
    });
    document.querySelectorAll('[data-hleave]').forEach(b => b.onclick = async () => {
      if (!confirm('연결을 끊을까요? 더 이상 가족 알림과 공유 달력이 보이지 않아요.')) return;
      await sb.from('shares').delete().eq('owner_id', b.dataset.hleave).eq('viewer_id', user.id);
      famCache = null; await refreshFamilyFlag(); await syncReminders(); toast('연결을 끊었어요.'); redraw(renderSettings);
    });
    const lor = document.getElementById('logOrderReset'); if (lor) lor.onclick = () => { delete s.logOrder; commit(); redraw(renderSettings); toast('기본 순서로 되돌렸어요.'); };
    $el('addSymBtn').onclick = () => addItem('customSymptoms', 'addSym', SYMPTOMS);
    $el('addMoodBtn').onclick = () => addItem('customMoods', 'addMood', MOODS);
    document.querySelectorAll('[data-rmsym]').forEach(b => b.onclick = () => { s.customSymptoms = (s.customSymptoms || []).filter(x => x !== b.dataset.rmsym); commit(); redraw(renderSettings); });
    document.querySelectorAll('[data-rmmood]').forEach(b => b.onclick = () => { s.customMoods = (s.customMoods || []).filter(x => x !== b.dataset.rmmood); commit(); redraw(renderSettings); });
    $el('pm2').onchange = e => { s.pillMode = e.target.checked; if (s.pillMode && !s.pillReminder && confirm('매일 복용 알림도 켤까요?')) s.pillReminder = true; commit(); redraw(renderSettings); };
    document.querySelectorAll('[data-excl]').forEach(b => b.onclick = () => {
      const p = data.periods.find(x => x.start === b.dataset.excl); if (!p) return;
      p.excluded = !p.excluded; commit(); redraw(renderSettings); toast(p.excluded ? '이 주기를 통계에서 뺐어요.' : '이 주기를 통계에 다시 넣었어요.');
    });
    $el('pr').onchange = e => { s.pillReminder = e.target.checked; commit(); };
    $el('pt').onchange = e => { s.pillTime = e.target.value || '21:00'; commit(); };
    $el('hm').onchange = e => { s.hideMode = e.target.checked; commit(); };
    $el('ics').onclick = downloadIcs;
    const pinon = $el('pinon'); if (pinon) pinon.onclick = async () => {
      const p = prompt('새 PIN (숫자 4~6자리)'); if (!p) return;
      if (!/^\d{4,6}$/.test(p)) return toast('숫자 4~6자리로 입력해 주세요.');
      if (prompt('한 번 더 입력해 주세요') !== p) return toast('두 PIN이 달라요.');
      setPin(await sha(p)); unlocked = true; toast('PIN을 설정했어요. 이 기기에만 적용돼요.'); redraw(renderSettings);
    };
    const pinoff = $el('pinoff'); if (pinoff) pinoff.onclick = () => { setPin(null); toast('PIN을 껐어요.'); redraw(renderSettings); };
    $el('exp').onclick = () => download('cycle-backup-' + C.today() + '.json', JSON.stringify(data, null, 1), 'application/json');
    $el('imp').onchange = e => {
      const f = e.target.files[0]; if (!f) return;
      f.text().then(txt => {
        try {
          const d = JSON.parse(txt); if (!Array.isArray(d.periods)) throw 0;
          if (!confirm('지금 기록을 백업 파일 내용으로 바꿀까요?')) return;
          data = Object.assign(blank(), d); data.settings = Object.assign(blank().settings, d.settings); commit(); toast('불러왔어요.'); redraw(renderSettings);
        } catch (err) { toast('백업 파일 형식이 아니에요.'); }
      });
    };
    const out = $el('out'); if (out) out.onclick = async () => { await sb.auth.signOut(); user = null; unlocked = false; render(); };
    bindSharing();
    $el('careTime').onchange = e => { s.careTime = e.target.value || '19:00'; commit(); };
    const hb = $el('hbOn'); if (hb.tagName) hb.onchange = () => { s.husbandMode = hb.checked; commit(); location.hash = '#' + startScreen(); render(); toast(hb.checked ? '남편 모드를 켰어요. 달력 탭에서 확인해 보세요.' : '남편 모드를 껐어요.'); };
    const inn = $el('in'); if (inn) inn.onclick = () => { localOnly = false; try { localStorage.removeItem('cycle-localonly'); } catch (e) {} render(); };
  }

  function bindSharing() {
    if (!sb || !user) return;
    const s = data.settings;
    const on = document.getElementById('shOn');
    if (on) on.onchange = async () => {
      if (on.checked) { s.share = Object.assign(shareCfg(), { on: true }); commit(); await publishSummary(); toast('공유를 켰어요. 초대 코드를 만들어 가족에게 보여주세요.'); }
      else { if (!confirm('공유를 끄면 연결된 가족 모두와 연결이 끊겨요. 끌까요?')) { on.checked = true; return; } s.share = Object.assign(shareCfg(), { on: false }); commit(); await stopSharing(); toast('공유를 껐어요.'); }
      redraw(renderSettings);
    };
    const shOv = document.getElementById('shOv'); if (shOv) shOv.onchange = async () => { s.share = Object.assign(shareCfg(), { ovul: shOv.checked }); commit(); await publishSummary(); toast(shOv.checked ? '배란 예정일도 가족에게 알려요.' : '배란 예정일 공유를 껐어요.'); };
    document.querySelectorAll('[data-scope]').forEach(b => b.onclick = async () => { s.share = Object.assign(shareCfg(), { scope: b.dataset.scope }); commit(); await publishSummary(); redraw(renderSettings); });
    const mk = document.getElementById('mkCode');
    if (mk) mk.onclick = async () => {
      await publishSummary();
      await sb.from('share_invites').delete().eq('owner_id', user.id);
      const code = newCode();
      const { error } = await sb.from('share_invites').insert({ code, owner_id: user.id });
      if (error) return toast('코드를 만들지 못했어요. 다시 눌러 주세요.');
      document.getElementById('codeOut').textContent = code;
      document.getElementById('codeNote').textContent = '24시간 동안, 한 번만 쓸 수 있어요. 가족 폰의 설정 → 가족 알림 받기에 입력하세요.';
    };
    const vl = document.getElementById('viewers');
    if (vl) sb.from('shares').select('viewer_id, viewer_name, created_at').eq('owner_id', user.id).then(({ data: rows }) => {
      vl.innerHTML = (rows || []).length ? rows.map(r => `<div class="item"><span>${esc(r.viewer_name || '가족')}님과 연결됨</span><button class="btn danger small" data-unlink="${esc(r.viewer_id)}">연결 끊기</button></div>`).join('') : '<p class="note">아직 연결된 가족이 없어요.</p>';
      vl.querySelectorAll('[data-unlink]').forEach(b => b.onclick = async () => { await sb.from('shares').delete().eq('owner_id', user.id).eq('viewer_id', b.dataset.unlink); redraw(renderSettings); });
    });
    const rd = document.getElementById('redeem');
    if (rd) rd.onclick = async () => {
      const code = document.getElementById('codeIn').value.trim().toUpperCase();
      if (code.length !== 6) return toast('6자리 코드를 입력해 주세요.');
      const { data: who, error } = await sb.rpc('redeem_share_code', { p_code: code, p_name: s.name || '' });
      if (error) return toast(/own code/.test(error.message) ? '내가 만든 코드는 쓸 수 없어요.' : '코드가 맞지 않거나 시간이 지났어요.');
      setHasFamily(true);
      toast((who ? who + '님과 ' : '') + '연결됐어요.');
      location.hash = '#family';
    };
  }

  function renderFamily() {
    setTabs('family');
    const pushOn = user && localStorage.getItem('cycle-push:' + user.id);
    $out.innerHTML = `${BLOSSOM}<p class="sub" style="position:relative">연결된 가족</p><h1>가족 알림</h1>
      <div id="famList"><p class="note">불러오는 중…</p></div>
      ${sb && user ? (pushOn ? '<p class="note">이 폰으로 가족 알림을 받고 있어요.</p>' : '<div class="card between"><span style="font-size:14px">가족 알림을 폰으로 받기</span><button class="btn soft" id="np">알림 켜기</button></div>') : ''}
      <p class="note">가족을 더 연결하려면 설정 → 가족 알림 받기에서 초대 코드를 입력하세요.</p>`;
    const np = document.getElementById('np'); if (np) np.onclick = enablePush;
    const box = $out.querySelector('#famList');
    if (!sb || !user) { box.innerHTML = '<p class="note">로그인하면 쓸 수 있어요.</p>'; return; }
    sb.from('share_summaries').select('owner_id, name, scope, next_start, care_start, care_end, updated_at').neq('owner_id', user.id).then(({ data: rows, error }) => {
      if (error) { box.innerHTML = '<p class="note">불러오지 못했어요. 잠시 뒤 다시 열어 주세요.</p>'; return; }
      setHasFamily(!!(rows && rows.length));
      if (!rows || !rows.length) { box.innerHTML = '<div class="card"><p style="margin:0;font-size:14px">아직 연결된 가족이 없어요.</p></div>'; return; }
      const t = C.today();
      box.innerHTML = rows.map(r => {
        const who = esc(r.name || '가족');
        let big = '–', sub = '아직 예정일 정보가 없어요';
        if (r.scope === 'care' && r.care_start) {
          const d = C.diffDays(t, r.care_start), e = r.care_end ? C.diffDays(t, r.care_end) : -1;
          if (d > 0) { big = `배려 기간 D-${d}`; sub = `${md(r.care_start)} ~ ${md(r.care_end).replace(/^\d+월 /, '')}`; }
          else if (e >= 0) { big = '지금 배려 기간이에요'; sub = `${md(r.care_end)}까지 · 따뜻하게 챙겨 주세요`; }
          else { big = '다음 일정을 기다리는 중'; sub = '새 예측이 올라오면 바뀌어요'; }
        } else if (r.next_start) {
          const d = C.diffDays(t, r.next_start);
          big = d > 0 ? `예정일 D-${d}` : d === 0 ? '오늘이 예정일이에요' : '예정일이 지났어요';
          sub = md(r.next_start);
        }
        return `<div class="card"><p class="sub">${who}</p><p class="big">${big}</p><p class="sub" style="margin-top:4px">${sub}</p>
          <div class="row" style="margin-top:10px"><button class="btn danger small" data-leave="${esc(r.owner_id)}">연결 끊기</button></div></div>`;
      }).join('');
      box.querySelectorAll('[data-leave]').forEach(b => b.onclick = async () => {
        if (!confirm('이 가족의 알림을 그만 받을까요?')) return;
        await sb.from('shares').delete().eq('owner_id', b.dataset.leave).eq('viewer_id', user.id);
        renderFamily();
      });
    });
  }

  function download(name, text, type) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([text], { type }));
    a.download = name; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }
  function downloadIcs() {
    const pr = C.predict(data.periods, data.settings, 6);
    if (!pr.cycles.length) return toast('생리 시작일을 먼저 기록해 주세요.');
    const d8 = s => s.replace(/-/g, '');
    const stamp = new Date().toISOString().replace(/[-:]/g, '').slice(0, 15) + 'Z';
    const ev = pr.cycles.map((c, i) => [
      'BEGIN:VEVENT', `UID:cycle-${d8(c.start)}-${i}@cycle`, `DTSTAMP:${stamp}`,
      `DTSTART;VALUE=DATE:${d8(c.start)}`, `DTEND;VALUE=DATE:${d8(C.addDays(c.start, 1))}`,
      'SUMMARY:예정일', 'TRANSP:TRANSPARENT',
      'BEGIN:VALARM', 'TRIGGER:-PT15H', 'ACTION:DISPLAY', 'DESCRIPTION:내일 예정일이에요', 'END:VALARM', 'END:VEVENT'
    ].join('\r\n'));
    const ics = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//sakura-cycle//KO', 'CALSCALE:GREGORIAN', ...ev, 'END:VCALENDAR'].join('\r\n');
    download('cycle-' + C.today() + '.ics', ics, 'text/calendar');
    toast('파일을 열어 캘린더에 추가하세요.');
  }

  // ---------- 시작 ----------
  window.addEventListener('hashchange', () => { navDepth++; closeSheet(); render(); });
  window.addEventListener('online', () => { if (sb && user && data) pushRemote(); });
  let wasWide = isWide();
  window.addEventListener('resize', () => { if (isWide() !== wasWide) { wasWide = isWide(); if (data) render(true); } });
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && data) render(); });
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});

  async function boot() {
    if (sb) {
      const { data: s } = await sb.auth.getSession();
      user = s && s.session ? s.session.user : null;
      sb.auth.onAuthStateChange(async (_e, session) => {
        const nu = session ? session.user : null;
        if ((nu && nu.id) !== (user && user.id)) { user = nu; data = loadLocal(); if (user) { await pullRemote(); await refreshFamilyFlag(); } render(); }
      });
    }
    data = loadLocal();
    if (user) { await pullRemote(); await refreshFamilyFlag(); }
    render();
    hideSplash();
    // 브라우저가 저장공간이 부족할 때 기록을 지우지 않도록 요청
    try { if (navigator.storage && navigator.storage.persist) navigator.storage.persist(); } catch (e) {}
    dailyRefresh();
  }
  // 예측은 날짜가 지나면 달라지므로, 기록을 안 고쳐도 하루 한 번 알림 예약과 가족 공유 요약을 새로 만든다
  async function dailyRefresh() {
    if (!sb || !user || !navigator.onLine) return;
    const k = 'cycle-refresh3:' + user.id, t = C.today();
    try { if (localStorage.getItem(k) === t) return; } catch (e) {}
    // 하나가 실패해도 다른 하나는 하도록 따로 시도
    let ok = true;
    try { await publishSummary(); } catch (e) { ok = false; }
    try { if (isHusband()) famCache = await loadFamily(); await syncReminders(); } catch (e) { ok = false; }
    if (ok) try { localStorage.setItem(k, t); } catch (e) {}
  }
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && data) dailyRefresh(); });
  // 인트로: 2초 보여주고 사라짐 (동작 줄이기 설정이면 짧게)
  const splashStart = Date.now();
  function hideSplash() {
    const sp = document.getElementById('splash'); if (!sp) return;
    const min = 2000; // 링이 반 바퀴 돌고 멈춘 뒤(1.65초) 잠깐 머물렀다 사라짐
    setTimeout(() => { sp.classList.add('out'); setTimeout(() => sp.remove(), 500); }, Math.max(0, min - (Date.now() - splashStart)));
  }
  boot().catch(() => hideSplash());
})();
