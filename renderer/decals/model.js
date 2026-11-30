// Adapted from SlotForge Decals (AGPL-3.0-or-later), November 2026.
(function(root,factory){const api=factory();if(typeof module==='object')module.exports=api;else root.DecalsModel=api;})(globalThis,()=>{
  'use strict';
  const uid=()=>globalThis.crypto.randomUUID();
  // Copy editable containers without serializing immutable image/font strings.
  /** @template T @param {T} value @returns {T} */
  function clone(value){if(value===null||typeof value!=='object')return /** @type {T} */(typeof value==='number'&&!Number.isFinite(value)?null:value);if(Array.isArray(value))return /** @type {T} */(value.map(v=>v===undefined?null:clone(v)));const out={};for(const [key,v]of Object.entries(value))if(v!==undefined)Object.defineProperty(out,key,{value:clone(v),enumerable:true,writable:true,configurable:true});return /** @type {T} */(out);}
  /** @param {unknown} value @returns {string|null} */
  const timestamp=value=>typeof value==='string'&&Number.isFinite(Date.parse(value))?new Date(value).toISOString():null;
  /** @param {unknown} v @param {number} min @param {number} max @param {string} [label] @returns {number} */
  const number=(v,min,max,label='Number')=>{const n=Number(v);if(!Number.isFinite(n)||n<min||n>max)throw Error(`${label} must be between ${min} and ${max}.`);return n;};
  /** @param {unknown} s @returns {string} */
  const esc=s=>String(s??'').replace(/[&<>"']/g,c=>/** @type {Record<string,string>} */({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[c]);
  const PAGE_SIZES=Object.freeze({a4:Object.freeze({label:'A4',w:210,h:297}),a5:Object.freeze({label:'A5',w:148,h:210}),photo4x6:Object.freeze({label:'Photo 4×6 in',w:101.6,h:152.4})});
  /** @typedef {{pageSize?:string,orientation?:string}} DecalsPageSettings */
  /** @param {DecalsPageSettings} p @returns {{readonly label:string,readonly w:number,readonly h:number}} */
  function pageFormat(p){const key=p.pageSize??'a4';if(typeof key!=='string'||!Object.hasOwn(PAGE_SIZES,key))throw Error('Unsupported sheet size. Choose A4, A5 or Photo 4×6 in.');return PAGE_SIZES[/** @type {keyof typeof PAGE_SIZES} */(key)];}
  /** @param {DecalsPageSettings} p @returns {DecalsPageSize} */
  const size=p=>{const s=pageFormat(p);return p.orientation==='landscape'?{w:s.h,h:s.w}:{w:s.w,h:s.h};};
  /** @param {DecalsPageSettings} p */
  const fileVersion=p=>pageFormat(p)===PAGE_SIZES.a4?1:2;
  /** @param {DecalsPageSettings} p @returns {Livery.Point} Lengths of the proof's measuring bars. */
  const proofBars=p=>{const s=size(p);return{x:s.w>=120?100:50,y:s.h>=120?100:50};};
  /** @param {string} [name] @returns {DecalsSheet} */
  function project(name='Untitled sheet') {return {id:uid(),name,added:new Date().toISOString(),pageSize:'a4',orientation:'portrait',scale:32,margin:5,gap:3,pages:1,items:[],fonts:[],paper:'clear',whiteInk:false,spotName:'RDG_WHITE',preview:{view:'side',length:140,width:62,height:48,side:null,top:null},updated:new Date().toISOString()};}
  /** @param {string} kind @param {Partial<DecalsItem>} [extra] @returns {DecalsItem} */
  function item(kind,extra={}){return {id:uid(),kind,name:kind==='text'?'Race number':kind[0].toUpperCase()+kind.slice(1),x:15,y:15,w:25,h:15,page:0,rotation:0,flipX:false,flipY:false,fill:'#e5484d',stroke:'#111827',strokeWidth:0,opacity:1,locked:false,ink:'colour',...extra};}
  // Accumulate actual child geometry through every group transform. Include the
  // design frame too, so intentionally empty margins retain their physical size.
  /** @param {DecalsItem} item @returns {Livery.Point[][]} */
  function polygons(item){const out=/** @type {Livery.Point[][]} */([]);
    /** @param {DecalsItem} i @param {(p:Livery.Point)=>Livery.Point} parent */
    const visit=(i,parent)=>{const a=(i.rotation||0)*Math.PI/180,c=Math.cos(a),s=Math.sin(a),cx=i.x+i.w/2,cy=i.y+i.h/2;
      /** @param {number} x @param {number} y */
      const point=(x,y)=>parent({x:cx+(x-i.w/2)*c-(y-i.h/2)*s,y:cy+(x-i.w/2)*s+(y-i.h/2)*c});
      out.push([[0,0],[i.w,0],[i.w,i.h],[0,i.h]].map(([x,y])=>point(x,y)));
      if(i.kind==='group'){const g=/** @type {DecalsGroupItem} */(i);for(const child of g.children)visit(child,p=>point((g.flipX?g.baseW-p.x:p.x)*g.w/g.baseW,(g.flipY?g.baseH-p.y:p.y)*g.h/g.baseH));}
    };visit(item,p=>p);return out;
  }
  /** @param {DecalsItem} i @returns {Livery.Box} */
  function bounds(i){let x=Infinity,y=Infinity,right=-Infinity,bottom=-Infinity;for(const poly of polygons(i))for(const p of poly){x=Math.min(x,p.x);y=Math.min(y,p.y);right=Math.max(right,p.x);bottom=Math.max(bottom,p.y);}return{x,y,w:right-x,h:bottom-y};}
  /** @param {DecalsItem} i @param {number} w @param {number} h @param {boolean} [proportional] @returns {{w:number,h:number,strokeWidth:number}} */
  function resizeDimensions(i,w,h,proportional=true){
    if(!Number.isFinite(w)||!Number.isFinite(h))throw Error('Invalid resize.');
    const stroke=i.strokeWidth||0,upper=Math.min(1000/i.w,proportional?1000/i.h:Infinity,stroke?50/stroke:Infinity),lower=Math.max(.1/i.w,proportional?.1/i.h:0),k=Math.max(lower,Math.min(upper,w/i.w));
    return{w:Math.max(.1,Math.min(1000,i.w*k)),h:proportional?Math.max(.1,Math.min(1000,i.h*k)):Math.max(.1,Math.min(1000,h)),strokeWidth:Math.min(50,stroke*k)};
  }
  /** @param {DecalsItem[]} items @returns {Livery.Box} */
  function union(items){const bs=items.map(bounds);const x=Math.min(...bs.map(b=>b.x)),y=Math.min(...bs.map(b=>b.y));return{x,y,w:Math.max(...bs.map(b=>b.x+b.w))-x,h:Math.max(...bs.map(b=>b.y+b.h))-y};}
  // Separating-axis test: a marquee must touch the rotated artwork, not just its bounding box.
  /** @param {DecalsItem} i @param {Livery.Box} r */
  function intersectsSelection(i,r){const box=[{x:r.x,y:r.y},{x:r.x+r.w,y:r.y},{x:r.x+r.w,y:r.y+r.h},{x:r.x,y:r.y+r.h}];
    return polygons(i).some(art=>{const edges=[{x:art[1].x-art[0].x,y:art[1].y-art[0].y},{x:art[3].x-art[0].x,y:art[3].y-art[0].y}],axes=[{x:1,y:0},{x:0,y:1},...edges.map(e=>({x:-e.y,y:e.x}))];return axes.every(axis=>{const p=art.map(v=>v.x*axis.x+v.y*axis.y),q=box.map(v=>v.x*axis.x+v.y*axis.y);return Math.max(...p)>=Math.min(...q)-1e-8&&Math.max(...q)>=Math.min(...p)-1e-8;});});
  }
  /** @param {Livery.Box} a @param {Livery.Box} b @param {number} [gap] */
  function overlaps(a,b,gap=0){const epsilon=.00001;return a.x<b.x+b.w+gap-epsilon&&a.x+a.w+gap>b.x+epsilon&&a.y<b.y+b.h+gap-epsilon&&a.y+a.h+gap>b.y+epsilon;}
  /** @param {DecalsItem} i @returns {boolean} */
  function containsSlice(i){return i.kind==='slice'||(i.kind==='group'&&/** @type {DecalsGroupItem} */(i).children.some(containsSlice));}
  /** @param {DecalsItem[]} items @returns {DecalsItem} */
  function group(items){if(!items.length||items.some(i=>i.page!==items[0].page))throw Error('Select artwork on the same page.');const retainInk=items.some(containsSlice);if(!retainInk&&items.some(i=>i.ink!==items[0].ink))throw Error('Give the selected decals the same ink treatment before grouping.');const b=union(items);return item('group',{...b,name:'Grouped decal',ink:retainInk?'colour':items[0].ink,page:items[0].page,baseW:b.w,baseH:b.h,children:items.map(i=>({...clone(i),x:i.x-b.x,y:i.y-b.y,ink:retainInk?i.ink:'colour'})),fill:'#ffffff'});}
  // A slice's ink field is a summary, so bake a group override into its
  // contents before validation. Existing white-only artwork must stay off
  // the colour plate when adding white backing.
  /** @param {DecalsItem} i @param {string} ink @returns {DecalsItem} */
  function inheritInk(i,ink){
    if(i.kind==='slice'){const g=/** @type {DecalsGroupItem} */(i);g.children.forEach(c=>inheritInk(c,ink));i.ink=g.children.some(hasWhite)?'colour-white':'colour';}
    else i.ink=ink==='white-only'||i.ink==='white-only'?'white-only':ink;
    return i;
  }
  /** @param {DecalsItem} i @param {DecalsSheet} p @returns {Livery.Point} */
  function fitPlacement(i,p){
    const b=bounds(i),s=size(p);
    /** @param {number} position @param {number} length @param {number} paper */
    const clamp=(position,length,paper)=>{const margin=length<=paper-2*p.margin?p.margin:0;return Math.max(margin,Math.min(position,Math.max(margin,paper-margin-length)));};
    return{x:clamp(b.x,b.w,s.w)+(i.x-b.x),y:clamp(b.y,b.h,s.h)+(i.y-b.y)};
  }
  /** @param {DecalsItem} groupItem @returns {DecalsItem[]} */
  function ungroup(groupItem){const g=/** @type {DecalsGroupItem} */(groupItem);if(g.locked)throw Error('Unlock this group before ungrouping.');if(g.opacity>0&&g.opacity<1){const bs=g.children.map(bounds);for(let a=0;a<bs.length;a++)for(let b=a+1;b<bs.length;b++)if(overlaps(bs[a],bs[b]))throw Error('Overlapping elements share this group’s transparency. Use Edit group to preserve its appearance.');}if(g.rotation!==0)throw Error('Set group rotation to 0° before ungrouping.');if(Math.abs(g.w/g.baseW-g.h/g.baseH)>.0001)throw Error('Restore the group’s original proportions before ungrouping.');const k=g.w/g.baseW;return g.children.map(i=>{const child={...clone(i),id:uid(),x:g.x+(g.flipX?g.baseW-i.x-i.w:i.x)*k,y:g.y+(g.flipY?g.baseH-i.y-i.h:i.y)*k,w:i.w*k,h:i.h*k,rotation:(!!g.flipX!==!!g.flipY)?-i.rotation:i.rotation,flipX:!!i.flipX!==!!g.flipX,flipY:!!i.flipY!==!!g.flipY,strokeWidth:(i.strokeWidth||0)*k,opacity:(i.opacity??1)*(g.opacity??1),page:g.page};return g.ink==='colour'?child:inheritInk(child,g.ink);});}
  /** @param {DecalsSheet} p @returns {DecalsSheet} */
  function arrange(p){const out=clone(p),s=size(p),m=p.margin,g=p.gap;const placed=out.items.filter(i=>i.locked).map(i=>({...bounds(i),page:i.page}));for(const i of out.items.filter(i=>!i.locked)){const b=bounds(i);if(b.w>s.w-2*m+.0001||b.h>s.h-2*m+.0001)throw Error(`“${i.name}” is larger than the printable area. Resize it first.`);let found=false;for(let page=0;page<50&&!found;page++){const obstacles=placed.filter(b=>b.page===page);const xs=[m,...obstacles.map(b=>b.x+b.w+g)].sort((a,b)=>a-b),ys=[m,...obstacles.map(b=>b.y+b.h+g)].sort((a,b)=>a-b);for(const y of ys){for(const x of xs){const c={x,y,w:b.w,h:b.h};if(x+b.w>s.w-m+.0001||y+b.h>s.h-m+.0001||obstacles.some(b=>overlaps(c,b,g)))continue;i.x+=x-b.x;i.y+=y-b.y;i.page=page;placed.push({...c,page});found=true;break;}if(found)break;}}if(!found)throw Error('This arrangement needs more than 50 pages.');}out.pages=Math.max(1,...out.items.map(i=>i.page+1));return out;}
  /** @param {DecalsSheet} p @returns {{id:string,type:string,text:string}[]} */
  function warnings(p){const s=size(p),out=[],boxes=new Map(p.items.map(i=>[i,bounds(i)]));for(const i of p.items){const b=/** @type {Livery.Box} */(boxes.get(i));if(b.x<p.margin-.001||b.y<p.margin-.001||b.x+b.w>s.w-p.margin+.001||b.y+b.h>s.h-p.margin+.001)out.push({id:i.id,type:'margin',text:`${i.name}: outside the ${p.margin} mm printable margin.`});for(const im of rasters(i)){if(im.ppi<300)out.push({id:i.id,type:'resolution',text:`${i.name}: ${Math.round(im.ppi)} PPI at this size (300 PPI suggested).`});}if(hasWhite(i)&&!p.whiteInk)out.push({id:i.id,type:'white',text:`${i.name}: requires white ink; enable it in Paper & white ink.`});}
    for(let a=0;a<p.items.length;a++)for(let b=a+1;b<p.items.length;b++){const x=p.items[a],y=p.items[b];if(x.page===y.page&&overlaps(/** @type {Livery.Box} */(boxes.get(x)),/** @type {Livery.Box} */(boxes.get(y)),p.gap))out.push({id:x.id,type:'spacing',text:`${x.name} and ${y.name}: less than ${p.gap} mm cutting space.`});if(out.length>120)return out;}return out;}
  /** @param {DecalsItem} i @returns {boolean} */
  function hasWhite(i){return i.ink!=='colour'||(['group','slice'].includes(i.kind)&&/** @type {DecalsGroupItem} */(i).children.some(hasWhite));}
  /** @param {DecalsItem} i @param {number} [kx] @param {number} [ky] @returns {{ppi:number}[]} */
  function rasters(i,kx=1,ky=1){if(i.kind==='group'||i.kind==='slice'){const g=/** @type {DecalsGroupItem} */(i);return g.children.flatMap(c=>rasters(c,kx*g.w/g.baseW,ky*g.h/g.baseH));}if(i.kind==='image')return[{ppi:Math.min(/** @type {number} */(i.pixelsW)/(i.w*kx)*25.4,/** @type {number} */(i.pixelsH)/(i.h*ky)*25.4)}];return [];}
  /** @param {DecalsItem} i @returns {string} */
  function artworkType(i){
    if(i.kind==='image')return 'Raster';
    if(i.kind==='svg')return i.mixed||/<(?:\w+:)?image\b/i.test(i.svg||'')?'Mixed raster / vector':i.traceSource?'Traced vector':'Vector';
    if(i.kind==='group'||i.kind==='slice'){const types=new Set(/** @type {DecalsGroupItem} */(i).children.map(artworkType));if(types.size===1)return [...types][0];if(types.has('Mixed raster / vector')||types.has('Raster'))return 'Mixed raster / vector';return 'Vector + traced';}
    return 'Vector';
  }
  /** @param {any} raw Untrusted artwork from a file; checked field by field. @param {number} [depth] @returns {DecalsItem} */
  function validateItem(raw,depth=0){if(depth>8||!raw||!['rect','ellipse','triangle','polygon','path','line','stripe','text','svg','image','group','slice'].includes(raw.kind))throw Error('Unsupported decal element.');const i=clone(raw);i.id=typeof i.id==='string'?i.id:uid();i.name=String(i.name||'Decal').slice(0,160);for(const k of ['x','y'])i[k]=number(i[k],-10000,10000,k);for(const k of ['w','h'])i[k]=number(i[k],.1,1000,k);i.rotation=number(i.rotation||0,-3600,3600,'Rotation');i.page=number(i.page||0,0,49,'Page');if(!Number.isInteger(i.page))throw Error('Invalid page.');i.opacity=number(i.opacity??1,0,1,'Opacity');i.strokeWidth=number(i.strokeWidth||0,0,50,'Outline');for(const k of ['fill','stroke','fill2']){if(i[k]!==undefined&&!/^(#[a-f\d]{6}|none)$/i.test(i[k]))throw Error('Invalid colour.');}i.ink=['colour','colour-white','white-only'].includes(i.ink)?i.ink:'colour';i.locked=!!i.locked;i.flipX=i.flipX===true;i.flipY=i.flipY===true;
    if(i.kind==='group'||i.kind==='slice'){if(!Array.isArray(i.children)||!i.children.length||i.children.length>(i.kind==='slice'?2000:200))throw Error('Invalid decal group.');i.baseW=number(i.baseW,.1,1000);i.baseH=number(i.baseH,.1,1000);i.children=i.children.map((/** @type {unknown} */c)=>validateItem(c,depth+1));if(i.kind==='slice')i.ink=i.children.some(hasWhite)?'colour-white':'colour';}
    if(i.curve!==undefined){if(i.kind!=='text')throw Error('Only text can have a bend.');i.curve=number(raw.curve,-300,300,'Text bend');}
    if(i.artOutline){const a=i.artOutline;if(i.kind!=='group'||i.children.length!==2||i.children[0].kind!=='svg'||!['svg','image'].includes(i.children[1].kind))throw Error('Invalid outlined artwork.');if(!/^#[a-f\d]{6}$/i.test(a.color))throw Error('Invalid outline colour.');i.artOutline={width:number(a.width,.05,10,'Outline width'),color:a.color,threshold:number(a.threshold,1,254,'Transparency threshold'),ppi:number(a.ppi,1,100000,'Outline sampling')};if(!Number.isInteger(i.artOutline.threshold))throw Error('Invalid transparency threshold.');}
    if(i.radius!==undefined)i.radius=number(i.radius,0,500,'Corner radius');
    if(i.kind==='polygon'){if(i.strokeWidth>Math.min(i.w,i.h))throw Error('Outline thickness must fit inside the shape.');if(!Array.isArray(i.points)||i.points.length<3||i.points.length>64)throw Error('Invalid polygon.');i.points=i.points.map((/** @type {unknown} */p)=>{if(!Array.isArray(p)||p.length!==2)throw Error('Invalid polygon point.');return p.map(n=>number(n,0,1,'Polygon point'));});}
    if(i.kind==='path'){
      if(i.strokeWidth>Math.min(i.w,i.h))throw Error('Line width must fit inside the path bounds.');
      if(!Array.isArray(i.pathContours)||!i.pathContours.length||i.pathContours.length>200)throw Error('Invalid path contours.');let count=0;
      i.pathContours=i.pathContours.map((/** @type {any} */c)=>{if(!c||typeof c.closed!=='boolean'||!Array.isArray(c.nodes)||c.nodes.length<2||(count+=c.nodes.length)>2048)throw Error('A path needs 2–2,048 points.');return{closed:c.closed,nodes:c.nodes.map((/** @type {any} */n)=>Object.fromEntries(['p','i','o'].map(k=>{if(!n||!Array.isArray(n[k])||n[k].length!==2)throw Error('Invalid path point or handle.');return[k,n[k].map(v=>{if(typeof v!=='number'||!Number.isFinite(v))throw Error('Invalid path coordinate.');return number(v,0,1,'Path coordinate');})];})))};});
    }
    if(i.kind==='text'){i.text=String(i.text||'').slice(0,500);i.font=String(i.font||'Arial').slice(0,100);i.bold=!!i.bold;i.italic=!!i.italic;i.spacing=number(i.spacing||0,-10,50,'Letter spacing');if(i.textBounds){const b=i.textBounds;i.textBounds={x:number(b.x,-100000,100000),y:number(b.y,-100000,100000),w:number(b.w,.001,100000),h:number(b.h,.001,100000),...(b.advance!==undefined?{advance:number(b.advance,.001,1000000,'Text length')}:{})};}}
    if(i.traceSource){const s=i.traceSource;if(i.kind!=='svg'||typeof s.src!=='string'||!/^data:image\/(png|jpeg|webp);base64,[A-Za-z\d+/=]+$/.test(s.src)||s.src.length>28e6)throw Error('Invalid original tracing image.');i.traceSource={src:s.src,pixelsW:number(s.pixelsW,1,20000),pixelsH:number(s.pixelsH,1,20000)};const t=i.traceSettings||{};const colors=number(t.colors??6,1,16,'Trace colours'),threshold=number(t.threshold??128,1,254,'Transparency threshold');if(!Number.isInteger(colors)||!Number.isInteger(threshold))throw Error('Invalid tracing settings.');i.traceSettings={colors,threshold,detail:['smooth','balanced','fine'].includes(t.detail)?t.detail:'balanced',removeWhite:t.removeWhite===true};}
    if(i.imageSource){
      const s=i.imageSource,e=i.imageEdits,c=e?.crop;
      if(!(i.kind==='image'||i.kind==='svg'&&i.traceSource)||typeof s.src!=='string'||!/^data:image\/(png|jpeg|webp);base64,[A-Za-z\d+/=]+$/.test(s.src)||s.src.length>28e6)throw Error('Invalid original preparation image.');
      i.imageSource={src:s.src,pixelsW:number(s.pixelsW,1,20000),pixelsH:number(s.pixelsH,1,20000)};
      if(!Number.isInteger(s.pixelsW)||!Number.isInteger(s.pixelsH)||!c||![c.x,c.y,c.w,c.h].every(Number.isInteger)||c.x<0||c.y<0||c.w<1||c.h<1||c.x+c.w>s.pixelsW||c.y+c.h>s.pixelsH||!/^#[a-f\d]{6}$/i.test(e.color))throw Error('Invalid image preparation settings.');
      i.imageEdits={crop:{x:c.x,y:c.y,w:c.w,h:c.h},color:e.color,tolerance:number(e.tolerance,0,100),removeBackground:e.removeBackground===true};
      const raster=i.kind==='image'?i:i.traceSource;if(raster.pixelsW!==c.w||raster.pixelsH!==c.h)throw Error('Prepared image dimensions do not match its crop.');
    }else if(i.imageEdits)throw Error('Image preparation needs its retained original.');
    if(i.carPositions){const positions=/** @type {Record<string,Livery.Point>} */({});for(const view of ['side','top'])if(i.carPositions[view])positions[view]={x:number(i.carPositions[view].x,-10000,10000),y:number(i.carPositions[view].y,-10000,10000)};i.carPositions=positions;}
    if(i.kind==='svg'){if(typeof i.svg!=='string'||i.svg.length>12e6)throw Error('SVG is too large.');}
    if(i.kind==='image'){if(typeof i.src!=='string'||!/^data:image\/(png|jpeg|webp);base64,[A-Za-z\d+/=]+$/.test(i.src)||i.src.length>28e6)throw Error('Invalid image.');i.pixelsW=number(i.pixelsW,1,20000);i.pixelsH=number(i.pixelsH,1,20000);}
    return i;
  }
  /** @param {any} raw Untrusted sheet from a file; checked field by field. @returns {DecalsSheet} */
  function validateProject(raw){if(!raw||!Array.isArray(raw.items)||raw.items.length>2000)throw Error('Invalid sheet project (maximum 2,000 decals).');const p={...project(),...clone(raw)};p.added=timestamp(raw.added)||timestamp(raw.created)||timestamp(raw.updated);p.updated=timestamp(raw.updated)||p.added;p.pageSize=raw.pageSize??'a4';pageFormat(p);p.id=typeof p.id==='string'?p.id:uid();p.name=String(p.name||'Untitled sheet').slice(0,160);p.orientation=p.orientation==='landscape'?'landscape':'portrait';p.scale=number(p.scale,1,1000,'Scale');p.margin=number(p.margin,0,40,'Margin');p.gap=number(p.gap,0,30,'Cutting gap');p.pages=number(p.pages,1,50,'Pages');if(!Number.isInteger(p.pages))throw Error('Invalid page count.');p.items=p.items.map((/** @type {unknown} */i)=>validateItem(i));const ids=new Set();for(const i of p.items){if(ids.has(i.id)||i.page>=p.pages)throw Error('Duplicate item or invalid page.');ids.add(i.id);}if(!Array.isArray(p.fonts)||p.fonts.length>30)throw Error('Too many fonts.');for(const f of p.fonts){if(!/^sf-font-[a-z0-9-]+$/.test(f.family)||!/^data:font\/(ttf|otf|woff|woff2);base64,[A-Za-z\d+/=]+$/.test(f.data)||f.data.length>14e6)throw Error('Invalid embedded font.');}p.preview={...project().preview,...p.preview};for(const k of ['length','width','height'])p.preview[k]=number(p.preview[k],5,1000,'Model dimension');for(const k of ['side','top'])if(p.preview[k]&&(!/^data:image\/(png|jpeg|webp);base64,[A-Za-z\d+/=]+$/.test(p.preview[k].src)||p.preview[k].src.length>28e6))throw Error('Invalid car reference.');for(const view of ['side','top']){const ref=p.preview[view];if(!ref)continue;ref.width=number(ref.width,1,20000);ref.height=number(ref.height,1,20000);if(ref.bounds){const b=ref.bounds;ref.bounds={x:number(b.x,0,ref.width),y:number(b.y,0,ref.height),w:number(b.w,.1,ref.width),h:number(b.h,.1,ref.height)};}}p.preview.view=p.preview.view==='top'?'top':'side';p.spotName=/^[A-Za-z][A-Za-z0-9_-]{0,40}$/.test(p.spotName)?p.spotName:'RDG_WHITE';return p;}
  const LIMITS={library:10000,pack:500,fonts:30};
  /** @param {DecalsItem[]} items @param {DecalsFont[]} fonts @returns {DecalsFont[]} The fonts the artwork uses. */
  function fontsFor(items,fonts){const families=/** @type {Set<string>} */(new Set()),svgs=/** @type {string[]} */([]);const visit=(/** @type {DecalsItem} */i)=>{if(i.kind==='text')families.add(/** @type {string} */(i.font));if(i.kind==='svg')svgs.push(/** @type {string} */(i.svg));if(['group','slice'].includes(i.kind))/** @type {DecalsGroupItem} */(i).children.forEach(visit);};items.forEach(visit);return [...new Map(fonts.map(f=>[f.family,f])).values()].filter(f=>families.has(f.family)||svgs.some(s=>s.includes(f.family)));}
  /** @param {any} entries Untrusted saved decals; checked one by one. @param {DecalsFont[]} [fonts] @returns {{library:DecalsLibraryEntry[],libraryFonts:DecalsFont[]}} */
  function validateLibrary(entries,fonts=[]){if(!Array.isArray(entries)||entries.length>LIMITS.library)throw Error('The library limit is 10,000 decals. Remove a saved decal before adding another.');
    const library=entries.map(d=>({...clone(d),added:timestamp(d.added)||timestamp(d.updated),updated:timestamp(d.updated)||timestamp(d.added),id:String(d.id||uid()),name:String(d.name||'Decal').slice(0,160),tags:String(d.tags||'').slice(0,300),creator:String(d.creator||'').slice(0,160),scale:number(d.scale||32,1,1000,'Library scale'),art:validateItem(d.art)}));
    return{library,libraryFonts:validateProject({...project(),fonts}).fonts};
  }
  /** @param {any} data An untrusted workspace file. */
  function validateWorkspace(data){if(data?.format!=='slotforge-decals-workspace'||![1,2].includes(data.version))throw Error('Unsupported workspace version.');const p=validateProject(data.project);return{...clone(data),version:fileVersion(p),project:p,...validateLibrary(data.library||[],data.libraryFonts||[])};}
  /** @param {DecalsLibraryEntry[]} decals @param {DecalsFont[]} [fonts] @returns {{format:string,version:number,created:string,decals:DecalsLibraryEntry[],fonts:DecalsFont[]}} A .sfdecal package. */
  function pack(decals,fonts=[]){if(!Array.isArray(decals)||!decals.length||decals.length>LIMITS.pack)throw Error('Select 1–500 decals per pack. Export larger collections in separate packs.');const selectedFonts=fontsFor(decals.map(d=>d.art),fonts);validateProject({...project(),fonts:selectedFonts});return{format:'slotforge-decals',version:1,created:new Date().toISOString(),decals:clone(decals),fonts:clone(selectedFonts)};}
  /** @param {any} raw An untrusted .sfdecal package. @returns {{fonts:DecalsFont[],decals:DecalsLibraryEntry[]}} */
  function readPack(raw){if(raw?.format!=='slotforge-decals'||raw.version!==1||!Array.isArray(raw.decals)||!raw.decals.length||raw.decals.length>500)throw Error('Choose a supported .sfdecal package (1–500 decals).');const p=validateProject({...project(),fonts:raw.fonts||[]});return{fonts:p.fonts,decals:raw.decals.map((/** @type {any} */d)=>({id:uid(),name:String(d.name||'Imported decal').slice(0,160),tags:String(d.tags||'').slice(0,300),creator:String(d.creator||'').slice(0,160),scale:number(d.scale||32,1,1000),art:validateItem({...d.art,page:0}),added:new Date().toISOString(),updated:new Date().toISOString()}))};}
  return{uid,clone,esc,number,PAGE_SIZES,pageFormat,fileVersion,proofBars,size,project,item,bounds,resizeDimensions,union,intersectsSelection,overlaps,group,ungroup,fitPlacement,arrange,warnings,hasWhite,rasters,artworkType,validateItem,validateProject,validateWorkspace,validateLibrary,fontsFor,LIMITS,pack,readPack};
});
