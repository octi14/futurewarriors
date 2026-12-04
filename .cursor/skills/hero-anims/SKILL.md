---
name: hero-anims
description: >-
  Author and import HumanMale (Quaternius) animations without breaking rest pose or bone axes.
  Use when adding Blender clips, slash/walk/idle, re-exporting HumanMale.glb, or fixing twisted hands/arms.
---

# HumanMale animations (ejes)

## Nunca

- **No re-exportar** `public/models/HumanMale.glb` entero desde Blender 5. El glTF original es **meshopt + quaternion**. Re-exportar a Euler XYZ mezcla modos de rotación y **rompe idle, manos y walk**.
- No cambiar `rotation_mode` de huesos a `XYZ`. Rest = **QUATERNION**, euler (0,0,0).
- No keyframear deltas Euler “a ojo” sobre el rig importado y guardar encima del GLB de producción.

## Cómo añadir un clip (método seguro)

1. Copiar `HumanMale.glb` a un `.blend` de trabajo; **no** pisar el GLB del juego.
2. Dejar huesos en **QUATERNION**. Animar en pose; bake a visual keyframes quaternion.
3. Exportar **otro** archivo, p.ej. `public/models/anims/slash1h.glb`, solo armature+animación (sin reemplazar el mesh).
4. En `loadHero.ts`: `GLTFLoader` del clip extra y `mixer.clipAction(clip)` sobre el **mismo** skeleton ya clonado (`clip` debe tener tracks `HumanArmature|...` o retarget por nombre de hueso).
5. Scrub con `action.time`; **no** overlay Euler en los mismos huesos que el clip (o el clip gana y el overlay tuerce).

## Convención de huesos (Blender tras import glTF)

Armature `HumanArmature`. Rest: cola hacia **+Z local Blender** (glTF Y-up → Z-up).

| Hueso | Notas |
|---|---|
| Hips, Abdomen, Torso, Neck, Head | cadena torso |
| Shoulder.L/R, UpperArm.L/R, LowerArm.L/R, Palm.L/R | brazos |
| MiddleHand, Fingers, Thumb1/2 | manos; no tocar en clips de locomoción |
| UpperLeg, LowerLeg, Foot | piernas |
| PoleTarget.* | IK; no animar |

Nombres en Three: quitar puntos (`UpperArmR` == `UpperArm.R`).

## Three.js (juego)

- Mixer samplea **quaternion**. `bone.rotation` (Euler) es derivado; overlays procedurales (`applySwordArc`) suman Euler **después** de `mixer.update` y asumen el rest **original**.
- Si un clip nuevo deja manos rotas: el GLB se re-exportó mal. Restaurar backup / git; no “corregir” con más Euler.
- Golpe 1H/2H actual: overlay procedural sobre `Man_SwordSlash` / idle. Clips Blender van en archivo aparte cuando existan.

## Comprobar

`blender --background --python tools/blender/dump_hero_axes.py` — todos `mode=QUATERNION`. Si aparece `XYZ` o euler rest ≠ 0, el GLB está corrupto.
