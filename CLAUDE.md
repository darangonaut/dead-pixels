# Dead Pixels

- `src/game/` je čistá logika bez PixiJS a DOM (vynútené ESLintom) — testy vo `tests/`.
- Pixel art sa kreslí v kóde (`src/render/sprites.ts`, `PixelCanvas`), žiadne obrázky.
- Vetva `lowpoly`: skúšobné 3D zobrazenie v `src/render3d/` (Three.js) popri pixelovom. Obe spĺňajú `View`
  z `src/render/view.ts`, prepína sa v menu, v pauze alebo klávesom T. Modely sú len z tvarov v kóde: mesto skladá
  `kit.ts`, postavy modeluje `body.ts` z kapsúl (`Blob`) a ohýba ich kostra vo `figures.ts`.
  Mesto: `city.ts` prejde políčka, domy stavia `buildings.ts` (steny `shell.ts`), zem `ground.ts`, povrchy kreslí shader
  v `surface.ts`, veci na políčkach sú v `props.ts`, `crates.ts` a `car.ts`. Vzhľad závisí len od `cellNoise`.
  Zbrane, predmety a ikony obchodu sú v `gear.ts`, oheň a dym vo `fire.ts`, krv v `gore.ts`, stopy a značky v `marks.ts`.
  `pace.ts` pri pomalých snímkach zníži rozlíšenie. Úvod, obchod, smrť aj výhru kreslí `stage.ts`,
  písmo a rozloženie 3D verzie je v `src/solid.css` pod `body.solid`; pixelová verzia ostáva bez zmeny.
  Chôdzu počíta `Figure.stride` zo skutočného posunu: nohy idú, kam ide postava, trup ostáva na mušku.
- Obchod medzi úrovňami prekresľuje `ink.ts` ako komiks (scéna s `inked`). Hrdina je v ňom ilustrácia
  (`src/assets/hero.webp`, s vestou `hero-vest.webp`): postava z tvarov v kóde zblízka vyzerala zle.
  `?debug&shop` otvorí obchod rovno, bez hrania úrovne.
- Úvod, denné mesto, smrť a výhra sú kresby v `painting.ts` (`street.webp` + `back.webp`, `plan.webp`, `over.webp`,
  `dawn.webp` + `heli.webp`),
  shader im pridáva baterku za myšou, dážď, oheň, hmlu a listy vrtuľníka. `street.webp` je zámerne svetlá, tmu robí
  až shader. Na `back.webp` je ľavá ruka nakreslená zle, preto ju záber na úvode nesmie ukázať.
  `?debug&victory` otvorí výhru rovno.
  Iné obrázky v hre nie sú. Kreslí ich Codex (`codex exec`, predloha `hero.webp`), je to vlastná postava, nie Rick ani Negan.
  Pri hraní ostáva hrdina z kódu.
- Zvuky z tmy (`Sound.night`) hrajú podľa smeru. Falošný mŕtvy (`lying`) musí mlčať, inak sa prezradí.
- Hroby (`graves`): z rozhrabanej zeme sa pri hráčovi vyhrabú pomalé zombie (`digging`, `stiff`). Vopred vidno len
  prvú kopu, ostatné sa otvoria až pri vyhrabávaní, inak by prekvapenie prezradili. Majú vlastnú náhodu.
- Texty rozhrania len cez `t()` z `src/ui/i18n.ts` (slovenčina a angličtina).
- Primárne pre počítač (myš + klávesnica): novinky ladiť a overovať na PC. Mobilné ovládanie
  zostáva, ale ďalej sa neladí ani netestuje.
- Overenie: `npm run typecheck && npm run lint && npm test`.
