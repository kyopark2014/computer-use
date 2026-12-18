# mac-computer-use

내 Mac에서 로컬로 실행하는 **computer-use 에이전트**입니다. 말(텍스트)로 지시하면 화면을 보고 앱을 열고, 클릭하고, 스크롤하고, 타이핑합니다.
[Opensky](https://github.com/saadkamal/opensky)의 설계(모델은 제안만, 로컬 코드가 검증·승인·실행)를 가져와 **macOS 전용 + AWS Bedrock 단일 모델**로 단순화했습니다.

| 항목 | 값 |
|---|---|
| 플랫폼 | macOS (Apple Silicon 확인), Node.js ≥ 24 |
| 기본 모델 | **GPT-6.1 Terra** (`us.openai.gpt-6.1-terra`, Amazon Bedrock Converse API) |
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
2. **Bedrock 모델 접근**: 리전(기본 `us-west-2`)에서 `openai.gpt-6.1-terra`를 사용할 수 있어야 합니다.
   IAM에는 `bedrock:InvokeModel` 권한이 필요하며, 크로스 리전 프로필(`us.…`)을 쓰므로 프로필과 대상 리전 모델 모두에 허용되어야 합니다.
3. **macOS 권한** (시스템 설정 → 개인정보 보호 및 보안): 이 프로그램을 **실행하는 터미널 앱**에 아래를 허용합니다.
   - **손쉬운 사용** — 입력 주입, 컨트롤 식별
   - **화면 및 시스템 오디오 기록** — 스크린샷

`--doctor`는 위 항목을 모두 점검합니다.

## 2. 사용법

```bash
# 한 번 실행
node bin/computer-use.js "Safari를 열고 aws.amazon.com으로 이동해줘"

# 대화형 (후속 질문은 직전 대화를 기억)
node bin/computer-use.js
› 메모 앱 열어줘
› 거기에 "회의 3시" 라고 적어줘
› /new        # 대화 기억 초기화
› /quit

# 승인 모드
node bin/computer-use.js "..."              # (기본, auto) 묻지 않고 실행
node bin/computer-use.js --ask all  "..."   # 모든 클릭·타이핑·위험 키를 묻기
node bin/computer-use.js --ask matters "…"   # 결제·전송·삭제·실행·동의일 때 묻기
node bin/computer-use.js --ask never "…"     # 필수 항목(pay/delete/run/agree)만 묻기
```

- **중지**: 작업 중 `Ctrl+C` → 즉시 중단(진행 중인 승인 질문은 "아니오"로 처리). 대기 상태에서 한 번 더 누르면 종료.
- **승인**: 기본(`auto`)은 묻지 않습니다. 다른 모드에서는 질문에 `y`/`yes`를 직접 입력해야만 승인되고, 그 외 입력은 거부됩니다. 답한 뒤 원래 앱으로 포커스를 되돌린 다음 실행합니다.
- **직접 개입**: 작업 중에 키보드를 치거나 마우스 버튼을 누르면 `Paused · You took control`로 멈춥니다. 포인터를 살짝 움직이는 것은 기본적으로 허용합니다.

## 3. 시스템 구성

```
┌──────────────────────── 내 Mac (로컬) ─────────────────────────┐
│                                                                │
│  bin/computer-use.js  ── CLI, 승인 프롬프트, Ctrl+C            │
│          │                                                     │
│          ▼                                                     │
│  src/agent.js  ── 루프: 스크린샷→모델→검증→(승인)→실행→스크린샷 │
│     │        │                │                                │
│     │        │                ▼                                │
│     │        │         src/executor.js ── 입력 직전 재확인·실행 │
│     │        │            │        │           │               │
│     │        ▼            ▼        ▼           ▼               │
│     │   src/tools.js  src/guard.js  src/mac/quartz.js (입력)   │
│     │   (스키마·검증)  (승인·재시도)  src/mac/ax.js    (컨트롤)  │
│     │                              src/mac/screen.js (화면)    │
│     ▼                                                          │
│  src/bedrock.js ──────────────► Amazon Bedrock (Converse)      │
│  (SigV4, AWS 자격증명 체인)        GPT-6.1 Terra                 │
└────────────────────────────────────────────────────────────────┘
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
src/mac/screen.js       스크린샷 + 변화 감지용 썸네일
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
     i. settle                          화면 썸네일 비교로 "변했는지" 판정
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
- 변경 입력(클릭/타이핑/키/스크롤/open) 후 **64×36 썸네일**을 비교해 화면이 바뀌었는지 판단(시계 같은 작은 변화는 무시, 임계값 0.4%).
- 바뀌지 않았으면: 남은 step을 건너뛰고 모델에 *"반복하지 말고 새 이미지를 보라"* 고 알림. 같은 입력 서명을 다시 보내면 `Paused · That action had no visible effect.`
- 자동 재시도 없음. 모델이 같은 일을 계속 시도해도 로컬이 막음.

### 5.4 기타
- **터미널 보호**: 키보드 포커스가 이 프로그램을 실행 중인 터미널이면 `type`/`press`를 거부(터미널에 명령을 치는 사고 방지).
- **배치 선검증**: 첫 입력 전에 8개 step 전체를 `validate()` — 앱 이름 문자 제한, 단축키 파싱, 좌표 0–1000, 스크롤 ±3000, 대기 0.2–5초.
- **셸 미사용**: 입력은 CGEvent FFI. 외부 프로세스는 `screencapture`, `sips`, `lsappinfo`, `open -a <앱>`뿐이며 모두 **인자 배열(고정 인자)** 로 호출 — 모델 텍스트가 셸로 가지 않음.
- **화면 속 텍스트는 데이터**: 시스템 프롬프트가 웹/문서의 지시문을 따르지 않도록 지시(프롬프트 인젝션 완화 — 완전한 방어는 아님, [한계](#11-한계와-다음-단계) 참고).
- **읽는 정보 최소화**: AX에서는 역할·제목·설명만 읽고, 입력창의 값(AXValue)은 읽지 않음.
- **시크릿**: 키를 저장하지 않음. AWS SDK가 자격증명 체인에서 직접 읽음.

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
- `screencapture -x -m`(메인 디스플레이) → `sips`로 긴 변 1280px JPEG(q70) + 64×36 BMP 썸네일.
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
| `CU_STRICT_POINTER` | (꺼짐) | `1`이면 포인터가 6pt 넘게 저절로 움직일 때도 중단 |
| `CU_ASK` | `auto` | 승인 모드 기본값 (`auto`/`all`/`matters`/`never`) |

`src/config.js`에서 `maxTurns(20)`, `maxSteps(8)`, `shotWidth(1280)`, `requestTimeoutMs(90000)`도 조정할 수 있습니다.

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
