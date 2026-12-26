import type { GameEvent } from '@/game/game';

/** Zobrazenie hry. Pixelové (PixiJS) aj priestorové (Three.js) sa dajú vymeniť počas hrania. */
export interface View {
  /** Zastavenie hry pri silnom zásahu (s) — slučka v main.ts počas neho nesimuluje. */
  freeze: number;
  init(host: HTMLElement): Promise<void>;
  handle(events: GameEvent[]): void;
  render(dt: number): void;
  /** Bod obrazovky (CSS px) → svetové súradnice. */
  screenToWorld(sx: number, sy: number): { x: number; y: number };
  destroy(): void;
}
