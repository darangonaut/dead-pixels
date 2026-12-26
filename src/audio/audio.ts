import { ALARM_TIME, type GameEvent, type Zombie, type ZombieKind } from '@/game/game';

/**
 * Zvuky generované v prehliadači (Web Audio): výstrely, zásahy, zombie, predmety
 * a temný ambient. Žiadne zvukové súbory.
 */
export class Sound {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private noise: AudioBuffer | null = null;
  muted = false;
  // --- Hudba ---
  private musicGain: GainNode | null = null;
  private musicTimer: number | null = null;
  private intensity = 0;
  private nextIntensity = 0;
  private step = 0;
  private nextTime = 0;
  /** Húkajúce alarmy áut (aby sa dali umlčať po návrate na kontrolný bod). */
  private sirens = new Map<number, { osc: OscillatorNode; gain: GainNode }>();

  // --- Zvuky z tmy ---
  /** Kedy sa ktorá zombie znova ozve a ktorý krok už zaznel. */
  private readonly voices = new Map<number, { wait: number; step: number }>();
  private distant = 9;
  private ownStep = 0;

  /** Prehliadač povolí zvuk až po interakcii hráča. */
  start(): void {
    if (this.ctx) {
      void this.ctx.resume();
      return;
    }
    const ctx = new AudioContext();
    this.ctx = ctx;
    this.master = ctx.createGain();
    this.master.gain.value = 0.5;
    this.master.connect(ctx.destination);
    const length = ctx.sampleRate;
    this.noise = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = this.noise.getChannelData(0);
    for (let i = 0; i < length; i++) data[i] = Math.random() * 2 - 1;
    this.ambient();
  }

  /**
   * Dynamická hudba: 0 = pokoj (basa a riedke tóny), 1 = horda (bicie, basové ostinato),
   * 2 = boss (aj virbel a rýchle arpeggio). Zmena sa prejaví na začiatku taktu.
   */
  setIntensity(level: 0 | 1 | 2): void {
    this.nextIntensity = level;
  }

  /** Zapne / vypne hudbu (počas hry áno, v menu nie). */
  music(on: boolean): void {
    if (!this.ctx) return;
    if (on && this.musicTimer === null) {
      this.musicGain ??= this.ctx.createGain();
      this.musicGain.gain.value = 0.32;
      this.musicGain.connect(this.master!);
      this.step = 0;
      this.nextTime = this.ctx.currentTime + 0.1;
      this.musicTimer = window.setInterval(() => this.schedule(), 40);
    } else if (!on && this.musicTimer !== null) {
      clearInterval(this.musicTimer);
      this.musicTimer = null;
    }
  }

  private schedule(): void {
    const ctx = this.ctx!;
    const bpm = [92, 126, 142][this.intensity]!;
    const sixteenth = 60 / bpm / 4;
    while (this.nextTime < ctx.currentTime + 0.15) {
      const s = this.step % 16;
      if (s === 0) this.intensity = this.nextIntensity;
      this.playStep(s, this.nextTime, Math.floor(this.step / 16));
      this.nextTime += sixteenth;
      this.step++;
    }
  }

  private note(
    type: OscillatorType,
    freq: number,
    t: number,
    duration: number,
    gain: number,
    filter = 0,
  ): void {
    const ctx = this.ctx!;
    const osc = ctx.createOscillator();
    osc.type = type;
    osc.frequency.value = freq;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(gain, t + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t + duration);
    let out: AudioNode = osc;
    if (filter) {
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = filter;
      osc.connect(lp);
      out = lp;
    }
    out.connect(g).connect(this.musicGain!);
    osc.start(t);
    osc.stop(t + duration + 0.05);
  }

  private drum(kind: 'kick' | 'hat' | 'snare', t: number): void {
    const ctx = this.ctx!;
    if (kind === 'kick') {
      const osc = ctx.createOscillator();
      osc.frequency.setValueAtTime(110, t);
      osc.frequency.exponentialRampToValueAtTime(40, t + 0.15);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.8, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.2);
      osc.connect(g).connect(this.musicGain!);
      osc.start(t);
      osc.stop(t + 0.25);
      return;
    }
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    const f = ctx.createBiquadFilter();
    f.type = kind === 'hat' ? 'highpass' : 'bandpass';
    f.frequency.value = kind === 'hat' ? 7000 : 1800;
    const g = ctx.createGain();
    const len = kind === 'hat' ? 0.04 : 0.15;
    g.gain.setValueAtTime(kind === 'hat' ? 0.15 : 0.45, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + len);
    src.connect(f).connect(g).connect(this.musicGain!);
    src.start(t, Math.random() * 0.5, len + 0.02);
  }

  /** Jeden šestnástinový krok: A mol, temné tóny. */
  private playStep(s: number, t: number, bar: number): void {
    const A1 = 55;
    const level = this.intensity;
    if (level === 0) {
      // Pokoj: dlhá basa na začiatku taktu, občas vzdialený tón.
      if (s === 0) this.note('sawtooth', bar % 4 === 3 ? A1 * 1.189 : A1, t, 2.4, 0.18, 220);
      if (s === 8 && bar % 2 === 1)
        this.note('triangle', [440, 523, 659, 392][bar % 4]!, t, 1.2, 0.05);
      return;
    }
    // Horda / boss: bicie a basové ostinato.
    if (s % 4 === 0) this.drum('kick', t);
    if (s % 2 === 0) this.drum('hat', t);
    const bass = [A1, A1, A1 * 1.189, A1, A1, A1 * 1.335, A1 * 1.189, A1][s % 8]!;
    if (s % 2 === 0) this.note('square', bass, t, 0.18, 0.16, 500);
    if (level === 2) {
      if (s === 4 || s === 12) this.drum('snare', t);
      const arp = [440, 523, 659, 880, 659, 523][s % 6]!;
      this.note('square', arp, t, 0.08, 0.04, 2500);
    }
  }

  /** Pauza: zastaví všetky zvuky (aj ambient). */
  suspend(): void {
    void this.ctx?.suspend();
  }

  resume(): void {
    void this.ctx?.resume();
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
    if (this.master) this.master.gain.value = muted ? 0 : 0.5;
  }

  private burst(duration: number, freq: number, gain: number, q = 1, delay = 0): void {
    const ctx = this.ctx!;
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    src.playbackRate.value = 0.8 + Math.random() * 0.4;
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = freq;
    filter.Q.value = q;
    const g = ctx.createGain();
    const t = ctx.currentTime + delay;
    g.gain.setValueAtTime(gain, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + duration);
    src.connect(filter).connect(g).connect(this.master!);
    src.start(t, Math.random() * 0.5, duration + 0.05);
  }

  private tone(
    type: OscillatorType,
    from: number,
    to: number,
    duration: number,
    gain: number,
  ): void {
    const ctx = this.ctx!;
    const osc = ctx.createOscillator();
    osc.type = type;
    const t = ctx.currentTime;
    osc.frequency.setValueAtTime(from, t);
    osc.frequency.exponentialRampToValueAtTime(Math.max(20, to), t + duration);
    const g = ctx.createGain();
    g.gain.setValueAtTime(gain, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + duration);
    osc.connect(g).connect(this.master!);
    osc.start(t);
    osc.stop(t + duration + 0.02);
  }

  /** Hlas (výkrik o pomoc): pílový tón cez dva formanty samohlásky „o“. */
  private voice(from: number, to: number, duration: number, gain: number, delay: number): void {
    const ctx = this.ctx!;
    const t = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(from, t);
    osc.frequency.linearRampToValueAtTime(to, t + duration);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(gain, t + 0.04);
    g.gain.setValueAtTime(gain, t + duration * 0.7);
    g.gain.exponentialRampToValueAtTime(0.0001, t + duration);
    for (const [f, q] of [
      [560, 4],
      [900, 5],
    ] as const) {
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = f;
      bp.Q.value = q;
      osc.connect(bp).connect(g);
    }
    g.connect(this.master!);
    osc.start(t);
    osc.stop(t + duration + 0.05);
  }

  /** Temný ambient: dva rozladené nízke tóny a šum vetra. */
  private ambient(): void {
    const ctx = this.ctx!;
    const g = ctx.createGain();
    g.gain.value = 0.06;
    g.connect(this.master!);
    for (const f of [55, 55.7, 82.4]) {
      const osc = ctx.createOscillator();
      osc.type = 'sawtooth';
      osc.frequency.value = f;
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 180;
      osc.connect(lp).connect(g);
      osc.start();
    }
    const wind = ctx.createBufferSource();
    wind.buffer = this.noise;
    wind.loop = true;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 400;
    bp.Q.value = 0.6;
    const wg = ctx.createGain();
    wg.gain.value = 0.5;
    wind.connect(bp).connect(wg).connect(g);
    wind.start();
  }

  /**
   * Výstup umiestnený v priestore okolo hráča: hore na obrazovke je vpredu, vľavo vľavo.
   * Z diaľky je zvuk tichší a dutejší. `null` = nepočuť.
   */
  private from(dx: number, dy: number, reach: number, gain: number): AudioNode | null {
    const ctx = this.ctx!;
    const d = Math.hypot(dx, dy);
    const near = 1 - d / reach;
    if (near <= 0) return null;
    const dull = ctx.createBiquadFilter();
    dull.type = 'lowpass';
    dull.frequency.value = 350 + 5200 * near ** 2;
    const volume = ctx.createGain();
    volume.gain.value = gain * near ** 1.4;
    const place = ctx.createPanner();
    place.panningModel = 'HRTF';
    // Hlasitosť riešime sami, panner určuje len smer. Úplne zblízka je zvuk uprostred.
    place.rolloffFactor = 0;
    const far = Math.max(d, 1);
    place.positionX.value = (dx / far) * Math.min(1, d / 24);
    place.positionZ.value = (dy / far) * Math.min(1, d / 24);
    place.positionY.value = d < 24 ? 0.4 : 0;
    dull.connect(volume).connect(place).connect(this.master!);
    return dull;
  }

  /** Šum cez pásmový filter: dych, šúchanie, dupnutie. */
  private hiss(
    out: AudioNode,
    at: number,
    duration: number,
    freq: number,
    q: number,
    gain: number,
  ): void {
    const ctx = this.ctx!;
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    src.loop = true;
    const band = ctx.createBiquadFilter();
    band.type = 'bandpass';
    band.frequency.value = freq;
    band.Q.value = q;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, at);
    g.gain.linearRampToValueAtTime(gain, at + duration * 0.3);
    g.gain.linearRampToValueAtTime(0.0001, at + duration);
    src.connect(band).connect(g).connect(out);
    src.start(at, Math.random() * 0.8, duration + 0.02);
  }

  /** Hrdelný ston: chrapľavé hlasivky cez dutinu úst, ktorá sa pomaly otvára. */
  private growl(kind: ZombieKind, dx: number, dy: number, gain: number): void {
    const heavy = kind === 'brute' || kind === 'boss';
    const out = this.from(dx, dy, heavy ? 340 : 270, gain * (heavy ? 1.5 : 1.1));
    if (!out) return;
    const ctx = this.ctx!;
    const t = ctx.currentTime;
    const base =
      { walker: 88, runner: 150, brute: 52, exploder: 70, spitter: 118, boss: 42 }[kind] *
      (0.88 + Math.random() * 0.26);
    const long = kind === 'runner' ? 0.5 + Math.random() * 0.4 : 1 + Math.random() * 1.1;
    const cords = ctx.createOscillator();
    cords.type = 'sawtooth';
    cords.frequency.setValueAtTime(base * 0.85, t);
    cords.frequency.linearRampToValueAtTime(base * (1.1 + Math.random() * 0.25), t + long * 0.35);
    cords.frequency.linearRampToValueAtTime(base * 0.68, t + long);
    // Chrapot: hlas sa nepravidelne trhá.
    const rasp = ctx.createGain();
    rasp.gain.value = 0.5;
    const rattle = ctx.createOscillator();
    rattle.type = 'square';
    rattle.frequency.setValueAtTime(19 + Math.random() * 14, t);
    rattle.frequency.linearRampToValueAtTime(11 + Math.random() * 8, t + long);
    const depth = ctx.createGain();
    depth.gain.value = 0.42;
    rattle.connect(depth).connect(rasp.gain);
    cords.connect(rasp);
    const mouth = ctx.createGain();
    mouth.gain.setValueAtTime(0.0001, t);
    mouth.gain.linearRampToValueAtTime(0.55, t + long * 0.25);
    mouth.gain.linearRampToValueAtTime(0.0001, t + long);
    for (const [from, to, q] of [
      [310, 520, 5],
      [780, 1050, 7],
      [2300, 2150, 9],
    ] as const) {
      const formant = ctx.createBiquadFilter();
      formant.type = 'bandpass';
      formant.frequency.setValueAtTime(from, t);
      formant.frequency.linearRampToValueAtTime(to, t + long * 0.4);
      formant.frequency.linearRampToValueAtTime(from * 0.9, t + long);
      formant.Q.value = q;
      rasp.connect(formant).connect(mouth);
    }
    mouth.connect(out);
    this.hiss(out, t, long, kind === 'spitter' ? 2600 : 1300, 1.2, 0.09);
    cords.start(t);
    rattle.start(t);
    cords.stop(t + long + 0.05);
    rattle.stop(t + long + 0.05);
  }

  /** Dych: nádych a dlhší chrčivý výdych. */
  private breath(kind: ZombieKind, dx: number, dy: number): void {
    const out = this.from(dx, dy, 170, 0.8);
    if (!out) return;
    const t = this.ctx!.currentTime;
    const deep = kind === 'brute' || kind === 'boss' ? 0.55 : 1;
    this.hiss(out, t, 0.55, 1500 * deep, 2.5, 0.12);
    this.hiss(out, t + 0.7, 0.95, 800 * deep, 2.2, 0.2);
    for (let i = 0; i < 6; i++)
      this.hiss(out, t + 0.8 + i * 0.09 + Math.random() * 0.05, 0.035, 520 * deep, 6, 0.3);
  }

  private footstep(kind: ZombieKind, dx: number, dy: number, odd: boolean): void {
    const heavy = kind === 'brute' || kind === 'boss';
    const out = this.from(dx, dy, heavy ? 230 : 140, heavy ? 1.6 : 0.6);
    if (!out) return;
    const t = this.ctx!.currentTime;
    // Chodec jednu nohu vlečie, bežec cupká, obor dupe.
    if (kind === 'walker' && odd) this.hiss(out, t, 0.34, 950, 0.8, 0.22);
    else this.hiss(out, t, heavy ? 0.16 : 0.07, heavy ? 85 : 210, 1.2, heavy ? 1.5 : 0.8);
  }

  /** Vzdialené mesto: zavýjanie, plech, pád skla. Zakaždým odinakiaľ. */
  private faraway(): void {
    const a = Math.random() * Math.PI * 2;
    const [dx, dy] = [Math.cos(a) * 150, Math.sin(a) * 150];
    const pick = Math.random();
    if (pick < 0.45) return this.growl(Math.random() < 0.5 ? 'walker' : 'brute', dx, dy, 0.8);
    const out = this.from(dx, dy, 420, 0.5);
    if (!out) return;
    const t = this.ctx!.currentTime;
    if (pick < 0.75)
      for (const f of [173, 291, 437, 618])
        this.hiss(out, t, 1.1 + Math.random() * 0.5, f * (0.9 + Math.random() * 0.2), 45, 1.3);
    else
      for (let i = 0; i < 7; i++)
        this.hiss(
          out,
          t + i * 0.05 + Math.random() * 0.06,
          0.07,
          2600 + Math.random() * 2800,
          14,
          0.7,
        );
  }

  /**
   * Zvuky z tmy, volá sa každú snímku hry: kroky, dych a stony najbližších zombie podľa smeru,
   * odkiaľ idú. Falošný mŕtvy mlčí, nesmie sa prezradiť.
   */
  night(
    zombies: readonly Zombie[],
    player: { x: number; y: number; step: number; sneaking: boolean },
    dt: number,
  ): void {
    if (!this.ctx || this.muted) return;
    const near = zombies
      .filter((z) => z.hp > 0 && z.state !== 'lying')
      .map((z) => ({ z, dx: z.x - player.x, dy: z.y - player.y }))
      .map((one) => ({ ...one, d: Math.hypot(one.dx, one.dy) }))
      .filter(({ d }) => d < 260)
      .sort((a, b) => a.d - b.d)
      .slice(0, 6);
    for (const { z, dx, dy, d } of near) {
      // Krok v 3D je pomalší než fáza pixelovej animácie, zvuk ide podľa neho.
      const walked = Math.floor(z.step * 0.6);
      let one = this.voices.get(z.id);
      if (!one) this.voices.set(z.id, (one = { wait: 0.6 + Math.random() * 4, step: walked }));
      if (walked !== one.step) {
        one.step = walked;
        if (!z.crawl) this.footstep(z.kind, dx, dy, walked % 2 !== 0);
      }
      if ((one.wait -= dt) > 0) continue;
      // Kto o hráčovi vie, ozýva sa častejšie; v dave každý menej, aby nevznikol hluk.
      one.wait = ((z.aware ? 2.4 : 4.5) + Math.random() * 5) * (0.7 + near.length * 0.18);
      if (d < 130 && Math.random() < 0.55) this.breath(z.kind, dx, dy);
      else this.growl(z.kind, dx, dy, z.aware ? 1 : 0.65);
    }
    if (this.voices.size > 200) this.voices.clear();
    // Vlastné kroky sú tiché, pri plížení ich nepočuť.
    const own = Math.floor(player.step * 0.47);
    if (own !== this.ownStep) {
      this.ownStep = own;
      if (!player.sneaking) this.hiss(this.master!, this.ctx.currentTime, 0.06, 260, 1, 0.1);
    }
    if ((this.distant -= dt) <= 0) {
      this.distant = 11 + Math.random() * 16;
      if (!near.length || near[0]!.d > 110) this.faraway();
    }
  }

  /** Tlkot srdca pri nízkom zdraví (dva tlmené údery). */
  heartbeat(): void {
    if (!this.ctx || this.muted) return;
    this.tone('sine', 70, 40, 0.12, 0.35);
    setTimeout(() => this.tone('sine', 60, 35, 0.14, 0.28), 170);
  }

  play(events: GameEvent[], listener: { x: number; y: number }): void {
    if (!this.ctx || this.muted) return;
    for (const e of events) {
      switch (e.type) {
        case 'shot':
          if (e.weapon === 'shotgun') {
            this.burst(0.35, 1800, 0.9, 0.7);
            this.tone('sine', 120, 40, 0.25, 0.5);
          } else if (e.weapon === 'smg') this.burst(0.07, 3000, 0.35);
          else {
            this.burst(0.14, 2600, 0.55);
            this.tone('square', 220, 60, 0.06, 0.08);
          }
          break;
        case 'hit':
          this.burst(0.06, 600, 0.25, 2);
          break;
        case 'kill':
          this.burst(0.18, 400, 0.35, 3);
          this.tone('sawtooth', 160, 60, 0.2, 0.08);
          break;
        case 'hurt':
          this.tone('square', 180, 80, 0.18, 0.18);
          this.burst(0.12, 900, 0.3);
          break;
        case 'groan':
          this.growl(e.kind, e.x - listener.x, e.y - listener.y, 1);
          break;
        case 'pickup':
          this.tone('square', 520, 880, 0.12, 0.12);
          break;
        case 'swing':
          // Švih vzduchom, pri zásahu tupý úder.
          this.burst(0.09, 1400, 0.18, 1.5);
          if (e.hit) this.tone('sine', 140, 50, 0.12, 0.35);
          break;
        case 'dismember':
          this.burst(0.22, 500, 0.4, 3);
          this.tone('sawtooth', 120, 50, 0.25, 0.1);
          break;
        case 'takedown':
          this.tone('sine', 90, 40, 0.2, 0.4);
          break;
        case 'light':
          this.tone('square', e.on ? 1400 : 900, e.on ? 1400 : 900, 0.02, 0.06);
          break;
        case 'focus':
          this.tone('sine', 2200, 500, 0.28, 0.12);
          this.burst(0.05, 5000, 0.12);
          break;
        case 'batteryLow':
          this.tone('square', 660, 660, 0.06, 0.06);
          setTimeout(() => this.tone('square', 520, 520, 0.08, 0.06), 120);
          break;
        case 'horde':
          // Rev hordy: nízky hukot a šum.
          this.tone('sawtooth', 90, 45, 1.4, 0.25);
          this.tone('sawtooth', 70, 38, 1.6, 0.18);
          this.burst(1.2, 260, 0.25, 1, 0.1);
          break;
        case 'gate':
          // Kovové zabuchnutie / zaškrípanie mreží.
          this.tone('square', e.open ? 300 : 140, e.open ? 520 : 70, 0.25, 0.12);
          this.burst(0.2, 1200, 0.3, 4);
          break;
        case 'cleared':
          this.tone('square', 392, 392, 0.12, 0.1);
          setTimeout(() => this.ctx && this.tone('square', 523, 523, 0.2, 0.1), 130);
          break;
        case 'levelComplete':
          this.tone('square', 392, 784, 0.6, 0.12);
          this.burst(1.5, 300, 0.2, 2);
          break;
        case 'explode':
          this.burst(0.8, 500, 1.0, 0.8);
          this.tone('sine', 90, 30, 0.6, 0.6);
          break;
        case 'spit':
          this.burst(0.12, 1800, 0.18, 6);
          break;
        case 'splash':
          this.burst(0.1, 900, 0.12, 3);
          break;
        case 'boss':
          this.tone('sawtooth', 70, 35, 2.2, 0.4);
          this.tone('square', 55, 30, 2.4, 0.2);
          break;
        case 'bossWindup':
          this.tone('sawtooth', 60, 140, 0.6, 0.3);
          break;
        case 'bossStun':
          this.burst(0.4, 400, 0.7, 1);
          break;
        case 'twitch': {
          // Tiché mľasknutie / lupnutie kĺbu — počuť len zblízka.
          const d = Math.hypot(e.x - listener.x, e.y - listener.y);
          const vol = Math.max(0, 1 - d / 150) * 0.14;
          if (vol > 0.01) this.burst(0.05, 700, vol, 5);
          break;
        }
        case 'dig': {
          // Zem duní a praská, hlina sa sype.
          const out = this.from(e.x - listener.x, e.y - listener.y, 260, 1.4);
          if (!out) break;
          const t = this.ctx.currentTime;
          this.hiss(out, t, 0.7, 75, 1.2, 1.4);
          for (let i = 0; i < 9; i++)
            this.hiss(
              out,
              t + i * 0.17 + Math.random() * 0.1,
              0.16,
              500 + Math.random() * 900,
              1,
              0.35,
            );
          this.growl('walker', e.x - listener.x, e.y - listener.y, 0.9);
          break;
        }
        case 'lurkerRise':
          // Chrčivý výkrik zozadu.
          this.tone('sawtooth', 320, 110, 0.55, 0.32);
          this.tone('square', 250, 90, 0.5, 0.12);
          this.burst(0.3, 1400, 0.3, 2);
          break;
        case 'powerFlicker':
          // Bzučanie a praskanie preťaženého vedenia.
          this.tone('square', 100, 96, 1.2, 0.05);
          this.burst(0.08, 3000, 0.2, 2);
          this.burst(0.06, 3000, 0.18, 2, 0.45);
          this.burst(0.1, 3000, 0.22, 2, 0.9);
          break;
        case 'blackout':
          // Zhasnutie: tupé cvaknutie a dobiehajúci hukot.
          this.burst(0.25, 220, 0.6, 1);
          this.tone('sine', 120, 30, 0.9, 0.35);
          break;
        case 'scream': {
          // Vzdialený ľudský krik v tme.
          const d = Math.hypot(e.x - listener.x, e.y - listener.y);
          const vol = 0.22 * Math.max(0.35, 1 - d / 400);
          this.tone('sawtooth', 880, 520, 1.1, vol);
          this.tone('triangle', 1180, 640, 1.0, vol * 0.6);
          break;
        }
        case 'powerBack':
          this.tone('sine', 50, 110, 0.7, 0.2);
          this.burst(0.08, 3000, 0.15, 2);
          break;
        case 'alarm': {
          // Autoalarm: striedavé húkanie dvoch tónov počas celého trvania.
          const ctx = this.ctx;
          const t0 = ctx.currentTime;
          const osc = ctx.createOscillator();
          osc.type = 'square';
          const gain = ctx.createGain();
          const d = Math.hypot(e.x - listener.x, e.y - listener.y);
          const vol = 0.06 * Math.max(0.4, 1 - d / 300);
          gain.gain.setValueAtTime(vol, t0);
          gain.gain.setValueAtTime(vol, t0 + ALARM_TIME - 0.3);
          gain.gain.linearRampToValueAtTime(0.0001, t0 + ALARM_TIME);
          for (let k = 0; k < ALARM_TIME / 0.3; k++)
            osc.frequency.setValueAtTime(k % 2 ? 1040 : 760, t0 + k * 0.3);
          const lp = ctx.createBiquadFilter();
          lp.type = 'lowpass';
          lp.frequency.value = 2400;
          osc.connect(lp).connect(gain).connect(this.master!);
          osc.start(t0);
          osc.stop(t0 + ALARM_TIME + 0.1);
          const key = Math.round(e.x) * 4096 + Math.round(e.y);
          this.sirens.set(key, { osc, gain });
          osc.onended = () => this.sirens.delete(key);
          break;
        }
        case 'alarmEnd':
        case 'respawn':
          if (e.type === 'respawn')
            for (const siren of this.sirens.values()) {
              siren.gain.gain.cancelScheduledValues(this.ctx.currentTime);
              siren.gain.gain.setTargetAtTime(0.0001, this.ctx.currentTime, 0.05);
            }
          break;
        case 'survivorCall': {
          // „Pomóóc!“ — hlas cez formantový filter, tichší z diaľky.
          const d = Math.hypot(e.x - listener.x, e.y - listener.y);
          const vol = 0.2 * Math.max(0.4, 1 - d / 220);
          this.voice(330, 420, 0.22, vol, 0);
          this.voice(420, 300, 0.5, vol, 0.24);
          break;
        }
        case 'survivorGift':
          for (let k = 0; k < 3; k++) this.burst(0.1, 320, 0.45, 1, 0.25 + k * 0.16);
          this.voice(380, 300, 0.4, 0.12, 0);
          break;
        case 'survivorTrap':
          // Rozbité sklo, výkrik a hrdelný ston zombie v byte.
          this.burst(0.5, 7000, 0.6, 0.5);
          this.burst(0.25, 4500, 0.4, 1, 0.12);
          this.voice(600, 900, 0.5, 0.18, 0.05);
          this.tone('sawtooth', 140, 70, 1.3, 0.25);
          break;
        case 'grab':
          this.tone('square', 150, 60, 0.3, 0.2);
          this.burst(0.15, 600, 0.35, 2);
          break;
        case 'died':
          this.tone('sawtooth', 220, 50, 1.2, 0.25);
          break;
        case 'gameover':
          this.tone('sawtooth', 200, 30, 1.8, 0.3);
          break;
        default:
      }
    }
  }
}
