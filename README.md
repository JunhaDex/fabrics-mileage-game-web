# mileage-game-web

도로를 놓아 같은 유형의 집과 건물을 잇는 실시간 퍼즐 웹 게임입니다. 에이전트 연구용
프로젝트이며 게임 이름은 가칭입니다.

| 위치 | 내용 |
|---|---|
| `SPEC.md` | 기능 명세 |
| `data/` | 수치(`config.json`), 색(`theme.json`), 그림 목록(`assets/manifest.json`), 지도 |
| `conformance/` | 구현 내부를 보지 않는 합격 시험 |
| `packages/rules` | 규칙 |
| `apps/web` | 화면과 입력 |

## 실행

Node.js 24 이상과 pnpm이 필요합니다.

```bash
pnpm install
pnpm dev
```

Docker로 실행하려면 `docker compose up --build`를 씁니다. 포트는 기본값 3020이며 `PORT`로 바꿉니다.

## 그림 바꾸기

`data/assets/manifest.json`의 칸 이름에 맞춰 파일을 넣고 `file`에 이름을 적습니다.
`file`이 `null`이면 `theme.json`의 색으로 그립니다.
