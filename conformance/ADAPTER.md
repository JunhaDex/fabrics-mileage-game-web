# 어댑터

합격 시험은 구현 내부를 보지 않습니다. 새 구현은 `adapter`를 내보내는 파일 하나만 만들면 됩니다. 좌표는 모두 `[가로 칸, 세로 칸]`이고 왼쪽 위가 `[0, 0]`입니다.

| 함수 | 하는 일 |
| --- | --- |
| `configure(config)` | `data/config.json`의 내용을 받는다 |
| `create(options)` | 정해진 배치로 판을 만들고 손잡이를 돌려준다. 자동으로 생기는 집, 건물, 사람은 끈다 |
| `createRandom({ seed })` | 실제 게임처럼 시작 번호로 판을 만든다 |
| `command(h, player, message)` | 명령을 보내고 받아들여졌으면 `true`, 거절되면 `false`를 돌려준다 |
| `run(h, seconds)` | 게임 시간을 진행한다. 화면을 기다리지 않는다 |
| `setWaiting(h, player, building, count)` | 기다리는 사람의 수를 정한다 |
| `linked(h, player, a, b)` | 이웃한 두 칸이 이어져 있는지 돌려준다 |
| `view(h, player)` | 아래의 상태를 돌려준다 |
| `finished(h)` | 판 전체가 끝났는지 돌려준다 |

**`create`의 값:** `grid`(지도 줄의 목록), `players`, `mode`(`single`, `multi`), `houses`(`x, y, type`), `sites`(`kind, x, y, type, entrances: [{ in, out }]`), `inventory`(`roads, bridges, overpasses, roundabouts`). 활성 영역은 가운데 15×10칸입니다.

**`view`의 값:** `time`, `week`, `score`, `over`, `choice`(고를 묶음 이름 두 개 또는 `null`), `inventory`(쓸 수 있는 수), `carsOut`(집 밖에 있는 차. 주차 중인 차 포함), `buildings`(`waiting, parked, warning`)

**명령:** `{type:'link', from, to}`, `{type:'erase', at}`, `{type:'overpass', from, to}`, `{type:'roundabout', at}`, `{type:'choose', index}`

실행: `node conformance/run.mjs <어댑터 경로>` (경로는 `conformance` 폴더 기준)
