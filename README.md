# Tutory

1:1 화상 영어 튜터링 플랫폼. 학생이 원하는 선생님을 골라 스케줄을 제안하고, 선생님이
수락하면 충전해 둔 수업시간에서 차감됩니다. 수업은 브라우저에서 바로 진행되고, 수업 중
받은 교정과 총평은 선생님별로 모여 복습할 수 있습니다.

Next.js 15 (App Router) · TypeScript · Tailwind v4 · Supabase (Postgres · Auth ·
Realtime · Storage) · WebRTC.

---

## 무엇이 들어 있나

**학생**
- 선생님 검색 · 전문 분야 필터 · 여러 명을 "내 선생님"으로 등록
- 스케줄 제안: 주 N회, 회당 30분부터 30분 단위, 1~12주 반복
- 신청 시 수업시간이 예약(hold)되고, 선생님이 수락하는 순간 차감
- 수업 시작 10분 전부터 열리는 "수업 시작" 버튼
- 화상 수업 · 채팅(이미지·영상·음성·파일·답장·반응) · 실시간 교정 확인
- 수업 후 선생님별 복습: 교정 타임스탬프, 총평, 영역별 평가, 숙제, 단어, 대화 전문
- 결제 탭에서 1시간 단위 충전, 원장(ledger) 전체 열람

**선생님**
- 자기 시간대 기준 드래그 시간표 편집기
- 신청 받은함: 수락 / 거절 / **다른 시간 제안**
- 일정, 학생 목록, 정산 내역
- 수업 중 실시간 교정 남기기, 수업 후 총평·숙제·단어 정리

**관리자(Master)**
- 전체 현황 대시보드 (매출 · 정산 예정 · 마진)
- 선생님 공개 승인, 시간당 정산 단가 조정
- 기간별 정산 생성 → 승인 → 지급 완료
- 학생 수업시간 조정 (사유가 원장에 기록됨)

---

## 빠르게 실행하기

```bash
npm install
cp .env.example .env.local     # Supabase 키를 채웁니다
npm run dev
```

키가 없으면 `/setup` 페이지가 무엇을 설정해야 하는지 안내합니다.

### Supabase 설정

1. [supabase.com](https://supabase.com)에서 프로젝트를 만듭니다.
2. `supabase/migrations/`의 SQL을 번호 순서대로 실행합니다
   (Supabase CLI를 쓴다면 `supabase db push`).
3. Authentication → Providers에서 **Email**을 켭니다.
4. Project Settings → API에서 URL과 키를 `.env.local`에 넣습니다
   (`SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`).
5. (선택) SQL Editor에서 `supabase/seed.sql`을 실행하면 데모 데이터가 들어갑니다.
6. (선택) Database → Extensions에서 `pg_cron`을 켜면 신청 만료·시그널 정리 작업이
   자동으로 돕니다. 켜지 않으면 `expire_booking_requests()`를 직접 호출해 주세요.

관리자 계정은 스스로 만들 수 없습니다(가입 시 `master`를 지정해도 학생으로 강등됩니다).
첫 관리자는 SQL Editor에서 한 번 지정합니다:

```sql
update profiles set role = 'master' where id = (select id from auth.users where email = '내이메일');
```

---

## 배포

설정은 **빌드 시점이 아니라 실행 시점에** 읽습니다. 그래서 이미지를 한 번 빌드해 두고
스테이징과 프로덕션에 같은 것을 올릴 수 있고, TURN 서버를 나중에 붙일 때도 다시 빌드할
필요가 없습니다.

```bash
npm run build:standalone     # .next/standalone — 서버 + 필요한 node_modules만

SUPABASE_URL=https://your-project.supabase.co \
SUPABASE_ANON_KEY=... \
SUPABASE_SERVICE_ROLE_KEY=... \
SITE_URL=https://tutory.example.com \
node .next/standalone/server.js
```

동작 방식은 이렇습니다. Next.js는 `NEXT_PUBLIC_*` 값을 번들에 그대로 박아 넣기 때문에,
그 방식으로는 빌드가 특정 프로젝트에 묶여 버립니다. 그래서 브라우저가 필요로 하는 값은
서버가 실행 중에 읽어 `/tutory-env.js`로 내려주고, 브라우저 클라이언트가 그것을 읽습니다.
이 라우트는 `no-store`라 설정을 바꾸면 즉시 반영됩니다.

- 브라우저에 가는 값은 `PublicRuntimeConfig`에 정의된 6개뿐입니다 —
  Supabase URL·anon 키, STUN·TURN 설정. 전부 페이지 소스에 있어도 되는 값입니다.
- **서비스 롤 키는 여기에 절대 포함되지 않습니다.** 별도 함수로 읽고 서버에만 머뭅니다.
  이 점은 단위 테스트와 정적 점검 양쪽에서 검증합니다.
- `NEXT_PUBLIC_*` 이름도 fallback으로 계속 동작하므로 기존 `.env.local`은 그대로 씁니다.

> 런타임 설정을 읽는 페이지는 프리렌더되면 안 됩니다(빌드 시점 값이 굳어버립니다).
> `export const dynamic = "force-dynamic"`을 붙이는 규칙이고, 정적 점검이 이를 강제합니다.

---

## 결제

결제는 **구조만 준비되어 있습니다.** 기본값은 `mock` 제공자로, 실제 청구 없이 즉시
충전되어 전체 흐름(주문 → 승인 → 지갑 반영 → 차감 → 환불 → 정산)을 그대로 사용할 수
있습니다.

실제 PG를 붙일 때는 `src/lib/payments/`의 `PaymentProvider` 세 메서드만 채우면 됩니다.
주문 테이블, 멱등키, 중복 승인 방지, 지갑 반영은 이미 구현·검증되어 있습니다.

- `mock.ts` — 기본값. 즉시 정산.
- `toss.ts` — 토스페이먼츠 어댑터 (카드 · 계좌이체 · 네이버페이 · 카카오페이 · 토스페이).
  코드는 완성되어 있고, `TOSS_SECRET_KEY`와 `TOSS_CLIENT_KEY`를 넣으면
  `isConfigured()`가 켜지면서 결제 수단이 활성화됩니다.

가격은 **1시간 30,000원**, 최소 1시간, 1시간 단위입니다 (`src/lib/domain/constants.ts`).

---

## 화상통화

브라우저 간 직접 연결(P2P WebRTC)입니다. 미디어 서버 비용이 없는 대신, 대칭형 NAT나
엄격한 방화벽 뒤에서는 연결이 실패할 수 있습니다.

- 시그널링은 `webrtc_signals` 테이블 + Realtime. RLS가 수업 당사자에게만 열어 줍니다.
- Perfect negotiation 패턴이라 화면 공유로 인한 재협상이나 동시 offer에도 교착이
  생기지 않습니다.
- 네트워크가 바뀌면 ICE restart로 복구를 시도합니다.
- **TURN 릴레이를 넣는 것을 권합니다.** 없으면 대략 10~15%의 통화가 연결되지 않습니다.
  `TURN_URL` 등을 설정하면 자동으로 쓰입니다. 런타임에 읽으므로 다시 빌드할 필요는 없습니다. 앱은 연결이 불안정할 때
  이 사실을 사용자에게 알려 줍니다.

규모가 커지면 SFU(LiveKit·Daily 등)로 바꾸는 것이 자연스러운 다음 단계입니다.
교체 지점은 `src/lib/webrtc/`에 격리되어 있습니다.

---

## 설계 메모

**돈과 시간은 Postgres가 최종 권한입니다.** 수업시간을 움직이는 모든 동작은
`SECURITY DEFINER` 함수 안에서 행 잠금과 함께 한 트랜잭션으로 실행됩니다. 클라이언트는
지갑·원장·수업 상태를 직접 쓸 수 없고(가드 트리거가 막습니다), 이중 예약은 `lessons`의
배제 제약(exclusion constraint)이 마지막으로 막습니다.

**예약(hold) 모델.** 신청 시점에는 차감하지 않고 예약만 합니다. 그래야 응답을 기다리는
여러 신청이 같은 시간을 두 번 약속하지 못합니다. 수락하면 차감, 거절·철회·만료면 반환.
선생님이 다른 시간을 제안하면 예약은 즉시 풀리고, 학생이 수락할 때 다시 계산합니다.

**시간은 전부 UTC로 저장합니다.** 요일과 자정 기준 분으로 저장하고, 화면에서는 보는
사람의 IANA 시간대로 변환합니다. 서울의 화요일 아침이 런던 선생님에게는 월요일 밤인
경우까지 `src/lib/availability.ts`가 처리하고, 그 변환은 테스트로 고정되어 있습니다.

**TypeScript 도메인 계층은 미리보기용입니다.** `src/lib/domain/`은 SQL과 같은 규칙을
구현해 학생이 입력하는 즉시 같은 오류를 보여 주지만, 최종 판단은 언제나 데이터베이스가
합니다.

**취소 정책** — 12시간 전까지는 전액, 이후는 절반(30분 단위 올림) 환불. 선생님 취소는
항상 전액. 노쇼는 선생님이 시간을 비워 두었으므로 환불되지 않고 정산에는 포함됩니다.

---

## 검증

```bash
npm run verify      # 타입 · 린트 · 단위 테스트 · 빌드 · 앱 계층 정적 점검
npm run verify:db   # 스키마 재생성 + 3자 시뮬레이션 (PostgreSQL 필요)
```

| 무엇 | 어떻게 |
|---|---|
| 도메인 규칙 63건 | `npm run test` — 요금, 지갑, 스케줄 전개, 시간대 변환, 취소, 정산 |
| 백엔드 전 구간 167건 | `npm run sim` — 실제 DB에 RLS를 통과하며 학생·선생님·관리자 시나리오 재생 |
| 앱 계층 20건 | `npm run audit` — 라우트 가드, 서비스 롤 격리, 입력 검증, 임베드 조인 유효성, 런타임 설정 안전성 |

시뮬레이션은 로직을 다시 구현하지 않습니다. 서버 액션이 호출하는 것과 **같은 SQL 함수**를
`authenticated` 역할로, `auth.uid()`를 흉내 내며 호출하므로 브라우저와 동일한 정책을
거칩니다. 실제로 이 방식이 관리자 계정에 학생 지갑이 생기던 버그를 잡았고,
브라우저로 화면을 렌더링해 본 뒤에야 PostgREST 임베드 오류로 "지난 수업"이 항상 비어
보이던 버그를 잡았습니다.

Supabase 없이 전부 로컬에서 돌리는 방법은 [`supabase/local/README.md`](supabase/local/README.md)에 있습니다.

---

## 구조

```
src/
  app/
    (app)/            로그인 후 화면 — 역할별 가드가 걸린 라우트
    room/[lessonId]/  화상 수업방 (앱 셸 밖, 전체 화면)
    actions/          서버 액션 — 전부 zod 검증 후 RPC 호출
  components/         UI · 수업방 · 예약 · 선생님 · 관리자
  lib/
    domain/           순수 비즈니스 규칙 (테스트 대상)
    webrtc/           시그널링 · 피어 연결
    payments/         결제사 어댑터
    supabase/         클라이언트 · 생성된 타입
supabase/
  migrations/         스키마 · 함수 · RLS · 스토리지 · 크론
  seed.sql            데모 데이터
  local/              Supabase 없이 돌리기 위한 도구
simulation/           3자 시나리오 + 앱 계층 정적 점검
```

---

## 아직 안 된 것

- 실제 PG 연동 (구조는 준비 완료, 계약과 키가 필요)
- TURN 서버 (없으면 일부 네트워크에서 통화 실패)
- SFU 기반 그룹 수업 — 현재는 1:1 전용
- 이메일 알림 (앱 내 알림만 있음)
- 선생님 정산 지급 자동화 (현재는 관리자가 상태를 수동으로 표시)
