**SlotForge Livery 1.6.0 — Rebuilt in TypeScript**

**The same Livery, now checked line by line, with a round of fixes**

## What's new

- **Rebuilt in TypeScript:** every part of Livery is now type-checked, which found and fixed several hidden bugs.
- **Exports:** exporting while Livery is saving no longer fails.
- **Drawing:** dragged points stay under the mouse on pinched shapes.
- **Update check:** works again when Livery is started from a shortened Windows folder path.
- **Look unchanged:** every screen looks exactly as in 1.5.0.

## Everything in this release

**Under the hood**
- The whole app, its tests and its build scripts are now TypeScript in strict mode. Nothing changes in how Livery looks or works.
- The desktop bridge between the window and the app is stricter about what it accepts.
- The build files tell you plainly when Node.js 24 or newer is needed.

**Fixes**
- Exporting a package while a save is landing finishes instead of failing.
- Dragging a point or handle on a pinched shape keeps it under the mouse.
- The Settings → Updates section no longer stays on "Loading…" when Livery was started from a shortened Windows path.
- Keyboard focus highlights repair areas again.
- Imported packages in Arrivals show their own font family, and opening an item keeps its place in the list.
- A gradient spread across a whole view uses the same car box as the rest of Livery.
- Missing data is handled safely in many places the type checks pointed out.

## Downloads

Every system has both an **installer** and a **portable app**:

- **Windows:** `…-windows-x64-setup.exe` (installer) or `…-windows-x64-portable.exe`.
- **macOS**, when supplied: `.dmg` (installer) or `.zip` (portable), for Intel (`x64`) and Apple silicon (`arm64`).
- **Linux:** `.deb` (installer) or `.AppImage` (portable), for x64 and arm64.

Both open the same library on a computer, so you can switch between them. EPS/PDF conversion is bundled and works offline. No account is required. Windows applications are unsigned; macOS packages are not notarised.

## Updating

Your existing library stays in the same location and opens as before, and 1.5.0 can still open it.

## Verification and source

Release assets are published only after their native build and packaged checks pass. Every screen of this release was compared with 1.5.0 and is pixel-identical.

Livery is licensed under **GNU AGPL version 3 or later**. Corresponding source archives, build instructions and checksums accompany the downloads.
