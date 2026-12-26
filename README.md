# Dead Pixels

Zombie strieľačka zhora pre prehliadač, inšpirovaná hrou Dead Nation. Mesto padlo, je noc
a zostala ti baterka. Kužeľ svetla vrhá tiene od budov a áut, z tmy prichádzajú vlny zombie.
Hrá sa na počítači aj na mobile. Mesto je v 3D a obrazovky medzi hraním sú kreslené ako komiks,
pôvodná pixelová grafika sa dá zapnúť v menu alebo klávesom T.

TypeScript · Vite · Three.js · PixiJS 8 · Vitest

**Hrať online:** https://darangonaut.github.io/dead-pixels/

![Úvodná obrazovka](docs/screenshots/title.jpg)

| Horda v kuželi baterky                | Nemocnica sv. Anny                            |
| ------------------------------------- | --------------------------------------------- |
| ![Horda](docs/screenshots/action.jpg) | ![Nemocnica](docs/screenshots/hospital.jpg)   |
| **Metro**                             | **Obchod medzi úrovňami**                     |
| ![Metro](docs/screenshots/metro.jpg)  | ![Obchod](docs/screenshots/shop.jpg)          |
| **Útek vrtuľníkom (10. úroveň)**      | **Mobil (dve dotykové páčky)**                |
| ![Výhra](docs/screenshots/heli.jpg)   | ![Hra na mobile](docs/screenshots/mobile.jpg) |

## Spustenie

```sh
npm install
npm run dev     # http://localhost:5173
```

Nasadenie na GitHub Pages: `npm run deploy:pages` (vetva `gh-pages`).

## Ovládanie

| Akcia    | Počítač                 | Mobil (na šírku)           |
| -------- | ----------------------- | -------------------------- |
| Pohyb    | WASD / šípky            | ľavý palec (páčka)         |
| Plíženie | Shift                   | ľavá páčka len jemne       |
| Mierenie | myš                     | pravý palec (páčka)        |
| Streľba  | ľavé tlačidlo / medzera | pravá páčka vychýlená viac |
| Zbraň    | 1–5, koliesko, Q / E    | tlačidlo ⇄                 |
| Granát   | G / pravé tlačidlo      | tlačidlo 💣                |
| Baterka  | F                       | tlačidlo 🔦                |
| Oslepiť  | V / stredné tlačidlo    | tlačidlo ✦                 |
| Zvuk     | M                       | tlačidlo ♪                 |
| Pauza    | Esc / P                 | tlačidlo ❚❚                |
| Grafika  | T (3D / pixely)         | v menu a v pauze           |

## Hra

- Úroveň je cesta cez 6–12 úsekov (ulica, ulička, parkovisko, park, sklad, námestie)
  pospájaných bránami — od havarovaného auta k evakuačnému heliportu. Každá ďalšia úroveň je
  dlhšia a ťažšia, zbrane, náboje a skóre sa prenášajú.
- V úsekoch: **horda** (brána za tebou sa zavrie, ďalej sa dá až po vyčistení), túlavé zombie,
  ktoré si ťa všimnú, keď ťa uvidia alebo začujú streľbu, a pokojné úseky so zásobami.
- Kontrolné body: po smrti začneš na začiatku úseku. 3 životy, +1 za každú dokončenú úroveň.
  Šípka pri hráčovi ukazuje smer k ďalším dverám.
- Zbrane: pajcer a pištoľ (oboje bez nábojov), brokovnica, samopal a plameňomet (zapáli zombie).
  Granáty (G / pravé tlačidlo, na mobile 💣) a červené výbušné sudy — výbuch zraní hordu
  a reťazovo odpáli ďalšie sudy.
- Obchod po každej úrovni: za peniaze zo zombie a z úsekov kúpiš zbrane, náboje, granáty,
  batérie a vylepšenia (sila zbraní, baterka, vesta, topánky). Vľavo stojí hrdina, kúpenú vestu má
  na sebe. Prejdením na položku uvidíš náhľad, ako sa zmení, aj o koľko stúpnu jeho parametre.
- Postup sa ukladá na začiatku každej úrovne — na úvodnej obrazovke **Pokračovať**.
- Dynamická hudba: pokojný ambient, pri horde bicie, pri bossovi ešte rýchlejšie.
- Štvrte: úrovne 1–3 centrum mesta, 4–6 nemocnica (oddelenia, hala, chodby, sanitky),
  7–9 metro (nástupištia, tunely, vestibul), 10 vojenská základňa. Na 10. úrovni čaká na
  heliporte vrtuľník — útek z mesta je koniec príbehu, potom sa dá pokračovať v nekonečnom režime.
- Zombie: chodci, rýchli bežci, obri, nafúknuté (vybuchnú pri hráčovi aj po zastrelení — zrania
  aj ostatné zombie), pľujúce (držia si odstup a pľujú kyselinu) a boss Mäsiar na 5. a 10. úrovni
  (rozbehne sa za hráčom; keď narazí do steny, je omráčený).
- Tma: baterka, lampy (niektoré blikajú alebo nesvietia) a záblesky výstrelov.
- Krv a mŕtvoly zostávajú na zemi. Mŕtvola po zásahu odkĺzne, kúsky odletia.
- Pocit zo zásahov: zasiahnutá zombie blikne nabielo, kamera trhne pri spätnom ráze,
  pri zabití obra, bossa, výbuchu či tichom zneškodnení svet na okamih zamrzne. Silný
  zásah občas chodcovi alebo bežcovi odtrhne nohy — plazí sa ďalej, pomaly, ale stále hryzie.
- Pri nízkom zdraví pulzujú okraje obrazovky a bije srdce.

## Denné mesto

Na úvodnej obrazovke **Denné mesto**: každý deň jedno mesto, pre všetkých hráčov rovnaké
(semienko z dátumu), s mutáciou dňa — bez prúdu, bežci, nedostatok alebo obri. Pevná výbava,
dva životy a **jeden pokus**: započíta sa hneď po štarte. Za dosiahnutie heliportu je bonus.
Výsledky sa ukladajú do histórie (posledné dni, najlepšie skóre, séria dní po sebe)
a výsledok sa dá skopírovať a poslať ďalej. Uložený postup kampane sa nemení.

## Ticho a tma

- **Hluk:** každá zbraň má hlasitosť. Kruh po výstrele ukazuje, kam až ho počuť: zombie blízko
  hneď zbystria, vzdialenejšie prídu miesto preskúmať. Pištoľ je počuť na pol ulice,
  brokovnicu takmer všade a výbuch ešte ďalej. Obyčajné kroky počuť aj cez stenu, plíženie
  (polovičná rýchlosť) je tiché.
- **Pajcer** (1) je tichý a nič netušiacu zombie zloží jedným úderom zozadu (obra a bossa
  len poriadne zraní).
- **Baterka sa vybíja.** Batérie sa dajú nájsť v úsekoch, padajú zo zombie, dá ti ich
  preživší a dajú sa kúpiť v obchode. Slabá baterka bliká, svieti kratšie a užšie, vybitá
  už len slabo žeraví.
  Vypnutá baterka šetrí batériu a skrýva ťa: svetlo do tváre zombie zbadá zďaleka, v tme
  a pri plížení ťa uvidí až zblízka.
- **Sústredený lúč** (V): krátky ostrý záblesk do úzkeho kužeľa oslepí zombie na necelé
  dve sekundy (bossa na chvíľu a preruší mu nádych). Stojí kus batérie a chvíľu sa dobíja.

## Prekvapenia

Mesto nie je len o hordách. V tichých úsekoch číhajú chvíle, ktoré prídu nečakane, ale vždy
s férovým varovaním:

- **Falošný mŕtvy** — nie každá mŕtvola pri ceste je mŕtva. Keď sa šklbne, radšej ju obíď
  s baterkou na nej: kto sa jej otočí chrbtom, toho schmatne zozadu. Výstrel ju prebudí hneď.
- **Výpadok prúdu** — lampy zablikajú a zhasnú, z tmy sa ozve krik, brány sa zabuchnú
  a príde horda. Svieti len baterka, kým úsek nevyčistíš a prúd sa nevráti.
- **Zombie zo zeme** — z rozhrabanej zeme sa pri tebe pomaly vyhrabe niekoľko zombie naraz.
- **Alarm auta** — zásah auta (výstrel, granát, sud) roztrúbi alarm: auto bliká, zbiehajú sa
  zombie z okolia a idú k nemu. Dá sa to využiť aj ako návnada na odlákanie hordy.
- **Preživší v okne** — osvetlené okno a niekto, kto volá o pomoc. Väčšinou ti hodí lekárničku
  a náboje… ale niekedy je to pasca a z bytu za ním sa vyvalí skupina zombie.

## Vývoj

`npm run typecheck && npm run lint && npm test` — logika hry (`src/game/`) je čistý TypeScript
bez grafiky a dá sa testovať vo Vitest. `?debug` sprístupní hru v konzole (`window.__dp`).

Štruktúra: `src/game/` (mapa, kolízie, viditeľnosť, cesty hordy, zbrane, vlny), `src/render/`
(PixiJS, pixel art kreslený v kóde, tma so svetlami), `src/render3d/`
(Three.js, mesto a postavy modelované v kóde, kreslené obrazovky), `src/input/` (myš, klávesnica, dotykové
páčky), `src/audio/` (zvuky z Web Audio), `src/ui/` (texty, logo).
