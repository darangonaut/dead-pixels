# Dead Pixels

- `src/game/` je čistá logika bez PixiJS a DOM (vynútené ESLintom) — testy vo `tests/`.
- Pixel art sa kreslí v kóde (`src/render/sprites.ts`, `PixelCanvas`), bez obrázkov.
- Predvolené je 3D zobrazenie v `src/render3d/` (Three.js), pixelové ostáva popri ňom. Obe spĺňajú `View`
  z `src/render/view.ts`, prepína sa v menu, v pauze alebo klávesom T. Modely sú len z tvarov v kóde: mesto skladá
  `kit.ts`, postavy modeluje `body.ts` z kapsúl (`Blob`) a ohýba ich kostra vo `figures.ts`.
  Mesto: `city.ts` prejde políčka, domy stavia `buildings.ts` (steny `shell.ts`), zem `ground.ts`, povrchy kreslí shader
  v `surface.ts`, veci na políčkach sú v `props.ts`, `crates.ts` a `car.ts`. Vzhľad závisí len od `cellNoise`.
  Zbrane, predmety a ikony obchodu sú v `gear.ts`, oheň a dym vo `fire.ts`, krv v `gore.ts`, stopy a značky v `marks.ts`.
  `pace.ts` pri pomalých snímkach zníži rozlíšenie. Úvod, obchod, smrť aj výhru kreslí `stage.ts`,
  písmo a rozloženie 3D verzie je v `src/solid.css` pod `body.solid`; pixelová verzia ostáva bez zmeny.
  Chôdzu počíta `Figure.stride` zo skutočného posunu: nohy idú, kam ide postava, trup ostáva na mušku.
- Všetky obrazovky mimo hrania sú kresby (`src/assets/*.webp`), skladá ich `painting.ts`: úvod (`street` + `back`),
  denné mesto (`plan`), obchod (`room` + `passer` + `hero`, s vestou `hero-vest`), pauza (`rest`), smrť (`over`),
  výhra (`dawn` + `heli`). Shader im pridáva baterku za myšou, dážď, oheň, hmlu, tieň hrdinu a listy vrtuľníka.
  Miesta svetiel a okien sú v shaderi zapísané ako súradnice kresby: nový obrázok znamená ich premerať.
  `street` je zámerne svetlá, tmu robí až shader. Na `back` je ľavá ruka nakreslená zle, záber ju nesmie ukázať.
- Kreslí ich Codex (`codex exec`, predloha `hero.webp`), je to vlastná postava, nie Rick ani Negan. Na každej kresbe
  skontroluj ruky. Zbrane samostatne filter odmieta, preto sú ikony tovaru z 3D modelov cez komiksový filter `ink.ts`.
  Pri hraní ostáva hrdina z kódu. `?debug&shop` a `?debug&victory` otvoria obrazovku rovno.
- Zvuky z tmy (`Sound.night`) hrajú podľa smeru. Falošný mŕtvy (`lying`) musí mlčať, inak sa prezradí.
- Hroby (`graves`): z rozhrabanej zeme sa pri hráčovi vyhrabú pomalé zombie (`digging`, `stiff`). Vopred vidno len
  prvú kopu, ostatné sa otvoria až pri vyhrabávaní, inak by prekvapenie prezradili. Majú vlastnú náhodu.
- Texty rozhrania len cez `t()` z `src/ui/i18n.ts` (slovenčina a angličtina).
- Primárne pre počítač (myš + klávesnica): novinky ladiť a overovať na PC. Mobilné ovládanie
  zostáva, ale ďalej sa neladí ani netestuje.
- Verejná hra: https://darangonaut.github.io/dead-pixels/ (`npm run deploy:pages`, vetva `gh-pages`).
- Overenie: `npm run typecheck && npm run lint && npm test`.
