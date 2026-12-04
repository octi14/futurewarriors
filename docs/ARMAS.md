# Catálogo de armas

Fuente: `src/shared/types.ts`, `gear.ts`, `rarityGates.ts`, `swords.ts`.  
Rareza de loot 1–8: vulgar, common, regular, uncommon, rare, exceptional, epic, legendary. (Mítico = 9, no entra en `pickRarity`.)  
Sin arma equipada: **puños** (no es ítem).

## Espadas (`kind: sword`)

| Código | Nombre | Rareza |
|--------|--------|--------|
| `straight` | Espada | 4–8 |
| `curved` | Cimitarra | 4–6 |
| `foil` | Florete | 3–5 |
| `wide` | Mandoble | 6–8 |
| `katana` | Katana | 5–8 |
| `saber` | Sable | 6–8 |

## Daga (`kind: dagger`)

| Ítem | Rareza |
|------|--------|
| Daga / puñal (ítem propio, no espada corta) | 3–5 |

## Hachas (`kind: axe`)

| Código | Nombre | Rareza |
|--------|--------|--------|
| `bearded` | Hacha de barba | 5–8 |
| `broad` | Hacha ancha | 4–7 |
| `double` | Hacha doble | 5–8 |
| (hacha chica) | misma cabeza, tamaño reducido | según cabeza |

## Contundentes / improvisadas (`kind: club`)

| Código | Nombre | Rareza |
|--------|--------|--------|
| `stick` | Palo | 2–4 | --glb
| `bat` | Bate | 2–4 | --glb
| `pan` | Sartén | 1–2 | --glb
| `pipe` | Caño | 2–4 | --glb
| `scissors` | Tijeras | 1–2 | --glb
| `pruningShears` | Tijeras de podar | 2–5 | --glb
| `crowbar` | Palanca | 3–4 | --glb
| `nunchaku` | Nunchaku | 4–6 | --glb
| `cleaver` | Cuchilla de cocina | 2–5 | --glb
| `umbrella` | Paraguas | 1–3 | --glb
| `bottle` | Botella de vidrio | 1–3 | --glb
| `extinguisher` | Matafuegos | 3–6 | --glb
| `rollingPin` | Palo de amasar | 1–4 | --glb
| `chain` | Cadena | 2–5 | --glb
| `skateboard` | Tabla de skate | 2–5 | --glb
| `golf` | Palo de golf | 3–6 | --glb
| `racket` | Raqueta de tenis | 2–5 | --glb
| `hammer` | Martillo | 3–6 | --glb
| `wrench` | Llave | 2–5 | --glb
| `machete` | Machete | 3–6 | --glb
| `pickaxe` | Pico | 4–7 | --glb
| `shovel` | Pala | 3–6 | --glb
| `bone` | Hueso | 4–7 | --glb
| `selfie` | Palo de selfie | 1–3 | --glb
| `gpu` | GeForce RTX 5090 | 7–8 | --glb
| `barreta` | Barreta | 3–6 | --glb
| `rake` | Rastrillo | 2–5 | --glb
| `o2tank` | Tubo de oxígeno | 4–7 | --glb
| `anchor` | Ancla | 5–8 | --glb
| `cricket` | Bate de cricket | 2–5 | --glb
| `morningstar` | Estrella del alba | 5–8 | --glb
| `whip` | Látigo | 5–8 | --glb
| `flyswatter` | Matamoscas | 1–3 | --glb
| `guitar` | Guitarra | 2–5 | --glb
| `cable` | Cable | 2–5 | --glb
| `aerosol` | Aerosol | 2–5 | --glb
| `torch` | Soplete | 4–6 | --glb
| `ham` | Pata de jamón | 1–4 | --glb
| `plank` | Machimbre | 1–4 | --glb
| `plasticBottle` | Botella de plástico | 1–2 | --glb
| `plasticKnife` | Cuchillo de plástico | 1–2 | --glb
| `insecticide` | Insecticida | 1–3 | --glb
| `nailbat` | Palo con clavos | 2–4 | --glb

## Arrojadizas (`kind: throw`)

| Código | Nombre | Rareza |
|--------|--------|--------|
| `slingshot` | Gomera / resortera | 1–1 | --glb
| `throwingDagger` | Puñal arrojadizo / kunai | 3–5 | --glb
| `throwingAxe` | Hacha arrojadiza / francisca | 3–6 |
| `boleadora` | Boleadora | 3–6 | --glb
| `shuriken` | Shuriken | 4–7 | --glb
| `javelin` | Jabalina / venablo | 4–7 | --glb
| `molotov` | Molotov | 2–3 | --glb
| `tearGas` | Gas lacrimógeno | 3–4 | --glb
| `bazooka` | Bazuca | 8–8 | --glb
| `frisbee` | Frisbee | 1–2 | --glb

## Distancia (`kind: bow` / `crossbow`)

| Código | Nombre | Rareza |
|--------|--------|--------|
| `bow` | Arco | 5–8 | --glb
| `crossbow` | Ballesta | 6–8 | --glb

**Total:** 6 espadas + 1 daga + 3 hachas (+ variante chica) + 42 clubs + 10 arrojadizas + arco + ballesta.
