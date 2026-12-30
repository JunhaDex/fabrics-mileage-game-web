// node 1-clean/conformance/run.mjs <어댑터 경로(이 폴더 기준)>
import fs from 'node:fs'; import { scenarios } from './scenarios.mjs';
if (!process.argv[2]) throw Error('어댑터 경로를 적어 주세요. ADAPTER.md를 보세요.');
const data = JSON.parse(fs.readFileSync(new URL('../data/config.json', import.meta.url))), { adapter } = await import(new URL(process.argv[2], import.meta.url)); let bad = 0; adapter.configure(data);
for (const [n, f] of Object.entries(scenarios)) try { f(adapter, data); console.log('통과 ', n); } catch (e) { bad++; console.log('실패 ', n, '\n      ', e.message.split('\n')[0]); }
console.log(`${Object.keys(scenarios).length - bad}/${Object.keys(scenarios).length} 통과`); process.exitCode = bad ? 1 : 0;
