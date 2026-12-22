// 주기 계산 로직 (화면과 분리된 순수 함수 모음)
(function (root) {
  const DAY = 86400000;

  // 'YYYY-MM-DD' <-> Date (현지 자정 기준)
  function parse(s) { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); }
  function fmt(dt) {
    const y = dt.getFullYear(), m = String(dt.getMonth() + 1).padStart(2, '0'), d = String(dt.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }
  function addDays(s, n) { const dt = parse(s); dt.setDate(dt.getDate() + n); return fmt(dt); }
  function diffDays(a, b) { return Math.round((parse(b) - parse(a)) / DAY); }
  function today() { return fmt(new Date()); }

  function sortedPeriods(periods) {
    return [...periods].filter(p => p && p.start).sort((a, b) => a.start.localeCompare(b.start));
  }

  // 주기 통계: 최근 6주기 평균, 편차, 평균 생리 기간
  function stats(periods, settings) {
    const ps = sortedPeriods(periods);
    const defCycle = (settings && settings.cycleLen) || 28;
    const defPeriod = (settings && settings.periodLen) || 5;
    const lens = [];
    for (let i = 1; i < ps.length; i++) {
      if (ps[i - 1].excluded) continue; // 사용자가 통계에서 뺀 주기
      const l = diffDays(ps[i - 1].start, ps[i].start);
      if (l >= 15 && l <= 60) lens.push(l); // 기록 누락 등 비정상 값 제외
    }
    const recent = lens.slice(-6);
    const avg = recent.length ? recent.reduce((a, b) => a + b, 0) / recent.length : defCycle;
    const sd = recent.length >= 2
      ? Math.sqrt(recent.reduce((a, b) => a + (b - avg) ** 2, 0) / recent.length)
      : 0;
    const plens = ps.filter(p => p.end).map(p => diffDays(p.start, p.end) + 1).filter(l => l >= 1 && l <= 12).slice(-6);
    const pavg = plens.length ? plens.reduce((a, b) => a + b, 0) / plens.length : defPeriod;
    return {
      cycleLen: Math.round(avg),
      periodLen: Math.round(pavg),
      variability: Math.round(sd),       // ±일
      cycleCount: recent.length,
      history: lens,                     // 전체 주기 길이 기록
      irregular: sd > 7
    };
  }

  // 예측: 앞으로 n주기의 생리·배란·가임기
  function predict(periods, settings, n) {
    const ps = sortedPeriods(periods);
    const st = stats(ps, settings);
    const out = [];
    if (!ps.length) return { stats: st, cycles: out };
    const t = today();
    let start = ps[ps.length - 1].start;
    // 마지막 기록 이후 이미 지난 예측 주기는 건너뛰되, 현재 주기 하나는 남긴다
    let next = addDays(start, st.cycleLen);
    while (diffDays(next, t) > st.cycleLen) next = addDays(next, st.cycleLen);
    for (let i = 0; i < (n || 6); i++) {
      const s = addDays(next, i * st.cycleLen);
      const ov = addDays(s, -14);
      out.push({
        start: s,
        end: addDays(s, st.periodLen - 1),
        ovulation: ov,
        fertileStart: addDays(ov, -5),
        fertileEnd: addDays(ov, 1)
      });
    }
    return { stats: st, cycles: out };
  }

  // 오늘 기준 상태
  function status(periods, settings, on) {
    const day = on || today();
    const ps = sortedPeriods(periods).filter(p => p.start <= day);
    const pr = predict(periods, settings, 2);
    if (!ps.length) return { hasData: false, stats: pr.stats };
    const last = ps[ps.length - 1];
    const cycleDay = diffDays(last.start, day) + 1;
    const end = last.end || addDays(last.start, pr.stats.periodLen - 1);
    const inPeriod = day <= end && day >= last.start;
    const nextP = pr.cycles[0]; // 이미 지났으면 daysLeft가 음수 = 예정일보다 늦어짐
    const daysLeft = diffDays(day, nextP.start);
    // 현재 주기의 배란 예정일 = 다음 생리 예정일 - 14
    const ov = addDays(nextP.start, -14);
    let phase;
    if (inPeriod) phase = '월경기';
    else if (daysLeft < 0) phase = '예정일 지남';
    else if (day >= addDays(ov, -5) && day <= addDays(ov, 1)) phase = day === ov ? '배란 예정일' : '가임기';
    else if (day < ov) phase = '난포기';
    else phase = '황체기';
    return {
      hasData: true, cycleDay, inPeriod, periodDay: inPeriod ? diffDays(last.start, day) + 1 : 0,
      daysLeft, nextStart: nextP.start, ovulation: ov, phase, late: daysLeft < 0, stats: pr.stats,
      lastStart: last.start, openPeriod: !last.end
    };
  }

  // 달력 한 칸의 종류
  function dayType(periods, settings, day) {
    const ps = sortedPeriods(periods);
    const st = stats(ps, settings);
    for (const p of ps) {
      const end = p.end || addDays(p.start, st.periodLen - 1);
      if (day >= p.start && day <= end) return 'period';
    }
    const pr = predict(ps, settings, 12);
    // 과거 주기의 배란·가임기도 표시 (기록된 다음 생리 기준 -14일)
    const starts = ps.map(p => p.start).concat(pr.cycles.map(c => c.start));
    for (const s of starts) {
      const ov = addDays(s, -14);
      if (day === ov) return 'ovulation';
      if (day >= addDays(ov, -5) && day <= addDays(ov, 1)) return 'fertile';
    }
    for (const c of pr.cycles) if (day >= c.start && day <= c.end) return 'predicted';
    return 'none';
  }

  // 나만의 패턴: 지난 주기들에서 생리 직전(-3~-1일)·초반(0~2일)에 반복된 증상·기분 찾기
  function patterns(periods, logs, on) {
    const day = on || today();
    const ps = sortedPeriods(periods).filter(p => p.start <= day);
    const windows = { pre: [-3, -1], early: [0, 2] };
    const out = [];
    for (const w of Object.keys(windows)) {
      const [a, b] = windows[w];
      const counts = {};
      let total = 0;
      for (const p of ps) {
        const days = [];
        for (let k = a; k <= b; k++) { const d = addDays(p.start, k); if (d <= day) days.push(d); }
        const seen = new Set();
        let any = false;
        for (const d of days) {
          const L = logs[d]; if (!L) continue;
          (L.symptoms || []).forEach(x => { seen.add(x); any = true; });
          if (L.mood) { seen.add(L.mood); any = true; }
        }
        if (!any) continue; // 그 기간에 증상·기분 기록이 없던 주기는 세지 않음
        total++;
        seen.forEach(x => counts[x] = (counts[x] || 0) + 1);
      }
      for (const [item, hits] of Object.entries(counts)) {
        if (hits >= 2 && hits / total >= 0.5) out.push({ window: w, item, hits, total });
      }
    }
    return out.sort((x, y) => (y.hits / y.total) - (x.hits / x.total) || y.hits - x.hits);
  }

  const api = { patterns, parse, fmt, addDays, diffDays, today, stats, predict, status, dayType, sortedPeriods };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Cycle = api;
})(typeof window !== 'undefined' ? window : globalThis);
