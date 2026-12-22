# 주기 달력 — 설치·연결 안내

아내분 전용 생리 주기 기록·예측 웹앱(PWA)입니다. 갤럭시(크롬·삼성 인터넷)와 아이폰(사파리·크롬)에서 홈 화면에 설치해 앱처럼 씁니다.

## 파일 구성

| 파일 | 역할 |
|---|---|
| `index.html` | 화면 틀과 스타일 |
| `app.js` | 화면(홈·달력·기록·통계·설정), 저장, 동기화, 알림 등록 |
| `cycle.js` | 주기 계산 (평균 주기, 예측, 가임기·배란일) |
| `config.js` | Supabase·푸시 키 설정 (비우면 로컬 모드) |
| `sw.js` | 오프라인 캐시 + 푸시 알림 표시 |
| `manifest.webmanifest`, `icons/` | 홈 화면 설치용 |
| `supabase/schema.sql` | 테이블 + RLS(각자 자기 데이터만) |
| `supabase/functions/send-reminders/` | 예약 알림 발송 함수 |

## 1단계 — 일단 올려서 써보기 (로컬 모드, 10분)

1. GitHub에 새 저장소(예: `cycle-app`)를 만들고 이 폴더의 파일을 모두 올립니다.
2. 저장소 Settings → Pages → Branch `main` / `/ (root)` 저장.
3. 1~2분 뒤 `https://<아이디>.github.io/cycle-app/` 를 폰에서 엽니다.
4. 설치: 갤럭시는 메뉴 → "홈 화면에 추가"(또는 "앱 설치"), 아이폰은 공유 버튼 → "홈 화면에 추가".

`config.js`가 비어 있으면 기록은 그 폰에만 저장됩니다. 설정 → "백업 파일 받기"로 언제든 옮길 수 있어요.

## 2단계 — Supabase 연결 (계정별 서버 저장)

1. https://supabase.com 에서 무료 프로젝트 생성 (지역: Northeast Asia (Seoul)).
2. SQL Editor → `supabase/schema.sql` 내용을 붙여넣고 Run.
3. Authentication → URL Configuration
   - Site URL: `https://<아이디>.github.io/cycle-app/`
   - Redirect URLs에도 같은 주소 추가
4. 로그인 방법
   - **이메일 링크**: 기본으로 켜져 있어 바로 됩니다.
   - **구글 로그인**(선택): Authentication → Providers → Google. Google Cloud Console에서 OAuth 클라이언트를 만들어 Client ID/Secret을 넣어야 합니다. 화면 안내대로 하면 됩니다.
5. Project Settings → API 에서 `Project URL`과 `anon public` 키를 `config.js`에 넣고 다시 올립니다.

이제 앱을 열면 로그인 화면이 나오고, 각자 계정으로 로그인하면 **자기 기록만** 보입니다(RLS). 단, Supabase 관리 화면에서는 관리자가 데이터를 볼 수 있습니다 — 2차의 기기 내 암호화로 막을 예정입니다.

## 3단계 — 푸시 알림

1. 컴퓨터 터미널에서 VAPID 키 만들기:
   ```
   npx web-push generate-vapid-keys
   ```
   나온 Public Key를 `config.js`의 `vapidPublicKey`에 넣습니다.
2. Supabase CLI 설치 후 (https://supabase.com/docs/guides/cli):
   ```
   supabase login
   supabase link --project-ref <프로젝트 ref>
   supabase secrets set VAPID_PUBLIC_KEY=... VAPID_PRIVATE_KEY=... VAPID_SUBJECT=mailto:본인메일 CRON_SECRET=아무_긴_문자열
   supabase functions deploy send-reminders --no-verify-jwt
   ```
3. 10분마다 함수를 부르는 예약 작업 — SQL Editor에서 실행 (Database → Extensions에서 `pg_cron`, `pg_net` 먼저 켜기):
   ```sql
   select cron.schedule('send-reminders', '*/10 * * * *', $$
     select net.http_post(
       url := 'https://<프로젝트 ref>.supabase.co/functions/v1/send-reminders',
       headers := '{"x-cron-secret":"위에서_정한_CRON_SECRET"}'::jsonb
     );
   $$);
   ```
4. 폰에서 홈 화면 아이콘으로 앱을 열고 홈 또는 설정의 "알림 켜기"를 누릅니다.

알림 문구는 잠금 화면에서 내용이 드러나지 않게 "오늘 기록을 확인해 보세요" 같은 일반 문구로 나갑니다. 서버에는 알림 시각과 이 문구만 저장되고, 주기 계산은 폰에서 합니다.

## 기존 앱 기록 옮기기

첫 실행 화면(또는 설정 → 생리 기록 관리)에서 기존 앱 달력을 보며 최근 생리 시작일을 입력하세요. 3개 이상이면 예측이 정확해집니다.

## 가족 공유 (설정 → 가족과 공유)

- 공유하는 사람이 "내 예정일을 가족에게 알리기"를 켜고 범위를 고릅니다: 배려 기간(예정일 3일 전~끝) 또는 예정일만
- "초대 코드 만들기" → 6자리 코드(24시간, 1회용)를 가족에게 보여줍니다
- 받는 사람은 설정 → 가족 알림 받기에 코드를 입력 → "가족" 탭이 생기고, 알림 켜기를 누르면 폰으로 알림이 옵니다
- 가족에게는 이름과 날짜만 보입니다(서버 RLS로 강제). 공유를 끄면 연결과 요약이 모두 지워집니다
- 알림은 서버 함수 send-reminders가 10분마다 확인해서, 한국 시간 오전 9시~밤 10시에 하루 한 번 보냅니다

## 테마

설정 → 테마에서 화이트(기본), 블랙(반전), 벚꽃 중에 고를 수 있습니다. 계정마다 저장되니 아내분은 화이트, 소미는 벚꽃처럼 각자 다르게 쓸 수 있어요.

## 2차 예정

기기 내 암호화(관리자도 못 봄), 남편 공유 모드(요약만), 임신 모드, 병원용 PDF 리포트.

> 예측은 평균값 기반 추정이며 피임 목적으로 쓰면 안 됩니다.
