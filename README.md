# Computer Use

Mac에서 로컬로 실행하는 **computer-use 에이전트**입니다. 텍스트로 지시하면 화면을 보고 앱을 열고, 클릭하고, 스크롤하고, 타이핑합니다.
[Opensky](https://github.com/saadkamal/opensky)의 설계(모델은 제안만, 로컬 코드가 검증·승인·실행)를 가져와 **macOS 전용 + AWS Bedrock 단일 모델**로 단순화했습니다.

| 항목 | 값 |
|---|---|
| 플랫폼 | macOS (Apple Silicon 확인), Node.js ≥ 24 |
| 기본 모델 | **GPT-6.1 Terra** (`us.openai.gpt-6.1-terra`, Amazon Bedrock Converse API). `--model ID`, 대화 중 `/model ID`, `CU_MODEL_ID`로 교체 가능(예: `us.anthropic.claude-sonnet-5-6`) |
| 인증 | AWS 표준 자격증명 체인 (`AWS_PROFILE`, SSO, 환경변수, `~/.aws`) — 코드/파일에 키를 저장하지 않음 |
| 실행 위치 | 내 컴퓨터 (터미널 CLI). 서버 없음 |
| 외부로 나가는 것 | 스크린샷(JPEG)과 요청 텍스트 → Bedrock 만. 그 외 목적지 없음 |

> ⚠️ 이 프로그램은 **실제 마우스·키보드 입력을 보냅니다.** 개인 계정으로 로그인된 브라우저나 중요한 문서가 열린 상태에서는 `--ask all`로 쓰길 권합니다. [안전장치](#5-안전-설계)를 꼭 읽어 주세요.

---

## 목차
1. [빠른 시작](#1-빠른-시작)
2. [사용법](#2-사용법)
3. [시스템 구성](#3-시스템-구성)
4. [동작 흐름 (한 요청의 생애)](#4-동작-흐름-한-요청의-생애)
5. [안전 설계](#5-안전-설계)
- [**화면 캡처 및 활용**](#화면-캡처-및-활용) — 5장과 6장 사이의 부록 성격 장
6. [모듈별 상세](#6-모듈별-상세)
7. [설정](#7-설정)
8. [Opensky와의 차이](#8-opensky와의-차이)
9. [테스트와 검증 상태](#9-테스트와-검증-상태)
10. [문제 해결](#10-문제-해결)
11. [한계와 다음 단계](#11-한계와-다음-단계)

---

## 1. 빠른 시작

```bash
cd computer-use
npm install
node bin/computer-use.js --doctor     # 권한·AWS·모델 호출 점검
node bin/computer-use.js              # 대화형 시작
```

### 사전 준비
1. **AWS 자격증명**: `aws sts get-caller-identity`가 성공해야 합니다. SSO라면 `aws sso login`.
2. **Bedrock 모델 접근**: 리전(기본 `us-west-2`)에서 `openai.gpt-6.1-terra`(또는 `CU_MODEL_ID`로 고른 모델)를 사용할 수 있어야 합니다.
   IAM에는 `bedrock:InvokeModel` 권한이 필요하며, 크로스 리전 프로필(`us.…`)을 쓰므로 프로필과 대상 리전 모델 모두에 허용되어야 합니다.
3. **macOS 권한** (시스템 설정 → 개인정보 보호 및 보안): 이 프로그램을 **실행하는 터미널 앱**에 아래를 허용합니다.
   - **손쉬운 사용** — 입력 주입, 컨트롤 식별
   - **화면 및 시스템 오디오 기록** — 스크린샷

`--doctor`는 위 항목을 모두 점검합니다.

## 2. 사용법

### 실행 방법

```bash
node bin/computer-use.js [--ask auto|all|matters|never] [--doctor] ["요청"]
npm start                  # = node bin/computer-use.js (대화형)
npm run doctor             # = --doctor
```

| 형태 | 명령 | 동작 |
|---|---|---|
| **한 번 실행** | `node bin/computer-use.js "요청"` | 요청 하나를 처리하고 종료 |
| **대화형** | `node bin/computer-use.js` | `› ` 프롬프트에서 계속 요청. 직전 대화를 기억 |
| **점검** | `node bin/computer-use.js --doctor` | 권한, AWS, 모델 호출 확인 후 종료 |
| **도움말** | `--help` | 옵션 요약 |

옵션은 `--ask` 하나뿐입니다. 요청 문장은 따옴표로 묶어 한 덩어리로 넘기세요. 따옴표 없이 쓰면 공백으로 이어 붙입니다.

### 어떻게 활용하나 — 요청 쓰는 법

이 프로그램은 **화면을 보고 마우스·키보드로 하는 일**을 시킵니다. 모델은 매 턴 스크린샷 한 장을 보고 다음 동작을 정하므로, **화면에 보이는 것으로 할 수 있는 일**일수록 잘 됩니다.

**잘 맞는 요청**

| 종류 | 예시 |
|---|---|
| 앱 열고 조작 | `계산기에서 7 × 8을 버튼 클릭으로 계산하고 결과만 알려줘` |
| 브라우저 검색·열람 | `크롬을 열어서 강남역 맛집을 검색해줘` |
| 화면 내용 읽고 요약 | `지금 열려 있는 페이지의 첫 번째 결과 상세 내용을 알려줘` |
| 입력 | `메모 앱을 열고 "회의 3시"라고 적어줘` |
| 여러 단계 작업 | `크롬을 열어서 오늘의 맛집을 검색해서 첫번째 선택된것의 상세 내용을 보여줘` |

**요청을 잘 쓰는 요령**
- **결과로 무엇을 원하는지** 적으세요. "알려줘"를 붙이면 모델이 화면을 읽고 글로 답합니다. 안 붙이면 조작만 하고 끝날 수 있습니다.
- **앱 이름을 명시**하세요. `open`은 앱 이름으로 실행하므로 "크롬"보다 `Google Chrome`처럼 정확할수록 안전합니다. 앱 이름에는 글자, 숫자, 공백, `. + _ -`만 허용됩니다.
- **한 번에 너무 많이 시키지 마세요.** 턴은 최대 20회이고, 넘으면 `Paused after 20 steps.`로 멈춥니다. 큰 일은 나눠서 요청하세요.
- **후속 요청은 대화형에서** 하세요. `거기에 …`, `다시 …`처럼 앞 맥락을 이어 갈 수 있습니다. 최근 메시지 12개까지 기억하고, `/new`로 지웁니다.
- **언어는 자유**입니다. 모델이 요청한 언어로 답합니다(한글 입력도 타이핑됩니다).

**잘 안 맞는 일**
- 화면에 보이지 않는 정보 확인(백그라운드 앱 상태 등).
- 메인 디스플레이 밖(다른 모니터)의 창.
- 비밀번호·결제 입력이 필요한 작업. 사람이 직접 하세요.
- 실시간 반응이 필요한 일(게임 등). 한 턴이 2~3초입니다.

### 실행 중 상호작용

```
$ node bin/computer-use.js
computer-use · us.openai.gpt-6.1-terra · ask=auto
Type a request. /new clears memory, /quit exits.

› 메모 앱 열어줘
  … thinking
  → open "Notes"
  … thinking

메모 앱을 열었습니다.

› 거기에 "회의 3시" 라고 적어줘
```

- `… thinking`: 모델 응답 대기. `→ 동작`: 로컬에서 실행 중인 step.
- 마지막 줄이 모델의 최종 답변입니다. `Paused · …`로 시작하면 **안전장치가 멈춘 것**이며 오류가 아닙니다([문제 해결](#10-문제-해결)).
- 대화형 명령: `/new`(기억 초기화), `/quit` 또는 `/exit`(종료).

### 승인 모드

```bash
node bin/computer-use.js "..."                # (기본, auto) 묻지 않고 실행
node bin/computer-use.js --ask all  "..."     # 모든 클릭·타이핑·위험 키를 묻기
node bin/computer-use.js --ask matters "…"    # 결제·전송·삭제·실행·동의일 때 묻기
node bin/computer-use.js --ask never "…"      # 필수 항목(pay/delete/run/agree)만 묻기
```

| 상황 | 권장 모드 |
|---|---|
| 검색·열람 정도, 로그인 안 한 환경 | `auto` (기본) |
| 로그인된 브라우저, 메일·메신저가 열려 있음 | `matters` 이상 |
| 처음 써 보는 작업, 중요한 문서가 열려 있음 | `all` |

`auto`는 결제·삭제·전송도 **묻지 않고 실행**합니다. 결제 정보가 저장된 브라우저에서는 쓰지 마세요.

### 진행 상황 보기와 환경변수

| 설정 | 용도 |
|---|---|
| `CU_TIMING=1` | 턴마다 모델 시간, 실행 시간, step별 시간을 출력 |
| `CU_MODEL_ID=…` | 다른 Bedrock 모델/프로필로 교체 (이미지 입력이 되는 모델이어야 함) |
| `CU_AWS_REGION=…`, `AWS_PROFILE=…` | 리전, 프로필 선택 |
| `CU_STRICT_POINTER=1` | 포인터가 저절로 움직여도 중단 |

```bash
CU_TIMING=1 node bin/computer-use.js "크롬에서 강남역 맛집을 검색해줘"
AWS_PROFILE=work node bin/computer-use.js --ask matters "…"
```

### 제어: 중지, 승인, 개입
- **중지**: 작업 중 `Ctrl+C` → 즉시 중단(진행 중인 승인 질문은 "아니오"로 처리). 대기 상태에서 한 번 더 누르면 종료.
- **승인**: 기본(`auto`)은 묻지 않습니다. 다른 모드에서는 질문에 `y`/`yes`를 직접 입력해야만 승인되고, 그 외 입력은 거부됩니다. 답한 뒤 원래 앱으로 포커스를 되돌린 다음 실행합니다.
- **직접 개입**: 작업 중에 키보드를 치거나 마우스 버튼을 누르면 `Paused · You took control`로 멈춥니다. 포인터를 살짝 움직이는 것은 기본적으로 허용합니다.
- **터미널 보호**: 키보드 포커스가 이 프로그램을 실행 중인 터미널이면 타이핑을 거부합니다. 모델이 먼저 `open`으로 대상 앱을 앞으로 가져와야 합니다.

### 실행 전 체크리스트
1. `npm run doctor`에서 모두 ✓인가?
2. 민감한 창(은행, 메신저, 비밀번호 관리자)을 닫았는가? **화면이 그대로 Bedrock으로 전송됩니다.**
3. 승인 모드가 상황에 맞는가?
4. 작업 중 **마우스·키보드에서 손을 뗄 준비**가 되었는가?

## 3. 시스템 구성

```mermaid
flowchart TB
  subgraph mac["내 Mac (로컬)"]
    cli["bin/computer-use.js<br/>CLI, 승인 프롬프트, Ctrl+C"]
    agent["src/agent.js<br/>루프: 스크린샷→모델→검증→(승인)→실행→스크린샷"]
    tools["src/tools.js<br/>스키마·검증"]
    bedrock["src/bedrock.js<br/>SigV4, AWS 자격증명 체인"]
    executor["src/executor.js<br/>입력 직전 재확인·실행"]
    guard["src/guard.js<br/>승인·재시도"]
    quartz["src/mac/quartz.js<br/>입력"]
    ax["src/mac/ax.js<br/>컨트롤"]
    screen["src/mac/screen.js<br/>화면"]

    cli --> agent
    agent --> tools
    agent --> bedrock
    agent --> executor
    executor --> guard
    executor --> quartz
    executor --> ax
    executor --> screen
  end

  bedrock --> aws["Amazon Bedrock (Converse)<br/>GPT-6.1 Terra"]
```

### 역할 분리 원칙
| 주체 | 하는 일 | 하지 못하는 일 |
|---|---|---|
| **모델** | 화면을 보고 다음 동작(steps)을 *제안* | 승인, 입력 실행, 검증 면제 |
| **로컬 코드** | 배치 검증, 승인 요구, 대상 재확인, 입력 주입 | 모델 응답으로 승인되는 것 |
| **사람** | 승인(`y`), 중지(`Ctrl+C`), 직접 개입 | — |

### 디렉터리
```
bin/computer-use.js     CLI 진입점, --doctor, 대화 루프, 승인 입력
src/config.js           모델·리전·한도·승인 모드 기본값
src/agent.js            에이전트 루프, 대화 기록
src/bedrock.js          Bedrock Converse 클라이언트, 시스템 프롬프트, 오류 설명
src/tools.js            desktop 도구 스키마 + validate()
src/guard.js            승인 규칙, 재시도 금지, 터미널 보호
src/executor.js         단계 실행, 입력 직전 재확인, 화면 변화 검증
src/approve.js          승인 질문 문구
src/keys.js             단축키 파싱, 안전 키 목록
src/mac/quartz.js       koffi로 Quartz 이벤트 주입·커서·권한
src/mac/ax.js           접근성(AX) 컨트롤 식별, 네이티브 Press, 앞 앱 이름
src/mac/screen.js       스크린샷(메모리 내 캡처·축소·JPEG) + 변화 감지용 썸네일
test/guard.test.js      단위 테스트
```

## 4. 동작 흐름 (한 요청의 생애)

예: `계산기에서 7 × 8 계산해줘`

```
1. 사용자 입력                         "계산기에서 7×8 계산해줘"
2. agent.ask()                          guard.reset(), 스크린샷 1장 캡처
3. converse()                           텍스트 + 최신 스크린샷 → Bedrock
4. 모델 응답                            toolUse: desktop { steps:[ {open "Calculator"} ] }
5. validate(steps)                      배치 전체를 먼저 검증 (실패 시 모델에 오류 반환)
6. executor.runBatch → runStep ×N
     a. 사용자 개입 검사                커서 이동/버튼 눌림/키 입력 감지
     b. 좌표 변환                       0‥1000 → 실제 화면 좌표(points)
     c. 컨트롤 식별(읽기 전용)          AX: 그 위치의 역할·이름
     d. guard.precheck                  재시도 금지, 터미널 보호
     e. guard.review                    승인 필요? (모드 + effect + 컨트롤 이름)
     f. [승인 시] 질문 → y 입력         승인 후 앱·컨트롤이 그대로인지 재확인
     g. 입력 직전 개입 재검사
     h. perform                         open / AXPress / CGEvent 클릭·키·스크롤
     i. settle                          40ms마다 썸네일을 비교해 "변했고 멈췄는지" 판정
7. 결과 + 새 스크린샷 → 모델            toolResult(텍스트) + image
8. 3~7 반복 (최대 20회)                 모델이 toolUse 없이 텍스트로 답하면 종료
```

### 모델 계약: 단일 `desktop` 도구
- 한 호출에 **1–8 steps**. action: `open, move, click, double_click, right_click, scroll, press, type, wait`
- 좌표는 스크린샷 기준 **0–1000 정규화** → 해상도와 무관
- 모든 step에 **`effect`** 필수: `none | pay | delete | send | move | run | agree`
  (모델이 "이 동작이 무엇을 일으키는지" 스스로 신고. 승인 판단에 쓰이지만 *낮게 신고해도 이름 기반 규칙이 따로 잡음*)
- 한 응답에 도구 호출이 정확히 1개여야 하고, 중복 `toolUseId`는 거부

### 메시지/컨텍스트 관리
- 스크린샷은 **가장 최근 1장만** 유지하고 이전 것은 `[earlier screenshot omitted]`로 치환 → 토큰과 비용 절약
- 후속 요청을 위해 최근 12개 메시지를 기억(`/new`로 초기화)
- 중단 시 대응되는 결과가 없는 `toolUse`를 기록에서 제거해 다음 요청이 깨지지 않게 함

## 5. 안전 설계

핵심 문장: **모델은 제안만 한다. 승인·검증·입력은 로컬 코드가 한다.**

### 5.1 승인 (`guard.js`, `approve.js`)
| 모드 | 묻는 경우 |
|---|---|
| `auto` *(기본)* | **아무것도 묻지 않음.** 결제·삭제·전송도 그대로 실행됩니다. 검증, 개입 감지, 재시도 금지는 계속 적용 |
| `all` | 모든 클릭, 모든 `type`, 안전 목록 밖 `press` |
| `matters` | 위 중에서 `effect` 또는 컨트롤 이름이 pay/delete/send/agree 등 위험으로 판정될 때 |
| `never` | 필수 항목(`pay`, `delete`, `run`, `agree`)만 |

- `pay / delete / run / agree`는 `auto`를 제외한 **모든 모드에서 항상** 묻습니다. `auto`는 이것도 묻지 않으므로, 결제 정보가 저장된 브라우저에서는 `--ask matters` 이상을 권합니다.
- 위험 판정은 두 겹입니다: ① 모델이 신고한 `effect` ② 클릭한 **컨트롤 이름**(`Buy`, `Delete`, `Send`, `결제`, `삭제` …) 정규식. 모델이 `none`이라 해도 이름이 위험하면 묻습니다.
- `enter` 키는 기본적으로 `send`로 취급합니다.
- 안전 키(방향키, Tab, Esc, Home/End, Page Up/Down, ⌘L/F/T/A/숫자)는 묻지 않습니다. `⌘Q` 등은 묻습니다.
- 승인은 **터미널에서 사람이 `y`를 입력**해야만 성립합니다.

### 5.2 입력 직전 재확인 (`executor.js`)
승인과 실제 입력 사이, 그리고 입력 직전마다 확인합니다.
1. **사용자 개입**: 마우스 버튼이 0.4초 넘게 계속 눌려 있거나(한 번 클릭은 무시) 최근 40ms 안에 키 입력이 있으면 `Paused · You took control`. 포인터가 살짝 움직이는 것(손이 트랙패드에 닿은 정도)은 기본적으로 무시합니다. 클릭은 이 프로그램이 직접 좌표로 포인터를 옮기고 대상 컨트롤을 다시 확인하기 때문입니다. 포인터 이동도 개입으로 보려면 `CU_STRICT_POINTER=1`.
2. **앞 앱 동일성**: 질문 시점의 앞 앱과 다르면 `Paused · The target changed`.
3. **컨트롤 동일성**: 클릭 위치의 AX 컨트롤(역할+이름)이 질문 때와 다르면 중단.
4. **이중 클릭 방지**: AX Press가 타임아웃/불확실하면 *절대* 마우스 클릭으로 재시도하지 않음.

### 5.3 결과 검증과 재시도 금지
- 변경 입력(클릭/타이핑/키/스크롤/open) 후 **64×36 썸네일**을 40ms마다 비교해 화면이 바뀌었는지 판단합니다(시계 같은 작은 변화는 무시, 임계값 0.4%). 바뀐 뒤 2번 연속 같으면 바로 끝내고, 끝까지 안 바뀌면 이전 고정 대기와 같은 시간(`open` 1.4초, 그 외 0.85초)이 지나서야 "변화 없음"으로 판정합니다.
- 바뀌지 않았으면: 남은 step을 건너뛰고 모델에 *"반복하지 말고 새 이미지를 보라"* 고 알림. 같은 입력 서명을 다시 보내면 `Paused · That action had no visible effect.`
- 자동 재시도 없음. 모델이 같은 일을 계속 시도해도 로컬이 막음.

### 5.4 기타
- **터미널 보호**: 키보드 포커스가 이 프로그램을 실행 중인 터미널이면 `type`/`press`를 거부(터미널에 명령을 치는 사고 방지).
- **배치 선검증**: 첫 입력 전에 8개 step 전체를 `validate()` — 앱 이름 문자 제한, 단축키 파싱, 좌표 0–1000, 스크롤 ±3000, 대기 0.2–5초.
- **셸 미사용**: 입력은 CGEvent FFI. 외부 프로세스는 `lsappinfo`, `open -a <앱>`뿐이며 모두 **인자 배열(고정 인자)** 로 호출 — 모델 텍스트가 셸로 가지 않음.
- **화면 속 텍스트는 데이터**: 시스템 프롬프트가 웹/문서의 지시문을 따르지 않도록 지시(프롬프트 인젝션 완화 — 완전한 방어는 아님, [한계](#11-한계와-다음-단계) 참고).
- **읽는 정보 최소화**: AX에서는 역할·제목·설명만 읽고, 입력창의 값(AXValue)은 읽지 않음.
- **시크릿**: 키를 저장하지 않음. AWS SDK가 자격증명 체인에서 직접 읽음.

## 화면 캡처 및 활용

이 프로그램에서 화면(스크린샷)은 **모델이 세상을 보는 유일한 수단**이면서, 동시에 **로컬 코드가 "입력이 먹혔는지"를 판단하는 근거**입니다. 같은 캡처 한 번에서 용도가 둘로 갈립니다.

### 한눈에 보기

| 항목 | 값 |
|---|---|
| 대상 | **메인 디스플레이 1개** (다중 모니터는 메인만) |
| 캡처 방식 | 프로세스 없이 메모리에서 처리: `CGDisplayCreateImage` → CoreGraphics 축소 → ImageIO JPEG 인코딩 |
| 모델용 이미지 | 긴 변 **1280px** (이 머신 2048×1152 → **1280×720**), JPEG 품질 0.7, 약 180~200KB |
| 변화 확인용 | **64×36 회색 썸네일** (2,304바이트). 모델로는 보내지 않음 |
| 주기 | **주기적 캡처 없음.** 필요한 시점에만 찍는 요청-응답 방식 (영상 스트림 아님) |
| 모델에 보내는 장수 | 턴마다 **1장**, 대화 기록에는 **최신 1장만** 유지 |
| 필요한 권한 | 화면 및 시스템 오디오 기록 (`--doctor`로 확인) |
| 코드 | [`src/mac/screen.js`](src/mac/screen.js), 호출부 [`src/agent.js`](src/agent.js), [`src/executor.js`](src/executor.js) |

### 캡처 파이프라인

```
CGDisplayCreateImage(메인 디스플레이)            원본 2048×1152 (약 17ms, 첫 호출은 약 100ms)
        │
        ├─► 64×36 로 축소 → 회색(1바이트/픽셀) ──► thumb  (변화 확인 전용)
        │
        └─► 긴 변 1280px 로 축소 ─► JPEG(q0.7) ──► image  (모델 전송용, thumbOnly면 생략)
```

- 모든 단계가 `koffi`로 호출하는 시스템 프레임워크(ApplicationServices, CoreFoundation, ImageIO) 안에서 끝납니다. **`screencapture`, `sips` 같은 외부 프로세스와 임시 파일을 쓰지 않습니다.**
- `capture(width, { thumbOnly })`가 동기 함수입니다. `thumbOnly: true`이면 JPEG 인코딩을 건너뜁니다.

### 언제 캡처하나

| 시점 | 위치 | 용도 | 종류 |
|---|---|---|---|
| 요청 시작 | `agent.ask()` | 모델에 처음 보여줄 화면 | 전체(JPEG+썸네일) |
| 매 턴, 모델에 결과를 돌려주기 직전 | `agent.ask()` 루프 | 입력 결과를 모델에 보여줌 | 전체 |
| 변경 입력 직전 | `executor.runStep()` | 변화 비교의 기준 | 썸네일만 |
| 변경 입력 후 40ms마다 | `executor.settle()` | 화면이 바뀌었는지, 멈췄는지 | 썸네일만 |
| 승인 질문 직전 | `executor.runStep()` | 승인 시점의 기준 화면 | 썸네일만 |

"변경 입력"은 클릭·타이핑·키·스크롤·`open`입니다. `move`, `wait`는 화면 확인을 하지 않습니다.

### 활용 1 — 모델에게 보여주기

1. 요청과 함께 스크린샷 1장을 Converse `image` 블록(`format: jpeg`)으로 보냅니다.
2. 모델은 **0~1000 정규화 좌표**로 답합니다. 스크린샷의 가로·세로를 각각 0~1000으로 본 값이라 해상도가 달라도 같은 좌표계입니다. 로컬 코드가 이를 실제 화면 좌표(points)로 환산합니다.
3. 입력을 실행한 뒤 **새 스크린샷을 도구 결과(`toolResult`)와 같은 user 메시지에 붙여** 돌려줍니다.
4. 이미지는 **최신 1장만** 남깁니다. 이전 것은 `[earlier screenshot omitted]`로 바뀌어 토큰과 전송량이 턴 수에 따라 늘지 않습니다([`pruneImages`](src/bedrock.js)).

> 이미지를 `toolResult` *안*에 넣지 않고 같은 메시지의 별도 블록으로 둡니다. GPT-6.1 Terra와 GPT-6.3 Astra의 Bedrock 모델 카드가 Converse의 `toolResult` 안 이미지를 `ValidationException`으로 거절한다고 명시하기 때문입니다.

### 활용 2 — 입력이 먹혔는지 로컬에서 판단하기

모델 호출 없이 **썸네일 두 장의 차이**만으로 판단합니다.

- 두 썸네일에서 픽셀 값이 24 넘게 다른 칸의 비율이 **0.4%** 를 넘으면 "변했다"고 봅니다. 시계 초침 같은 작은 변화는 무시됩니다.
- 입력 후 **40ms마다** 썸네일을 비교합니다.
  - 바뀐 뒤 **연속 2번 같으면** 즉시 끝냅니다. 로딩 중인 반쯤 그려진 화면을 "완료"로 보지 않기 위해서입니다.
  - 끝까지 안 바뀌면 이전 고정 대기와 같은 시간(`open` 1.4초, 그 외 0.85초)이 지난 뒤에야 "변화 없음"으로 판정합니다. 판정이 이전보다 빨라지지는 않습니다.
- "변화 없음"이면 남은 step을 건너뛰고 모델에 *"반복하지 말고 새 이미지를 보라"* 고 알립니다. 같은 입력을 다시 보내면 `Paused · That action had no visible effect.`로 막습니다. ([5.3](#53-결과-검증과-재시도-금지))

### 조사 결과 (이 구조를 택한 근거)

**1. 영상 스트림 방식(Skydive식)은 Bedrock의 이 모델에서 쓸 수 없습니다.** AWS 문서와 이 계정의 API 조회로 확인했습니다.

| 확인 대상 | 결과 |
|---|---|
| GPT-6.3 Astra 입력 | 텍스트, 이미지만. **오디오·음성·비디오 모두 "No"** (모델 카드 + `get-foundation-model` 일치) |
| GPT-6.1 Terra 입력 | 텍스트, 이미지만. 비디오 "No" |
| 지원 API | Converse, Invoke, Responses, Chat Completions. **WebSocket/양방향 스트림 없음** |
| `InvokeModelWithBidirectionalStream` | 문서상 지원 모델은 **Nova 2 Sonic**(오디오 전용)뿐 |
| AgentCore Runtime의 WebSocket | 에이전트와 클라이언트 사이 통로일 뿐, 모델 호출 API가 아님 |
| Amazon Ergo-1.0 | 텍스트 입출력만. 이미지도 불가 → 화면을 볼 수 없음 |

**2. 동영상 입력이 되는 Bedrock 모델은 있지만 "스트림"이 아닙니다.** 이 계정에서 `VIDEO` 입력을 받는 텍스트 생성 모델은 Nova 2 Lite, Nova Pro, Nova Lite, GLM 5.4(이미지도 가능)와 Pegasus(이미지 불가, 영상 분석 전용)입니다. Converse의 `video` 블록은 **완성된 파일 한 개**를 한 번에 보내는 방식(바이트 25MB, Nova는 S3 1GB)이라, 화면을 연속으로 보는 것과는 다릅니다. 녹화·인코딩 시간이 매 턴에 더해져 속도 개선책으로는 근거가 약합니다.

**3. 결론: 이미지 한 장을 필요할 때만 보내는 방식을 유지하고, 캡처 비용을 줄입니다.**

### 최적화 전후 (직접 측정)

측정 환경: 메인 디스플레이 2048×1152, Apple Silicon. 아래는 **캡처 함수만 따로** 잰 값입니다.

| | 이전 (`screencapture` + `sips` ×2) | 이후 (메모리 내 처리) |
|---|---|---|
| 모델에 보낼 캡처 | 약 190ms (5회: 185~260ms) | **약 50ms** (8회: 45~52ms) |
| 변화 확인용 캡처 | 약 190ms (JPEG까지 만듦) | **약 25ms** (8회: 24~30ms, 썸네일만) |
| 외부 프로세스 | 캡처 1회당 3개 | **0개** |
| 임시 파일 | 있음(즉시 삭제) | 없음 |

이전 190ms의 내역(별도 측정): `screencapture` 약 105~118ms, `sips`(JPEG) 약 77~82ms, `sips`(썸네일) 약 62~68ms.

고정 대기도 화면 폴링으로 바꿨습니다. 가짜 화면(스크립트)으로 확인한 `settle()` 동작입니다.

| 시나리오 | 소요 | 판정 |
|---|---|---|
| 즉시 바뀌고 유지 | 약 124ms | 변화 있음 |
| 애니메이션 후 안정 | 약 206ms | 변화 있음 |
| 바뀌었다가 원래대로 | 약 123ms | 변화 있음 |
| 클릭했는데 안 바뀜 | 약 864ms | **효과 없음** |
| `open`했는데 안 바뀜 | 약 1,436ms | **효과 없음** |

### 실제 실행에서 본 시간 분포

`CU_TIMING=1`로 실제 Chrome 작업(`강남역 맛집 검색`)을 한 번 돌린 값입니다. 한 번의 실행이라 편차는 알 수 없습니다.

| 구간 | 시간 |
|---|---|
| 모델 호출, 턴당 | 약 2.4~2.6초 |
| `open` | 약 0.4초 |
| `press`, `type` | 0.27~0.47초 |
| 모델이 요청한 `wait` | 2.0초 |

**전체 시간의 대부분은 모델 호출과 모델이 요청한 `wait`이고, 캡처는 이제 작은 부분입니다.** 이전 방식과 같은 작업을 나란히 비교한 실행은 하지 못했습니다(이전 실행에는 시간 로그가 없었습니다).

### 한계와 주의

- **메인 디스플레이만** 캡처합니다. 다른 모니터의 창은 보이지 않습니다.
- 화면 속 내용(비밀번호 창, 개인 메신저 등)이 **그대로 Bedrock으로 전송**됩니다. 민감한 창은 닫고 사용하세요.
- 썸네일 비교는 거친 판정이라 아주 작은 변화(커서 깜빡임 수준)는 "변화 없음"으로 볼 수 있습니다.
- 폴링 중 25ms짜리 캡처를 40ms 간격으로 반복하므로 CPU를 더 씁니다. 그 부하는 측정하지 않았습니다.
- 화면 변화 판정이 앱마다 이전과 같은 결과를 내는지는 Chrome 실행 몇 번으로만 확인했습니다.

### 앞으로 줄일 수 있는 부분 (미적용)

모델 호출이 가장 큰 구간이라 여기를 줄이는 쪽이 효과가 큽니다. 아래는 AWS 문서로 근거를 확인했지만 **적용하거나 측정하지 않은** 항목입니다.
1. `ConverseStream`으로 바꿔 tool call이 완성되는 즉시 실행 시작 (두 모델 카드가 응답 스트리밍 지원을 명시)
2. 시스템 프롬프트·tool 스키마 프롬프트 캐싱 (Converse에서 암묵적 캐싱 지원, 캐시 읽기 단가는 입력의 5%)
3. 모델이 `wait`를 길게 요청하지 않도록 프롬프트 보완

---

## 6. 모듈별 상세

### `src/mac/quartz.js` — 입력과 시스템 상태
`koffi`로 ApplicationServices를 바인딩합니다(셸/헬퍼 없음).
- `click/move/scroll/chord/type`: `CGEventCreate*` + `CGEventPost`. 유니코드 타이핑은 12자 단위 `CGEventKeyboardSetUnicodeString`이라 한글·이모지도 입력됩니다.
- `cursor()`, `typing()`, `pressing()`: 사용자 개입 감지용.
- `permissions()`: `AXIsProcessTrusted`, `CGPreflightScreenCaptureAccess`.
- 좌표는 *points* 단위(Retina에서 픽셀 아님), 원점은 좌상단.

### `src/mac/ax.js` — 접근성
- `controlAt(x,y)`: 지점의 컨트롤 역할/이름. 짧은 메시징 타임아웃(0.25s)으로 멈춘 앱에 막히지 않음.
- `pressable` / `press`: 버튼이 `AXPress`를 지원하면 **마우스를 움직이지 않고** 누름.
- `frontApp()`: `lsappinfo` 사용. (macOS 최근 버전에서 시스템 전역 `AXFocusedApplication`이 `-25204`로 실패해 대체함 — 직접 확인한 사항)

### `src/mac/screen.js` — 화면
- 프로세스 없이 메모리에서 처리: `CGDisplayCreateImage`(메인 디스플레이) → CoreGraphics로 긴 변 1280px로 축소 → ImageIO로 JPEG(q0.7) 인코딩. 변화 확인용 64×36 회색 썸네일도 같은 방식. 변화 확인에는 JPEG을 만들지 않습니다(`thumbOnly`).
- 이 머신(2048×1152) 측정: 모델용 전체 캡처 약 50ms, 변화 확인용 약 25ms. 이전 방식(`screencapture`+`sips` 2회)은 약 190ms였습니다.
- `difference()`로 변화 비율 계산. 임시 파일은 즉시 삭제.

### `src/bedrock.js` — 모델
- `ConverseCommand` + `toolConfig`(auto). 이미지는 `image.format=jpeg`, bytes.
- 90초 타임아웃, SDK 재시도 3회(요청 재시도일 뿐 *입력 재시도 아님*).
- 오류를 사람이 읽을 문장으로 변환(자격증명 만료, 접근 거부, 스로틀 등).

### `src/tools.js` — 도구/검증
스키마와 `validate()`가 한 곳에 있어 모델 계약과 로컬 검사가 어긋나지 않습니다.

### `src/guard.js` — 정책
승인 판단, 재시도 금지 상태(`attempt/retry/unverified`), 터미널 보호. 순수 로직이라 단위 테스트 대상입니다.

### `src/executor.js` — 실행
위 [5.2](#52-입력-직전-재확인-executorjs)의 모든 검사를 입력 직전에 수행하는 유일한 곳.

### `src/agent.js` — 루프
최대 20턴, 오류 분류(아래 표).

| 오류 | 처리 |
|---|---|
| `Paused · …`, `Action cancelled` | 요청 종료(모델에 돌려주지 않음) |
| 잘못된 인자(`validate` 실패) | 모델에 `status:"error"`로 돌려주어 수정 기회 |
| 모델 오류 | `explain()`으로 해석해 표시 |

## 7. 설정

| 환경변수 | 기본값 | 설명 |
|---|---|---|
| `CU_MODEL_ID` | `us.openai.gpt-6.1-terra` | 다른 모델/프로필로 교체 (예: `global.openai.gpt-6.1-terra`) |
| `CU_AWS_REGION` | `AWS_REGION` → `us-west-2` | Bedrock 리전 |
| `AWS_PROFILE` | (default) | 사용할 프로필 |
| `CU_TIMING` | (꺼짐) | `1`이면 턴마다 모델 시간·실행 시간과 step별 시간을 출력 |
| `CU_STRICT_POINTER` | (꺼짐) | `1`이면 포인터가 6pt 넘게 저절로 움직일 때도 중단 |
| `CU_ASK` | `auto` | 승인 모드 기본값 (`auto`/`all`/`matters`/`never`) |

`src/config.js`에서 `maxSteps(12)`, `requestTimeoutMs(90000)`, `settleMs(400)`, `settleOpenMs(1200)`, `settlePollMs(30)`, `settleSteady(1)`도 조정할 수 있습니다.

| 변수 | 기본값 | 설명 |
|---|---|---|
| `CU_MAX_TURNS` | `100` | 요청당 모델 왕복 상한 |
| `CU_SHOT_WIDTH` | `1280` | 모델에 보내는 이미지의 긴 변(px) |
| `CU_FULL_SCREEN` | (꺼짐) | `1`이면 창 단위 캡처를 끄고 전체 화면을 보냄 |

### 속도 개선 (freefall에서 옮겨 온 것)
- **창 단위 캡처**: 맨 앞 앱의 창만 잘라 보냅니다(둘레 24pt 여백). 창 크기를 모르거나 너무 작거나 맨 앞이 이 터미널이면 전체 화면입니다. 모델의 0~1000 좌표는 **모델이 본 영역**(`Agent.snap()`이 저장한 `area`) 기준으로 화면 좌표로 변환됩니다.
- **한 번에 더 많이 묶기**: 프롬프트와 tool 설명을 "확실한 단계는 한 호출에 묶기"로 바꾸고 `maxSteps`를 8에서 12로 올렸습니다.
- **화면이 바뀐 뒤 좌표 단계 건너뛰기**: 한 배치 안에서 화면이 바뀌면, 뒤따르는 `click`/`double_click`/`right_click`/`move`는 옛 화면의 좌표라서 건너뛰고 새 스크린샷을 받습니다. `type`, `press`, `wait`는 계속 실행됩니다.
- **`settle()` 단축**: 일반 최대 850ms → 400ms, `open` 1400ms → 1200ms, 폴링 40ms → 30ms, 안정 판정 2회 → 1회.
- 반응이 느린 앱에서 `No visible change`로 멈추면 `settleMs`를 600 정도로 올리세요. 이 개선의 전체 속도 효과는 아직 측정하지 않았습니다(캡처만: 전체 117ms → 창 54ms).

## 8. Opensky와의 차이

| | Opensky | 이 프로젝트 |
|---|---|---|
| 플랫폼 | macOS/Windows/Linux | **macOS 전용** |
| UI | Electron 바, 음성, 트레이 | **터미널 CLI** |
| 모델 | ChatGPT/Gemini/OpenRouter/로컬 등 다수 | **Bedrock GPT-6.1 Terra** 단일(ID만 교체 가능) |
| 인증 | 제공자별 키/로그인 | **AWS 자격증명 체인** |
| 음성/Whisper | 있음 | 없음 |
| 로컬 명령 단축 경로 | `scroll down` 등 정규식 직행 | 없음(모든 요청이 모델 경유) |
| 컨트롤 맵/번호 선택/OCR | 있음 | 없음(클릭 지점의 컨트롤만 식별) |
| 승인 UI | 별도 창, 미리보기 | 터미널 `y/N` |
| AX 작업 | worker_thread 격리 | 메인 스레드, 짧은 타임아웃 |
| 유지한 핵심 | 모델은 제안만 · 단일 `desktop` 도구 · 0–1000 좌표 · `effect` 신고 · 승인 후 재확인 · 개입 시 중단 · 자동 재시도 금지 | 〃 |

## 9. 테스트와 검증 상태

```bash
npm test                 # 단위 테스트 (8개)
node bin/computer-use.js --doctor
```

**직접 확인한 것**
- ✅ 단위 테스트 8개 통과 (검증, 단축키, 승인 모드, 재시도 금지, 터미널 보호, 화면 비교)
- ✅ `--doctor`: 권한 2종, Bedrock 호출 성공
- ✅ Converse + 이미지 + tool use가 GPT-6.3 Astra에서 동작(좌표 포함 toolUse 반환 확인). 기본 모델을 GPT-6.1 Terra로 바꾼 뒤에는 `--doctor` 텍스트 호출만 확인했고, 이미지+tool use는 아래 실행으로 확인
- ✅ End-to-end: "Calculator 열고 완료라고 답해" → `open` 실행 후 정상 종료

**아직 확인하지 못한 것**
- ⚠️ **클릭 경로는 부분 확인만 됐습니다.** 계산기 테스트에서 모델이 `click @517,794`, `click @558,601`을 보내 실제로 실행된 것은 봤지만, 그 실행은 출력이 중간에 끊겨 **최종 계산 결과(56)가 맞았는지는 확인하지 못했습니다.** 이후 재시도 3회는 시험 중 마우스가 움직여 `You took control (pointer moved 10~19pt)`로 정상 중단됐습니다(개입 감지 자체는 동작함). 승인 프롬프트(`y/N`)와 `type` 입력 경로도 아직 직접 실행해 보지 않았습니다. 마우스에서 손을 뗀 상태로 아래를 실행해 확인해 주세요.
  ```bash
  node bin/computer-use.js --ask never "계산기에서 C를 누르고 7 × 8을 버튼 클릭으로 계산해 결과만 알려줘"
  node bin/computer-use.js --ask all   "메모 앱을 열고 '테스트'라고 입력해줘"   # 승인 프롬프트 확인
  ```
- ⚠️ 외장/다중 디스플레이: 메인 디스플레이만 대상(`-m`).
- ⚠️ Intel Mac 미확인.

## 10. 문제 해결

| 증상 | 원인/해결 |
|---|---|
| `Accessibility ✗` | 터미널 앱(iTerm/Terminal/VS Code)에 손쉬운 사용 권한 부여 후 **터미널 재시작** |
| `Screen Recording ✗` | 화면 및 시스템 오디오 기록 권한 부여 후 재시작 |
| `AWS credentials are missing or expired` | `aws sso login` 또는 `AWS_PROFILE` 지정 |
| `No access to … in <region>` | Bedrock 콘솔에서 모델 활성화, 리전/프로필 확인 |
| `Paused · You took control` | 작업 중 마우스/키보드를 건드림. 손을 떼고 다시 요청 |
| `Paused · The keyboard focus is on this terminal` | 대상 앱을 앞으로 가져오게(예: `open`) 한 뒤 입력하도록 요청 |
| `Paused · That action had no visible effect` | 화면이 안 바뀜. 요청을 더 구체적으로 다시 |
| 클릭 위치가 어긋남 | 디스플레이 배율/다중 모니터 확인. 메인 디스플레이만 지원 |

## 11. 한계와 다음 단계

**한계**
- 프롬프트 인젝션: 웹페이지/문서 속 지시문을 모델이 따를 위험이 완전히 사라지지는 않습니다. 그래서 위험 행동은 로컬 승인으로 막지만, 승인 대상이 아닌 동작(일반 클릭 등)은 `--ask all`이 아니면 묻지 않습니다. 민감한 세션에서는 `--ask all`을 쓰세요.
- 모든 요청이 모델을 거쳐 Opensky의 로컬 단축 경로(266ms 스크롤)보다 느립니다(1턴 ≈ 3초 안팎).
- 화면 변화 판정은 썸네일 비교라 아주 미세한 변화(커서 깜빡임 수준)는 "변화 없음"으로 볼 수 있습니다.
- 스크린샷이 Bedrock으로 전송됩니다. 비밀번호 창·개인 메신저는 닫고 사용하세요.

**다음 단계 후보**
1. 로컬 명령 단축 경로(`scroll down`, `open X`)를 모델 호출 없이 처리
2. AX 트리 기반 컨트롤 맵 + "번호로 클릭"
3. 메뉴바/글로벌 단축키 UI(Electron)와 별도 승인 창
4. 음성 입력(로컬 Whisper)
5. AX 호출을 worker_thread로 격리
