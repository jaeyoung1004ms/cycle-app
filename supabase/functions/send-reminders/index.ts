// 10분마다 cron이 호출: 본인 예약 알림 + 가족 공유 알림을 웹 푸시로 보낸다
import { createClient } from 'npm:@supabase/supabase-js@2';
import webpush from 'npm:web-push@3';

const supabase = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);

// 키는 Edge Function 비밀값 대신 service role만 읽을 수 있는 app_secrets 테이블에 둔다
async function secrets() {
  const { data } = await supabase.from('app_secrets').select('name, value');
  return Object.fromEntries((data ?? []).map((r) => [r.name, r.value]));
}

type Sub = { id: number; subscription: webpush.PushSubscription };
async function pushTo(userId: string, payload: object): Promise<number> {
  const { data: subs } = await supabase.from('push_subscriptions').select('id, subscription').eq('user_id', userId);
  let n = 0;
  for (const s of (subs ?? []) as Sub[]) {
    try { await webpush.sendNotification(s.subscription, JSON.stringify(payload)); n++; }
    catch (e) {
      const code = (e as { statusCode?: number })?.statusCode;
      if (code === 404 || code === 410) await supabase.from('push_subscriptions').delete().eq('id', s.id);
    }
  }
  return n;
}

function kstNow() {
  const d = new Date(Date.now() + 9 * 3600 * 1000);
  return { day: d.toISOString().slice(0, 10), hour: d.getUTCHours() };
}
function daysBetween(a: string, b: string) {
  return Math.round((Date.parse(b + 'T00:00:00Z') - Date.parse(a + 'T00:00:00Z')) / 86400000);
}

Deno.serve(async (req) => {
  const sec = await secrets();
  if (!sec.cron_secret || req.headers.get('x-cron-secret') !== sec.cron_secret) {
    return new Response('forbidden', { status: 403 });
  }
  webpush.setVapidDetails(sec.vapid_subject, sec.vapid_public, sec.vapid_private);
  const now = new Date();
  let sent = 0;

  // 1) 본인 예약 알림
  const since = new Date(now.getTime() - 6 * 3600 * 1000);
  const { data: due } = await supabase
    .from('reminders').select('id, user_id, kind, body')
    .is('sent_at', null).lte('fire_at', now.toISOString()).gte('fire_at', since.toISOString()).limit(500);
  for (const r of due ?? []) {
    sent += await pushTo(r.user_id, { title: '주기 달력', body: r.body, kind: r.kind });
    await supabase.from('reminders').update({ sent_at: now.toISOString() }).eq('id', r.id);
  }
  await supabase.from('reminders').delete().lt('fire_at', new Date(now.getTime() - 7 * 86400000).toISOString());

  // 2) 가족 공유 알림 (한국 시간 오전 9시~밤 10시 사이, 하루 한 번)
  const { day, hour } = kstNow();
  if (hour >= 9 && hour < 22) {
    const { data: shares } = await supabase.from('shares').select('owner_id, viewer_id');
    const owners = [...new Set((shares ?? []).map((s) => s.owner_id))];
    const { data: sums } = owners.length
      ? await supabase.from('share_summaries').select('*').in('owner_id', owners)
      : { data: [] };
    const byOwner = new Map((sums ?? []).map((s) => [s.owner_id, s]));
    for (const sh of shares ?? []) {
      const s = byOwner.get(sh.owner_id);
      if (!s) continue;
      const who = s.name || '가족';
      // 공유 요약은 아내 앱을 열 때 갱신되므로, 오래돼도 cycles 목록에서 다가오는 주기를 고른다
      const up = ((s.cycles ?? []) as { start: string; end?: string; care_start?: string }[]).find((c) => (c.end ?? c.start) >= day);
      const careStart = up ? (up.care_start ?? null) : s.care_start;
      const nextStart = up ? up.start : s.next_start;
      let kind = '', body = '';
      if ((s.scope === 'care' || s.scope === 'care_fertile') && careStart) {
        const d = daysBetween(day, careStart);
        if (d === 1) { kind = 'care_soon'; body = `${who} · 내일부터 배려 기간이에요`; }
        else if (d === 0) { kind = 'care_start'; body = `${who} · 오늘부터 배려 기간이에요`; }
      } else if (s.scope === 'period' && nextStart) {
        const d = daysBetween(day, nextStart);
        if (d === 3) { kind = 'period_soon'; body = `${who} · 챙겨줄 날이 3일 남았어요`; }
        else if (d === 0) { kind = 'period_day'; body = `${who} · 오늘 챙겨 주세요`; }
      }
      const notes: [string, string][] = kind ? [[kind, body]] : [];
      // 배란 예정일을 공유받은 경우: 전날 알림 (배란통 대비)
      const ov = ((s.cycles ?? []) as { ovulation?: string }[]).map((c) => c.ovulation).find((o) => o && o >= day);
      if (ov && daysBetween(day, ov) === 1) notes.push(['ovul_soon', `${who} · 내일이 배란 예정일이에요. 배가 아플 수 있어요`]);
      for (const [k, b] of notes) {
        const { data: ins } = await supabase.from('share_notices')
          .upsert({ owner_id: sh.owner_id, viewer_id: sh.viewer_id, kind: k, day }, { onConflict: 'owner_id,viewer_id,kind,day', ignoreDuplicates: true })
          .select();
        if (ins && ins.length) sent += await pushTo(sh.viewer_id, { title: '가족 알림', body: b, kind: k });
      }
    }
    await supabase.from('share_notices').delete().lt('day', new Date(now.getTime() - 30 * 86400000).toISOString().slice(0, 10));
  }

  return Response.json({ ok: true, sent });
});
