**SlotForge Livery 1.9.0 — Exact shapes**

**A new built-in geometry engine: masks you can cut, a check before you paint, and better drawing tools**

## What's new

- **Cut your masks:** the Print pack saves exact masks as SVG or DXF for a vinyl cutter, in the car's outline.
- **Simpler masks:** areas that get a darker colour later stay open, so there is less to cut and line up.
- **Before you paint:** the Workshop tab shows how much paint each colour needs, and warns about hidden colours and thin details.
- **Drawing:** join shapes or cut one out of another, add a line along a panel's edge, and snap to real door lines.
- **Panels:** Livery finds them from the lines of a drawing or in a photo, without a limit of 250.
- **Fixed:** warped artwork keeps its outline and shadow.

## Everything in this release

**Masks and cutting**
- One cut file with the ticked masks at the size of your model, packed on a sheet of 210 or 305 mm.
- An overlap of 0.2, 0.3 or 0.5 mm, in the printed masks too, so no gap shows between two colours.
- New from the start: later colours are left open and masks are cut in the car's outline. Both can be switched off in the Print pack.
- A colour that is completely covered by others gets no coat and no mask.
- Decals that run past the bodywork can be trimmed to it when you send them to SlotForge Decals.

**Drawing**
- Join, Cut out and Keep the overlap for shapes, lines and text. Turn into a shape for text.
- Line along the edge adds a pinstripe or border that follows a panel or shape. Grow or shrink moves the whole edge of a shape.
- Snap puts points and corners on the real edge of a panel. Align goes by what you see, so a number is centred on its digits.

**Cars and designs**
- Set up car can work out the panels from the lines of a drawing, also where a line has a gap.
- Find panels in the photo offers areas of one colour as a start. Reflections can split a panel into pieces.
- A design moved to another car follows parts with the same name, such as the doors. Designs saved in an older version follow the whole car.

**Screen and print**
- The edge of the bodywork stays sharp when you zoom in, and workshop PDFs draw the car as lines instead of pictures.

The amounts of paint are a rough guess for three thin airbrush coats. Try a new cut file on plain vinyl first.

## Downloads

Every system has both an **installer** and a **portable app**:

- **Windows:** `…-windows-x64-setup.exe` (installer) or `…-windows-x64-portable.exe`.
- **macOS**, when supplied: `.dmg` (installer) or `.zip` (portable), for Intel (`x64`) and Apple silicon (`arm64`).
- **Linux:** `.deb` (installer) or `.AppImage` (portable), for x64 and arm64.

Both open the same library on a computer, so you can switch between them. EPS/PDF conversion is bundled and works offline. No account is required. Windows applications are unsigned; macOS packages are not notarised.

## Updating

Your existing library stays in the same location and opens as before, and 1.8.0 can still open it. One exception: on a car whose panels came from **Find panels**, 1.8.0 may draw parts of the car over the paint.

## Verification and source

Release assets are published only after their native build and packaged checks pass.

Livery is licensed under **GNU AGPL version 3 or later**. Corresponding source archives, build instructions and checksums accompany the downloads.
