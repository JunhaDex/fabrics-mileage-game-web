@../../CLAUDE.md
@../../docs/ssot/org-principles.md
@../../docs/ssot/repo-architecture.md
@apps/web/AGENTS.md

# mileage-game-web (fabrics-mileage-game-web)

도로를 놓아 같은 유형의 집과 건물을 이으면 자동차가 사람을 실어 나르는 실시간 퍼즐
웹 게임이다. 출시가 아니라 에이전트 연구용이다. 명세만으로 규칙, 조작감, UX를 얼마나
구현할 수 있는지, 사람이 즐길 만한 품질에 이르는지 확인한다. 게임 이름은 가칭이다.
조직 공통 원칙은 위 `@import`로 상속하며, 이 파일은 프로젝트 고유 사항만 기술한다.

## 클린룸 규칙
이 저장소의 첫 커밋은 전달받은 명세 묶음이다. 구현은 아래를 지킨다.
- 근거는 `SPEC.md`, `data/`, `conformance/`뿐이다. 비슷한 게임의 이름, 화면, 영상,
  위키, 저장소를 검색하거나 떠올려 참고하지 않는다. 라이브러리 공식 문서는 볼 수 있다.
- 수치, 색, 그림은 코드에 적지 않고 `data/`에서 읽는다.
- `data/`, `SPEC.md`, `conformance/`는 구현 작업에서 고치지 않는다. 명세 쪽(루트 세션의
  refine)만 고친다. 바꿔야 하면 `QUESTIONS.md`에 제안하고 `blocked`로 멈춘다.
- 명세가 모호하거나 빠졌으면 추측하지 않고 `QUESTIONS.md`에 적는다.
- 결정, 참고한 외부 문서, 이유를 `LOG.md`에 한 줄씩 남긴다. `AGENT_PROMPT.md`는 전달
  당시의 지시문으로 보관한다. 진행 방식은 루트 `CLAUDE.md`의 "개발 방식"을 따른다.

## 스택
| 영역 | 선택 |
|---|---|
| 구조 | pnpm workspace. `packages/rules`(순수 규칙), `apps/web`(화면과 입력) |
| 규칙 | TypeScript. 지울 수 있는 문법만 써서 Node가 `.ts`를 바로 실행한다(`erasableSyntaxOnly`) |
| 화면 | Next.js(App Router), Phaser 4, Tailwind v4 |
| 시험 | Vitest, 합격 시험(`conformance/run.mjs`) |
| 배포 | Docker(Next.js standalone 출력). 특정 인프라 플랫폼에 맞추지 않는다 |
| 버전 | `create-next-app` 템플릿 값을 따른다. Node `>=24` |

## 구조 규칙
- `packages/rules`는 화면, 시계, 네트워크, DOM, React, Phaser에 의존하지 않는다. 고정된
  시간 간격으로 계산하고 무작위 값은 시작 번호에서 만든다(SPEC 10절).
- 화면은 상태를 직접 바꾸지 않고 명령만 보낸다.
- 합격 시험 어댑터는 `ADAPTER.md`의 인터페이스만 따른다.

## 명령
```bash
pnpm install
pnpm dev                      # 개발 서버 (apps/web)
pnpm lint && pnpm typecheck && pnpm test && pnpm build
docker compose up --build     # 운영 이미지로 실행 (PORT 기본값 3020)
```

## todo 관리
작업이 진행되면 루트 `../../docs/mileage-game-web-todo.md`를 실시간으로 갱신한다.
구조와 릴리스 시 처리는 `../../docs/TODO.md`의 "프로젝트 todo 파일" 절을 따른다.
시행착오는 기록하지 않고 최종 결정만 남긴다.
