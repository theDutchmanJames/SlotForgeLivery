// Livery renderer · The articles of Help & Guides, grouped as in SlotForge Anvil and Frame.
// Classic script: shares top-level names with the other renderer/app/*.js files.
// Load order is fixed in index.html.
'use strict';
/**
 * One article. note is the "In plain words" line and body is HTML; both are ours, never user text.
 * go is the action behind the "Open …" button; needs: it only works with a livery open.
 */
type HelpArticle = {
  id: string;
  title: string;
  note: string;
  body: string;
  words?: string;
  related?: string[];
  go?: { action: keyof typeof actions; label: string; needs?: boolean };
};
type HelpGroup = { id: string; title: string; words: string; topics: HelpArticle[] };

// The first livery, step by step: title, line, and the article it opens. helpDone() ticks them off.
const HELP_FIRST_STEPS: [string, string, string][] = [
  ['Add a car', 'A drawing, a photo, or a stock car from the Showroom.', 'add-car'],
  ['Choose its panels', 'Click everything that gets paint, then name the parts.', 'panels'],
  ['Paint it', 'Livery colours, stripes, numbers and decals.', 'studio'],
  ['Choose the real paints', 'Match each livery colour to a paint you can buy.', 'real-paints'],
  ['Take it to the bench', 'The Print pack: plan, masks and pictures.', 'print-pack']
];

const HELP_GROUPS: HelpGroup[] = [
  {
    id: 'start',
    title: 'Getting started',
    words: 'Your first livery, the Start page and stock cars',
    topics: [
      {
        id: 'first-livery',
        title: 'Your first livery',
        note: 'Add a car, click the panels that get paint, paint them, choose the real paints and print the plan and masks.',
        words: 'begin start guide steps new tutorial',
        related: ['add-car', 'studio', 'real-paints', 'print-pack'],
        go: { action: 'add-car', label: 'Add a car' },
        body: `<ol class="help-howto">
          <li><b>Add a car.</b> Use a drawing (SVG, EPS or PDF) or a photo, or pick a stock car in the Showroom.</li>
          <li><b>Choose the panels.</b> Click everything you will paint. Windows, lights and wheels stay as drawn.</li>
          <li><b>Set the size.</b> With the length of the real car and the scale, masks and decals print at the size of your model. You can skip this and do it later.</li>
          <li><b>Paint it.</b> Click a panel on the car and give it a colour. Add stripes, shapes, numbers and decals with the tools on the left.</li>
          <li><b>Choose the real paints.</b> Match each livery colour to a paint you have or want to buy.</li>
          <li><b>Print.</b> Choose <b>Print &amp; export › Print pack</b> for the plan, the masks and pictures.</li>
        </ol>
        <p class="help-tip"><b>Tip:</b> just looking round? Choose <b>Try the sample car</b> or a stock car. You need no drawing of your own.</p>`
      },
      {
        id: 'start-page',
        title: 'The Start page',
        note: 'The Start page shows when no livery is open. Go on with your last livery from here, or start a new one.',
        words: 'home welcome continue recent drop file',
        related: ['first-livery', 'stock-cars', 'garage'],
        go: { action: 'start-page', label: 'the Start page' },
        body: `<ul class="help-list">
          <li><b>Drop a drawing</b> of your car anywhere on the page to start <b>Add a car</b> with that file.</li>
          <li><b>Continue</b> opens your last livery.</li>
          <li><b>Next on this livery</b> lists what is still open, such as real paints to choose or a view without a real size.</li>
          <li><b>A new livery on one of your cars</b> starts again on a car you already have.</li>
        </ul>
        <p>To come back here, choose <b>Start page</b> in the ≡ menu. Livery saves the open livery and closes it.</p>`
      },
      {
        id: 'stock-cars',
        title: 'Stock cars',
        note: 'The Showroom has race cars that are ready to paint, with their panels already named.',
        words: 'showroom ready made template example car',
        related: ['add-car', 'studio', 'cars'],
        go: { action: 'showroom', label: 'the Showroom' },
        body: `<p>Every stock car has a left and right side, the top and an angled view.</p>
        <ol class="help-howto">
          <li>Click a car to see its views. The buttons on top show one kind of car.</li>
          <li>Give the livery a name and choose the scale of your model.</li>
          <li>Start painting. The car is added to your Garage the first time you paint it.</li>
        </ol>`
      }
    ]
  },
  {
    id: 'car',
    title: 'Your car',
    words: 'Adding a car, its panels, parts and size',
    topics: [
      {
        id: 'add-car',
        title: 'Add a car',
        note: 'Bring in a drawing or a photo of your car. Livery then walks you through its panels, parts and size.',
        words: 'import template drawing svg eps pdf png jpg photo view side angle new car',
        related: ['panels', 'parts', 'size', 'stock-cars'],
        go: { action: 'add-car', label: 'Add a car' },
        body: `<ol class="help-howto">
          <li>Give the car a name you will know it by, and choose the scale of your model.</li>
          <li>Choose the file and which side of the car it shows.</li>
          <li>Click the panels, name the parts and set the size in the next steps.</li>
        </ol>
        <h4>Which file works best</h4>
        <ul class="help-list">
          <li><b>SVG, EPS and PDF</b> drawings keep their panels. Flat drawings with closed outlines work best.</li>
          <li><b>PNG, JPG and WebP</b> photos: let Livery look for the panels, or trace them by hand.</li>
          <li>A car has up to six views: front, top, left, right, rear and angled. Add only the ones you need.</li>
        </ul>
        <details class="help-more"><summary>How large can a file be?</summary><p>5 MB for an SVG of a car, 25 MB for EPS and PDF, and 10 MB for a picture.</p></details>`
      },
      {
        id: 'panels',
        title: 'Choose the panels',
        note: 'Click everything that gets paint. What you leave out stays as it was drawn.',
        words:
          'setup region area paintable missing windows lights wheels trace filtered find lines gap photo automatic',
        related: ['parts', 'panel-editor', 'add-car'],
        body: `<ul class="help-list">
          <li><b>Click a panel</b> to add it, and click again to leave it as drawn. The list beside the car does the same.</li>
          <li><b>Paint every panel</b> takes them all. <b>Clear</b> starts again.</li>
          <li>Windows, lights and wheels usually stay as drawn.</li>
        </ul>
        <h4>Is a panel missing?</h4>
        <ul class="help-list">
          <li><b>None, Small, Medium, Large</b>: Livery works the panels out from the lines of the drawing. The words say how large a gap in a line may be.</li>
          <li><b>Detailed editor</b> brings back small areas that were filtered out.</li>
          <li><b>Trace by hand</b> lets you draw the outline of a panel yourself.</li>
        </ul>
        <h4>A photo</h4>
        <p>Choose <b>Find panels in the photo</b>. Livery offers areas of one colour as a start. Reflections can split a panel: click every piece of it, and give them the same part name. A photo with even light works best.</p>
        <p class="help-tip"><b>Tip:</b> not sure about a panel? Choose <b>Set up car</b> under the canvas to change this later.</p>`
      },
      {
        id: 'parts',
        title: 'Name the parts',
        note: 'A part is what you paint in one go, such as Body, Bonnet or Doors. Panels in the same part are painted together.',
        words: 'label name group body bonnet doors roof setup',
        related: ['panels', 'colours', 'size'],
        body: `<ol class="help-howto">
          <li>Choose a part on the right, or add one with a name of your own.</li>
          <li>Click the panels that belong to it.</li>
          <li>Go on with the next part.</li>
        </ol>
        <p>One <b>Body</b> for the whole car is fine too: choose <b>Skip: one Body is fine</b>.</p>
        <p class="help-tip"><b>Tip:</b> in the Paint Studio you can still give one panel of a part its own colour.</p>`
      },
      {
        id: 'size',
        title: 'Set the real size',
        note: 'Livery needs to know how big your model is to print masks and decals at the right size.',
        words: 'scale mm millimetres length width measure real size 1:32 1:24',
        related: ['print-pack', 'workshop', 'true-size'],
        body: `<ul class="help-list">
          <li>Enter the length of the <b>real car</b> and choose the scale. Livery works out your model: 4420 mm at 1:32 is 138 mm.</li>
          <li>Or measure your body shell from bumper to bumper, and choose <b>type the model size</b>.</li>
          <li>You can skip this and set it later in the <b>Workshop</b> tab, for each view.</li>
        </ul>
        <p>With a size set, positions read in millimetres and the rulers measure from the edge of the car.</p>`
      },
      {
        id: 'panel-editor',
        title: 'The detailed panel editor',
        note: 'For complicated drawings: choose, name or leave out many areas at once, and bring back small ones.',
        words: 'panel studio regions reference only protected detail generate vector trace',
        related: ['panels', 'parts'],
        body: `<ul class="help-list">
          <li><b>Click</b> an area to choose it, or drag a box round several.</li>
          <li><b>Apply a label</b> names the chosen areas and makes them paintable.</li>
          <li><b>Reference only</b> keeps an area as it was drawn, without paint.</li>
          <li><b>Add filtered areas</b> brings back small details that were left out.</li>
          <li><b>Generate all vector regions</b> gives every shape in the drawing a role: body, protected or detail.</li>
        </ul>
        <p>Trace a missing area with <b>Trace a new region</b>: click for a corner, drag for a curve, and press Enter to close it.</p>`
      }
    ]
  },
  {
    id: 'paint',
    title: 'Paint Studio',
    words: 'Colours, shapes, stripes, numbers, decals and layers',
    topics: [
      {
        id: 'studio',
        title: 'The Paint Studio',
        note: 'This is where you paint. Tools and layers are on the left, the car is in the middle, and what you selected is on the right.',
        words: 'canvas workspace zoom pan snap grid rulers guides finish preview views tabs undo',
        related: ['colours', 'lines', 'text', 'layers'],
        body: `<ol class="help-howto">
          <li>Click a panel on the car, or <b>Base paint</b> in Layers for the whole car.</li>
          <li>Choose a colour on the right.</li>
          <li>Add stripes, shapes, numbers and decals with the tools on the left.</li>
        </ol>
        <h4>Moving round</h4>
        <ul class="help-list">
          <li><b>Mouse wheel</b> zooms. <b>Middle-drag</b>, or Ctrl and drag, moves the car. <b>Fit</b> shows it all again.</li>
          <li>The tabs above the canvas switch between the views of the car.</li>
          <li><b>Right-click</b> the artwork for everything you can do with it.</li>
        </ul>
        <h4>The switches under the canvas</h4>
        <ul class="help-list">
          <li><b>Snap</b> lines things up with guides, the middle of the car and the edges of the panels. A point you draw, or a corner you move, lands exactly on a door line or wheel arch. A small ring shows where.</li>
          <li><b>Grid</b> and <b>Rulers</b> help you measure. Drag out of a ruler to make a guide, and drag it back to remove it.</li>
          <li><b>Finish</b> shows gloss, metallic, chrome and the other effects on screen. It changes nothing in print.</li>
        </ul>`
      },
      {
        id: 'colours',
        title: 'Livery colours',
        note: 'Give each colour of your livery a name. Change the colour once, and everything painted in it follows.',
        words: 'palette swatch panel paint fill gradient finish gloss satin matte metallic metal flake pearl candy colour shift chameleon chrome gold brushed carbon fibre weave fluorescent neon effect strength eyedropper merge',
        related: ['real-paints', 'parts', 'workshop'],
        body: `<ul class="help-list">
          <li><b>Click a colour card</b> to paint what you selected with it.</li>
          <li><b>New colour</b> adds the shade you are using. Name it, such as “Gulf blue”.</li>
          <li>The <b>pencil</b> on a card changes its name or shade, or merges it into another colour.</li>
          <li><b>Right-click</b> a card to remove it. What was painted stays painted.</li>
        </ul>
        <h4>Gradients and finishes</h4>
        <ul class="help-list">
          <li><b>Gradient</b> blends from 2 to 8 colours. Set their places, the direction and the strength.</li>
          <li><b>Paint effect</b> shows ten looks in your own colour: solid, metallic, metal flake, pearl, candy, colour shift, chrome, brushed metal, carbon fibre and fluorescent. A yellow chrome looks like gold.</li>
          <li><b>Finish</b> is matte, satin or gloss. <b>Strength</b> makes the effect and finish softer or bolder.</li>
        </ul>
        <p class="help-tip"><b>Tip:</b> the eyedropper picks any colour on your screen, also from a photo.</p>`
      },
      {
        id: 'shapes',
        title: 'Shapes and number boards',
        note: 'Draw rectangles, ellipses and free shapes, or add a ready-made number board, roundel or chequered band.',
        words:
          'rectangle ellipse polygon draw bezier curve roundel shield star points edit outline shadow grow shrink offset',
        related: ['text', 'fit', 'layers', 'both-sides'],
        go: { action: 'shapes', label: 'Add a shape', needs: true },
        body: `<ul class="help-list">
          <li><b>Rectangle (R)</b> and <b>Ellipse (E)</b>: drag on the car. The layer is made for you.</li>
          <li><b>Draw shape (P)</b>: click for a corner, drag for a curve. Click the first point or press Enter to close it. Backspace takes the last point back.</li>
          <li><b>Edit points (A)</b> moves the points and curves afterwards.</li>
          <li><b>Add a shape</b>, in the right-click menu, has number boards, roundels, a chequered band, a shield and a star.</li>
        </ul>
        <p>Shapes are cut off at the edge of the bodywork, and windows stay clear. So a shape may run over the edge.</p>
        <p><b>Grow or shrink</b>, in the right-click menu, moves the whole edge of a shape by the same distance.</p>
        <p>Under <b>Outline</b> you give a shape an edge in any colour and width. <b>Shadow</b> adds a hard drop shadow.</p>`
      },
      {
        id: 'lines',
        title: 'Lines and stripes',
        note: 'Draw one line, and it can be a single stripe, a double stripe, or a broad one with fine lines beside it.',
        words: 'racing stripe pinstripe path pattern width gap double triple border edge follow panel outline',
        related: ['shapes', 'colours', 'both-sides'],
        body: `<ol class="help-howto">
          <li>Choose <b>Line / stripes (L)</b>.</li>
          <li>Click for corners, or click and drag for curves.</li>
          <li>Press Enter or Esc, or right-click, to finish. <b>Cancel</b> throws the line away.</li>
        </ol>
        <ul class="help-list">
          <li>Start with a <b>single, double or triple</b> stripe, then change the stripes one by one.</li>
          <li>Each stripe has its own colour, width and gap.</li>
          <li><b>Edit points (A)</b> changes the curve afterwards.</li>
        </ul>
        <h4>Along the edge of a panel or shape</h4>
        <p>Select a panel or a shape, right-click and choose <b>Line along the edge</b>. Set the width, the distance from the edge and the colour. The line follows the wheel arches and windows, and you can change it like any other line.</p>
        <p class="help-tip"><b>Tip:</b> start and end outside the car. The line is cut off neatly at the bodywork.</p>`
      },
      {
        id: 'text',
        title: 'Text and race numbers',
        note: 'Type a number or a name, choose the typeface, and let it follow the car.',
        words: 'font typeface letters bend driver team outline import ttf otf',
        related: ['entries', 'fit', 'shapes'],
        body: `<ul class="help-list">
          <li><b>Text / number (T)</b> puts text on the car. Type it on the right.</li>
          <li><b>Typeface</b> lists the fonts. <b>Import font</b> brings in your own: TTF, OTF, WOFF or WOFF2.</li>
          <li><b>Bend</b> arches the text along a curved panel or a roundel.</li>
          <li><b>Space letters</b> keeps the shape of the letters when you widen the text. <b>Stretch letters</b> widens them.</li>
          <li><b>Outline</b> sits outside the letters, so a number keeps its full shape.</li>
        </ul>
        <p><b>Turn into a shape</b>, in the right-click menu, makes a drawn shape of the letters. You can then change their points, but no longer the words.</p>
        <h4>One livery for several cars</h4>
        <p><b>Text comes from</b> takes the number, driver or team from the entries of this livery.</p>`
      },
      {
        id: 'decals',
        title: 'Decal artwork',
        note: 'Put logos and decals on the car from a picture, a drawing, or a sheet made in SlotForge Decals.',
        words: 'image logo sponsor sfsheet sfdecal png svg import transparent crop sheet',
        related: ['fit', 'send-decals', 'library'],
        body: `<ul class="help-list">
          <li><b>Import decal artwork (I)</b> opens a picture (PNG, JPG, WebP) or a drawing (SVG, EPS, PDF). See-through parts stay see-through.</li>
          <li><b>A Decals sheet</b> (.sfsheet or .sfdecal) shows every decal on it. Choose the ones you want.</li>
          <li><b>A PDF or SVG sheet</b>: switch on <b>Select separate decals</b> and draw a box round each one.</li>
        </ul>
        <p><b>Import to library</b> keeps the decals for later and leaves the car as it is. Then use <b>Place</b> on the one you want. To put them all on the car now, switch on <b>Place all selected decals together</b>.</p>
        <p>Artwork keeps its own colours. To change the artwork itself, edit it in SlotForge Decals and import it again.</p>`
      },
      {
        id: 'fit',
        title: 'Position, size and fit',
        note: 'Put artwork exactly where you want it, and lean or pinch it so it follows a panel seen at an angle.',
        words: 'move resize rotate skew pinch compress perspective angled align nudge',
        related: ['studio', 'select-many', 'size'],
        body: `<ul class="help-list">
          <li><b>Drag</b> to move, and drag the corner handle to resize.</li>
          <li><b>Arrow keys</b> nudge. Hold Shift for bigger steps.</li>
          <li><b>Position &amp; size</b> has the exact numbers, in millimetres when the view has a real size.</li>
          <li><b>Align &amp; distribute</b> centres one thing on the car, or lines up several with each other.</li>
        </ul>
        <h4>Fit to an angled view</h4>
        <p>Choose a starting angle under <b>Fit to angled view</b>, then adjust it. <b>Pinch</b> makes one end smaller, so it seems further away.</p>`
      },
      {
        id: 'layers',
        title: 'Layers',
        note: 'Every stripe, number and decal is a layer. The one at the top of the list is in front.',
        words: 'order front back group lock hide forward backward drag list copy appearance',
        related: ['select-many', 'both-sides', 'studio'],
        body: `<ul class="help-list">
          <li><b>Click</b> a row to select it. <b>Drag</b> a row to change the order.</li>
          <li><b>Right-click</b> for Bring to front, Bring forward, Send backward and Send to back.</li>
          <li><b>Copy appearance</b> and <b>Paste appearance</b>, also in that menu, give another layer the same look.</li>
          <li><b>Lock</b> a layer so you cannot move it by accident.</li>
          <li><b>Base paint</b> at the bottom is the colour of the whole car.</li>
        </ul>`
      },
      {
        id: 'select-many',
        title: 'Work on several at once',
        note: 'Select several layers or panels, and change, line up or group them together.',
        words:
          'multi select group align space evenly scale shift ctrl combine join merge union cut out subtract hole overlap intersect',
        related: ['layers', 'fit', 'library'],
        body: `<ul class="help-list">
          <li><b>Shift-click</b> on the car or in Layers to add one or take it out.</li>
          <li>Colour and finish change all of them.</li>
          <li><b>Align &amp; distribute</b> lines them up with each other, or spaces them evenly. It goes by what you see, so a number is centred on its digits.</li>
          <li><b>Join</b> makes one shape of them. <b>Cut out</b> takes the upper shapes out of the lowest one, such as a number out of a stripe. <b>Keep the overlap</b> leaves only what they share.</li>
          <li><b>Group selection</b> keeps them together. Open the group in Layers to change one part of it.</li>
          <li>The corner handle scales them together, with their line widths and gaps.</li>
        </ul>`
      },
      {
        id: 'both-sides',
        title: 'Both sides of the car',
        note: 'Work on two sides next to each other, and let a layer on one side follow the other.',
        words: 'mirror left right front rear pair sync step copy view other side',
        related: ['layers', 'studio'],
        go: { action: 'pair', label: 'two sides', needs: true },
        body: `<p>Choose <b>Left + Right</b>, or any two sides, above the canvas. Click the other side to work on it.</p>
        <h4>Keep a layer in step</h4>
        <p>Click the dot between the two sides, or choose <b>On another side…</b> in the right-click menu:</p>
        <ul class="help-list">
          <li><b>Mirrored, in step</b>: the place and shape are mirrored, and text stays readable.</li>
          <li><b>The same, in step</b>: the same on both sides.</li>
          <li><b>A copy, then on its own</b>: changes are not passed on.</li>
          <li><b>This side only</b>: takes it off the other side.</li>
        </ul>
        <p><b>Everything on both sides</b> does this for every layer at once.</p>`
      }
    ]
  },
  {
    id: 'workshop',
    title: 'Workshop and print',
    words: 'Real paints, entries, masks, plans and pictures',
    topics: [
      {
        id: 'workshop',
        title: 'The Workshop tab',
        note: 'Everything you need before you spray: the real size, the paints, the order to paint in, and the entries.',
        words:
          'real width notes order spray mask lightest how much paint amount ml area cm2 check warning thin covered hidden window',
        related: ['real-paints', 'size', 'entries', 'print-pack'],
        body: `<ul class="help-list">
          <li><b>Real width of this view</b> sets the size for masks and decals.</li>
          <li><b>Livery colours</b> shows each colour with its real paint.</li>
          <li><b>Painting order</b> is one step per paint, the lightest first. With a real size it also shows how many square centimetres each colour covers, and roughly how much paint that takes.</li>
          <li><b>Paint check</b> warns you before you print: a colour you never see, a detail too thin to mask, or a number that falls over a window. Click a line to select that artwork.</li>
          <li><b>Shopping list</b> has the paints you do not have yet.</li>
          <li><b>Entries</b> are the cars that race in this livery.</li>
        </ul>`
      },
      {
        id: 'real-paints',
        title: 'Choose the real paints',
        note: 'Match each livery colour to a paint you can buy, and get a shopping list of the ones you miss.',
        words: 'tamiya humbrol brand code closest match shopping list have it my paints catalogue spray',
        related: ['colours', 'workshop', 'print-pack'],
        go: { action: 'paint-catalogue', label: 'the paint list', needs: true },
        body: `<ol class="help-howto">
          <li>Edit a livery colour, or select something painted in it, and choose <b>Choose the real paint</b>.</li>
          <li>Pick one of the closest matches, or search by brand, name or code.</li>
          <li>Tick <b>Have it?</b> for the paints on your shelf. The rest go on the shopping list.</li>
        </ol>
        <p>Is your paint not in the list? Add it under <b>My paints</b>.</p>
        <p class="help-tip"><b>Tip:</b> colours on a screen are never exact. Check the maker's chart or spray a test card first.</p>`
      },
      {
        id: 'entries',
        title: 'Entries: one livery, many cars',
        note: 'Give each car its own number, driver and team, without making the livery again.',
        words: 'race number driver team list club csv paste',
        related: ['text', 'print-pack', 'send-decals'],
        go: { action: 'entries', label: 'the entries', needs: true },
        body: `<ol class="help-howto">
          <li>Open <b>Entries</b> in the Workshop tab. Add the cars one by one, or paste a list with one car per line: number, driver, team.</li>
          <li>Select a text layer and set <b>Text comes from</b> to Race number, Driver or Team.</li>
          <li>Switch between the cars above the canvas to check each one.</li>
        </ol>
        <p>In the Print pack, <b>All entries</b> prints the ticked pages for every car. An entry can also have its own number colour.</p>`
      },
      {
        id: 'print-pack',
        title: 'The Print pack',
        note: 'One PDF with everything for your bench: the plan, the painting order and the masks.',
        words:
          'pdf mask template page paper a4 a3 letter crop marks check bar order print cut cutter vinyl cricut silhouette svg plotter',
        related: ['size', 'true-size', 'pictures', 'send-decals'],
        go: { action: 'print-pack', label: 'the Print pack', needs: true },
        body: `<ol class="help-howto">
          <li>Tick the pages you want. Click a page to see it large.</li>
          <li>Drag the pages on the right into the order you like.</li>
          <li>Choose <b>Save the pack as one PDF</b>.</li>
        </ol>
        <h4>Masks</h4>
        <ul class="help-list">
          <li>There is one mask per colour. They need the real size of the view.</li>
          <li><b>Leave later colours open</b> keeps the masks simple: what gets a darker colour later may stay open now, because it is painted over. Switch it off to see only the colour of that coat.</li>
          <li>A colour that is completely covered by others gets no mask.</li>
          <li>Print at <b>100 %</b>, not “fit to page”, and measure the <b>50 mm bar</b> to check.</li>
          <li><b>Both sides on one page</b> saves paper.</li>
        </ul>
        <h4>Cutting the masks</h4>
        <ul class="help-list">
          <li><b>Save SVG</b> or <b>Save DXF</b> puts the ticked masks in one file, at the size of your model. Use SVG for Cricut and Silhouette, and DXF (in mm) for other cutters.</li>
          <li><b>Cut with the car’s outline</b> makes each mask the shape of the body, so you can line it up with the edges. Switch it off to cut only the openings.</li>
          <li><b>Vinyl width</b> is the width of your sheet. The masks are laid next to each other to save vinyl.</li>
          <li><b>Overlap</b> lets each opening reach a little into the colour beside it, so no gap shows between two colours. The printed masks have it too.</li>
          <li>Threads thinner than 0.2 mm are left out, as no knife can cut them.</li>
        </ul>
        <p>Livery remembers the pack and its settings for each livery.</p>`
      },
      {
        id: 'true-size',
        title: 'Print at true size',
        note: 'Print only the masks or the design, at the size of your model.',
        words: 'mask template scale 100% 50 mm bar real size',
        related: ['print-pack', 'size'],
        go: { action: 'true-size', label: 'Print at true size', needs: true },
        body: `<p>You find it under <b>Print &amp; export</b>. Choose masks, the full design, or both.</p>
        <ul class="help-list">
          <li>The view needs its <b>real width</b> first.</li>
          <li>Print at <b>100 %</b>, and measure the 50 mm bar to check the size.</li>
        </ul>
        <p>For several pages in one file, use the Print pack.</p>`
      },
      {
        id: 'pictures',
        title: 'Pictures of your livery',
        note: 'Save a view of the car as a PNG picture with a see-through background.',
        words: 'png export image transparent share screenshot',
        related: ['print-pack', 'share'],
        go: { action: 'png', label: 'Picture', needs: true },
        body: `<p>Choose <b>Print &amp; export › Picture</b>. Set the size, from 1000 to 4000 pixels, and whether the finish and effects show.</p>
        <p>To save several views at once, tick them under <b>Pictures</b> in the Print pack.</p>`
      },
      {
        id: 'send-decals',
        title: 'Send decals to SlotForge Decals',
        note: 'Your numbers and logos go to SlotForge Decals at their real size, ready to print on decal paper.',
        words: 'sfdecal waterslide sheet export decal paper trim cut window wheel arch',
        related: ['decals', 'size', 'entries'],
        go: { action: 'send-decals', label: 'Send decals', needs: true },
        body: `<ol class="help-howto">
          <li>Set the real size of the view.</li>
          <li>Choose <b>Print &amp; export › Decals</b> and save the .sfdecal file.</li>
          <li>Open that file in SlotForge Decals, lay the decals out and print them.</li>
        </ol>
        <p>Does a decal run past the bodywork? Livery asks whether to <b>trim</b> it to the panel or send it <b>whole</b>. On a strongly curved body, whole is the safer choice.</p>
        <p>With entries, <b>Decals for all entries</b> sends one set for each car.</p>`
      }
    ]
  },
  {
    id: 'keep',
    title: 'Garage and sharing',
    words: 'Your cars and liveries, library, packages and backups',
    topics: [
      {
        id: 'garage',
        title: 'The Garage',
        note: 'All your liveries, sorted by car. Open one, copy it, or put its design on another car.',
        words: 'projects liveries list search filter finished rename duplicate status',
        related: ['cars', 'library', 'trash', 'backups'],
        go: { action: 'projects', label: 'the Garage' },
        body: `<ul class="help-list">
          <li><b>Open</b> on a card takes the livery to the Paint Studio. Double-clicking the card does the same.</li>
          <li><b>Click</b> a card to see its details on the right. You can rename, duplicate or share it there.</li>
          <li>Mark a livery as <b>Being painted</b> or <b>Finished</b>, and use the buttons on top to show one kind.</li>
          <li><b>Use on another car</b> starts a new livery with this design. What is on a named part, such as the Doors, goes to the same part of the other car. Check each view, as every car is shaped differently.</li>
        </ul>`
      },
      {
        id: 'cars',
        title: 'Your cars',
        note: 'Choose a car in the list on the left to see its liveries, or to start a new one.',
        words: 'template edit car new livery all cars',
        related: ['garage', 'add-car', 'stock-cars'],
        body: `<ul class="help-list">
          <li><b>New livery on this car</b> starts with a white car.</li>
          <li><b>Edit the car</b> changes its panels, parts and size.</li>
          <li><b>All cars</b> shows how many liveries use each car.</li>
        </ul>
        <p>Every livery keeps its own copy of its car. Editing a car here never changes a livery you already made.</p>`
      },
      {
        id: 'library',
        title: 'Designs, artwork and fonts',
        note: 'Keep what you want to use again: whole designs, shapes, decals and typefaces.',
        words: 'reuse saved designs artwork assets fonts library place import',
        related: ['garage', 'decals', 'share'],
        go: { action: 'library', label: 'your library' },
        body: `<ul class="help-list">
          <li><b>Saved designs</b>: use <b>Save as design</b> under Print &amp; export, then put the design on another car.</li>
          <li><b>Artwork</b>: choose <b>Add to library</b> in the right-click menu to keep a shape or group. <b>Place</b> puts it on the open livery.</li>
          <li><b>Fonts</b> you import show in the Typeface list of every text.</li>
        </ul>
        <p>Removing something here does not change your liveries. They keep their own copy.</p>`
      },
      {
        id: 'share',
        title: 'Share and import',
        note: 'Send a livery, a car or artwork to another builder as one file that they can edit.',
        words: 'package sfpaint export import friend send file',
        related: ['arrivals', 'backups', 'pictures'],
        go: { action: 'sharing', label: 'Import & Export' },
        body: `<h4>Send something</h4>
        <ul class="help-list">
          <li><b>Print &amp; export › Share this livery</b> makes a .sfpaint file of the open livery, with its car, pictures and fonts.</li>
          <li><b>Import &amp; Export › Export a package</b>, in the ≡ menu, puts several things in one file.</li>
        </ul>
        <h4>Open something</h4>
        <p>Choose <b>Import a package</b>, or drop the file on the Start page. Everything comes in as your own copy, and nothing you have is replaced.</p>
        <p class="help-tip"><b>Tip:</b> only share artwork and fonts you may pass on.</p>`
      },
      {
        id: 'arrivals',
        title: 'Arrivals',
        note: 'What came in with the last package, and what you can do with each thing.',
        words: 'imported package new received undo send back',
        related: ['share', 'garage', 'library'],
        body: `<ul class="help-list">
          <li>Choose an item to see its next step: open it, start a livery on the car, or use the artwork.</li>
          <li>A car you already had is not added twice.</li>
          <li>A livery with a name you already use gets a number, such as “Name (2)”.</li>
          <li>You can send back one item, or the whole package.</li>
        </ul>`
      },
      {
        id: 'backups',
        title: 'Backups',
        note: 'Livery can copy your whole library to a folder you choose, every day or every week.',
        words: 'restore safe copy folder cloud drive lost recover move computer',
        related: ['trash', 'share', 'settings'],
        body: `<ol class="help-howto">
          <li>Open <b>Settings › Automatic backups</b> and choose a folder, such as one in the cloud or on another drive.</li>
          <li>Choose how often, and how many backups to keep.</li>
        </ol>
        <p>To get something back, open <b>Garage › Backups</b> and choose <b>Restore</b>. It brings back only what is missing. Nothing you have now changes.</p>`
      },
      {
        id: 'trash',
        title: 'The Trash',
        note: 'Liveries you delete stay here for 30 days. Put them back any time before then.',
        words: 'delete remove restore put back empty',
        related: ['garage', 'backups'],
        body: `<ul class="help-list">
          <li><b>Put back</b> returns the livery to the Garage.</li>
          <li><b>Delete for good</b> and <b>Empty the Trash</b> cannot be undone.</li>
        </ul>
        <p>Only liveries go to the Trash. Cars, saved designs, artwork and fonts are removed straight away.</p>`
      }
    ]
  },
  {
    id: 'app',
    title: 'The app',
    words: 'Settings, themes, updates and where your work is kept',
    topics: [
      {
        id: 'settings',
        title: 'Settings',
        note: 'Choose how Livery looks and starts. Changes are saved straight away.',
        words: 'theme light dark colours undo steps tips scale updates',
        related: ['backups', 'your-files'],
        go: { action: 'settings', label: 'Settings' },
        body: `<ul class="help-list">
          <li><b>App theme</b>: choose one, or make your own colours. This never changes your liveries. Your own colours are kept when you choose <b>Save custom colours</b>.</li>
          <li><b>Studio</b>: the scale for new cars, how many steps you can undo, and whether Snap and Grid start switched on.</li>
          <li><b>Step-by-step tips</b> show the next step under the canvas. Turn them off here, or bring back the ones you closed.</li>
          <li><b>Automatic backups</b>: the folder, how often, and how many to keep.</li>
          <li><b>Updates</b>: your version, and <b>Check now</b>.</li>
        </ul>
        <p><b>Light</b> and <b>Dark</b> are also at the top right of every page.</p>`
      },
      {
        id: 'your-files',
        title: 'Where your work is kept',
        note: 'Everything stays on this computer. You need no account, and Livery works without internet.',
        words: 'save storage database privacy offline folder library sqlite update',
        related: ['backups', 'share'],
        body: `<p>Livery saves while you work. The status at the top right shows when your last change is saved.</p>
        <p>The only time Livery goes online is to ask whether there is a new version. It sends nothing about you or your designs, and you can switch it off in Settings.</p>
        <details class="help-more"><summary>Moving to another computer</summary><p>Choose <b>Import &amp; Export › Back up my whole library</b> in the ≡ menu, and import that file on the other computer.</p></details>`
      }
    ]
  }
];
