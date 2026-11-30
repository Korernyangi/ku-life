# KU-LIFE

시작 화면의 **입학하기**로 플레이합니다. 진행 기록은 현재 브라우저에 자동 저장됩니다.

- 이벤트, 선택지, 후속 사건은 `ku-life/src/atlas/events.js`에서 관리합니다.
- 초기값, 상태이상, 아이템 및 엔딩 조건은 `ku-life/src/atlas/config.js`에서 관리합니다.
- `ku-life/`에서 `npm run test:atlas`로 핵심 규칙을 검사하고 `npm run build`로 게임을 빌드합니다.

### 학기 말 미니게임

학기 정산 화면에서 **미니게임**을 열면 인형뽑기와 행운 룰렛 중 하나를 선택할 수 있습니다. 인형뽑기는 좌우 위치를 먼저 고정한 뒤, 흔들리는 조준점이 상품 타원 안에 들어왔을 때 집게를 내리는 방식입니다. 비싼 상품일수록 조준 허용 범위가 좁고, 집게를 내릴 때 참가비 50,000원이 차감됩니다. 룰렛은 게임을 열 때의 보유 자금과 선택된 칸의 비율을 바탕으로 자금을 정산합니다. 룰렛을 돌리거나 집게를 내리면 그 학기의 도전이 사용되며 결과는 저장됩니다.

https://ku-life-dqkk.vercel.app/

### 치팅모드 결제 연동

게임 쪽은 학기 시작 상태와 분기 회차를 브라우저에 저장합니다. 결제 쪽은 로그인한 계정의 첫 무료 분기와 일회 구매 이용권을 관리합니다. 아래 요청에는 기존 Supabase 액세스 토큰을 Bearer 토큰으로 보냅니다.

| 요청 | 요청 본문 | 성공 응답 |
| --- | --- | --- |
| `GET /api/rewind-access` | 없음 | `{ status }`. 값은 `free`, `purchase_required`, `unlimited` 중 하나 |
| `POST /api/rewind-start` | `{ sourceId, semester, requestId }` | 승인 시 `{ branchId }`. 구매가 필요하면 `{ status: "purchase_required", branchId: null }` |
| `POST /api/rewind-checkout` | `{}` | `{ checkoutUrl }`. 그로블 HTTPS 결제창 주소 |

첫 무료 이용이 남아 있거나 무제한 이용권이 이미 있으면 결제창 API는 HTTP 409와 현재 `{ status }`를 반환합니다. 게임은 그 상태로 학기 선택 화면을 갱신합니다.

무료 분기 사용과 분기 ID 발급은 한 번에 저장하고, 같은 계정의 동일한 `requestId`에는 처음 발급한 분기 ID를 반환합니다. 그로블의 결제 완료 후 이동 주소는 KU-LIFE의 `/?rewind=return`으로 설정합니다. 게임은 동일한 브라우저 탭에서 선택한 학기를 복원한 다음 이용권을 다시 조회합니다.

`VITE_REWIND_PREVIEW=1`로 빌드한 뒤 `?rewind=preview`를 열면 모의 응답으로 확인할 수 있습니다. 본게임에서는 로그인한 일반 회차의 학기 시작 상태를 기록하고, 엔딩 결과에서 돌아갈 학기를 고를 수 있습니다. 실제 이용권 확인과 분기 시작에는 Supabase의 되감기 스키마가 필요합니다. 그로블 결제 주소와 웹훅 시크릿을 설정하기 전에는 서버가 결제창을 발급하지 않습니다.

#### 실제 결제 연결 순서

1. Supabase SQL Editor에서 [되감기 스키마](ku-life/supabase/rewind.sql)를 실행합니다. 이용권은 로그인 계정의 유효한 결제 기록으로 판단합니다. 전액 환불이 확인되면 해당 결제의 이용권을 회수합니다. 부분 환불은 누적액이 결제액에 도달할 때 회수합니다.
2. Vercel의 프로젝트 루트는 `ku-life/`입니다. 기존 Supabase URL, 공개 키, 서버 키를 사용하고 아래 값을 서버 환경 변수에 추가합니다. 웹훅 시크릿은 그로블에 엔드포인트를 등록한 후 추가하고 재배포합니다.

| 환경 변수 | 값 |
| --- | --- |
| `GROBLE_CHECKOUT_URL` | 그로블 상품 관리에서 복사한 구매자용 결제창 링크 |
| `GROBLE_CONTENT_ID` | 해당 상품의 그로블 웹훅 `data.object.content.id` |
| `GROBLE_AMOUNT_KRW` | 구매자가 실제로 결제할 고정 금액(원) |
| `GROBLE_WEBHOOK_SECRET` | 그로블 연동 화면에서 발급한 시크릿 |
| `GROBLE_WEBHOOK_PREVIOUS_SECRET` | 시크릿을 교체하는 동안에만 필요한 이전 시크릿 |

3. 그로블 **내 스토어 → 연동**에서 실제 배포 주소의 `/api/groble-webhook`을 등록하고 `payment.completed`, `payment.refunded`를 선택합니다. 그로블에서 로그인이나 리다이렉트 없이 이 URL로 직접 POST할 수 있어야 합니다. 결제창의 이동 페이지는 같은 배포 주소의 `/?rewind=return`입니다.
4. 테스트 발송으로 웹훅 도달 여부를 확인합니다. 실제로 발급한 주문 참조값이 없는 테스트 이벤트는 이용권을 부여하지 않습니다. 링크와 상품 ID, 실제 결제 금액을 설정한 뒤 제한된 테스트 계정으로 게임에서 구매를 시작해 결제 후 `unlimited`가 되는지 확인합니다. 이어서 환불 후 새 분기 권한이 회수되는지 확인한 다음 구매 링크를 공개합니다.

현재 결제창은 고정 금액 단건 결제에 맞춰져 있습니다. 가격을 변경하면 새 주문의 설정 금액도 맞춰야 합니다. 계정의 이용권은 기기 간에 유지되며, 엔딩과 체크포인트는 해당 플레이가 저장된 브라우저에서 사용합니다.

### 고려대 이메일 회원가입과 로그인

시작 화면 오른쪽 위의 **로그인**을 누르면 고려대 Google 계정 선택 화면으로 바로 이동합니다. 첫 로그인에서는 닉네임을 설정하면 가입이 완료됩니다. 로그인한 뒤에는 같은 위치의 **내 계정**에서 프로필을 열 수 있습니다.

로그인한 뒤 시작한 게임은 계정 ID별로 현재 브라우저에 저장됩니다. 게스트 진행은 새로고침하면 사라집니다. 기존 공용 브라우저 저장에는 소유 계정 정보가 없어 새 계정 슬롯으로 자동 이전하지 않습니다.

1. Supabase의 **Authentication → Providers**에서 Email, 신규 사용자 가입, 이메일 인증(Confirm email)을 활성화합니다. 가입 확인 및 비밀번호 재설정 메일 템플릿에 링크(`{{ .ConfirmationURL }}`)를 사용합니다.
2. Supabase SQL Editor에서 [학교 이메일 제한 SQL](ku-life/supabase/school-auth-hooks.sql)을 실행합니다. **Authentication → Hooks**에서 **Before User Created**에 `public.require_ku_email_for_signup`, **Customize Access Token (JWT) Claims**에 `public.require_ku_email_for_access_token`을 선택합니다. 다른 훅을 이미 사용 중이라면 기존 로직과 도메인 검증을 합칩니다. 토큰 발급 훅 적용 전에 이미 발급된 액세스 토큰은 만료 시까지 유효할 수 있습니다.
3. **Authentication → URL Configuration**에 배포 사이트의 Site URL(`https://ku-life-dqkk.vercel.app/`)을 입력합니다. 사용하는 각 사이트의 가입 및 재설정 주소(`/?account=setup`, `/?account=reset`)를 Redirect URLs에 추가합니다. 로컬과 Vercel Preview에서도 각각 실제 접속하는 사이트 주소를 사용합니다.
4. Vercel의 Supabase 연동으로 공개 URL과 publishable/anon key를 공급합니다. 직접 설정하려면 `VITE_SUPABASE_URL`과 `VITE_SUPABASE_PUBLISHABLE_KEY`를 지정한 뒤 배포합니다. 로컬 테스트에서는 앱 디렉터리의 `.env.local`에 같은 이름을 사용합니다.
5. 프로젝트 팀 외부 사용자에게 비밀번호 재설정 메일을 보내려면 사용자 지정 SMTP를 설정합니다.

#### Google 로그인

시작 화면에서 **로그인**을 선택합니다. `@korea.ac.kr` Google 계정으로 인증한 뒤 첫 로그인에서 닉네임을 설정합니다. 이 경로는 인증 메일 발송 없이 동작합니다. 고려대 계정에서 Google 로그인이 가능해야 하며, 학교 이메일을 제한하는 기존 Auth 훅을 적용합니다.

1. Google Cloud에서 OAuth 웹 애플리케이션을 만들고, Supabase의 Google 제공업체 화면에 표시된 콜백 URL(`https://<project-ref>.supabase.co/auth/v1/callback`)을 Google의 승인된 리디렉션 URI로 추가합니다.
2. Supabase **Authentication → Sign In / Providers → Google**에서 제공업체를 활성화하고 OAuth 클라이언트 ID와 Secret을 입력합니다. Secret은 Supabase에 저장합니다.
3. Supabase **Authentication → URL Configuration → Redirect URLs**에 `https://ku-life-dqkk.vercel.app/?account=google`을 추가합니다. Preview와 로컬에서도 사용하는 사이트의 `/?account=google` 주소를 추가합니다.
4. Google OAuth 앱이 테스트 상태라면 테스트 사용자에 실제 고려대 Google 계정을 추가해 확인합니다. 공개 운영 전 Google Cloud의 게시 설정을 확인합니다.

#### 비밀번호 재설정 메일 발송

Supabase **Authentication → SMTP Settings**에서 **Enable Custom SMTP**를 켭니다. SMTP 제공업체에서 인증한 발신 이메일과 연결 정보를 입력합니다. 예를 들어 Resend를 사용하는 경우 다음 값을 설정합니다.

| Supabase 설정 | Resend 값 |
| --- | --- |
| Sender email | 인증한 도메인의 이메일 주소 |
| Sender name | KU-LIFE |
| Host | `smtp.resend.com` |
| Port | `587` |
| Username | `resend` |
| Password | Resend API 키 |

API 키는 Supabase의 SMTP 비밀번호 입력란에 저장합니다. SMTP 설정만 바꿨다면 Vercel 재배포 없이 적용됩니다. 배포 사이트에서 기존 고려대 계정으로 재설정 링크를 요청한 뒤, 받은 링크에서 비밀번호를 바꿀 수 있는지 확인하세요. 발송이 실패하면 Supabase **Auth Logs**의 `/recover` 요청과 SMTP 제공업체의 발송 기록을 확인합니다.

### 도전모드와 순위표

고려대 계정으로 로그인한 뒤 **도전모드**를 선택합니다. 서버가 학과, 일반 모드보다 낮은 네 가지 스탯, 35만~65만원의 자금을 배정합니다. 학기 정산에서 인형뽑기와 행운 룰렛 중 하나를 플레이할 수 있습니다. 미니게임 정산을 포함한 도전 진행은 서버에 계정별로 저장되어 다시 로그인하면 이어갈 수 있습니다.

엔딩에서 **순위표에 기록 공개**를 선택하면 닉네임, 학과, 점수가 다른 로그인 플레이어에게 보입니다. 순위표는 계정별 공개 최고 점수 상위 50명을 표시하며 동점은 같은 순위입니다. 점수는 일반 게임과 같은 토탈 스코어 공식으로 서버에서 계산합니다.

배포 전에 Supabase SQL Editor에서 [도전모드 SQL](ku-life/supabase/challenge.sql)을 실행합니다. Vercel 프로젝트의 Root Directory는 `ku-life`로 설정하고, 서버 전용 환경 변수에 `SUPABASE_SECRET_KEY` 또는 `SUPABASE_SERVICE_ROLE_KEY`가 준비되어 있는지 확인합니다. 이 키는 `VITE_` 변수에 넣지 않습니다. 프로젝트 URL은 기존 Supabase 공개 URL 변수를 사용합니다. Vercel 함수와 함께 로컬에서 테스트하려면 앱 디렉터리에서 Vercel CLI의 `vercel dev`를 사용합니다.
