# Livery redesign · December 2026

Findings from two reviews of all 24 screens of Livery 1.6.0 (dark and light), run on 2026-12-07:
a **design critique** (Nielsen's heuristics, UX laws, interaction design, labels and copy) and a
**design elevation** (layout, colour, type, spacing, radii, shadows, motion, measured against the CSS).
The preview of the two options is [ui-reference/redesign-2026-12](ui-reference/redesign-2026-12/index.html).
Nothing here is built yet: this is the `redesign-preview` branch.

**Always:** the shared SlotForge look stays (Graphite neutrals, one red accent, Barlow titles, Roboto Mono
numbers, flat 32 px buttons). The user's own artwork, fonts and car previews are never restyled.

## What both reviews found

### Trust and correctness (fix in either option)
- **Paint matching offers clear coats for white.** "TS-13 Clear", "TS-79 Semi Gloss Clear", "TS-80 Flat Clear"
  and "35 Gloss Varnish" show as "very close" to #FFFFFF. Clears, varnishes and metallics leave colour matching.
- **"Nothing to buy: you have every paint"** shows when no paints are chosen at all. Say "No paints chosen yet".
- **The Studio's right column can be blank** with no tab active (screen 23). There is always one tab, and
  "nothing selected" gets its own note.
- **Wrong place names and small copy faults:** "Workshop & reuse → Real size" (the tab is "Workshop"),
  "1 liveries", "1 of 1 items", "Bend0%", the search icon over the first letter, "Cancel" that keeps the car
  (it is "Finish later"), a greyed Next with no reason.
- **Toasts linger** over Settings, the Print pack and Car setup. They time out and clear when the screen changes.
- **The selection box is hard-coded red** (`#e5484d`), so it vanishes on red artwork. It uses the focus blue with a
  thin halo (canvas overlay only).
- **White text on the accent** is hard-coded in about 10 rules: 1.43:1 on the Carbon theme. It uses `--on-accent`.

### The accent has crept back (elevation)
Eleven red spots in one Studio view; nine different red tint strengths. The shared rules say red is for the main
action, the selected tool and focus only. Selected rows (Layers, Garage list) go quiet grey, as the restyle
plan already said; in Light the red tint reads as pink, like an error. The red drop zone, red step bars and red
filled segments go neutral.

### One word per idea (critique)
"Livery" and "project" mean the same thing; "Save as livery" saves a design, not the work; car setup has four
names (Edit areas & labels, Prepare template, Detailed editor, Prepare GT3). A short word list:

| Use | Instead of |
| --- | --- |
| livery | project |
| Save as design | Save as livery |
| Set up car | Prepare template, Edit areas & labels, Detailed editor |
| Artwork | Shapes & Images, Artwork & shapes |
| Back to ‹livery› (top left) | Back, Back to painting, Back to Paint Studio |

### Teaching text that never leaves (critique)
Permanent hints in the Layers header and status bar, the step tip over the canvas, repeated "mixed" lines. In a
tool used for hours they become noise. Hints become tooltips (with the shortcut) and Help (F1); the step tip
closes when its step is done.

### Icons without names (critique)
The tool rail, the two colour squares, the status-bar switches (the sparkle is Finish preview), four look-alike
arrows in Layers. Every button gets a tooltip with its shortcut; the status-bar switches get short words.

### No scale (elevation)
14 body sizes and 15 Barlow sizes; 62 % of spacing values are off a 4 px grid; 18 radii; about 20 one-off
shadows; 12 eyebrow classes; four card anatomies. A token set (below) brings these to: 5 body sizes,
4 title sizes, one spacing scale, 4 radii, 2 shadows, one eyebrow, one card.

### Screens
- **Start:** the same choice three times; the drop zone is louder than the main button; nothing for someone
  coming back.
- **Garage:** opening a livery needs a double-click; the right column is mostly empty; the empty state has no button.
- **Paint Studio:** inspector folders not in order of use; four ways into colour; Copy/Paste appearance on top.
- **Dialogs:** Share is sized to the screen, not its content; a disabled red button reads as broken pink.

## Token set (both options)

```css
:root{
  --sp-1:4px; --sp-2:8px; --sp-3:12px; --sp-4:16px; --sp-5:20px; --sp-6:24px; --sp-8:32px; --sp-12:48px;
  --gutter:24px; --rail-l:248px; --rail-r:320px;
  --fs-eyebrow:11px; --fs-xs:12px; --fs-sm:13px; --fs-md:14px; --fs-lg:16px;
  --ft-card:18px; --ft-window:24px; --ft-page:30px; --ft-hero:60px;
  --r-xs:4px; --r-control:7px; --r-card:12px; --r-window:16px;
  --selected:color-mix(in srgb,var(--ink) 10%,var(--panel));
  --line-strong:color-mix(in srgb,var(--ink) 22%,var(--line));
  --surface-2:color-mix(in srgb,var(--ink) 4%,var(--panel));
  --ok:#3ecf8e; --warn:#e8b65b; --focus:#4c9aff;
  --shadow-pop:0 1px 2px rgb(0 0 0/.24),0 6px 16px rgb(0 0 0/.28);
  --shadow-window:0 2px 8px rgb(0 0 0/.3),0 24px 64px rgb(0 0 0/.5);
  --dur-1:120ms; --dur-2:180ms;
}
```
Two changes would touch the shared look and are **not** in either option: a darker Light `--line` and a
different control radius. They belong in Timing's guide first.

## The two options

### Option A · Tune-up
Same screens, same places. Everything above that is a fix, a token or a word: one accent, quiet grey
selection, the type and spacing scale, one card, one eyebrow, tooltips, toasts that time out, the word list,
the paint-matching fix. Plus small layout moves: an **Open** button on Garage cards, one primary on Start
with a neutral drop zone, a note in the empty inspector, the Layers arrows removed (the floating bar and
dragging do the job).

### Option B · Clear cockpit
Option A, plus the structural changes:
- **Studio:** a slimmer top bar with **‹ Garage** top left (the Light/Dark switch stays top right, as in the
  other SlotForge apps);
  the hints and step tip move into the status bar's left end; the status-bar switches have words;
  inspector folders follow the layer (Text first for a number, Colour first for a panel) with chevrons;
  colour is **paint-first**: livery colours are named by their paint ("TS-26 Pure White"), hex is a detail.
- **Garage:** the grid takes the full width; the right column opens only when something is selected, with
  Open as its main button.
- **Start:** someone coming back sees **Continue** with their recent liveries first; adding a car comes second.

Test with users before building B's paint-first colours and folder order.
