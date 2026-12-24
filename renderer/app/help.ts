// Livery renderer · Help & Guides, the Help drawer, the guided tours and the keyboard sheet.
// Classic script: shares top-level names with the other renderer/app/*.js files.
// Load order is fixed in index.html.
//
// After SlotForge Anvil and Frame (src/help.ts there): the Help button opens Help & Guides, a window
// with a start page, topics, search and articles (help-articles.ts). F1, or the "? Help F1" pill
// beside a page's title, opens the drawer at the right with the article about that page; it follows
// you. Livery adds what you can do now for what you have selected: each item does it or points at
// the control. A tour walks over the real controls step by step; ? opens every key on one sheet.
'use strict';
type HelpItem = { label: string; run?: () => unknown; point?: string; tip?: string; when?: () => unknown };

type HelpTourStep = { at: string; title: string; text: string };

type HelpTourState = { id: string; steps: HelpTourStep[]; at: number };

type HelpKeyRow = string | [string, string];

/**
 * One line under "What you can do now": run does it, point shows where the control is.
 */
/** The tour being shown, or a single mark from the drawer (id 'point'). */
/** A key by its label in HELP_KEYS, or a [label, keys] pair. */
let helpOpen = false,
  helpShown = '',
  helpPlace = '',
  // The article about the page you are on, and the one the drawer shows.
  helpHere = '',
  helpDrawTopic = '',
  helpQuery = '',
  helpWinTopic = 'home',
  helpWinQuery = '',
  helpRecent = [] as string[],
  helpItems = [] as HelpItem[],
  helpTour = null as HelpTourState | null,
  helpKeysOpen = false,
  helpQueued = false,
  appVersion = '';
const helpGroupsOpen = new Set<string>();

// --------------------------------------------------------------------------- Keys
// The one list of keys: the sheet, the drawer and the tool tips all agree with main.js.
const HELP_KEYS: [string, [string, string][]][] = [
  [
    'Tools',
    [
      ['Select', 'V'],
      ['Paint the selected layer', 'B'],
      ['Edit points & curves', 'A'],
      ['Rectangle', 'R'],
      ['Ellipse', 'E'],
      ['Draw a shape', 'P'],
      ['Line / stripes', 'L'],
      ['Text / number', 'T'],
      ['Decal artwork', 'I'],
      ['Pan', 'H']
    ]
  ],
  [
    'Editing',
    [
      ['Undo', 'Ctrl Z'],
      ['Redo', 'Ctrl Shift Z'],
      ['Duplicate', 'Ctrl D'],
      ['Delete', 'Del'],
      ['Nudge', '← ↑ → ↓'],
      ['Nudge further', 'Shift ← ↑ → ↓'],
      ['Save now', 'Ctrl S'],
      ['Let go of the selection', 'Esc']
    ]
  ],
  [
    'Drawing a shape or line',
    [
      ['A corner', '~click'],
      ['A curve', '~click and drag'],
      ['Take back the last point', 'Backspace'],
      ['Finish', 'Enter'],
      ['Finish a line', 'Esc'],
      ['Close a shape', '~click the first point']
    ]
  ],
  [
    'Canvas and help',
    [
      ['Zoom', '~mouse wheel'],
      ['Pan', '~middle-drag'],
      ['Pan', 'Ctrl ~drag'],
      ['Select several', 'Shift ~click'],
      ['More for the selection', '~right-click'],
      ['Help for this page', 'F1'],
      ['This sheet', '?']
    ]
  ]
];
const keyLabel = (name: string) => HELP_KEYS.flatMap(([, list]) => list).find(([label]) => label === name);
// "Ctrl Shift Z" → three keys; a word starting with ~ is a mouse action, written out.
function keyHTML(keys: string) {
  return keys
    .split(' ')
    .reduce(
      (parts, word) => {
        const last = parts[parts.length - 1];
        if (word.startsWith('~')) parts.push({ text: word.slice(1) });
        else if (last?.text !== undefined && !/^[A-Z]|^[←↑→↓?]/.test(word)) last.text += ' ' + word;
        else parts.push({ key: word });
        return parts;
      },
      [] as { key?: string; text?: string }[]
    )
    .map(p => (p.key ? `<kbd>${e(p.key)}</kbd>` : `<span class="hp-mouse">${e(p.text)}</span>`))
    .join('');
}
const keyRows = (list: HelpKeyRow[]) =>
  list
    .map(name => (typeof name === 'string' ? keyLabel(name) : name))
    .filter(row => row !== undefined)
    .map(
      ([label, keys]) =>
        `<div class="hp-key"><span>${e(label)}</span><span class="hp-keys">${keyHTML(keys)}</span></div>`
    )
    .join('');

// ------------------------------------------------------------------------ Where you are
const pageShown = (id: string) => {
  const page = document.getElementById(id);
  return !!page && !page.hidden;
};
const firstVisible = (selector: string) =>
  [...document.querySelectorAll(selector)].find(el => {
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0 && !el.closest('[hidden]');
  });
// Paints the selection with the first livery colour, or points at the cards when there are none.
// What the drawer adds for this page: where you are, what you can do now, what is good to know, a tour and keys.
// An item with run does it; an item with point shows where the control is.
function helpContext(): {
  /** The article about this page (help-articles.ts). */
  topic: string;
  where: string;
  sub: string;
  can?: HelpItem[];
  know?: string[];
  tour?: string;
  keys?: HelpKeyRow[];
} {
  if (settingsOpen)
    return {
      topic: 'settings',
      where: 'Settings',
      sub: 'For the whole app',
      can: [{ label: 'Choose light or dark', point: '.tb-theme', tip: 'In the top right corner, on every page.' }],
      know: [
        'Settings are kept as soon as you change them.',
        'The tips in the corner of the canvas can be turned back on here.'
      ],
      keys: ['Help for this page', 'This sheet']
    };
  if (pageShown('setup-page') && setup) {
    const [title, sub] = SETUP_STEPS[setup.step - 1] || ['', ''];
    const know = {
      1: ['Give the car a name you will know it by in the Garage.', 'The scale sets the real size later on.'],
      2: ['SVG, EPS and PDF drawings keep their panels. A photo is traced point by point.'],
      3: [
        'Click every panel that gets paint. Windows, lights and wheels stay as drawn.',
        'Not sure? Set up car, under Layers, changes them later.'
      ],
      4: ['Panels with the same name are painted together, like both doors.', 'Free names work too: “Fin”.'],
      5: [
        'Measure the car from bumper to bumper. Masks and decals then print at the right size.',
        'You can skip the size and set it later.'
      ]
    }[setup.step] || ['Follow the steps on top.'];
    return {
      topic: ['add-car', 'add-car', 'panels', 'parts', 'size'][setup.step - 1] || 'add-car',
      where: 'Add a car',
      sub: `Step ${setup.step} of ${SETUP_STEPS.length} · ${title}${sub ? ': ' + sub.toLowerCase() : ''}`,
      can: [
        { label: 'Go to the next step', point: '[data-setup-next]' },
        { label: 'Leave the setup', point: '[data-setup-cancel]', tip: 'The car keeps what you did so far.' }
      ],
      know,
      keys: []
    };
  }
  if (showOpen)
    return {
      topic: 'stock-cars',
      where: 'Showroom',
      sub: 'Stock cars',
      can: [
        { label: 'Choose a car', point: '.sr-grid', tip: 'Click a car to see its views.' },
        { label: 'Start painting it', point: '#show-start', tip: 'Name the livery and choose the scale first.' }
      ],
      know: [
        'Every stock car has a left and right side, the top and an angled view, with the panels already named.',
        'The car is added to your Garage the first time you paint it.'
      ],
      keys: []
    };
  if (garageOpen) {
    const section =
      { recent: 'Recent liveries', cars: 'Your cars', trash: 'The Trash', backups: 'Backups' }[garageSection] ||
      (LIBRARY_SECTIONS.includes(garageSection) ? 'Your library' : 'Garage');
    return {
      topic:
        garageSection === 'templates' || garageSection.startsWith('car:')
          ? 'cars'
          : LIBRARY_SECTIONS.includes(garageSection)
            ? 'library'
            : helpTopic(garageSection)
              ? garageSection
              : 'garage',
      where: 'Garage',
      sub: section + (garageSelected ? ' · one chosen' : ''),
      can: [
        {
          label: 'Open a livery',
          point: '.gr-main .gr-card, .gr-main .gr-tr',
          tip: 'Double-click it, or choose it and use Open.'
        },
        {
          label: 'Start a new livery',
          point: '[data-garage-new]',
          tip: 'Choose a car first: its details have New livery on this car.'
        },
        { label: 'Add a car', run: () => actions['add-car']() },
        { label: 'See the Trash', point: '.gr-rail', tip: 'Deleted liveries stay in the Trash for 30 days.' }
      ],
      know: [
        'Every livery keeps its own copy of its car, so editing a car never changes a livery you made.',
        `Deleted liveries stay in the Trash for ${TRASH_DAYS} days.`,
        'Backups copy your whole library to a folder you choose.'
      ],
      tour: 'garage',
      keys: ['Help for this page', 'This sheet']
    };
  }
  if (packOpen)
    return {
      topic: 'print-pack',
      where: 'Print pack',
      sub: 'Choose pages, save one PDF',
      can: [
        { label: 'Choose the pages', point: '.pk-list', tip: 'Tick a page to put it in the pack.' },
        { label: 'Save the PDF', point: '[data-pack-save]' }
      ],
      know: [
        'Masks print at the real size when the view has a real size.',
        entryList().length > 1
          ? 'With All entries on, the ticked pages print once for every car.'
          : 'Add entries to print the same pack for every car.',
        'Decals go to SlotForge Decals: Print & export → Decals.'
      ],
      keys: ['Help for this page']
    };
  if (!project)
    return {
      topic: 'start-page',
      where: 'Start',
      sub: 'No livery open',
      can: [
        { label: 'Try the sample car', run: () => actions['sample-car']() },
        { label: 'Pick a stock car', run: () => actions.showroom() },
        { label: 'Add your own car', run: () => actions['add-car']() },
        { label: 'Open a shared package', run: () => actions.import() },
        { label: 'Go to the Garage', run: () => actions.projects() }
      ],
      know: [
        'Livery starts from a drawing of your car: SVG, EPS, PDF or a photo to trace.',
        'Everything you make stays on this computer. No account is needed.'
      ],
      keys: ['This sheet']
    };
  if (preparing)
    return {
      topic: 'panel-editor',
      where: 'Panel Studio',
      sub: 'The car’s panels in detail',
      can: [
        { label: 'Choose a panel', point: '#canvas-wrap', tip: 'Click a panel, then set what it is on the right.' },
        { label: 'Back to painting', run: () => setTool('select') }
      ],
      know: [
        'This is the detailed editor for the panels. Add a car does the same in guided steps.',
        'Only panels marked as body take paint.'
      ],
      keys: ['Finish', 'Take back the last point', 'Undo']
    };
  if (drawPoints.length)
    return {
      topic: tool === 'line' ? 'lines' : 'shapes',
      where: 'Paint Studio',
      sub: tool === 'line' ? 'Drawing a line' : 'Drawing a shape',
      can: [
        { label: 'Finish it', run: () => finishDrawing() },
        { label: 'Take back the last point', run: () => (drawPoints.pop(), renderCanvas(), renderInspector()) }
      ],
      know: [
        'Click for a corner. Click and drag for a curve.',
        tool === 'line'
          ? 'A line stays open: finish it with Enter, Esc or a right-click.'
          : 'Click the first point to close the shape.'
      ],
      keys: ['A corner', 'A curve', 'Take back the last point', 'Finish']
    };
  const many = multiSelected.size > 1,
    l = selection(),
    base = {
      topic: 'studio',
      where: 'Paint Studio',
      tour: 'studio',
      keys: ['Undo', 'Duplicate', 'Delete', 'This sheet']
    };
  if (inspectorTab === 'workshop')
    return {
      ...base,
      topic: 'workshop',
      sub: 'The Workshop tab',
      can: [
        { label: 'Choose the real paints', run: () => actions['paint-catalogue']() },
        { label: 'Fill in the entries', run: () => actions.entries() },
        { label: 'Make the Print pack', run: () => actions['print-pack']() },
        { label: 'Back to what you selected', run: () => showInspectorTab('selection') }
      ],
      keys: ['Undo', 'This sheet']
    };
  if (many)
    return {
      ...base,
      topic: 'select-many',
      sub: `${multiSelected.size} things selected`,
      can: [
        {
          label: 'Paint them all with a livery colour',
          point: '.lc-rack',
          when: () => liveryColours().length,
          tip: 'Click a card.'
        },
        { label: 'Line them up', point: '[data-align]', tip: 'Several selected: they line up with each other.' },
        { label: 'Group them', run: () => actions['group-artwork']() },
        { label: 'Save them to your library as one', run: () => actions['save-asset']() }
      ],
      know: [
        'Shift-click on the canvas or in Layers adds or removes one.',
        'Colour and finish change all of them at once.'
      ]
    };
  if (l?.kind === 'text')
    return {
      ...base,
      topic: 'text',
      sub: 'Text or a number selected',
      can: [
        {
          label: 'Take the text from the entries',
          point: '[data-text-from]',
          tip: 'Race number, driver or team: one livery, many cars.'
        },
        { label: 'Choose the typeface', point: '#font-value' },
        { label: 'Bend it along the car', point: '#text-bend' },
        { label: 'Paint it with a livery colour', point: '.lc-rack', when: () => liveryColours().length }
      ],
      know: ['Text keeps its letter shapes when you widen it.', 'Bring in your own fonts with Import font.']
    };
  if (l?.kind === 'line')
    return {
      ...base,
      topic: 'lines',
      sub: 'A line or stripes selected',
      can: [
        { label: 'Choose a stripe pattern', point: '[data-line-preset]' },
        { label: 'Add a stripe to it', point: '[data-line-add]' },
        { label: 'Change its curve', run: () => actions['edit-curve']() },
        { label: 'Put it on another side too', run: () => actions['copy-view']() }
      ],
      know: [
        'Each stripe has its own colour and width.',
        'Lines are clipped to the bodywork, so they can run over the edge.'
      ],
      keys: ['Edit points & curves', 'Nudge', 'Duplicate', 'Delete']
    };
  if (l && ['image', 'vector'].includes(l.kind))
    return {
      ...base,
      topic: 'decals',
      sub: 'Decal artwork selected',
      can: [
        { label: 'Fit it to an angled view', point: '.fit-controls' },
        { label: 'Put it in the right place', point: '#pos-x' },
        { label: 'Send decals to SlotForge Decals', run: () => actions['send-decals']() }
      ],
      know: ['Imported artwork keeps its own colours.', 'Sheets from SlotForge Decals come in one decal at a time.']
    };
  if (l)
    return {
      ...base,
      topic: 'shapes',
      sub: 'A shape selected',
      can: [
        {
          label: 'Paint it with a livery colour',
          point: '.lc-rack',
          when: () => liveryColours().length,
          tip: 'Click a card. ✎ changes a colour everywhere.'
        },
        { label: 'Give it a gradient', point: '[data-fill-type]' },
        { label: 'Give it a finish', point: '[data-finish]', tip: 'Gloss, satin or matte, and effects such as metallic, candy or chrome.' },
        { label: 'Put it on another side too', run: () => actions['copy-view']() }
      ],
      know: ['Shapes are clipped to the bodywork. Windows stay clear.', 'Drag the corner handle to resize it.'],
      keys: ['Nudge', 'Duplicate', 'Delete', 'More for the selection']
    };
  if (selectedPaint || selectedRegion)
    return {
      ...base,
      topic: 'colours',
      sub: 'A panel selected',
      can: [
        {
          label: 'Paint it with a livery colour',
          point: '.lc-rack',
          when: () => liveryColours().length,
          tip: 'Click a card.'
        },
        { label: 'Make this shade a livery colour', point: '.lc-add', tip: 'Then name it, like “Gulf blue”.' },
        { label: 'Choose the real paint', run: () => actions['paint-catalogue']() },
        { label: 'Give it a gradient or a finish', point: '[data-fill-type]' }
      ],
      know: [
        'Panels with the same name are painted together.',
        'Change a livery colour with ✎: everything painted in it follows.'
      ],
      keys: ['Select several', 'Let go of the selection', 'This sheet']
    };
  return {
    ...base,
    sub: 'Nothing selected',
    can: [
      { label: 'Paint the whole car', run: () => actions.base() },
      { label: 'Add stripes', run: () => setTool('line') },
      { label: 'Add a shape or a number board', run: () => actions.shapes() },
      { label: 'Add a race number', run: () => setTool('text') },
      {
        label: 'Work on two sides next to each other',
        point: '#pair-switch',
        tip: 'Left + Right: a layer on both sides stays in step.'
      },
      { label: 'Plan the paints and the order', run: () => showInspectorTab('workshop') },
      { label: 'Make the Print pack', run: () => actions['print-pack']() }
    ],
    know: [
      'Click a panel or a shape on the car to select it.',
      entryList().length
        ? `This livery has ${entryList().length} entries: switch cars above the canvas.`
        : 'One livery for several cars? Add entries in the Workshop tab.'
    ],
    keys: ['Select', 'Line / stripes', 'Text / number', 'This sheet']
  };
}

// ------------------------------------------------------------------------ Articles
const HELP_ALL = HELP_GROUPS.flatMap(g => g.topics.map(t => ({ ...t, group: g })));
type HelpTopic = (typeof HELP_ALL)[number];
const helpTopic = (id: string) => HELP_ALL.find(t => t.id === id);
const helpPlain = (s: string) =>
  s
    .replace(/<[^>]*>/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/\s+/g, ' ')
    .trim();
const helpNormal = (s: string) =>
  helpPlain(s)
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
const HELP_INDEX = HELP_ALL.map(t => ({
  t,
  title: helpNormal(t.title),
  key: helpNormal(`${t.title} ${t.note} ${t.words || ''} ${t.body} ${t.group.title}`)
}));
/** Every word has to be in the article; a hit in the title comes first. */
function helpSearch(query: string): HelpTopic[] {
  const q = helpNormal(query),
    terms = q.split(' ').filter(Boolean);
  if (!terms.length) return [];
  return HELP_INDEX.filter(x => terms.every(w => x.key.includes(w)))
    .map(x => ({
      t: x.t,
      score: x.title === q ? 3 : x.title.includes(q) ? 2 : terms.some(w => x.title.includes(w)) ? 1 : 0
    }))
    .sort((a, b) => b.score - a.score || a.t.title.localeCompare(b.t.title))
    .map(x => x.t);
}
function helpMarked(text: string, query: string) {
  const terms = helpNormal(query)
    .split(' ')
    .filter(w => w.length > 1);
  if (!terms.length) return e(text);
  return text
    .split(new RegExp(`(${terms.join('|')})`, 'gi'))
    .map((part, i) => (i % 2 ? `<mark>${e(part)}</mark>` : e(part)))
    .join('');
}
function helpSnippet(t: HelpTopic, query: string) {
  const text = helpPlain(`${t.note} ${t.body}`),
    at = helpNormal(query)
      .split(' ')
      .map(w => text.toLowerCase().indexOf(w))
      .find(n => n >= 0),
    from = Math.max(0, (at ?? 0) - 50);
  return (from ? '…' : '') + text.slice(from, from + 150) + (from + 150 < text.length ? '…' : '');
}
function helpHits(query: string) {
  const list = helpSearch(query);
  return `<div class="help-crumb">Help / Search</div><h3 tabindex="-1">Find an answer</h3><p class="note" role="status">${list.length} ${list.length === 1 ? 'topic' : 'topics'} matching “${e(query)}”</p>${
    list
      .map(
        t =>
          `<button type="button" class="help-hit" data-help="${t.id}"><strong>${helpMarked(t.title, query)}</strong><small>${e(t.group.title)}</small><span>${helpMarked(helpSnippet(t, query), query)}</span></button>`
      )
      .join('') || '<p class="note">Try other words, or browse the topics.</p>'
  }`;
}
const helpRelated = (ids: string[]) =>
  `<div class="help-related">${ids
    .map(id => helpTopic(id))
    .filter(t => t !== undefined)
    .map(t => `<button type="button" class="help-chip" data-help="${t.id}">${e(t.title)} →</button>`)
    .join('')}</div>`;
/**
 * An article, in the Help window (full) or in the drawer.
 * @param extra What the drawer adds for the page you are on, under "In plain words".
 */
function helpArticle(t: HelpTopic, full: boolean, extra = '') {
  const i = HELP_ALL.indexOf(t),
    step = (x: HelpTopic | undefined, dir: 'prev' | 'next') =>
      x
        ? `<button type="button" class="help-step ${dir}" data-help="${x.id}"><small>${dir === 'prev' ? '← Before' : 'Next →'}</small>${e(x.title)}</button>`
        : '<span></span>';
  return `<article class="help-article"><div class="help-crumb">Help / ${e(t.group.title)}</div><h3 tabindex="-1">${e(t.title)}</h3>${
    t.id === helpHere ? '<span class="help-here">About this page</span>' : ''
  }<div class="help-plain"><b>In plain words</b><p>${e(t.note)}</p></div>${extra}<div class="help-body">${t.body}</div>${
    full && t.go && (project || !t.go.needs)
      ? `<div class="help-actions"><button type="button" data-help-go="${t.id}">Open ${e(t.go.label)} ↗</button></div>`
      : ''
  }${t.related?.length ? `<span class="help-k">Related guides</span>${helpRelated(t.related)}` : ''}<nav class="help-nextprev" aria-label="More guides">${step(HELP_ALL[i - 1], 'prev')}${step(HELP_ALL[i + 1], 'next')}</nav></article>`;
}
const helpRead = (id: string) => {
  if (helpTopic(id)) helpRecent = [id, ...helpRecent.filter(x => x !== id)].slice(0, 6);
};
/** The "? Help F1" pill beside a page's title: opens the drawer with the article about that page. */
const helpPill = () =>
  `<button type="button" class="help-pill" data-help-page title="Help for this page (F1)"><span class="q" aria-hidden="true">?</span>Help<kbd>F1</kbd></button>`;

// ------------------------------------------------------------------------ Help & Guides
/** Which first steps are done for the open livery; null when none is open. */
function helpDone(): boolean[] | null {
  if (!project) return null;
  const p = project,
    views = Object.values(p.template.views).filter(v => !!v),
    painted =
      (p.base || '#ffffff').toLowerCase() !== '#ffffff' ||
      views.some(v => v.regions.some(r => r.colour)) ||
      Object.values(p.views).some(list => list?.length);
  return [
    true,
    !preparing && !setup && views.some(v => v.regions.some(r => r.role === 'body')),
    !!painted,
    liveryColours().some(c => c.ref),
    (pref('hintsDone', []) || []).includes('share')
  ];
}
function helpHome() {
  const flags = helpDone(),
    total = HELP_FIRST_STEPS.length,
    done = flags ? flags.filter(Boolean).length : 0,
    next = flags ? flags.indexOf(false) : -1;
  return `<div class="help-home"><section class="help-startcard"><span class="help-k">Start here${flags ? ` · ${done} of ${total} done` : ''}</span><h3 tabindex="-1">Your first livery, step by step</h3>${
    flags
      ? `<div class="help-progress" role="progressbar" aria-label="Your first livery" aria-valuemin="0" aria-valuemax="${total}" aria-valuenow="${done}"><span style="width:${(done / total) * 100}%"></span></div>`
      : ''
  }<ol class="help-steps">${HELP_FIRST_STEPS.map(
    ([title, line, id], i) =>
      `<li class="${flags?.[i] ? 'done' : i === next ? 'next' : ''}"><button type="button" data-help="${id}"><i>${flags?.[i] ? '✓ Done' : i === next ? 'Next' : `Step ${i + 1}`}</i><b>${e(title)}</b><small>${e(line)}</small></button></li>`
  ).join(
    ''
  )}</ol><button type="button" class="ghost" data-help="first-livery">Read the whole guide →</button></section>${
    helpRecent.length ? `<div><span class="help-k">You read lately</span>${helpRelated(helpRecent)}</div>` : ''
  }<div><span class="help-k">Browse by topic · ${HELP_ALL.length} articles</span><div class="help-tiles">${HELP_GROUPS.map(
    g =>
      `<button type="button" class="help-tile" data-help="${g.topics[0].id}"><b>${e(g.title)}</b><em>${g.topics.length}</em><small>${e(g.words)}</small></button>`
  ).join(
    ''
  )}</div></div><div class="help-actions"><button type="button" data-help-keys>${icon('keyboard')}All keys<kbd>?</kbd></button></div></div>`;
}
function helpRail() {
  const current = helpWinQuery.trim() ? '' : helpWinTopic;
  return `<button type="button" class="help-topic help-start" data-help="home" ${current === 'home' ? 'aria-current="page"' : ''}>Help home</button>${HELP_GROUPS.map(
    g =>
      `<details class="help-group" data-help-group="${g.id}" ${helpGroupsOpen.has(g.id) || g.topics.some(t => t.id === current) ? 'open' : ''}><summary>${e(g.title)}<em>${g.topics.length}</em></summary>${g.topics
        .map(
          t =>
            `<button type="button" class="help-topic" data-help="${t.id}" ${t.id === current ? 'aria-current="page"' : ''}>${e(t.title)}${t.id === helpHere ? '<span class="help-herek">this page</span>' : ''}</button>`
        )
        .join('')}</details>`
  ).join('')}`;
}
const helpWindow = () => $('#help-window') as HTMLDialogElement;
function drawHelpWindow(focus = false) {
  const box = helpWindow(),
    reader = box.querySelector('.help-reader') as PageElement,
    t = helpTopic(helpWinTopic);
  (box.querySelector('.help-rail') as PageElement).innerHTML = helpRail();
  reader.innerHTML = helpWinQuery.trim() ? helpHits(helpWinQuery) : t ? helpArticle(t, true) : helpHome();
  reader.scrollTop = 0;
  if (focus) reader.querySelector('h3')?.focus({ preventScroll: true });
}
/** @param id An article, or 'home' for the start page. */
function openHelpWindow(id = 'home') {
  const box = helpWindow();
  if (helpOpen) toggleHelp(false);
  helpHere = helpContext().topic;
  if (!box.firstElementChild)
    box.innerHTML = `<section class="help-hub"><header class="help-header"><div class="help-heading"><span class="help-k">SlotForge Livery</span><h2>Help &amp; Guides</h2><p>From a white kit to your own colours.</p></div><label class="help-search"><span class="help-k">Find an answer</span><input type="search" data-help-search maxlength="200" placeholder="Search Help, such as stripes or masks"></label><button type="button" class="ghost icon-button help-close" data-help-shut aria-label="Close Help">${icon('close')}</button></header><div class="help-shell"><nav class="help-rail" aria-label="Help topics"></nav><div class="help-reader"></div></div></section>`;
  showHelpTopic(id);
  if (!box.open) box.showModal();
  box.querySelector('.help-reader h3')?.focus({ preventScroll: true });
}
function showHelpTopic(id: string) {
  helpWinQuery = '';
  (helpWindow().querySelector('[data-help-search]') as PageElement).value = '';
  helpWinTopic = helpTopic(id) ? id : 'home';
  helpRead(helpWinTopic);
  drawHelpWindow(true);
}

// ------------------------------------------------------------------------ The drawer
// What only Livery's drawer has: things to do right now, for what is selected.
function helpNowHTML(c: ReturnType<typeof helpContext>, items: HelpItem[]) {
  return items.length
    ? `<span class="help-k">What you can do now · ${e(c.sub)}</span><div class="hp-can">${items
        .map(
          (x, i) =>
            `<button type="button" data-help-do="${i}">${x.run ? icon('play') : icon('target')}<span>${e(x.label)}</span></button>`
        )
        .join('')}</div>`
    : '';
}
function helpMoreHTML(c: ReturnType<typeof helpContext>) {
  return `${c.know?.length ? `<span class="help-k">Good to know</span><ul class="help-list">${c.know.map(t => `<li>${e(t)}</li>`).join('')}</ul>` : ''}${
    c.tour && HELP_TOURS[c.tour]
      ? `<div class="help-tourcard"><p>${e(HELP_TOURS[c.tour].about)}</p><button type="button" data-help-tour="${c.tour}">${icon('target')}Start the tour</button></div>`
      : ''
  }${c.keys?.length ? `<span class="help-k">Keys</span><div class="hp-keylist">${keyRows(c.keys)}</div><button type="button" class="quiet hp-all" data-help-keys>${icon('keyboard')}All keys<kbd>?</kbd></button>` : ''}`;
}
function renderHelp(focus = false) {
  helpQueued = false;
  const drawer = $('#help-drawer');
  document.body.classList.toggle('help-open', helpOpen);
  drawer.hidden = !helpOpen;
  if (!helpOpen) return;
  const c = helpContext();
  // The drawer follows the page, also when you were reading something else; a search stays.
  if (c.topic !== helpHere) {
    helpHere = c.topic;
    helpDrawTopic = c.topic;
    if (!helpQuery.trim()) helpRead(c.topic);
  }
  const here = helpDrawTopic === helpHere,
    items = (c.can || []).filter(x => (!x.when || x.when()) && (x.run || (x.point && firstVisible(x.point)))),
    place = JSON.stringify([helpQuery, helpDrawTopic, helpHere]),
    shown = JSON.stringify([place, here && [c.sub, items.map(x => x.label), c.know, c.keys]]);
  helpItems = items;
  if (shown === helpShown && !focus) return;
  if (!drawer.firstElementChild)
    drawer.innerHTML = `<header class="help-dhead"><label class="help-dsearch"><span class="help-k">Search Help</span><input type="search" data-help-dsearch maxlength="200" placeholder="Search Help"></label><button type="button" class="help-key" data-help-close title="Close Help (Esc)" aria-label="Close Help">Esc</button></header><div class="help-dbody"></div><footer class="help-dfoot"><span><kbd>F1</kbd> help for this page</span><button type="button" data-help-full>Open in Help ↗</button></footer>`;
  const body = drawer.querySelector('.help-dbody') as PageElement,
    t = helpTopic(helpDrawTopic);
  // The same article with other things to do keeps its place.
  const scroll = place === helpPlace ? body.scrollTop : 0;
  helpShown = shown;
  helpPlace = place;
  body.innerHTML = helpQuery.trim()
    ? helpHits(helpQuery)
    : t
      ? helpArticle(t, false, here ? helpNowHTML(c, items) : '').replace(
          '<span class="help-k">Related guides</span>',
          (here ? helpMoreHTML(c) : '') + '<span class="help-k">Related guides</span>'
        )
      : '';
  body.scrollTop = scroll;
  if (focus) body.querySelector('h3')?.focus({ preventScroll: true });
}
function queueHelp() {
  if (!helpOpen || helpQueued) return;
  helpQueued = true;
  requestAnimationFrame(() => renderHelp());
}
function toggleHelp(open = !helpOpen, focus = open) {
  helpOpen = open;
  helpShown = '';
  helpHere = '';
  setHelpQuery('');
  setPreference('helpOpen', open);
  renderHelp(focus);
  // Pages and the canvas size themselves to the room beside the drawer.
  window.dispatchEvent(new Event('resize'));
  // With less room the view you are on stays in sight.
  document.querySelector('#view-strip .view-tab.active')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
}
function setHelpQuery(query: string) {
  helpQuery = query;
  const field = document.querySelector('#help-drawer [data-help-dsearch]');
  if (field && field.value !== query) field.value = query;
}
// A window over the page has its own article; it is shown in Help & Guides, on top.
function helpOfDialog() {
  const dlg = $('#dialog') as HTMLDialogElement;
  if (!dlg.open) return '';
  const known: Record<string, string> = {
    'panel-studio': 'panel-editor',
    'package-dialog': 'share',
    'decal-import-dialog': 'decals',
    'setup-dialog': 'add-car',
    'colour-dialog': 'colours',
    'paint-dialog': 'real-paints'
  };
  return Object.entries(known).find(([name]) => dlg.classList.contains(name))?.[1] || helpContext().topic;
}

// ------------------------------------------------------------------------ Tours
const HELP_TOURS: Record<string, { about: string; steps: HelpTourStep[] }> = {
  studio: {
    about: 'A short walk past the parts of the Paint Studio, on your own livery.',
    steps: [
      {
        at: '#tools',
        title: 'Tools',
        text: 'Select, paint, shapes, lines, text and decal artwork. Point at a tool to see its key.'
      },
      {
        at: '#layers-panel',
        title: 'Layers',
        text: 'Everything on this side of the car. Click to select, Shift-click for several.'
      },
      {
        at: '#canvas-wrap',
        title: 'The car',
        text: 'Click a panel or a shape to select it. Wheel to zoom, middle-drag to pan, right-click for more.'
      },
      { at: '#view-strip', title: 'Views', text: 'Each side of the car is its own view. Switch between them here.' },
      {
        at: '#pair-switch',
        title: 'Two sides',
        text: 'Work on Left and Right next to each other. A layer on both sides stays in step: change one and the other follows.'
      },
      {
        at: '#entry-switch',
        title: 'Entries',
        text: 'One livery, many cars: show each car with its own number and driver.'
      },
      {
        at: '.inspector-column',
        title: 'What you selected',
        text: 'Colour, finish, size and place of what you selected. Livery colours: change one and everything painted in it follows.'
      },
      {
        at: '#tab-workshop',
        title: 'Workshop',
        text: 'Real paints, the painting order, real size, entries and notes for this livery.'
      },
      {
        at: '#export-button',
        title: 'Print & export',
        text: 'The Print pack with plan and masks, pictures, and decals for SlotForge Decals.'
      },
      {
        at: '#help-button',
        title: 'Help & Guides',
        text: 'Every guide in one place. F1 opens help for the page you are on, and ? shows every key.'
      }
    ]
  },
  garage: {
    about: 'Where your cars, liveries, library, Trash and backups are.',
    steps: [
      {
        at: '.gr-rail',
        title: 'Sections',
        text: 'Recent liveries, your cars, the library you reuse, the Trash and backups.'
      },
      { at: '.gr-tools', title: 'Find and add', text: 'Search and filter what is shown, or add something new.' },
      {
        at: '.gr-main',
        title: 'Your liveries',
        text: 'Open starts painting. Click a card to see its details beside the grid.'
      },
      {
        at: '.gr-detail',
        title: 'Details',
        text: 'What you can do with what you chose: open, share, or move it to the Trash.'
      },
      {
        at: '#help-button',
        title: 'Help & Guides',
        text: 'Every guide in one place. F1 opens help for the page you are on, and ? shows every key.'
      }
    ]
  }
};
function startTour(id: string) {
  const steps = (HELP_TOURS[id]?.steps || []).filter(s => firstVisible(s.at));
  if (!steps.length) return toast('Nothing to show here yet.');
  helpTour = { id, steps, at: 0 };
  drawTour();
}
// A single mark from the drawer: points at one control.
function pointAt(item: HelpItem) {
  const at = item.point;
  if (!at) return;
  const el = firstVisible(at);
  if (!el) return;
  el.scrollIntoView({ block: 'nearest' });
  helpTour = { id: 'point', steps: [{ at, title: item.label, text: item.tip || 'Here.' }], at: 0 };
  drawTour();
}
function endTour() {
  helpTour = null;
  $('#help-tour').hidden = true;
  $('#help-tour').replaceChildren();
}
function drawTour(): void {
  const box = $('#help-tour');
  if (!helpTour) return endTour();
  const step = helpTour.steps[helpTour.at],
    el = firstVisible(step.at);
  if (!el) return helpTour.at < helpTour.steps.length - 1 ? (helpTour.at++, drawTour()) : endTour();
  const r = el.getBoundingClientRect(),
    single = helpTour.steps.length === 1,
    last = helpTour.at === helpTour.steps.length - 1;
  box.hidden = false;
  box.innerHTML = `<div class="ht-ring" style="left:${r.left - 4}px;top:${r.top - 4}px;width:${r.width + 8}px;height:${r.height + 8}px"></div><div class="ht-coach" role="dialog" aria-modal="true" aria-labelledby="ht-title"><span class="ht-count">${single ? 'Here' : `Tour · ${helpTour.at + 1} of ${helpTour.steps.length}`}</span><b id="ht-title">${e(step.title)}</b><p>${e(step.text)}</p><div class="ht-row">${single ? '' : `<button data-tour-back ${helpTour.at ? '' : 'disabled'}>Back</button>`}<span class="ht-grow"></span>${single ? '' : '<span class="ht-esc">Esc ends</span>'}<button class="primary" data-tour-next>${single ? 'Got it' : last ? 'Done' : 'Next'}</button></div></div>`;
  // Both were just written into the box.
  placeCoach(box.querySelector('.ht-coach') as PageElement, r);
  (box.querySelector('[data-tour-next]') as PageElement).focus();
}
// Beside the control when there is room, else below or above it, else inside its top corner.
function placeCoach(coach: HTMLElement, r: DOMRect) {
  const w = coach.offsetWidth,
    h = coach.offsetHeight,
    vw = innerWidth,
    vh = innerHeight,
    gap = 16,
    clampY = (y: number) => Math.max(8, Math.min(vh - h - 8, y)),
    clampX = (x: number) => Math.max(8, Math.min(vw - w - 8, x));
  let x, y;
  if (r.right + gap + w < vw - 8 && r.width < vw * 0.5) [x, y] = [r.right + gap, clampY(r.top)];
  else if (r.left - gap - w > 8 && r.width < vw * 0.5) [x, y] = [r.left - gap - w, clampY(r.top)];
  else if (r.bottom + gap + h < vh - 8) [x, y] = [clampX(r.left), r.bottom + gap];
  else if (r.top - gap - h > 8) [x, y] = [clampX(r.left), r.top - gap - h];
  else [x, y] = [clampX(r.left + 20), clampY(r.top + 20)];
  coach.style.left = x + 'px';
  coach.style.top = y + 'px';
}

// ------------------------------------------------------------------------ Keyboard sheet
function toggleKeys(open = !helpKeysOpen) {
  helpKeysOpen = open;
  const sheet = $('#help-keys');
  sheet.hidden = !open;
  if (!open) return sheet.replaceChildren();
  sheet.innerHTML = `<div class="hk-sheet" role="dialog" aria-modal="true" aria-labelledby="hk-title"><div class="hk-head"><h2 id="hk-title">Keyboard</h2><span class="hk-hint">Press <kbd>?</kbd> to open, <kbd>Esc</kbd> to close</span><button class="hp-close" data-keys-close aria-label="Close">${icon('close')}</button></div><div class="hk-cols">${HELP_KEYS.map(
    ([group, list]) => `<section><h4>${e(group)}</h4>${keyRows(list)}</section>`
  ).join('')}</div><p class="hk-note">Tool keys work on the canvas, not while you type in a field.</p></div>`;
  (sheet.querySelector('[data-keys-close]') as PageElement).focus();
}

// ------------------------------------------------------------------------ Events
document.addEventListener('click', ev => {
  const b = eventClosest(ev, 'button');
  if (eventField(ev).id === 'help-keys') return toggleKeys(false);
  if (!b) return;
  if (b.hasAttribute('data-help-close')) toggleHelp(false);
  else if (b.hasAttribute('data-help-page')) toggleHelp(true);
  else if (b.hasAttribute('data-help-shut')) helpWindow().close();
  else if (b.hasAttribute('data-help-full')) openHelpWindow(helpQuery.trim() ? 'home' : helpDrawTopic);
  else if (b.dataset.helpGo) {
    const action = helpTopic(b.dataset.helpGo)?.go?.action;
    helpWindow().close();
    if (action) actions[action]();
  } else if (b.dataset.help) {
    if (helpWindow().open) showHelpTopic(b.dataset.help);
    else {
      setHelpQuery('');
      helpDrawTopic = b.dataset.help;
      helpRead(helpDrawTopic);
      renderHelp(true);
    }
  } else if (b.dataset.helpDo !== undefined) {
    const item = helpItems[Number(b.dataset.helpDo)];
    if (!item) return;
    if (item.run) {
      item.run();
      queueHelp();
    } else pointAt(item);
  } else if (b.dataset.helpTour) startTour(b.dataset.helpTour);
  else if (b.hasAttribute('data-help-keys')) {
    if (helpWindow().open) helpWindow().close();
    toggleKeys(true);
  } else if (b.hasAttribute('data-keys-close')) toggleKeys(false);
  else if (b.hasAttribute('data-tour-next')) {
    if (helpTour && helpTour.at < helpTour.steps.length - 1) {
      helpTour.at++;
      drawTour();
    } else endTour();
  } else if (b.hasAttribute('data-tour-back') && helpTour?.at) {
    helpTour.at--;
    drawTour();
  }
});
document.addEventListener('input', ev => {
  const field = eventField(ev);
  if (field.matches?.('[data-help-search]')) {
    helpWinQuery = field.value || '';
    drawHelpWindow();
  } else if (field.matches?.('[data-help-dsearch]')) {
    helpQuery = field.value || '';
    renderHelp();
  }
});
// A click beside the window closes it; the topics you opened in the list stay open.
$('#help-window').addEventListener('click', ev => {
  if (ev.target === helpWindow()) helpWindow().close();
});
$('#help-window').addEventListener(
  'toggle',
  ev => {
    const group = eventField(ev).dataset?.helpGroup;
    if (!group) return;
    if (eventField(ev).hasAttribute('open')) helpGroupsOpen.add(group);
    else helpGroupsOpen.delete(group);
  },
  true
);
// Captured before the app's own keys, so Esc ends a tour without also letting go of the selection.
window.addEventListener(
  'keydown',
  ev => {
    const typing = eventField(ev).matches?.('input,textarea,select,[contenteditable]');
    // Keys in Help & Guides stay there: the page under it must not hear Delete or a tool key.
    if (helpWindow().open) {
      ev.stopImmediatePropagation();
      if (ev.key === 'F1') ev.preventDefault();
      return;
    }
    if (helpTour) {
      const go = { Escape: 'end', ArrowRight: 'next', ArrowLeft: 'back' }[ev.key];
      if (!go) return;
      ev.preventDefault();
      ev.stopImmediatePropagation();
      if (go === 'end') endTour();
      else if (go === 'next') $('#help-tour [data-tour-next]')?.click();
      else $('#help-tour [data-tour-back]')?.click();
      return;
    }
    if (helpKeysOpen && (ev.key === 'Escape' || (ev.key === '?' && !typing))) {
      ev.preventDefault();
      ev.stopImmediatePropagation();
      return toggleKeys(false);
    }
    if (ev.key === 'F1') {
      ev.preventDefault();
      // The drawer is under a window, so help for a window opens on top of it.
      const about = helpOfDialog();
      return about ? openHelpWindow(about) : toggleHelp();
    }
    // Esc closes the drawer when it has the focus, or when Esc has nothing else to let go of.
    if (ev.key === 'Escape' && helpOpen && !$('#dialog').open && !document.querySelector('.pop-menu:not([hidden])')) {
      const inside = $('#help-drawer').contains(document.activeElement),
        idle = !typing && !drawPoints.length && !selected && !selectedPaint && !selectedRegion && !multiSelected.size;
      if (inside || (idle && !setup && !packLarge)) {
        ev.preventDefault();
        ev.stopImmediatePropagation();
        return toggleHelp(false);
      }
    }
    if (ev.key === '?' && !typing && !ev.ctrlKey && !ev.metaKey && !$('#dialog').open) {
      ev.preventDefault();
      ev.stopImmediatePropagation();
      toggleKeys(true);
    }
  },
  true
);
window.addEventListener('resize', () => {
  if (helpTour) drawTour();
});
// The drawer follows the page: the pages redraw themselves, and the studio calls queueHelp().
new MutationObserver(queueHelp).observe(document.body, { attributes: true, attributeFilter: ['class'] });
for (const id of ['garage-page', 'setup-page', 'pack-page', 'settings-page', 'show-page'])
  new MutationObserver(queueHelp).observe(document.getElementById(id) as HTMLElement, {
    childList: true
  });

// The version comes from the app, so it is never out of date.
function startHelp() {
  window.desktop
    ?.version?.()
    .then(v => {
      appVersion = String(v || '');
      const tag = document.querySelector('#app-menu .version');
      if (tag && appVersion) tag.textContent = 'v' + appVersion;
      helpShown = '';
      queueHelp();
    })
    .catch(() => {});
  if (pref('helpOpen', false)) toggleHelp(true, false);
}
