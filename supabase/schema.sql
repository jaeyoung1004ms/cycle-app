-- 벚꽃 달력 데이터베이스 설정
-- Supabase 대시보드 > SQL Editor 에 통째로 붙여넣고 Run 하세요.
-- 핵심: 모든 테이블에 행 단위 보안(RLS)을 켜고, "자기 user_id 행만" 읽고 쓰게 합니다.

-- 1) 사용자별 기록 (JSON 묶음 하나 — 2차에 통째로 암호화하기 쉽게)
create table if not exists public.cycle_data (
  user_id uuid primary key references auth.users(id) on delete cascade,
  payload jsonb not null,
  updated_at timestamptz not null default now()
);

-- 2) 폰별 푸시 구독 정보
create table if not exists public.push_subscriptions (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  endpoint text not null unique,
  subscription jsonb not null,
  created_at timestamptz not null default now()
);

-- 3) 예약된 알림 (시간과 일반 문구만 — 주기 정보 없음)
create table if not exists public.reminders (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  fire_at timestamptz not null,
  kind text not null,
  body text not null,
  sent_at timestamptz
);
create index if not exists reminders_due on public.reminders (fire_at) where sent_at is null;

-- RLS 켜기
alter table public.cycle_data enable row level security;
alter table public.push_subscriptions enable row level security;
alter table public.reminders enable row level security;

-- 자기 행만 접근
drop policy if exists "own cycle_data" on public.cycle_data;
create policy "own cycle_data" on public.cycle_data
  for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

drop policy if exists "own push_subscriptions" on public.push_subscriptions;
create policy "own push_subscriptions" on public.push_subscriptions
  for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

drop policy if exists "own reminders" on public.reminders;
create policy "own reminders" on public.reminders
  for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

-- 로그인하지 않은 사용자(anon)는 아무것도 못 하게
revoke all on public.cycle_data, public.push_subscriptions, public.reminders from anon;

-- 지난 생리 날짜(시작·끝만) 공유용
alter table public.share_summaries add column if not exists past jsonb not null default '[]'::jsonb;
