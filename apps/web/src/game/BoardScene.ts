import * as Phaser from 'phaser';
import { advance, command, snapshot, type Cell, type Command, type Config, type Game, type Snapshot } from '@mileage/rules';
import { parseColor, planSlot, siteSlots, type CellRect, type Load, type Manifest, type Plan, type Theme } from './assets';
import { clampCam, edgeMarker, fitCam, panCam, toScreen, toWorld, zoomCam, type Cam, type Point } from './camera';
import { CHOOSE_EVENT, EventBus, HUD_EVENT, PAUSE_EVENT, REJECT_EVENT, TOOL_EVENT, type Hud } from './EventBus';
import { idle, pointerCancel, pointerDown, pointerMove, pointerUp, wheel, type Action, type Gesture, type PointerIn } from './gesture';
import { runAll, type Tool } from './reasons';
import { boardMap, extendStroke, finishStroke, freshCells, line, startStroke, strokeCommands, type Stroke } from './stroke';

export type BoardData = { config: Config; theme: Theme; manifest: Manifest; game: Game; loads: Load[] };

type G = Phaser.GameObjects.Graphics;

// 그리는 순서. 값이 클수록 위에 그린다.
const LAYERS = ['ground', 'lots', 'roads', 'over', 'shadows', 'bodies', 'marks', 'cars', 'trains', 'preview', 'locked', 'edge'] as const;
type Layer = (typeof LAYERS)[number];

// 한 번에 넘길 시간의 최대값(초). 탭을 오래 비웠다 돌아와도 판이 한꺼번에 흐르지 않게 한다.
const MAX_FRAME = 0.25;

// 확대가 목표에 다가가는 빠르기(초당 남은 차이의 비율). 움직임 줄이기가 켜져 있으면 바로 맞춘다.
const ZOOM_EASE = 12;
// 가장자리 표시의 반지름과 화면 끝에서 떨어진 거리(픽셀).
const EDGE_R = 14;
const EDGE_MARGIN = 26;
// 경고와 가장자리 표시가 깜빡이는 주기(초).
const BLINK = 1;

// 진행 중인 도구 동작.
type Work =
  | { kind: 'road'; stroke: Stroke }
  | { kind: 'erase'; cells: Cell[]; last: Cell }
  | { kind: 'roundabout'; at: Cell }
  | { kind: 'overpass'; from: Cell; to: Cell };

function hash(seed: number, x: number, y: number): number {
  let h = (seed ^ Math.imul(x + 1, 0x27d4eb2d) ^ Math.imul(y + 1, 0x165667b1)) >>> 0;
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b) >>> 0;
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35) >>> 0;
  return ((h ^ (h >>> 16)) >>> 0) / 0x100000000;
}

export class BoardScene extends Phaser.Scene {
  private data0: BoardData;
  private g = {} as Record<Layer, G>;
  private pool: Phaser.GameObjects.Image[] = [];
  private used = 0;
  private colors = new Map<string, { color: number; alpha: number }>();
  private hud = '';
  private board = { w: 0, h: 0 };
  // cam은 목표, shown은 지금 그리는 화면이다. 휠 확대만 shown이 cam을 따라가고 나머지는 바로 맞춘다.
  private cam: Cam = { zoom: 1, cx: 0, cy: 0 };
  private shown: Cam = { zoom: 1, cx: 0, cy: 0 };
  private zoomAt: Point = { x: 0, y: 0 };
  private gesture: Gesture = idle;
  private tool: Tool = 'road';
  private work: Work | null = null;
  private last: Snapshot | null = null;
  private reduced = false;
  // 플레이어가 멈춘 동안에는 시간을 넘기지 않고 입력도 받지 않는다 (SPEC 11절).
  private halted = false;
  private clock = 0;

  constructor(data: BoardData) {
    super('board');
    this.data0 = data;
  }

  preload() {
    for (const l of this.data0.loads) {
      const slot = this.data0.manifest.slots[l.key.replace(/[#@]\d+$/, '')];
      const unit = this.data0.manifest.unit;
      const box = slot?.box;
      this.load.svg(l.key, l.url, box ? { width: box[2] * unit, height: box[3] * unit } : undefined);
    }
  }

  create() {
    LAYERS.forEach((name, depth) => {
      this.g[name] = this.add.graphics().setDepth(depth * 10);
    });
    const s = snapshot(this.data0.game);
    this.last = s;
    this.board = s.size;
    this.cam = fitCam(this.view(), this.board);
    this.shown = { ...this.cam };
    this.applyCam();
    this.scale.on(Phaser.Scale.Events.RESIZE, this.fit, this);

    // 움직임 줄이기 설정을 따른다 (SPEC 8절).
    const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
    const onMotion = () => {
      this.reduced = motion.matches;
    };
    onMotion();
    motion.addEventListener('change', onMotion);

    this.input.mouse?.disableContextMenu();
    const pin = (p: Phaser.Input.Pointer): PointerIn => ({ id: p.id, x: p.x, y: p.y, button: p.button, touch: p.wasTouch });
    const I = Phaser.Input.Events;
    this.input.on(I.POINTER_DOWN, (p: Phaser.Input.Pointer) => this.feed(pointerDown(this.gesture, pin(p))));
    this.input.on(I.POINTER_MOVE, (p: Phaser.Input.Pointer) => this.feed(pointerMove(this.gesture, pin(p))));
    this.input.on(I.POINTER_UP, (p: Phaser.Input.Pointer) => this.feed(pointerUp(this.gesture, pin(p))));
    this.input.on(I.POINTER_UP_OUTSIDE, (p: Phaser.Input.Pointer) => this.feed(pointerUp(this.gesture, pin(p))));
    this.input.on(I.GAME_OUT, () => {
      // 버튼을 누른 채 창 밖으로 나가면 그리던 것을 버린다.
      if (this.gesture.mode !== 'idle' && !this.input.activePointer.isDown) this.feed(pointerCancel(this.gesture));
    });
    this.input.on(I.POINTER_WHEEL, (p: Phaser.Input.Pointer, _over: unknown, _dx: number, dy: number) => this.act(wheel(dy, p.x, p.y)));

    const onTool = (t: Tool) => {
      this.tool = t;
      this.work = null;
    };
    EventBus.on(TOOL_EVENT, onTool);
    const onPause = (on: boolean) => {
      this.halted = on;
      if (on) {
        this.work = null;
        this.feed(pointerCancel(this.gesture));
      }
    };
    EventBus.on(PAUSE_EVENT, onPause);
    const onChoose = (index: number) => {
      command(this.data0.game, 0, { type: 'choose', index });
    };
    EventBus.on(CHOOSE_EVENT, onChoose);

    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
      this.scale.off(Phaser.Scale.Events.RESIZE, this.fit, this);
      motion.removeEventListener('change', onMotion);
      EventBus.off(TOOL_EVENT, onTool);
      EventBus.off(PAUSE_EVENT, onPause);
      EventBus.off(CHOOSE_EVENT, onChoose);
    });
  }

  private view() {
    return { w: this.scale.width, h: this.scale.height };
  }

  private fit() {
    this.cam = clampCam(this.cam, this.view(), this.board);
    this.shown = clampCam(this.shown, this.view(), this.board);
    this.applyCam();
  }

  private applyCam() {
    const cam = this.cameras.main;
    cam.setZoom(this.shown.zoom);
    cam.centerOn(this.shown.cx, this.shown.cy);
  }

  // 화면 좌표 아래의 칸.
  private cellAt(x: number, y: number): Cell {
    const w = toWorld(this.shown, this.view(), { x, y });
    return [Math.floor(w.x), Math.floor(w.y)];
  }

  private feed([g, actions]: [Gesture, Action[]]) {
    this.gesture = g;
    if (this.halted) actions = actions.filter((a) => a.type === 'cancel');
    for (const a of actions) this.act(a);
  }

  private act(a: Action) {
    const view = this.view();
    switch (a.type) {
      case 'pan':
        // 손가락을 따라가는 이동은 바로 맞춘다.
        this.cam = panCam(this.cam, view, this.board, a.dx, a.dy);
        this.shown = panCam(this.shown, view, this.board, a.dx, a.dy);
        break;
      case 'zoom':
        this.cam = zoomCam(this.cam, view, this.board, a.factor, a);
        this.zoomAt = { x: a.x, y: a.y };
        // 두 손가락 확대는 손가락을 따라가야 하므로 바로 맞춘다.
        if (this.reduced || this.gesture.mode === 'pinch') this.shown = { ...this.cam };
        break;
      case 'cancel':
        this.work = null;
        break;
      case 'start':
        this.begin(this.cellAt(a.x, a.y), a.erase);
        break;
      case 'move':
        this.drag(this.cellAt(a.x, a.y));
        break;
      case 'end':
        this.drag(this.cellAt(a.x, a.y));
        this.commit();
        break;
    }
    this.applyCam();
  }

  private map() {
    const s = this.last ?? snapshot(this.data0.game);
    const p = s.players[0];
    return boardMap({ size: s.size, houses: p.houses, sites: p.sites, roundabouts: p.roundabouts });
  }

  private begin(cell: Cell, erase: boolean) {
    const tool = erase ? 'erase' : this.tool;
    if (tool === 'road') this.work = { kind: 'road', stroke: startStroke(this.map(), cell) };
    else if (tool === 'erase') this.work = { kind: 'erase', cells: [cell], last: cell };
    else if (tool === 'roundabout') this.work = { kind: 'roundabout', at: cell };
    else this.work = { kind: 'overpass', from: cell, to: cell };
  }

  private drag(cell: Cell) {
    const w = this.work;
    if (!w) return;
    if (w.kind === 'road') w.stroke = extendStroke(this.map(), w.stroke, cell);
    else if (w.kind === 'erase') {
      // 포인터가 칸을 건너뛰어도 지나간 칸을 모두 지운다.
      for (const c of line(w.last, cell).slice(1)) if (!w.cells.some((d) => d[0] === c[0] && d[1] === c[1])) w.cells.push(c);
      w.last = cell;
    } else if (w.kind === 'roundabout') w.at = cell;
    else w.to = cell;
  }

  private commit() {
    const w = this.work;
    this.work = null;
    if (!w) return;
    let cmds: Command[] = [];
    if (w.kind === 'road') cmds = strokeCommands(finishStroke(this.map(), w.stroke));
    else if (w.kind === 'erase') cmds = w.cells.map((at) => ({ type: 'erase', at }));
    else if (w.kind === 'roundabout') cmds = [{ type: 'roundabout', at: w.at }];
    else if (w.from[0] !== w.to[0] || w.from[1] !== w.to[1]) cmds = [{ type: 'overpass', from: w.from, to: w.to }];
    const text = runAll(cmds, (c) => command(this.data0.game, 0, c));
    if (text) EventBus.emit(REJECT_EVENT, text);
  }

  update(_time: number, delta: number) {
    const dt = delta / 1000;
    if (!this.halted) {
      this.clock += dt;
      advance(this.data0.game, Math.min(dt, MAX_FRAME));
    }
    if (this.shown.zoom !== this.cam.zoom) {
      const k = this.reduced ? 1 : 1 - Math.exp(-ZOOM_EASE * dt);
      const zoom = this.shown.zoom + (this.cam.zoom - this.shown.zoom) * k;
      this.shown = Math.abs(zoom - this.cam.zoom) < 1e-3 ? { ...this.cam } : zoomCam(this.shown, this.view(), this.board, zoom / this.shown.zoom, this.zoomAt);
      this.applyCam();
    }
    const s = snapshot(this.data0.game);
    this.last = s;
    for (const name of LAYERS) this.g[name].clear();
    for (let i = 0; i < this.used; i++) this.pool[i].setVisible(false);
    this.used = 0;
    this.draw(s);
    this.drawPreview(s);
    this.drawEdges(s);
    this.emitHud(s);
  }

  // 깜빡임의 밝기. 움직임 줄이기가 켜져 있으면 늘 1이다.
  private blink(): number {
    if (this.reduced) return 1;
    return 0.6 + 0.4 * (0.5 + 0.5 * Math.cos((this.clock / BLINK) * Phaser.Math.TAU));
  }

  // 그리는 중인 도로, 지울 칸, 놓을 회전교차로와 고가도로.
  private drawPreview(s: Snapshot) {
    const w = this.work;
    if (!w) return;
    const { theme } = this.data0;
    const road = theme.road;
    const misc = theme.misc;
    const g = this.g.preview;
    const width = Number(road.width);
    const p = s.players[0];
    if (w.kind === 'road') {
      const roads = new Set(p.roads.map(([x, y]) => `${x},${y}`));
      const fresh = freshCells(this.map(), w.stroke, roads);
      // 자원보다 많이 그린 칸은 경고 색으로 보여 준다.
      const short = new Set(fresh.slice(p.inventory.roads).map(([x, y]) => `${x},${y}`));
      this.line(g, width, road.color, 0.55);
      for (const [a, b] of w.stroke.links) g.lineBetween(a[0] + 0.5, a[1] + 0.5, b[0] + 0.5, b[1] + 0.5);
      for (const [x, y] of fresh) {
        this.fill(g, short.has(`${x},${y}`) ? misc.alert : road.color, short.has(`${x},${y}`) ? 0.8 : 0.55);
        g.fillCircle(x + 0.5, y + 0.5, width / 2);
      }
    } else if (w.kind === 'erase') {
      this.fill(g, road.closing, 0.45);
      for (const [x, y] of w.cells) g.fillRect(x + 0.1, y + 0.1, 0.8, 0.8);
    } else if (w.kind === 'roundabout') {
      const [x, y] = w.at;
      this.line(g, 0.08, misc.ink, 0.6);
      g.strokeRect(x - 1, y - 1, 3, 3);
      this.line(g, width, road.color, 0.55);
      g.strokeCircle(x + 0.5, y + 0.5, 1);
    } else {
      const { from: a, to: b } = w;
      this.line(g, width, road.overpass, 0.6);
      g.lineBetween(a[0] + 0.5, a[1] + 0.5, b[0] + 0.5, b[1] + 0.5);
      this.fill(g, road.overpass, 0.6);
      for (const c of [a, b]) g.fillCircle(c[0] + 0.5, c[1] + 0.5, width / 2);
    }
  }

  // 화면 밖에서 경고가 차오르는 건물을 화면 가장자리에 표시한다 (SPEC 8절).
  private drawEdges(s: Snapshot) {
    const { theme, config } = this.data0;
    const misc = theme.misc;
    const p = s.players[0];
    const view = this.view();
    const g = this.g.edge;
    const z = this.shown.zoom;
    const seen = new Map<number, number>();
    for (const b of p.buildings) {
      const site = p.sites[b.site];
      if (!site) continue;
      const half = seen.get(b.site) ?? 0;
      seen.set(b.site, half + 1);
      if (b.warning <= 0) continue;
      const cx = site.kind === 'double' ? site.x + (half + 0.5) * (site.w / 2) : site.x + site.w / 2;
      const at = toScreen(this.shown, view, { x: cx, y: site.y + site.h / 2 });
      const m = edgeMarker(view, at, EDGE_MARGIN);
      if (!m) continue;
      const warn = Math.max(0, Math.min(1, b.warning / config.rules.graceTime));
      const w = toWorld(this.shown, view, m);
      const r = EDGE_R / z;
      // 건물 쪽을 가리키는 뾰족한 끝.
      const tip = { x: w.x + Math.cos(m.angle) * r * 1.6, y: w.y + Math.sin(m.angle) * r * 1.6 };
      const side = Math.PI / 2;
      this.fill(g, misc.alert, this.blink());
      g.fillTriangle(
        tip.x,
        tip.y,
        w.x + Math.cos(m.angle + side) * r * 0.8,
        w.y + Math.sin(m.angle + side) * r * 0.8,
        w.x + Math.cos(m.angle - side) * r * 0.8,
        w.y + Math.sin(m.angle - side) * r * 0.8,
      );
      this.fill(g, misc.white);
      g.fillCircle(w.x, w.y, r);
      this.fill(g, misc.alert, 0.85);
      g.beginPath();
      g.slice(w.x, w.y, r, -Math.PI / 2, -Math.PI / 2 + warn * Phaser.Math.TAU, false);
      g.fillPath();
      this.line(g, 2 / z, misc.alert);
      g.strokeCircle(w.x, w.y, r);
      this.typeMark('edge', b.type, w.x, w.y, r * 0.5, String(theme.types[b.type]?.dark ?? misc.ink));
    }
  }

  private emitHud(s: Snapshot) {
    const p = s.players[0];
    const hud: Hud = {
      mode: s.mode,
      score: p.score,
      week: s.week,
      paused: s.paused,
      over: p.over,
      choice: p.choice ? [...p.choice] : null,
      inventory: { ...p.inventory },
    };
    const key = JSON.stringify(hud);
    if (key === this.hud) return;
    this.hud = key;
    EventBus.emit(HUD_EVENT, hud);
  }

  // ---- 도움 함수 ----

  private c(css: string | number | string[] | undefined) {
    const k = String(css);
    let v = this.colors.get(k);
    if (!v) {
      v = parseColor(k);
      this.colors.set(k, v);
    }
    return v;
  }

  private fill(g: G, css: string | number | string[] | undefined, alpha = 1) {
    const { color, alpha: a } = this.c(css);
    g.fillStyle(color, a * alpha);
  }

  private line(g: G, width: number, css: string | number | string[] | undefined, alpha = 1) {
    const { color, alpha: a } = this.c(css);
    g.lineStyle(width, color, a * alpha);
  }

  private plan(slot: string, at: { x: number; y: number }, type: number | null = null): Plan {
    return planSlot(this.data0.manifest, this.data0.theme, slot, at, type);
  }

  // 파일이 있으면 그림을, 없으면 shape로 theme 색 도형을 그린다.
  private put(p: Plan, layer: Layer, shape: (g: G, r: CellRect) => void, angle = 0, origin?: { x: number; y: number }) {
    if (!p.rect) return;
    if (p.draw.kind === 'file' && this.textures.exists(p.draw.key)) {
      let img = this.pool[this.used];
      if (!img) {
        img = this.add.image(0, 0, p.draw.key);
        this.pool.push(img);
      }
      this.used++;
      const o = origin ?? { x: p.rect.x, y: p.rect.y };
      img
        .setTexture(p.draw.key)
        .setVisible(true)
        .setDepth(this.g[layer].depth + 1)
        .setOrigin((o.x - p.rect.x) / p.rect.w, (o.y - p.rect.y) / p.rect.h)
        .setPosition(o.x, o.y)
        .setDisplaySize(p.rect.w, p.rect.h)
        .setRotation(angle);
      return;
    }
    shape(this.g[layer], p.rect);
  }

  // 유형 표시. mark-<모양> 칸의 상자는 반지름 1에 대한 크기다.
  private typeMark(layer: Layer, type: number, x: number, y: number, r: number, css: string) {
    const t = this.data0.theme.types[type];
    if (!t) return;
    const name = `mark-${t.shape}`;
    const slot = this.data0.manifest.slots[name];
    if (slot?.box && slot.file) {
      const [l, tp, w, h] = slot.box;
      this.put({ ...this.plan(name, { x, y }, type), rect: { x: x + l * r, y: y + tp * r, w: w * r, h: h * r } }, layer, () => {});
      return;
    }
    const g = this.g[layer];
    this.fill(g, css);
    switch (t.shape) {
      case 'tri':
        g.fillTriangle(x, y - r, x + r * 0.95, y + r * 0.7, x - r * 0.95, y + r * 0.7);
        break;
      case 'square':
        g.fillRect(x - r * 0.8, y - r * 0.8, r * 1.6, r * 1.6);
        break;
      case 'cross':
        g.fillRect(x - r, y - r * 0.35, r * 2, r * 0.7);
        g.fillRect(x - r * 0.35, y - r, r * 0.7, r * 2);
        break;
      default:
        g.fillCircle(x, y, r);
    }
  }

  private slotCount(prefix: string): number {
    return Object.keys(this.data0.manifest.slots).filter((k) => new RegExp(`^${prefix}-\\d+$`).test(k)).length;
  }

  // ---- 그리기 ----

  private draw(s: Snapshot) {
    const p = s.players[0];
    const { theme } = this.data0;
    const occupied = new Set<string>();
    const k = (x: number, y: number) => `${x},${y}`;
    for (const h of p.houses) occupied.add(k(h.x, h.y));
    for (const site of p.sites) for (let y = site.y; y < site.y + site.h; y++) for (let x = site.x; x < site.x + site.w; x++) occupied.add(k(x, y));
    for (const [x, y] of p.roads) occupied.add(k(x, y));
    for (const [cx, cy] of p.roundabouts) for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) occupied.add(k(cx + dx, cy + dy));

    this.drawGround(s, occupied);
    this.drawSites(s);
    this.drawRoads(s);
    this.drawHouses(s);
    this.drawBuildings(s);
    this.drawCars(s);
    this.drawTrains(s);

    // 열리지 않은 곳.
    const g = this.g.locked;
    const a = s.active;
    this.fill(g, theme.land.locked, Number(theme.land.lockedOpacity));
    g.fillRect(0, 0, s.size.w, a.y);
    g.fillRect(0, a.y + a.h, s.size.w, s.size.h - a.y - a.h);
    g.fillRect(0, a.y, a.x, a.h);
    g.fillRect(a.x + a.w, a.y, s.size.w - a.x - a.w, a.h);
  }

  private drawGround(s: Snapshot, occupied: Set<string>) {
    const { theme } = this.data0;
    const land = theme.land;
    const road = theme.road;
    const g = this.g.ground;
    const at = (x: number, y: number) => s.rows[y]?.[x];
    const isRail = (x: number, y: number) => at(x, y) === '=' || at(x, y) === '#';

    // box가 없는 땅과 산은 지도 전체와 산 칸에 맞춘다.
    this.put({ ...this.plan('ground', { x: 0, y: 0 }), rect: { x: 0, y: 0, w: s.size.w, h: s.size.h } }, 'ground', (gg, r) => {
      this.fill(gg, land.base);
      gg.fillRect(r.x, r.y, r.w, r.h);
    });

    const trees = this.slotCount('tree');
    const hills = (land.hill as string[]) ?? [];
    const sides = (land.hillSide as string[]) ?? [];
    for (let y = 0; y < s.size.h; y++) {
      for (let x = 0; x < s.size.w; x++) {
        const ch = at(x, y);
        if (ch === '~' || ch === '#') {
          this.put(this.plan('water-texture', { x, y }), 'ground', (gg, r) => {
            this.fill(gg, land.water);
            gg.fillRect(r.x, r.y, r.w, r.h);
          });
        } else if (ch === '^') {
          const i = Math.floor(hash(s.seed, x, y) * hills.length);
          this.put({ ...this.plan('hill', { x, y }), rect: { x, y, w: 1, h: 1 } }, 'ground', (gg, r) => {
            this.fill(gg, sides[i] ?? land.hillDark);
            gg.fillRect(r.x, r.y, r.w, r.h);
            this.fill(gg, hills[i] ?? land.hillDark);
            gg.fillRect(r.x + 0.08, r.y + 0.04, r.w * 0.84, r.h * 0.8);
          });
        } else if (ch === '.' && !occupied.has(`${x},${y}`) && trees > 0) {
          const h = hash(s.seed, x, y);
          const density = Number(land.treeDensity);
          if (h < density) {
            const n = Math.floor((h / density) * trees);
            this.put(this.plan(`tree-${n}`, { x, y }), 'ground', (gg, r) => {
              const contours = land.contours as string[];
              this.fill(gg, contours[contours.length - 1]);
              gg.fillCircle(r.x + r.w / 2, r.y + r.h / 2, Math.min(r.w, r.h) * 0.32);
              this.fill(gg, contours[0]);
              gg.fillCircle(r.x + r.w / 2 - r.w * 0.06, r.y + r.h / 2 - r.h * 0.06, Math.min(r.w, r.h) * 0.16);
            });
          }
        }
        if (isRail(x, y)) {
          const horizontal = isRail(x - 1, y) || isRail(x + 1, y);
          this.put(this.plan('rail', { x, y }), 'ground', (gg, r) => {
            const cx = r.x + r.w / 2;
            const cy = r.y + r.h / 2;
            this.line(gg, 0.12, road.railTie);
            for (const t of [0.25, 0.75]) {
              if (horizontal) gg.lineBetween(r.x + t * r.w, r.y + 0.2, r.x + t * r.w, r.y + r.h - 0.2);
              else gg.lineBetween(r.x + 0.2, r.y + t * r.h, r.x + r.w - 0.2, r.y + t * r.h);
            }
            this.line(gg, 0.08, road.rail);
            for (const o of [-0.18, 0.18]) {
              if (horizontal) gg.lineBetween(r.x, cy + o, r.x + r.w, cy + o);
              else gg.lineBetween(cx + o, r.y, cx + o, r.y + r.h);
            }
          });
        }
      }
    }
  }

  private drawSites(s: Snapshot) {
    const { theme } = this.data0;
    const p = s.players[0];
    p.sites.forEach((site, i) => {
      const { lot } = siteSlots(site, i);
      this.put(this.plan(lot.slot, lot.at), 'lots', (g, r) => {
        const contours = theme.land.contours as string[];
        this.fill(g, contours[0]);
        g.fillRect(r.x, r.y, r.w, r.h);
        const row = site.parkingTop ? site.y : site.y + site.h - 1;
        this.fill(g, theme.road.connector);
        g.fillRect(site.x, row + 0.15, site.w, 0.7);
      });
      // 입구와 바깥 칸 사이의 연결.
      const g = this.g.lots;
      this.line(g, Number(theme.road.connectorWidth), theme.road.connector);
      for (const e of site.entrances) g.lineBetween(e.in[0] + 0.5, e.in[1] + 0.5, e.out[0] + 0.5, e.out[1] + 0.5);
    });
  }

  private drawRoads(s: Snapshot) {
    const { theme } = this.data0;
    const road = theme.road;
    const p = s.players[0];
    const g = this.g.roads;
    const width = Number(road.width);
    const water = (c: Cell) => {
      const ch = s.rows[c[1]]?.[c[0]];
      return ch === '~' || ch === '#';
    };

    // 물 위 도로는 다리 바닥을 먼저 깐다.
    this.line(g, Number(road.bridgeWidth), road.bridge);
    for (const [a, b] of p.links) if (water(a) || water(b)) g.lineBetween(a[0] + 0.5, a[1] + 0.5, b[0] + 0.5, b[1] + 0.5);
    this.fill(g, road.bridge);
    for (const c of p.roads) if (water(c)) g.fillCircle(c[0] + 0.5, c[1] + 0.5, Number(road.bridgeWidth) / 2);

    this.line(g, width, road.color);
    for (const [a, b] of p.links) g.lineBetween(a[0] + 0.5, a[1] + 0.5, b[0] + 0.5, b[1] + 0.5);
    this.fill(g, road.color);
    for (const c of p.roads) g.fillCircle(c[0] + 0.5, c[1] + 0.5, width / 2);
    // 도로 무늬 그림이 있으면 도로 칸마다 덮는다. 없으면 위의 색 선으로 충분하다.
    for (const [x, y] of p.roads) this.put(this.plan('road-texture', { x, y }), 'roads', () => {});

    // 회전교차로: 바깥 8칸을 잇는 고리와 가운데 섬.
    for (const [cx, cy] of p.roundabouts) {
      const x = cx + 0.5;
      const y = cy + 0.5;
      this.line(g, width, road.color);
      g.strokeCircle(x, y, 1);
      this.put(this.plan('roundabout-center', { x, y }), 'roads', (gg, r) => {
        this.fill(gg, road.ringCenter);
        gg.fillCircle(r.x + r.w / 2, r.y + r.h / 2, Math.min(r.w, r.h) / 2 - width / 2);
      });
    }

    // 지우기를 기다리는 칸.
    this.fill(g, road.closing, 0.45);
    for (const c of p.erasing) g.fillCircle(c[0] + 0.5, c[1] + 0.5, width / 2);

    // 닫힌 건널목.
    this.line(g, 0.1, road.closing);
    for (const [x, y] of p.closed) {
      g.lineBetween(x + 0.1, y + 0.1, x + 0.9, y + 0.1);
      g.lineBetween(x + 0.1, y + 0.9, x + 0.9, y + 0.9);
    }

    // 고가도로는 지상 도로 위에 따로 그린다.
    const o = this.g.over;
    for (const [a, b] of p.overpasses) {
      this.line(o, width + 0.16, road.overpassEdge);
      o.lineBetween(a[0] + 0.5, a[1] + 0.5, b[0] + 0.5, b[1] + 0.5);
      this.line(o, width, road.overpass);
      o.lineBetween(a[0] + 0.5, a[1] + 0.5, b[0] + 0.5, b[1] + 0.5);
      this.fill(o, road.overpass);
      for (const c of [a, b]) o.fillCircle(c[0] + 0.5, c[1] + 0.5, width / 2);
    }
  }

  private drawHouses(s: Snapshot) {
    const { theme } = this.data0;
    const misc = theme.misc;
    for (const h of s.players[0].houses) {
      const t = theme.types[h.type];
      if (!t) continue;
      this.put(this.plan('house-shadow', h), 'shadows', (g, r) => {
        this.fill(g, misc.shadow);
        g.fillRect(r.x + 0.12, r.y + 0.2, r.w * 0.62, r.h * 0.62);
      });
      const body = this.plan('house', h, h.type);
      this.put(body, 'bodies', (g) => {
        this.fill(g, t.deep);
        g.fillRect(h.x + 0.1, h.y + 0.1, 0.8, 0.8);
        this.fill(g, t.main);
        g.fillRect(h.x + 0.1, h.y + 0.1, 0.8, 0.66);
        this.fill(g, t.light);
        g.fillRect(h.x + 0.1, h.y + 0.1, 0.8, 0.14);
      });
      if (body.mark) this.typeMark('marks', h.type, body.mark.x, body.mark.y, body.mark.r, String(misc.white));
    }
  }

  private drawBuildings(s: Snapshot) {
    const { theme, config } = this.data0;
    const misc = theme.misc;
    const p = s.players[0];
    const grace = config.rules.graceTime;
    const people = this.slotCount('person');
    const seen = new Map<number, number>();

    p.buildings.forEach((b) => {
      const site = p.sites[b.site];
      const t = theme.types[b.type];
      if (!site || !t) return;
      const half = seen.get(b.site) ?? 0;
      seen.set(b.site, half + 1);
      const body = siteSlots(site, b.site).bodies[half] ?? siteSlots(site, b.site).bodies[0];
      const bw = site.kind === 'double' ? site.w / 2 : site.w;
      const bh = site.kind === 'station' ? 1 : site.h - 1;

      this.put(this.plan(body.shadow, body.at), 'shadows', (g, r) => {
        this.fill(g, misc.shadow);
        g.fillRect(r.x + 0.1, r.y, r.w * 0.85, r.h * 0.85);
      });
      const plan = this.plan(body.slot, body.at, b.type);
      this.put(plan, 'bodies', (g) => {
        const { x, y } = body.at;
        this.fill(g, t.deep);
        g.fillRect(x + 0.1, y + 0.1, bw - 0.2, bh - 0.1);
        this.fill(g, t.main);
        g.fillRect(x + 0.1, y + 0.1, bw - 0.2, bh - 0.3);
        this.fill(g, t.light);
        g.fillRect(x + 0.1, y + 0.1, bw - 0.2, 0.18);
        this.fill(g, t.dark);
        g.fillRect(x + 0.1, y + bh - 0.3, bw - 0.2, 0.1);
      });

      // 간판: 유형 표시와 경고의 차오르는 원.
      const sign = plan.sign ?? { x: body.at.x + bw / 2, y: body.at.y + bh / 2 };
      const sp = this.plan('sign', sign);
      const r = sp.rect ? Math.min(sp.rect.w, sp.rect.h) / 2 : 0.3;
      const warn = Math.max(0, Math.min(1, b.warning / grace));
      const mg = this.g.marks;
      this.put(sp, 'marks', (g) => {
        this.fill(g, misc.white);
        g.fillCircle(sign.x, sign.y, r);
      });
      if (warn > 0) {
        this.fill(mg, misc.alert, 0.85 * this.blink());
        mg.beginPath();
        mg.slice(sign.x, sign.y, r, -Math.PI / 2, -Math.PI / 2 + warn * Phaser.Math.TAU, false);
        mg.fillPath();
        this.line(mg, 0.05, misc.alert);
        mg.strokeCircle(sign.x, sign.y, r);
      }
      this.typeMark('marks', b.type, sign.x, sign.y, r * 0.55, t.dark);

      // 기다리는 사람. 본체 아래쪽에 한 줄로 세운다.
      const pr = this.data0.manifest.slots['person-0']?.box;
      const step = pr ? pr[2] * 0.8 : 0.3;
      const perRow = Math.max(1, Math.floor((bw - 0.2) / step));
      for (let i = 0; i < b.waiting; i++) {
        const row = Math.floor(i / perRow);
        const px = body.at.x + 0.1 + step / 2 + (i % perRow) * step;
        const py = body.at.y + bh - 0.2 - row * 0.32;
        const hot = warn > 0;
        const name = hot && this.data0.manifest.slots['person-hot'] ? 'person-hot' : `person-${people > 0 ? i % people : 0}`;
        this.put(this.plan(name, { x: px, y: py }, b.type), 'marks', (g) => {
          this.fill(g, misc.ink);
          g.fillCircle(px, py - 0.12, 0.07);
          this.fill(g, hot ? misc.alert : t.deep);
          g.fillRect(px - 0.07, py - 0.04, 0.14, 0.16);
        });
      }
    });
  }

  private drawCars(s: Snapshot) {
    const { theme } = this.data0;
    const p = s.players[0];
    for (const car of p.cars) {
      const house = p.houses[car.house];
      const t = house ? theme.types[house.type] : undefined;
      if (!t) continue;
      const at = { x: car.x + 0.5, y: car.y + 0.5 };
      this.put(this.plan('car-shadow', at), 'cars', (g, r) => {
        this.fill(g, theme.misc.shadow);
        g.fillRect(r.x + 0.04, r.y + 0.06, r.w, r.h);
      });
      this.put(this.plan('car', at, house.type), 'cars', (g, r) => {
        this.fill(g, t.deep);
        g.fillRect(r.x, r.y, r.w, r.h);
        this.fill(g, t.main);
        g.fillRect(r.x + 0.03, r.y + 0.03, r.w - 0.06, r.h - 0.06);
      });
      if (car.state === 'back') {
        this.put(this.plan('car-rider', at, house.type), 'cars', (g, r) => {
          this.fill(g, theme.misc.white);
          g.fillCircle(r.x + r.w / 2, r.y + r.h / 2, Math.min(r.w, r.h) * 0.3);
        });
      }
    }
  }

  private drawTrains(s: Snapshot) {
    const { theme } = this.data0;
    for (const tr of s.players[0].trains) {
      const hx = tr.head[0] + 0.5;
      const hy = tr.head[1] + 0.5;
      const angle = Math.atan2(tr.dir[1], tr.dir[0]);
      this.put(
        this.plan('train', { x: hx, y: hy }),
        'trains',
        (g) => {
          const tx = hx - tr.dir[0] * tr.length;
          const ty = hy - tr.dir[1] * tr.length;
          this.line(g, 0.8, theme.misc.ink);
          g.lineBetween(tx, ty, hx, hy);
          this.line(g, 0.6, theme.road.overpass);
          g.lineBetween(tx, ty, hx, hy);
        },
        angle,
        { x: hx, y: hy },
      );
    }
  }
}
