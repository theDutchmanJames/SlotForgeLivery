# Help & Guides

Taken over from SlotForge Anvil and Frame (`src/help.ts` and `src/help.css` in both; Frame copied Anvil's, which follows Timing's), on Livery's own colours, sizes and words.

| Part | Opens with | What it shows |
| --- | --- | --- |
| Help & Guides window | **Help** at the top right, or the ≡ menu | Start page with the first livery's five steps and progress, topics in a side list, search, articles |
| Help drawer | **F1**, or the **? Help F1** pill beside a page's title | The article about the page or the selection; follows you; Esc or F1 closes it |

An article has a title, an "In plain words" line, numbered steps or a list, related guides, and Before / Next. Articles are in `renderer/app/help-articles.ts`; the window, drawer and search are in `renderer/app/help.ts`.

## Kept from Livery's earlier Help

- **What you can do now** in the drawer: items for the current selection that do something, or point at the control.
- The two **tours**, and the **keyboard sheet** (`?`).
- The drawer makes room beside the page (as in Frame), and stays open after a restart.

## Adding a page or tool

1. Add an article to a group in `help-articles.ts`. `note` is one or two plain sentences.
2. Return its id as `topic` for that page in `helpContext()` (`help.ts`).
3. Put `helpPill()` beside the page's title.

`tests/help.cts` checks that every article is whole, that links lead somewhere, and that the pages open the right one.
