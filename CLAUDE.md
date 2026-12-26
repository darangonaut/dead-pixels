# Dead Pixels

- `src/game/` je čistá logika bez PixiJS a DOM (vynútené ESLintom) — testy vo `tests/`.
- Pixel art sa kreslí v kóde (`src/render/sprites.ts`, `PixelCanvas`), žiadne obrázky.
- Vetva `lowpoly`: skúšobné 3D zobrazenie v `src/render3d/` (Three.js) popri pixelovom. Obe spĺňajú `View`
  z `src/render/view.ts`, prepína sa v menu, v pauze alebo klávesom T. Modely sú len z tvarov v kóde: mesto skladá
  `kit.ts`, postavy modeluje `body.ts` z kapsúl (`Blob`) a ohýba ich kostra vo `figures.ts`.
- Texty rozhrania len cez `t()` z `src/ui/i18n.ts` (slovenčina a angličtina).
- Primárne pre počítač (myš + klávesnica): novinky ladiť a overovať na PC. Mobilné ovládanie
  zostáva, ale ďalej sa neladí ani netestuje.
- Overenie: `npm run typecheck && npm run lint && npm test`.
