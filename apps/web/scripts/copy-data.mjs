// 저장소 루트의 data/를 정적 파일로 내보낸다. 그림을 바꿀 때 코드를 고치지 않기 위해서다.
import { cpSync, rmSync } from "node:fs";

const from = new URL("../../../data/", import.meta.url);
const to = new URL("../public/data/", import.meta.url);
rmSync(to, { recursive: true, force: true });
cpSync(from, to, { recursive: true });
