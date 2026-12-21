# The native geometry engine

Livery works out exact 2D shapes with Manifold's CrossSection and the Clipper2 library it is built on, compiled into a native add-on. SlotForge Foundry's 3D engine is built the same way, with the same Manifold version (3.5.5).

| Part | File | What it does |
| --- | --- | --- |
| Add-on | `native/src/addon.cc`, `native/CMakeLists.txt` | Union, difference, intersection, offset, strokes along open lines, area, simplify, separate pieces |
| Main process | `src/geometry.cts` | Loads the add-on, checks every request, answers `geometry:run` |
| Window | `renderer/geometry.ts` (`Geometry`) | Turns panels, shapes, stripes and text into outlines, works out what each colour covers, writes the cut file |

Build it with `npm run native` (CMake and a C++ compiler; see `BUILDING.md`). GitHub builds it for every download, and the packaged app is tested with it before a release is published. Without it, Livery runs as before and says so where exact shapes are needed.

## How a colour's area is worked out

1. Each panel's outline comes from the drawing, clip paths included. What is drawn on top of it (a wheel arch, a grille) and protected areas are taken out.
2. The panels and then the layers are painted one after another: each new shape takes its area away from the other colours.
3. The result is cut off at the bodywork.

Places and warps use the same matrices as the screen (`Model.layerMatrix`), so perspective fits are exact too. Curves are followed to within 0.02 drawing units, about 0.003 mm on a 1:32 car. Text has no outlines of its own: it is drawn large with the livery's font and traced.

`tests/cut-masks.cts` compares every colour's area with what the canvas draws.

## Cut files

Print pack › Masks at true size › **Save the cut file** writes one SVG in millimetres, with a named group per ticked mask. Threads thinner than 0.2 mm and pieces under 0.3 mm² are left out. **Overlap** grows each opening into the colour beside it.

## Next

- Panels worked out from the drawing's lines, without the 250-area limit.
- Pinstripes and borders that follow a panel's edge.
- Paint needed per colour, from the areas.
- DXF, for cutters that do not read SVG.
