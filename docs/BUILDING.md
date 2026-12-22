# Building SlotForge Livery

Most users should download a native application from [Releases](https://github.com/theDutchmanJames/SlotForgeLivery/releases). These instructions are for developers and people rebuilding the published source.

## Requirements

- Node.js 24 or newer (GitHub builds use Node 24), npm and Git.
- Build on the operating system and architecture you are targeting. macOS Intel and Apple silicon have separate native builds; no cross-compilation is assumed.
- Windows: 7-Zip in `C:/Program Files/7-Zip/7z.exe`, or set `SEVEN_ZIP` to its executable path.
- CMake 3.24 or newer and a C++17 compiler, for the native geometry engine. Windows: Visual Studio Build Tools with the C++ workload.
- macOS: Apple's Command Line Tools (`xcode-select --install`).
- Linux: a C/C++ compiler, GNU make, pkg-config, tar, xz and the normal Electron desktop runtime libraries. On Debian/Ubuntu, install the build tools with `sudo apt install build-essential pkg-config xz-utils`.
- Internet access for locked npm dependencies, Electron, packaging utilities and pinned converter downloads. The installed app works offline.

## Development

```sh
npm ci
npm run setup:converter
npm run native
npm start
```

`npm run native` builds the exact 2D geometry engine (`native/`: Manifold's CrossSection and Clipper2 as a Node-API add-on) into `native/bin/<system>-<processor>/`. It is needed once, and again after a change in `native/`. Without it Livery runs, but the Print pack cannot save cut files and `npm test` fails.

The converter setup verifies the upstream Ghostscript archive's SHA-256. On Windows it extracts the official binary without running its installer. On macOS and Linux it builds the same version from source, including its resource files in the executable. Setup writes only inside `vendor/`; it does not install Ghostscript system-wide.

## Native packages

```sh
# Windows (double-click, or from a terminal)
build-windows.cmd --no-pause

# macOS
bash build-mac.command --no-pause

# Linux
bash build-linux.sh --no-pause
```

The Windows, macOS and Linux scripts install locked dependencies, run checks and unit tests, build the converter and package the native application. The `build-windows-quick.cmd`, `build-mac-quick.command` and `build-linux-quick.sh` variants reuse matching dependencies and skip tests; use them only after a successful full build. `--help` shows options. Build as a normal user, not root.

Output is in `dist/v<version>/`. Each platform gets an installer and a portable app: Windows `-setup.exe` (NSIS installer) and `-portable.exe`; macOS DMG and ZIP; Linux Debian package and AppImage. Each package includes its converter. The macOS apps use ad-hoc signing, without Apple notarisation; Windows builds are unsigned. Release checksums identify the uploaded files but are not a publisher signature.

## Tests and artwork

```sh
npm run check
npm test
node scripts/converter-smoke.cts
node tests/smoke.cts
node tests/vector-import.cts
npm run test:integration
```

Livery is written in TypeScript: the desktop side in `src/*.cts`, the window scripts in `renderer/**/*.ts`. `npm run build` compiles each file to the JavaScript next to it (`src/main.cts` → `src/main.cjs`, `renderer/app/core.ts` → `renderer/app/core.js`); those `.js`/`.cjs` files are not kept in git, and `index.html`, the tests and the packages use them. Start, check, the tests, the coverage map, `pack` and the installers build first by themselves. Edit the `.ts`/`.cts` files, never the compiled ones. `renderer/stock-cars.js` is generated car data and stays JavaScript.

The tests (`tests/*.cts`, `tests/fixtures/*.cts`) and scripts (`scripts/*.cts`) are TypeScript too, but nothing compiles them: Node 24 runs them as they are and only strips the types, so `node scripts/build-desktop.cts` works on a fresh copy before `npm ci`. They may use only syntax Node can strip (types, `as`, `!`, `type` and `interface`), and they import with a type: `const fs: typeof import('node:fs') = require('node:fs');`, `require('./inspector-helpers.cts') as import('./inspector-helpers.cts').Exports` for a shared helper (which ends `export type Exports = typeof toolExports;`). `tsconfig.tools.json` checks them in strict mode; code inside `page.evaluate(...)` runs in the app window and is checked against the window scripts' declarations, which `npm run build` writes to `.types/renderer`. Layers are typed by kind (`Livery.TextLayer`, `Livery.LineLayer`, …: checking `l.kind` gives a kind's fields), and `M.viewBounds(view)` gives a view's car box, or the standard one for a view saved without it.

`npm run check` checks the syntax of every script and then runs `npm run typecheck` (TypeScript without writing files). `tsconfig.json` covers the desktop side, and `tsconfig.renderer.json` the window scripts, compiled together because they are classic scripts that share top-level names (`store`, `project`, `M`, …). Both use TypeScript's full strict mode: every value has a known type, and `null` or `undefined` must be checked before use. `any` is kept for untrusted input that the code then checks (opened files, packages). In code that only runs with a car open, use `openProject()` (in `renderer/app/core.ts`; it throws a clear error when none is open) instead of `project`; where a value really can be missing (a lookup that finds nothing, a stale row, an optional element), guard it; where the program guarantees it, say so with `as` and a short reason. Shared shapes such as `Livery.Layer`, `Livery.Project` and `Livery.Template` are in `types/livery.d.ts`, the saved library's (rows, saves, the worker's messages) in `types/library.d.ts`; the desktop bridge, the modules on `window` and `PageElement` (what a CSS selector finds in Livery's page) are in `types/window.d.ts`. Each module the window scripts share (`Model`, `Vector`, `FontLibrary`, …) returns itself from its wrapper function to a top-level `…Exports` name, which `types/window.d.ts` refers to; a new shared module follows the same pattern and sets itself with `globalThis.Name = …`. In window scripts, `eventClosest(ev, selector)` and `eventField(ev)` give the element an event came from; elements of an SVG drawing need an `SVGElement` cast.

`npm run test:integration` retries a failed suite once: a suite that passes on the retry is reported as **FLAKY** (recorded in `test-output/integration-results.json`), and only a suite that fails twice fails the run. Set `LIVERY_NO_RETRY=1` to disable the retry, or pass suite names to run only those (for example `npm run test:integration -- systems workshop`). `tests/systems.cts` works through a whole session at human pace, so autosaves land between steps. Test profiles never contact GitHub for update checks: `tests/update-window.cts` replaces GitHub with a fake answer (set `LIVERY_UI_SHOTS` to a folder to save pictures of the update window). `tests/workbench.cts` covers the Paint Studio layout: the menus, the Layers column, the view tabs, the Selection and Workshop tabs, the quick bar and the right-click menu (with `LIVERY_UI_SHOTS` it saves pictures of them too). `tests/garage.cts` covers the Garage: cars and liveries, the detail panel, status, the Trash, saved designs, using a livery on another car and restoring from a backup. `tests/garage-paths.cts` covers applying a saved livery (cancel and undo too), fonts from the Garage, cars without paintable panels, and backups that fail or meet a library that changed. `tests/setup.cts` covers the guided car setup: the steps, panels, your own part names, the size from the scale and saving. `tests/colours.cts` covers livery colours: renaming and repainting every use, real paints, paints you have, the shopping list, merge and remove. `tests/printpack.cts` covers the Print pack: ticking and ordering pages, its settings, one page large and saving one PDF. `tests/entries.cts` covers entries: text fields, the switcher, the Entries window, and the Print pack and decals for all entries.

Four further kinds of test look for the bugs ordinary tests miss:

- **Random save sequences** (`tests/save-fuzz.test.cts`, part of `npm test`): random adds, edits, replacements, moves, deletes, undos and reopenings go through the fast save, and after every save the library must match, the database must hold no stale or missing records, and the full save of the same library must store exactly the same records. `SAVE_FUZZ_SEEDS=40 SAVE_FUZZ_STEPS=600` widens it (about 10 minutes); a failure prints `SAVE_FUZZ_SEED=…` to replay it.
- **Crashes and interruptions** (`tests/crash-recovery.test.cts`, part of `npm test`): a separate process saves, restores, moves an old library to SQLite, backs up or exports, and is killed at a random moment or from inside the save. The library must then open with the last saved state or the one being saved, backups and exports must be whole, and nothing half-written may stay behind. `CRASH_ROUNDS=40` widens it.
- **Coverage map** (`npm run coverage`): runs the unit tests and every app suite while recording which lines run, and writes `test-output/coverage/index.html`, grouped by area with the untested lines in red. `node scripts/coverage.cts --unit` does only the unit tests; suite names limit the app suites. Timing checks can fail during it, because recording slows the app.
- **Random-click run** (`node scripts/monkey.cts`): opens Livery on a copy of your library (yours is only read) and clicks, types, drags and presses keys at random, by default for 20 minutes (`MONKEY_MINUTES`, `MONKEY_SEED`, `MONKEY_LIBRARY=empty`). Save and open dialogs are answered by the script. It writes `test-output/monkey/report.md` with every error, failed request and window that does not close with Escape, and checks that the copied library still opens and is valid. It opens a visible window.

Desktop tests use Playwright and Electron in isolated `test-output/` profiles, which each test removes when it ends (`tests/tidy.cts`). They never use the normal library. Run GUI tests sequentially, because focus and pointer-capture tests require control of their window. On Linux, use `xvfb-run -a` for a virtual display. For the font suites on a non-Windows host, set `TEST_FONT` to a local redistributable TTF/OTF file. Optional `ELECTRON_BINARY` and `PLAYWRIGHT_MODULE` variables override the installed tools.

`scripts/package-smoke.cts` starts the unpacked native build and imports an EPS through the bundled converters. This catches missing packaged binaries/WASM files as well as startup errors. GitHub runs it on each native platform before publishing. `scripts/installer-smoke.cts` then checks the installer and portable app: on Windows it silently installs the setup into a temporary folder, starts it, uninstalls it and starts the portable exe; on macOS and Linux it confirms that the DMG, ZIP, .deb and AppImage contain the app.

The README demonstration car is original test artwork. It is not installed as a user template.

The Showroom's nine stock cars live in `renderer/stock-cars.js`, which the app loads only when the Showroom opens. Rebuild it with `node scripts/build-stock-cars.cts [path to livery-templates]` after the cars change in SlotForge Decal Creator: it takes the left, right and top views from `SlotForge-Stock-Cars.sfpaint` and the angled view from `photo-angled/SlotForge-Angled-Cars.sfpaint`, and never changes the source folder. `tests/showroom.cts` covers the Showroom. To regenerate the application icons, run `npm run build:icons`: it writes `assets/icon.png` (1024 px, macOS), `assets/icon.ico` (Windows) and the standard Linux sizes from 16 to 512 px in `assets/icons/`, which the Linux packages install, because many Linux desktops show a blank icon when there is only a 1024 px picture.

## Corresponding source and third-party builds

Livery is licensed under **AGPL-3.0-or-later**. Each native release includes:

- `SlotForgeLivery-source.tar.gz`: the exact first-party source, assets, dependency lockfile and build scripts from the tested commit.
- `ghostscript-10.08.0.tar.xz`: the unmodified upstream source distribution, including bundled third-party source and build instructions. The Windows release uses the unmodified `gs10080w64.exe` from the same Artifex release; extraction and checksums are in `scripts/setup-converter.cts`. Native Unix configure/build commands are in `scripts/build-ghostscript.sh`. Upstream Windows build instructions are in the archive's `doc/src/Make.rst`.
- `mupdf-1.28.1-complete-source.tar.gz`: MuPDF commit `20061bd45183f5a2bff8f43675e4da91e5ac2901` with recursive submodule source. JavaScript/WASM build instructions and scripts are in `platform/wasm/BUILDING.md` and `platform/wasm/tools/`. The app uses the unmodified `mupdf@1.28.1` npm distribution, whose integrity is recorded in `package-lock.json`.
- `geometry-libraries-source.tar.gz`: Manifold 3.5.5 and Clipper2 at the commits the native geometry engine is built from (`native/CMakeLists.txt`). Both are permissively licensed; their source is included so the engine can be rebuilt offline.
- `MUPDF-SOURCE-REVISIONS.txt`: the converter's recursive submodule revisions.
- `SHA256SUMS-*.txt`: hashes for the installers and source archives.

These sources are available at the same download location as the installers, without an account or fee. Keep the source downloads available when redistributing the binaries and comply with all applicable licences. Third-party components retain their own copyright and licence notices; see `THIRD-PARTY-NOTICES.txt`.

`scripts/collect-sources.sh` reproduces the source archives. `.github/workflows/native-release.yml` checks out an immutable commit, builds on native runners, tests each packaged converter, collects source, and publishes a draft only after verifying all expected assets and hashes. Publishing is opt-in through the workflow's `publish` checkbox. Existing releases are never silently overwritten.

If only publication fails after every build passes, run the workflow again with `publish` enabled and `resume_run` set to the completed run ID. It verifies every native job, rejects changed runtime/licence files, downloads that run's existing artifacts, and resumes an identical draft without overwriting differing assets. The release tag still points to the original tested commit.

## Dependency audit

The release preparation checks `npm audit --omit=dev` separately from build dependencies. The packaging toolchain currently inherits a moderate minimatch glob-complexity advisory. Its globs are maintained repository build configuration, not imported user artwork. No incompatible major override is forced into the packaging toolchain. Sharp was updated to 0.35.5 to address its reported image-library advisories. Recheck the audit when updating tools.
