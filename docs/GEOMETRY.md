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

## What uses it

| Feature | Where | Code |
| --- | --- | --- |
| Cut files (SVG and DXF, in mm) and exact printed masks, both with overlap | Print pack › Masks at true size | `renderer/app/printpack.ts`, `Geometry.cutFile` |
| Square cm and paint per colour | Workshop tab › Painting order | `renderer/app/exact.ts` |
| Line along the edge, Grow or shrink | Right-click menu | `renderer/app/edges.ts` |
| Masks with later colours open, covered colours skipped | Print pack | `exactMask`, `exactShows` in `renderer/app/exact.ts` |
| Paint check | Workshop tab | `renderer/app/paint-check.ts` |
| Decals trimmed to the bodywork | Send decals | `decalTrims` in `renderer/app/paint-check.ts` |
| Join, cut out, keep the overlap, text into a shape | Selection panel and right-click menu | `renderer/app/combine.ts` |
| Snap to a panel's edge, align by what shows | Canvas, Align | `renderer/app/combine.ts` |
| Exact outlines on the canvas and in PDFs and pictures | Everywhere | `renderer/mask-preview.ts`, `Geometry.prepareDrawing` |
| Panels from the lines of a drawing | Set up car › Is a panel missing? | `Geometry.linePanels`, `renderer/app/find-panels.ts` |
| Panels in a photo | Set up car › Find panels in the photo | `photoAreas` in `renderer/app/find-panels.ts` |

A view's areas are worked out once and kept (`exactAreas`), by a key made of everything they depend on.

**Cut files.** One named group or layer per ticked mask. Threads thinner than 0.2 mm and pieces under 0.3 mm² are left out. DXF is R12, closed polylines, y upwards.

**Simple masks.** Coats go from light to dark. What a later coat covers may stay open now, so a mask only has edges beside colours that are already on the car. With the car's outline the cut file holds the mask itself: the outline of the body, windows filled, with its openings taken out.

**Combined shapes** are ordinary drawn shapes. A hole is reached by a slit of no width, so the file format is unchanged and every version of Livery shows them.

**Prints and pictures.** `prepareDrawing` works out the panels, the bodywork and warped artwork before a PDF or PNG is made; `svg.ts` then clips with those outlines instead of masks and meshes. A PDF turns each mask into a picture: a workshop plan went from 106 pictures to none, at about the same size. Gradients and finishes on warped artwork still use the mesh. On the canvas the bodywork mask is one outline: sharper when zoomed in, and measured as fast as the picture it replaces.

**Paint per colour** is a rough guess: three thin airbrush coats, a millilitre covering 100 cm² per coat, half of it lost beside the car. The angled view is not counted, because it shows the same panels again.

**Panels from lines.** Dark fills and strokes are ink; a light shape covers the ink under it; see-through shading is ignored. The spaces left inside the car's outline are the panels. Gaps are bridged by growing the ink by half the gap and growing each space back. These panels have `contourIndex: -2`: nothing drawn on top is taken out of them again. Livery 1.8 and older open such a car, but may show drawing over the panel. The earlier detection is unchanged, so cars made before keep their panels.

**Panels in a photo** need no engine for the finding: grain is averaged away without crossing edges, pixels are joined by colour (Felzenszwalb and Huttenlocher, 2004), and areas without a real edge between them are merged. OpenCV was not needed.

**Curves.** `Geometry.fitContour` turns an outline into a few editable points (Schneider's method), checked along the whole edge.

## Limits

- 2500 panels per view. Above 250, the smallest ones wait under Add filtered areas.
- Decals are not painted, so they are not in masks or areas.
- Decals for all entries are sent whole; trimming is asked for one car at a time.
- Artwork follows a part to another car by the part's name and box, not by its shape. Designs saved before 1.9 have no parts and follow the whole car.
