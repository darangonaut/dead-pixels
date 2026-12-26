import '@fontsource/pixelify-sans/400.css';
import '@fontsource/pixelify-sans/700.css';
import '@fontsource/barlow-condensed/500.css';
import '@fontsource/barlow-condensed/600.css';
import '@fontsource/barlow-condensed/800.css';
import './styles.css';
import './solid.css';
import { Sound } from './audio/audio';
import { BATTERY_LOW, Game, type Carry, type GameEvent } from './game/game';
import { districtOf, FINAL_LEVEL } from './game/map';
import {
  dailyKey,
  dailySetup,
  parseRecords,
  streak,
  upsertRecord,
  type DailyRecord,
  type DailySetup,
} from './game/daily';
import { parseSave, serializeSave, type SaveData } from './game/save';
import {
  buy,
  damageFactor,
  flashlightFactor,
  maxHpFor,
  shopItems,
  speedFactor,
  type ShopItem,
  type ShopItemId,
} from './game/shop';
import type { WeaponId } from './game/weapons';
import { drawHero, drawIcon, type IconId } from './render/hero';
import { Controls } from './input/input';
import { Renderer } from './render/renderer';
import type { View } from './render/view';
import type { Stage } from './render3d/stage';
import { getLanguage, setLanguage, t, type Language } from './ui/i18n';
import { drawBloodLogo, drawLogo } from './ui/logo';
import { TitleScene } from './ui/title';

const $ = <T extends HTMLElement>(selector: string) => document.querySelector<T>(selector)!;
const host = $('#game');
const hud = $('#hud');
const start = $('#start');
const over = $('#over');
const done = $('#done');
const pausedScreen = $('#paused');
const victory = $('#victory');
const bossBar = $('#boss-bar');
const banner = $('#banner');
const toast = $('#toast');
const hurt = $('#hurt');
const weaponBtn = $<HTMLButtonElement>('#weapon-btn');
const grenadeBtn = $<HTMLButtonElement>('#grenade-btn');
const lightBtn = $<HTMLButtonElement>('#light-btn');
const focusBtn = $<HTMLButtonElement>('#focus-btn');
/** Dotykové tlačidlá počas hry. */
const touchButtons = [weaponBtn, grenadeBtn, lightBtn, focusBtn];
const showTouchButtons = (show: boolean) => touchButtons.forEach((b) => (b.hidden = !show));
const isTouch = () => window.matchMedia('(pointer: coarse)').matches || controls.touchMode;

// --- Uložený postup (začiatok poslednej úrovne s výbavou) ---
const SAVE_KEY = 'deadpixels.save';
function readSave(): SaveData | null {
  try {
    return parseSave(localStorage.getItem(SAVE_KEY));
  } catch {
    return null;
  }
}
function writeSave(save: SaveData): void {
  try {
    localStorage.setItem(SAVE_KEY, serializeSave(save));
  } catch {
    // úložisko nedostupné — hra pokračuje bez uloženia
  }
}
function clearSave(): void {
  try {
    localStorage.removeItem(SAVE_KEY);
  } catch {
    // úložisko nedostupné
  }
}

const BEST_KEY = 'deadpixels.best';
const readBest = (): number => {
  try {
    return Number(localStorage.getItem(BEST_KEY) ?? 0) || 0;
  } catch {
    return 0;
  }
};

/** Zapíše skóre, ak je najlepšie. */
function recordBest(score: number): boolean {
  if (score <= readBest()) return false;
  try {
    localStorage.setItem(BEST_KEY, String(score));
  } catch {
    // úložisko nedostupné
  }
  return true;
}

// --- Denné mesto: jeden pokus denne, história výsledkov ---
const DAILY_KEY = 'deadpixels.daily';
const dailyScreen = $('#daily');
function readDaily(): DailyRecord[] {
  try {
    return parseRecords(localStorage.getItem(DAILY_KEY));
  } catch {
    return [];
  }
}
function writeDaily(record: DailyRecord): void {
  try {
    localStorage.setItem(DAILY_KEY, JSON.stringify(upsertRecord(readDaily(), record)));
  } catch {
    // úložisko nedostupné
  }
}
/** Rozohrané denné mesto (inak null). */
let daily: DailySetup | null = null;
const todayKey = () => dailyKey(new Date());
const shortDate = (key: string) => {
  const [, m, d] = key.split('-');
  return `${Number(d)}. ${Number(m)}.`;
};
const clock = (seconds: number) =>
  `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`;
const DISTRICT_KEY = {
  city: 'districtCity',
  hospital: 'districtHospital',
  metro: 'districtMetro',
  base: 'districtBase',
} as const;
const MOD_KEY = {
  dark: 'modDark',
  runners: 'modRunners',
  scarce: 'modScarce',
  brutes: 'modBrutes',
} as const;

const sound = new Sound();
let game: Game | null = null;
let renderer: View | null = null;

// --- Vzhľad: pixely alebo 3D (skúška, dá sa prepnúť aj počas hry) ---
const STYLE_KEY = 'deadpixels.style';
let solid = true;
try {
  solid = localStorage.getItem(STYLE_KEY) !== 'pixel';
} catch {
  // úložisko nedostupné
}
async function createView(next: Game): Promise<View> {
  if (solid)
    try {
      const view = new (await import('./render3d/renderer3d')).Renderer3D(next);
      await view.init(host);
      return view;
    } catch (error) {
      // Bez WebGL sa dá hrať aspoň v pixeloch. Voľba hráča ostáva uložená, nabudúce sa 3D skúsi znova.
      console.warn('3D sa nepodarilo spustiť, hra pokračuje v pixeloch.', error);
      solid = false;
      host.innerHTML = '';
      renderTexts();
    }
  const view = new Renderer(next);
  await view.init(host);
  return view;
}
/** Hra sa práve načítava alebo mení vzhľad; druhé kliknutie by vytvorilo druhé plátno. */
let busy = false;
async function toggleStyle(): Promise<void> {
  if (busy) return;
  busy = true;
  try {
    await switchStyle();
  } finally {
    busy = false;
  }
}
async function switchStyle(): Promise<void> {
  solid = !solid;
  try {
    localStorage.setItem(STYLE_KEY, solid ? '3d' : 'pixel');
  } catch {
    // úložisko nedostupné
  }
  renderTexts();
  if (!done.hidden) {
    if (solid && shopCarry) (await loadStage())?.shop(done, shopCarry);
    else stage?.stop();
    renderShop();
  } else {
    const screen = [over, victory, dailyScreen, pausedScreen].find((one) => !one.hidden);
    if (solid && screen) {
      title.stop();
      void backdrop(screen);
    } else {
      if (screen) stage?.stop();
      if (!game) void showTitle();
    }
  }
  if (game && renderer) {
    const current = game;
    // V pauze sa údaje hore neprekresľujú, ikona granátu by ostala z druhého vzhľadu.
    updateHud(current);
    renderer.destroy();
    renderer = null;
    host.innerHTML = '';
    const view = await createView(current);
    // Hráč medzitým mohol odísť do menu alebo začať inú hru.
    if (game === current && !renderer) renderer = view;
    else view.destroy();
    exposeDebug();
  }
}
/** Ladenie a automatické testy: `?debug` sprístupní hru v konzole. */
function exposeDebug(): void {
  if (new URLSearchParams(location.search).has('debug'))
    (window as unknown as { __dp: unknown }).__dp = { game, renderer };
}
const controls = new Controls(host, { move: $('#stick-move'), aim: $('#stick-aim') });
controls.onTouchMode = () => showTouchButtons(!!game);
grenadeBtn.addEventListener('pointerdown', (e) => {
  e.stopPropagation();
  controls.requestGrenade();
});
weaponBtn.addEventListener('pointerdown', (e) => {
  e.stopPropagation();
  controls.nextWeapon();
});
lightBtn.addEventListener('pointerdown', (e) => {
  e.stopPropagation();
  controls.toggleLight();
});
focusBtn.addEventListener('pointerdown', (e) => {
  e.stopPropagation();
  controls.requestFocus();
});

// --- Obrazovky ---

const logoCanvas = drawLogo();
const logoImg = $<HTMLImageElement>('.logo');
// Živé pozadie úvodnej obrazovky (kužeľ baterky cez logo, občas zombie).
const title = new TitleScene(start, logoImg, logoCanvas);

// Úvod a obchod v 3D majú vlastnú scénu; načíta sa len pri 3D vzhľade.
let stage: Stage | null = null;
let bloodLogo: string | null = null;
async function loadStage(): Promise<Stage | null> {
  try {
    const { Stage } = await import('./render3d/stage');
    // Až po načítaní: dve volania naraz by inak vytvorili dve scény.
    stage ??= new Stage();
  } catch {
    // Bez WebGL ostane tmavé pozadie, ponuka funguje ďalej.
  }
  return stage;
}
/** Scéna za obrazovkou, ak je 3D vzhľad zapnutý a obrazovka je ešte otvorená. */
async function backdrop(screen: HTMLElement): Promise<void> {
  if (!solid) return;
  const view = await loadStage();
  if (!view || !solid || screen.hidden) return;
  if (screen === over) view.over(over);
  else if (screen === victory) view.victory(victory);
  else if (screen === pausedScreen) view.pause(screen);
  else view.daily(screen);
}
/** Scéna zakrýva celú hru, tá sa pod ňou nemusí kresliť. */
const covered = () => solid && !!document.querySelector('.screen > .stage');

async function showTitle(): Promise<void> {
  if (!solid) {
    stage?.stop();
    logoImg.src = logoCanvas.toDataURL();
    title.start();
    return;
  }
  title.stop();
  bloodLogo ??= (await drawBloodLogo()).toDataURL();
  if (!solid) return;
  logoImg.src = bloodLogo;
  start.style.setProperty('--logo', `url(${bloodLogo})`);
  const view = await loadStage();
  if (solid && !start.hidden) view?.title(start);
  // Hra sa stiahne vopred, aby sa po kliknutí na Hrať začalo hneď.
  void import('./render3d/renderer3d').catch(() => undefined);
}

/** Hrať s uloženým postupom ho zmaže, preto sa tlačidlo najprv opýta. */
let sureSince = 0;
function renderTexts(): void {
  document.body.classList.toggle('solid', solid);
  $('.tagline').textContent = t('tagline');
  $('.play').textContent = t('play');
  sureSince = 0;
  $('.again').textContent = t('again');
  $('.dead').textContent = t('dead');
  $('.next').textContent = t('nextLevel');
  const save = readSave();
  const cont = $<HTMLButtonElement>('.continue');
  cont.hidden = !save;
  if (save) cont.textContent = t('continueLevel', { n: save.level });
  $('.paused-title').textContent = t('paused');
  $('.victory-title').textContent = t('victoryTitle');
  $('.victory-story').textContent = t('victoryStory');
  $('.endless').textContent = t('endlessButton');
  $('.victory-menu').textContent = t('toMenu');
  $('.over-menu').textContent = t('toMenu');
  $('.boss-name').textContent = t('bossName');
  $('.resume').textContent = t('resume');
  $('.sound-toggle').textContent = sound.muted ? t('soundOff') : t('soundOn');
  $('.to-menu').textContent = t('toMenu');
  document
    .querySelectorAll('.style-toggle')
    .forEach((b) => (b.textContent = t(solid ? 'styleSolid' : 'stylePixel')));
  const touch = window.matchMedia('(pointer: coarse)').matches;
  const controlsText = t(touch ? 'controlsTouch' : 'controlsDesktop');
  $('.controls').textContent = controlsText;
  $('.paused-hint').textContent = touch ? controlsText : `${controlsText} · ${t('pausedHint')}`;
  for (const [button, label] of [
    ['.pause-btn', 'paused'],
    ['.mute', 'labelSound'],
    ['#weapon-btn', 'labelWeapon'],
    ['#grenade-btn', 'labelGrenade'],
    ['#light-btn', 'labelLight'],
    ['#focus-btn', 'labelFocus'],
  ] as const)
    $(button).setAttribute('aria-label', t(label));
  const best = readBest();
  $('.best').textContent = best > 0 ? `${t('best')}: ${best}` : '';
  const today = readDaily().find((r) => r.key === todayKey());
  $('.daily').textContent = today
    ? t('dailyPlayed', { score: today.score })
    : t('dailyButton', { date: shortDate(todayKey()) });
  document.querySelectorAll<HTMLButtonElement>('.langs button').forEach((b) => {
    b.classList.toggle('active', b.dataset.lang === getLanguage());
  });
  document.documentElement.lang = getLanguage();
}

document.querySelectorAll<HTMLButtonElement>('.langs button').forEach((b) =>
  b.addEventListener('click', () => {
    setLanguage(b.dataset.lang as Language);
    renderTexts();
  }),
);
renderTexts();
void showTitle();

let bannerTimer = 0;
function showBanner(text: string, seconds = 2): void {
  banner.textContent = text;
  banner.classList.add('show');
  bannerTimer = seconds;
}

let toastTimer = 0;
function showToast(text: string, seconds = 1.2): void {
  toast.textContent = text;
  toast.classList.add('show');
  toastTimer = Math.max(seconds, text.length / 22);
}
/** Prvý alarm auta v hre dostane vysvetlenie. */
let alarmHinted = false;

let seed = 0;

async function newGame(...run: Parameters<typeof startGame>): Promise<void> {
  if (busy) return;
  busy = true;
  const slow = setTimeout(() => showToast(t('loading'), 60), 250);
  try {
    await startGame(...run);
  } finally {
    clearTimeout(slow);
    if (toast.textContent === t('loading')) toast.classList.remove('show');
    busy = false;
  }
}
async function startGame(
  level = 1,
  carry?: Carry,
  resumeSeed?: number,
  dailyRun: DailySetup | null = null,
): Promise<void> {
  sound.start();
  alarmHinted = false;
  if (resumeSeed !== undefined) seed = resumeSeed;
  else if (level === 1 || !seed) seed = Math.floor(Math.random() * 1e9);
  renderer?.destroy();
  renderer = null;
  game = null;
  host.innerHTML = '';
  // Slučka začne kresliť až po inicializácii renderera.
  const next = new Game(seed, level, carry, dailyRun?.mod ?? null);
  const view = await createView(next);
  // Až keď hra naozaj beží. Postup sa uloží na začiatku každej úrovne (od druhej); denné mesto
  // kampaň nemení a jeho pokus sa započíta hneď (znovunačítanie stránky nedá druhú šancu).
  daily = dailyRun;
  if (dailyRun) writeDaily({ key: dailyRun.key, score: 0, kills: 0, time: 0, done: false });
  else if (carry) writeSave({ version: 1, seed, level, carry, savedAt: new Date().toISOString() });
  else clearSave();
  game = next;
  renderer = view;
  exposeDebug();
  start.hidden = true;
  dailyScreen.hidden = true;
  title.stop();
  stage?.stop();
  over.hidden = true;
  done.hidden = true;
  victory.hidden = true;
  hud.hidden = false;
  showTouchButtons(controls.touchMode);
  sound.music(true);
  if (dailyRun) {
    showBanner(t('dailyBanner', { district: t(DISTRICT_KEY[next.map.district]) }), 3);
    setTimeout(() => {
      if (game === next) showToast(t(MOD_KEY[dailyRun.mod]), 4);
    }, 1500);
    return;
  }
  showBanner(
    `${t('level', { n: level })} · ${t(DISTRICT_KEY[next.map.district])}${level > FINAL_LEVEL ? ` · ${t('endless')}` : ''}`,
    3,
  );
  // Prvá úroveň: ako sa hrá potichu.
  if (level === 1)
    setTimeout(() => {
      if (game === next) showToast(t(isTouch() ? 'hintStealthTouch' : 'hintStealth'), 5);
    }, 3200);
}

// Ladenie: `?debug&level=N` začne rovno na N-tej úrovni.
const debugLevel = new URLSearchParams(location.search).has('debug')
  ? Number(new URLSearchParams(location.search).get('level')) || 1
  : 1;
$('.play').addEventListener('click', () => {
  if (readSave() && !sureSince) {
    sureSince = performance.now();
    $('.play').textContent = t('playSure');
    return;
  }
  // Druhá polovica dvojkliku nie je odpoveď.
  if (sureSince && performance.now() - sureSince < 500) return;
  void newGame(debugLevel);
});
$('.again').addEventListener('click', () => void newGame());
$('.continue').addEventListener('click', () => {
  const save = readSave();
  if (!save) return;
  if (!save.shop) return void newGame(save.level, save.carry, save.seed);
  // Uložené v obchode: pokračuje sa nákupom.
  seed = save.seed;
  start.hidden = true;
  title.stop();
  shopTitle(save.level - 1, save.carry.kills, save.carry.score);
  openShop(save.carry, save.level);
});

// --- Denné mesto: obrazovka ---

/** Obrazovka denného mesta: pred hrou úvod a štart, po hre výsledok a história. */
function showDaily(): void {
  const key = todayKey();
  const setup = dailySetup(key);
  const records = readDaily();
  const today = records.find((r) => r.key === key);
  $('.daily-title').textContent = t('dailyTitle');
  $('.daily-intro').textContent = t('dailyIntro', {
    date: shortDate(key),
    level: setup.level,
    district: t(DISTRICT_KEY[districtOf(setup.level)]),
  });
  $('.daily-mod').textContent = t(MOD_KEY[setup.mod]);
  $('.daily-rules').textContent = today ? t('dailyTomorrow') : t('dailyRules');
  const result = $('.daily-result');
  result.hidden = !today;
  if (today)
    result.textContent = `${today.done ? t('dailyDone') : t('dailyFailed')} — ${t('dailyResult', {
      score: today.score,
      kills: today.kills,
      time: clock(today.time),
    })}`;
  const history = $('.daily-history');
  history.innerHTML = '';
  for (const r of records.slice(0, 7)) {
    const li = document.createElement('li');
    li.classList.toggle('today', r.key === key);
    const date = document.createElement('span');
    date.textContent = `${shortDate(r.key)} ${r.done ? '✓' : '✗'}`;
    const score = document.createElement('span');
    score.textContent = String(r.score);
    li.append(date, score);
    history.appendChild(li);
  }
  history.hidden = records.length === 0;
  const best = Math.max(0, ...records.map((r) => r.score));
  const run = streak(records, key);
  $('.daily-best').textContent =
    records.length > 0
      ? `${t('dailyBest', { n: best })}${run > 1 ? ` · ${t('dailyStreak', { n: run })}` : ''}`
      : '';
  const startBtn = $<HTMLButtonElement>('.daily-start');
  startBtn.hidden = !!today;
  startBtn.textContent = t('dailyStart');
  const share = $<HTMLButtonElement>('.daily-share');
  share.hidden = !today;
  share.textContent = t('dailyShare');
  $('.daily-menu').textContent = t('toMenu');
  start.hidden = true;
  over.hidden = true;
  toast.classList.remove('show');
  banner.classList.remove('show');
  dailyScreen.hidden = false;
  void backdrop(dailyScreen);
}

$('.daily').addEventListener('click', showDaily);
$('.daily-start').addEventListener('click', () => {
  const key = todayKey();
  if (readDaily().some((r) => r.key === key)) return showDaily();
  const setup = dailySetup(key);
  void newGame(setup.level, setup.carry, setup.seed, setup);
});
$('.daily-share').addEventListener('click', () => {
  const today = readDaily().find((r) => r.key === todayKey());
  if (!today) return;
  const text = t('dailyShareText', {
    date: shortDate(today.key),
    score: today.score,
    mark: today.done ? '✓' : '✗',
  });
  if (!navigator.clipboard) return showToast(text, 4);
  void navigator.clipboard
    .writeText(text)
    .then(() => showToast(t('dailyCopied')))
    .catch(() => showToast(text, 4));
});
$('.daily-menu').addEventListener('click', () => {
  dailyScreen.hidden = true;
  start.hidden = false;
  void showTitle();
  renderTexts();
});

/** Koniec denného mesta: výsledok sa uloží (za dosiahnutie heliportu bonus). */
function finishDaily(g: Game, done: boolean): void {
  if (!daily) return;
  const score = g.score + (done ? 500 * g.level : 0);
  writeDaily({ key: daily.key, score, kills: g.kills, time: g.time, done });
  daily = null;
}

// --- Obchod medzi úrovňami ---
let shopCarry: Carry | null = null;
let shopLevel = 1;
/** Obchod z ladenia sa neukladá, prepísal by skutočný postup. */
let shopSaved = false;
function saveShop(): void {
  if (!shopSaved || !shopCarry) return;
  const savedAt = new Date().toISOString();
  writeSave({ version: 1, seed, level: shopLevel, carry: shopCarry, savedAt, shop: true });
}

const UPGRADE_TEXT = {
  damage: ['shopDamageName', 'shopDamageDesc'],
  flashlight: ['shopFlashlightName', 'shopFlashlightDesc'],
  health: ['shopHealthName', 'shopHealthDesc'],
  speed: ['shopSpeedName', 'shopSpeedDesc'],
} as const;

/** Názov a popis položky obchodu. */
function itemText(item: ShopItem): { name: string; desc: string } {
  const [kind, what] = item.id.split(':') as [string, string | undefined];
  if (kind === 'weapon') return { name: t(what as WeaponId), desc: t('shopWeaponDesc') };
  if (kind === 'ammo')
    return {
      name: t('shopAmmoName', { weapon: t(what as WeaponId) }),
      desc: t('shopAmmoDesc', { n: item.level ?? 0 }),
    };
  if (kind === 'grenades')
    return {
      name: t('shopGrenadesName'),
      desc: t('shopGrenadesDesc', { n: item.level ?? 0, max: item.max ?? 0 }),
    };
  if (kind === 'batteries')
    return { name: t('shopBatteriesName'), desc: t('shopBatteriesDesc', { n: item.level ?? 0 }) };
  const [name, desc] = UPGRADE_TEXT[what as keyof typeof UPGRADE_TEXT];
  return { name: t(name), desc: t(desc) };
}

/** Pixel art na plátno v DOM (ostré pixely zväčší CSS). */
function paint(
  canvas: HTMLCanvasElement,
  pc: { toCanvas(): HTMLCanvasElement; width: number; height: number },
): void {
  canvas.width = pc.width;
  canvas.height = pc.height;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, pc.width, pc.height);
  ctx.drawImage(pc.toCanvas(), 0, 0);
}

const iconCache = new Map<string, HTMLCanvasElement>();
function icon(id: IconId): HTMLCanvasElement {
  let src = iconCache.get(id);
  if (!src) {
    src = drawIcon(id).toCanvas();
    iconCache.set(id, src);
  }
  const canvas = document.createElement('canvas');
  canvas.className = 'icon';
  canvas.width = src.width;
  canvas.height = src.height;
  canvas.getContext('2d')!.drawImage(src, 0, 0);
  return canvas;
}

/**
 * Hrdina a jeho parametre; s `preview` ukáže, ako bude vyzerať po kúpe položky
 * (zmenené hodnoty zvýraznené).
 */
function renderOutfit(preview: ShopItemId | null): void {
  if (!shopCarry) return;
  const carry = shopCarry;
  const look = (preview && buy({ ...carry, cash: 1e9 }, shopLevel, preview)) || carry;
  const hero = $<HTMLCanvasElement>('.hero');
  if (solid) stage?.look(look);
  else paint(hero, drawHero(look));
  hero.classList.toggle('preview', look !== carry);
  const rows: [string, (c: Carry) => string][] = [
    [t('statHealth'), (c) => String(maxHpFor(c.upgrades))],
    [t('statBattery'), (c) => `${Math.round(c.battery ?? 100)} %`],
    [t('statDamage'), (c) => `+${Math.round((damageFactor(c.upgrades) - 1) * 100)} %`],
    [t('statLight'), (c) => `+${Math.round((flashlightFactor(c.upgrades) - 1) * 100)} %`],
    [t('statSpeed'), (c) => `+${Math.round((speedFactor(c.upgrades) - 1) * 100)} %`],
    [t('statGrenades'), (c) => String(c.grenades)],
  ];
  const stats = $('.hero-stats');
  stats.innerHTML = '';
  for (const [label, value] of rows) {
    const li = document.createElement('li');
    const name = document.createElement('span');
    name.textContent = label;
    const now = value(carry);
    const next = value(look);
    const val = document.createElement('span');
    val.textContent = now === next ? now : `${now} → ${next}`;
    li.classList.toggle('up', now !== next);
    li.append(name, val);
    stats.appendChild(li);
  }
}

function shopTitle(level: number, kills: number, score: number): void {
  $('.done-title').textContent = t('levelDone', { n: level });
  $('.done-summary').textContent = t('levelSummary', { kills, score });
}
function openShop(carry: Carry, level: number, saved = true): void {
  shopCarry = carry;
  shopLevel = level;
  shopSaved = saved;
  saveShop();
  banner.classList.remove('show');
  toast.classList.remove('show');
  done.hidden = false;
  showTouchButtons(false);
  if (solid)
    void loadStage().then((view) => {
      // Medzitým mohol hráč prepnúť vzhľad alebo pokračovať.
      if (solid && !done.hidden && shopCarry) view?.shop(done, shopCarry);
      renderShop();
    });
  else renderShop();
}

function renderShop(): void {
  if (!shopCarry) return;
  const carry = shopCarry;
  $('.done-cash').textContent = t('doneCash', { n: carry.cash });
  const shop = $('.shop');
  shop.innerHTML = '';
  for (const item of shopItems(carry, shopLevel)) {
    const button = document.createElement('button');
    button.className = 'item';
    const affordable = carry.cash >= item.cost;
    button.disabled = !item.available || !affordable;
    button.classList.toggle('maxed', !item.available);
    button.dataset.item = item.id;
    const text = itemText(item);
    const info = document.createElement('span');
    info.className = 'info';
    const name = document.createElement('span');
    name.className = 'name';
    name.textContent = text.name;
    const desc = document.createElement('span');
    desc.className = 'desc';
    desc.textContent = text.desc;
    info.append(name, desc);
    // Úroveň vylepšenia ako dieliky.
    if (item.id.startsWith('up:') && item.max) {
      const pips = document.createElement('span');
      pips.className = 'pips';
      for (let i = 0; i < item.max; i++) {
        const pip = document.createElement('i');
        if (i < (item.level ?? 0)) pip.className = 'on';
        pips.appendChild(pip);
      }
      info.appendChild(pips);
    }
    const price = document.createElement('span');
    price.className = 'price';
    price.textContent = item.available ? `${item.cost} $` : t('shopMax');
    const image = solid && stage ? stage.icon(item.id) : icon(item.id as IconId);
    button.append(image, info, price);
    button.addEventListener('click', () => {
      const next = buy(carry, shopLevel, item.id);
      if (!next) return;
      shopCarry = next;
      saveShop();
      sound.play([{ type: 'pickup', kind: 'cash' }], { x: 0, y: 0 });
      renderShop();
    });
    // Náhľad: prejdenie myšou / zameranie ukáže hrdinu po kúpe.
    if (item.available) {
      button.addEventListener('pointerenter', () => renderOutfit(item.id));
      button.addEventListener('focus', () => renderOutfit(item.id));
      button.addEventListener('pointerleave', () => renderOutfit(null));
      button.addEventListener('blur', () => renderOutfit(null));
    }
    // Kúpiť sa nedá, ale náhľad áno (aj nedostupné pre peniaze).
    if (item.available && !affordable) {
      button.disabled = false;
      button.classList.add('poor');
      button.setAttribute('aria-disabled', 'true');
    }
    shop.appendChild(button);
  }
  renderOutfit(null);
}

$('.next').addEventListener('click', () => {
  if (shopCarry) void newGame(shopLevel, shopCarry);
});
const mute = $('.mute');
function toggleSound(): void {
  sound.setMuted(!sound.muted);
  mute.classList.toggle('off', sound.muted);
  $('.sound-toggle').textContent = sound.muted ? t('soundOff') : t('soundOn');
}
mute.addEventListener('click', () => {
  toggleSound();
  // Zamerané tlačidlo by počas hry prehltlo klávesy.
  mute.blur();
});

// --- Pauza ---

let paused = false;
/** Pauza sa dá zapnúť len počas hrania (nie na obrazovkách menu, smrti, konca úrovne). */
const playing = () =>
  !!game &&
  !game.over &&
  !game.complete &&
  start.hidden &&
  over.hidden &&
  done.hidden &&
  victory.hidden;

function setPaused(next: boolean): void {
  if (next && !playing()) return;
  if (paused && !next) stage?.stop();
  paused = next;
  pausedScreen.hidden = !next;
  if (next) void backdrop(pausedScreen);
  controls.reset();
  if (next) sound.suspend();
  else {
    sound.resume();
    last = performance.now();
    acc = 0;
  }
}

$<HTMLButtonElement>('.pause-btn').addEventListener('click', (e) => {
  (e.currentTarget as HTMLElement).blur();
  setPaused(true);
});
$('.resume').addEventListener('click', () => setPaused(false));
$('.sound-toggle').addEventListener('click', toggleSound);
document
  .querySelectorAll('.style-toggle')
  .forEach((b) => b.addEventListener('click', () => void toggleStyle()));
$('.endless').addEventListener('click', () => {
  if (!game) return;
  // Pred nekonečným režimom ešte obchod, inak by peniaze za bossa nemali na čo ísť.
  victory.hidden = true;
  stage?.stop();
  shopTitle(game.level, game.kills, game.score);
  openShop(game.carry(), game.level + 1);
});
for (const button of ['.victory-menu', '.over-menu'])
  $(button).addEventListener('click', () => $<HTMLButtonElement>('.to-menu').click());
$('.to-menu').addEventListener('click', () => {
  // Odchod z denného mesta ho ukončí s doterajším skóre.
  if (game && daily) finishDaily(game, false);
  sound.music(false);
  victory.hidden = true;
  over.hidden = true;
  bossBar.hidden = true;
  setPaused(false);
  renderer?.destroy();
  renderer = null;
  game = null;
  host.innerHTML = '';
  hud.hidden = true;
  showTouchButtons(false);
  $('#lowhp').classList.remove('on');
  start.hidden = false;
  void showTitle();
  renderTexts();
});
// Prepnutie karty / minimalizovanie okna hru pozastaví.
document.addEventListener('visibilitychange', () => {
  if (document.hidden) setPaused(true);
});
window.addEventListener('blur', () => setPaused(true));

window.addEventListener('keydown', (e) => {
  const key = e.key.toLowerCase();
  if (key === 'escape' || key === 'p') {
    if (paused) setPaused(false);
    else setPaused(true);
    return;
  }
  if (paused) return;
  // Medzera strieľa: nesmie zároveň stlačiť zameraný HUD gombík (napr. zvuk po kliknutí myšou).
  if (e.key === ' ' && playing()) e.preventDefault();
  // Enter na zameranom tlačidle (Pokračovať, Denné mesto, položka obchodu…) ho len stlačí —
  // skratka by navyše spustila novú hru a zmazala uložený postup.
  if (e.target instanceof HTMLButtonElement) {
    if (key === 'm') toggleSound();
    return;
  }
  // Na úvode stlačí hlavné tlačidlo: Pokračovať, ak je čo.
  if (e.key === 'Enter' && !start.hidden) $(readSave() ? '.continue' : '.play').click();
  else if (e.key === 'Enter' && !over.hidden) void newGame();
  else if (e.key === 'Enter' && !done.hidden) $('.next').click();
  if (key === 'm') toggleSound();
  if (key === 't') void toggleStyle();
});

// --- HUD ---

const hpFill = $('.hp-fill');
const weaponName = $('.weapon-name');
const ammo = $('.ammo');
const waveLabel = $('.wave-label');
const stats = $('.stats');
let lastHud = '';

const livesEl = $('.lives');

const bossFill = $('.boss-fill');
const grenadesEl = $('.grenades');
const cashEl = $('.cash');
const batFill = $('.bat-fill');
const batBar = $('.bat');

function updateHud(g: Game): void {
  const boss = g.boss;
  bossBar.hidden = !boss;
  if (boss) bossFill.style.width = `${Math.max(0, boss.hp / boss.maxHp) * 100}%`;
  const p = g.player;
  const ammoText =
    p.weapon === 'crowbar'
      ? ''
      : Number.isFinite(p.ammo[p.weapon])
        ? String(p.ammo[p.weapon])
        : '∞';
  const battery = Math.ceil(p.battery);
  batBar.classList.toggle('low', p.battery < BATTERY_LOW);
  batBar.classList.toggle('off', !p.light);
  lightBtn.classList.toggle('off', !p.light);
  focusBtn.classList.toggle('off', p.focusCooldown > 0 || p.battery < 12);
  const horde = g.hordeRemaining;
  const roomIndex = Math.max(0, g.room);
  const waveText =
    horde !== null
      ? t('hordeLeft', { n: horde })
      : `${t('level', { n: g.level })} · ${t('section', { i: roomIndex + 1, n: g.map.rooms.length })}`;
  const key = `${p.hp}|${p.weapon}|${ammoText}|${waveText}|${g.kills}|${g.score}|${g.lives}|${g.cash}|${p.grenades}|${battery}|${solid && !!stage}|${getLanguage()}`;
  if (key === lastHud) return;
  lastHud = key;
  hpFill.style.width = `${(p.hp / g.maxHp) * 100}%`;
  batFill.style.width = `${battery}%`;
  weaponName.textContent = t(p.weapon);
  ammo.textContent = ammoText;
  waveLabel.textContent = waveText;
  livesEl.textContent = '♥'.repeat(Math.max(0, g.lives));
  stats.textContent = `${t('kills')} ${g.kills} · ${t('score')} ${g.score}`;
  if (solid && stage) grenadesEl.replaceChildren(stage.icon('grenades'), String(p.grenades));
  else grenadesEl.textContent = `💣 ${p.grenades}`;
  cashEl.textContent = `${g.cash} $`;
}

function react(events: GameEvent[], g: Game): void {
  for (const e of events) {
    if (e.type === 'horde') showBanner(t('horde'), 1.6);
    if (e.type === 'cleared') showBanner(t('cleared'), 1.6);
    if (e.type === 'died' && e.lives > 0) showBanner(t('died', { n: e.lives }), 1.6);
    if (e.type === 'room' && e.room === g.map.rooms.length - 1) showBanner(t('reachExit'), 2);
    if (e.type === 'boss') showBanner(t('boss'), 2);
    if (e.type === 'blackout') showBanner(t('blackout'), 1.8);
    if (e.type === 'survivorCall' && e.first) showBanner(t('survivorCall'), 2.2);
    if (e.type === 'survivorGift') showBanner(t('survivorGift'), 2);
    if (e.type === 'survivorTrap') {
      showBanner(t('survivorTrap'), 2);
      navigator.vibrate?.(120);
    }
    if (e.type === 'alarm' && !alarmHinted) {
      alarmHinted = true;
      showToast(t('carAlarm'));
    }
    if (e.type === 'powerBack') showToast(t('powerBack'));
    if (e.type === 'batteryLow') showToast(t(isTouch() ? 'batteryLowTouch' : 'batteryLow'), 3);
    if (e.type === 'takedown') showToast(t('takedown'));
    if (e.type === 'grab') {
      showToast(t('grabbed'));
      navigator.vibrate?.([60, 40, 60]);
    }
    if (e.type === 'explode') navigator.vibrate?.(80);
    if (daily && (e.type === 'levelComplete' || e.type === 'gameover')) {
      finishDaily(g, e.type === 'levelComplete');
      setTimeout(() => {
        renderer?.destroy();
        renderer = null;
        game = null;
        host.innerHTML = '';
        hud.hidden = true;
        bossBar.hidden = true;
        showTouchButtons(false);
        lowHp.classList.remove('on');
        sound.music(false);
        showDaily();
      }, 1200);
      continue;
    }
    if (e.type === 'levelComplete' && e.final) {
      // Z menu sa dá neskôr pokračovať do nekonečného režimu.
      writeSave({
        version: 1,
        seed,
        level: g.level + 1,
        carry: g.carry(),
        savedAt: new Date().toISOString(),
        shop: true,
      });
      recordBest(g.score);
      setTimeout(() => {
        $('.victory-stats').textContent = t('victoryStats', { kills: g.kills, score: g.score });
        victory.hidden = false;
        void backdrop(victory);
        showTouchButtons(false);
        bossBar.hidden = true;
      }, 1200);
    } else if (e.type === 'levelComplete') {
      setTimeout(() => {
        shopTitle(e.level, g.kills, g.score);
        openShop(g.carry(), g.level + 1);
      }, 900);
    }
    if (e.type === 'hurt') {
      hurt.style.opacity = '1';
      setTimeout(() => (hurt.style.opacity = '0'), 120);
      navigator.vibrate?.(40);
    }
    if (e.type === 'pickup')
      showToast(
        e.kind === 'health'
          ? t('pickupHealth')
          : e.kind === 'weapon' && e.weapon
            ? t('pickupWeapon', { weapon: t(e.weapon) })
            : e.kind === 'cash'
              ? t('pickupCash', { n: 20 + g.level * 5 })
              : e.kind === 'grenade'
                ? t('pickupGrenade')
                : e.kind === 'battery'
                  ? t('pickupBattery')
                  : t('pickupAmmo'),
      );
    if (e.type === 'gameover') {
      clearSave();
      const best = readBest();
      const record = recordBest(g.score);
      setTimeout(() => {
        $('.summary').textContent = t('summary', {
          level: g.level,
          kills: g.kills,
          score: g.score,
        });
        $('.record').textContent = record
          ? t('newBest')
          : `${t('best')}: ${Math.max(best, g.score)}`;
        over.hidden = false;
        void backdrop(over);
        showTouchButtons(false);
        renderTexts();
      }, 1200);
    }
  }
}

// --- Slučka: pevný krok simulácie 1/60 s, vykresľovanie každú snímku ---

const STEP = 1 / 60;
let acc = 0;
let last = performance.now();
let heartbeat = 0;
const lowHp = $('#lowhp');
function frame(now: number): void {
  const dt = Math.min(0.1, (now - last) / 1000);
  last = now;
  if (game && renderer && paused) renderer.render(0);
  else if (game && renderer && renderer.freeze > 0) {
    // Zastavenie pri silnom zásahu: svet na okamih zamrzne.
    renderer.freeze -= dt;
    renderer.render(0);
  } else if (game && renderer) {
    acc += dt;
    const r = renderer;
    while (acc >= STEP) {
      acc -= STEP;
      const input = controls.read(game.player, (x, y) => r.screenToWorld(x, y));
      game.update(STEP, input);
      const events = game.takeEvents();
      if (events.length) {
        r.handle(events);
        sound.play(events, game.player);
        react(events, game);
      }
    }
    if (!covered()) r.render(dt);
    sound.night(game.zombies, game.player, dt);
    sound.setIntensity(game.boss ? 2 : game.hordeRemaining !== null ? 1 : 0);
    updateHud(game);
    // Málo zdravia: okraje obrazovky pulzujú a bije srdce.
    const low = game.player.hp > 0 && game.player.hp < game.maxHp * 0.3 && game.respawn <= 0;
    lowHp.classList.toggle('on', low);
    if (low && (heartbeat -= dt) <= 0) {
      heartbeat = 0.5 + (game.player.hp / game.maxHp) * 2;
      sound.heartbeat();
    }
  }
  if (bannerTimer > 0 && (bannerTimer -= dt) <= 0) banner.classList.remove('show');
  if (toastTimer > 0 && (toastTimer -= dt) <= 0) toast.classList.remove('show');
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

// Ladenie: `?debug&shop` otvorí rovno obchod. S uloženým postupom ukáže jeho výbavu a „Ďalšia
// úroveň“ v ňom pokračuje, bez neho vymyslenú.
const asked = new URLSearchParams(location.search);
if (asked.has('debug') && asked.has('shop')) {
  const save = readSave();
  const level = save?.level ?? 4;
  const carry = save?.carry ?? { ...new Game(1, 3).carry(), cash: 900 };
  shopTitle(level - 1, carry.kills, carry.score);
  start.hidden = true;
  title.stop();
  openShop(carry, level, false);
}
// Ladenie: `?debug&victory` otvorí rovno výhru. Bez rozohranej hry nekonečný režim nespustí.
if (asked.has('debug') && asked.has('victory')) {
  $('.victory-stats').textContent = t('victoryStats', { kills: 0, score: 0 });
  start.hidden = true;
  title.stop();
  victory.hidden = false;
  void backdrop(victory);
}
