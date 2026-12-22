// 예약 시간이 된 알림을 웹 푸시로 보내는 함수 (10분마다 cron이 호출)
import { createClient } from 'npm:@supabase/supabase-js@2';
import webpush from 'npm:web-push@3';

const supabase = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
webpush.setVapidDetails(
  Deno.env.get('VAPID_SUBJECT') ?? 'mailto:admin@example.com',
  Deno.env.get('VAPID_PUBLIC_KEY')!,
  Deno.env.get('VAPID_PRIVATE_KEY')!
);

Deno.serve(async (req) => {
  // cron 외에는 호출 못 하게 비밀값 확인
  if (req.headers.get('x-cron-secret') !== Deno.env.get('CRON_SECRET')) {
    return new Response('forbidden', { status: 403 });
  }
  const now = new Date();
  const since = new Date(now.getTime() - 6 * 3600 * 1000); // 6시간 넘게 밀린 알림은 보내지 않음
  const { data: due, error } = await supabase
    .from('reminders').select('id, user_id, kind, body, fire_at')
    .is('sent_at', null).lte('fire_at', now.toISOString()).gte('fire_at', since.toISOString())
    .limit(500);
  if (error) return new Response(error.message, { status: 500 });

  let sent = 0;
  for (const r of due ?? []) {
    const { data: subs } = await supabase.from('push_subscriptions').select('id, subscription').eq('user_id', r.user_id);
    for (const s of subs ?? []) {
      try {
        await webpush.sendNotification(s.subscription, JSON.stringify({ title: '주기 달력', body: r.body, kind: r.kind }));
        sent++;
      } catch (e) {
        // 만료된 구독(폰에서 앱 삭제 등)은 정리
        if (e?.statusCode === 404 || e?.statusCode === 410) await supabase.from('push_subscriptions').delete().eq('id', s.id);
      }
    }
    await supabase.from('reminders').update({ sent_at: now.toISOString() }).eq('id', r.id);
  }
  // 오래된 알림 기록 정리
  await supabase.from('reminders').delete().lt('fire_at', new Date(now.getTime() - 7 * 86400000).toISOString());
  return Response.json({ due: due?.length ?? 0, sent });
});
