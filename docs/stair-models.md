# Stair GLB Models

Replace these files in `public/models/furniture/` to edit stair models without changing React code:

- `stair_1.glb`
- `stair_2.glb`
- `stair_3.glb`

Modeling rules:

- Use GLB format.
- Keep the model origin at the bottom-center of the stair footprint.
- Keep the floor contact at `y = 0`.
- Use Three.js axes: `Y` is up.
- Keep the side face that should touch the wall aligned to the model's local `-X`/`+X` side width used by the stair snap code.
- Do not include room walls or room columns in the model.

The game still uses `gridSize` in `src/furnitureData.js` for placement collision, so update that value if the model footprint changes a lot.
