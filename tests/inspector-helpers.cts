type Page = import('playwright').Page;

// Existing editing regressions exercise the property controls with their folders open.
// layer-order-folders.cts separately verifies collapsed defaults and saved folder state.
const openPropertyFolders = async (page: Page) =>
  page.evaluate(() => {
    store.settings = {
      ...store.settings,
      inspectorFolders: {
        ...store.settings?.inspectorFolders,
        paint: true,
        finish: true,
        position: true,
        line: true,
        text: true,
        curves: true,
        reuse: true,
        outline: true,
        align: true,
        shadow: true,
        realsize: true
      }
    };
    document.querySelectorAll('[data-inspector-folder]').forEach(el => {
      if (el.dataset.inspectorFolder !== 'fit') el.open = true;
    });
    renderInspector();
  });

// Actions that live in the canvas's right-click menu (layer order, copy and paste appearance).
const MENU_ACTIONS = ['copy-appearance', 'paste-appearance', 'layer-front', 'layer-back', 'layer-up', 'layer-down'];
// Opens the right-click menu over the middle of the canvas and returns its button for the action.
const menuItem = async (page: Page, action: string) => {
  await page.evaluate(() => {
    const r = document.querySelector('#canvas-wrap')!.getBoundingClientRect();
    openContextMenu(r.left + r.width / 2, r.top + r.height / 2);
  });
  return page.locator(`#context-menu [data-action="${action}"]`);
};
// Whether the right-click menu offers the action switched off; the menu is closed again.
const menuDisabled = async (page: Page, action: string) => {
  const disabled = await (await menuItem(page, action)).isDisabled();
  await page.evaluate(() => closeMenus());
  return disabled;
};
// Clicks a [data-action] button. A button in a closed menu or in the Workshop tab
// is revealed first through the opener its container names (data-opener); the
// right-click menu's actions through that menu.
const clickAction = async (page: Page, action: string) => {
  if (MENU_ACTIONS.includes(action) && !(await page.locator(`[data-action="${action}"]:visible`).count()))
    return (await menuItem(page, action)).click();
  // The User Library is part of the Garage page (≡ → Garage → a library section), and the
  // Garage is left for the studio rather than closed like a dialog.
  if (action === 'library') return page.evaluate(() => actions.library());
  if (
    action === 'close-dialog' &&
    !(await page.locator('#dialog[open]').count()) &&
    (await page.locator('#garage-page').isVisible())
  )
    return page.evaluate(() => actions.studio());
  // After a drawing is imported the guided setup page opens; Finish later keeps the car in preparation.
  if (
    action === 'close-dialog' &&
    !(await page.locator('#dialog[open]').count()) &&
    (await page.locator('#setup-page').isVisible())
  )
    return page.evaluate(() => cancelSetup());
  const target = `[data-action="${action}"]:visible`;
  if (!(await page.locator(target).count()))
    await page.evaluate((a: string) => {
      const holders = [...document.querySelectorAll(`[data-action="${a}"]`)]
        .map(b => b.closest('[data-opener]'))
        .filter(Boolean);
      // The Workshop tab is drawn only when it opens, so its buttons may not exist yet.
      const opener = holders[0]
        ? document.querySelector<HTMLElement>((holders[0] as HTMLElement).dataset.opener!)
        : document.querySelector('.inspector-tabs:not([hidden]) #tab-workshop');
      opener?.click();
    }, action);
  try {
    return await page.locator(target).first().click({ timeout: 15000 });
  } catch (error) {
    // A picture of the moment helps to see what covered or hid the button.
    await page
      .screenshot({
        path: (require('node:path') as typeof import('node:path')).join(
          __dirname,
          '..',
          'test-output',
          `click-${action}-failed.png`
        )
      })
      .catch(() => {});
    throw error;
  }
};

// The Light and Dark switch is in the top right corner of the top bar.
const chooseTone = async (page: Page, tone: string) => {
  await page.locator(`.tb-theme [data-theme-choice="${tone}"]`).click();
};

// After a drawing is imported, the guided setup opens; tests of the detailed panel editor
// (Panel Studio) continue there through its Detailed editor button.
const detailedEditor = async (page: Page, options: { timeout?: number } = {}) => {
  await page.waitForFunction(
    () =>
      document.querySelector('#repair-preview') || document.querySelector('#setup-page:not([hidden]) #setup-canvas'),
    null,
    options
  );
  if (await page.locator('#setup-page').isVisible()) await page.locator('[data-setup-detailed]').click();
  return page.waitForSelector('#repair-preview', options);
};

// A package comes in straight away and the Garage opens on Arrivals. With `open`, the first
// livery that came in is opened in the Paint Studio (what tests did after importing before).
const arrived = async (page: Page, { open = true }: { open?: boolean } = {}) => {
  await page.waitForSelector('#garage-page .ar-bar');
  if (!open || !(await page.locator('[data-arrival-pick^="projects:"]').count())) return;
  await page.locator('[data-arrival-pick^="projects:"]').first().click();
  await page.locator('[data-arrival-open]').click();
  await page.waitForFunction(() => !!project && document.querySelector<HTMLElement>('#garage-page')!.hidden);
};
const toolExports = { openPropertyFolders, clickAction, menuItem, menuDisabled, chooseTone, detailedEditor, arrived };
module.exports = toolExports;
export type Exports = typeof toolExports;
