'use strict';
// Proto Export — exporte des écrans Figma (structure, auto-layout, liens de prototype,
// variantes, variables, icônes, images) pour tout outil de prototypage ou de code.
// Aucun accès réseau : tout est enregistré dans des fichiers.

figma.showUI(__html__, { width: 340, height: 230, themeColors: true });

var VECTOR_TYPES = ['VECTOR', 'BOOLEAN_OPERATION', 'STAR', 'POLYGON', 'LINE'];
var CONTAINER_TYPES = ['FRAME', 'GROUP', 'INSTANCE', 'COMPONENT'];
var SCREEN_TYPES = ['FRAME', 'COMPONENT', 'INSTANCE'];
var ICON_MAX = 64;
var BINDING_RE = /\{\{\s*([^}]+?)\s*\}\}/;
var SETTINGS_KEY = 'proto-export-settings';

// Langue de l'interface (fr ou en), donnée par l'interface à chaque export.
var LANG = 'en';
var TEXTS = {
  noScreen: { fr: 'Aucun écran trouvé sur cette page.', en: 'No screen found on this page.' },
  screen: { fr: 'Écran', en: 'Screen' },
  variants: { fr: 'Variantes', en: 'Variants' },
  variables: { fr: 'Variables…', en: 'Variables…' },
  images: { fr: 'Images', en: 'Images' },
  icons: { fr: 'Icônes', en: 'Icons' },
  previews: { fr: 'Aperçus', en: 'Previews' },
  renders: { fr: 'Rendus', en: 'Renders' },
  pages: { fr: 'Chargement de toutes les pages…', en: 'Loading all pages…' },
  components: { fr: 'Composants', en: 'Components' },
  noRest: { fr: 'Cette version de Figma ne sait pas exporter au format de l’API. Mets Figma à jour.', en: 'This version of Figma cannot export in the API format. Please update Figma.' },
  noComponentPage: { fr: 'Aucun composant sur cette page.', en: 'No component on this page.' },
  noComponentFile: { fr: 'Aucun composant ni variable dans ce fichier.', en: 'No component or variable in this file.' },
  read: { fr: 'calques lus…', en: 'layers read…' }
};
function T(key) { var t = TEXTS[key]; return t ? (t[LANG] || t.en) : key; }

// ---------- utilitaires ----------
function val(v) { return v === figma.mixed ? null : v; }
function get(node, k) { try { return val(node[k]); } catch (e) { return undefined; } }
function round(n) { return typeof n === 'number' ? Math.round(n * 100) / 100 : n; }
function css(c, alpha) {
  var a = alpha !== undefined ? alpha : (c.a !== undefined ? c.a : 1);
  return 'rgba(' + Math.round(c.r * 255) + ', ' + Math.round(c.g * 255) + ', ' + Math.round(c.b * 255) + ', ' + round(a) + ')';
}
function safeId(id) { return String(id).replace(/[^a-zA-Z0-9]/g, '_'); }
function safeName(s) { return String(s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-zA-Z0-9_-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'ecran'; }
function progress(text) { figma.ui.postMessage({ type: 'progress', text: text }); }
function sniff(bytes) {
  if (bytes[0] === 0x89 && bytes[1] === 0x50) return { ext: 'png', mime: 'image/png' };
  if (bytes[0] === 0xff && bytes[1] === 0xd8) return { ext: 'jpg', mime: 'image/jpeg' };
  if (bytes[0] === 0x47 && bytes[1] === 0x49) return { ext: 'gif', mime: 'image/gif' };
  if (bytes[0] === 0x52 && bytes[1] === 0x49) return { ext: 'webp', mime: 'image/webp' };
  return { ext: 'bin', mime: 'application/octet-stream' };
}

// ---------- écrans ----------
function isScreen(n) {
  return !!n && SCREEN_TYPES.indexOf(n.type) >= 0 && !!n.parent &&
    (n.parent.type === 'PAGE' || n.parent.type === 'SECTION');
}
function topScreen(n) {
  var cur = n;
  while (cur && cur.parent) { if (isScreen(cur)) return cur; cur = cur.parent; }
  return null;
}
function pageOf(n) {
  var cur = n;
  while (cur && cur.type !== 'PAGE') cur = cur.parent;
  return cur;
}
function screensIn(container) {
  var out = [];
  container.children.forEach(function (c) {
    if (c.type === 'SECTION') out = out.concat(screensIn(c));
    else if (isScreen(c)) out.push(c);
  });
  return out;
}
async function collectRoots(scope) {
  var roots = [];
  var seen = {};
  function add(n) { if (n && !seen[n.id]) { seen[n.id] = true; roots.push(n); } }
  if (scope === 'page') {
    screensIn(figma.currentPage).forEach(add);
  } else if (scope === 'flows') {
    var flows = figma.currentPage.flowStartingPoints;
    for (var i = 0; i < flows.length; i++) add(await figma.getNodeByIdAsync(flows[i].nodeId));
  } else {
    figma.currentPage.selection.forEach(function (n) {
      if (n.type === 'SECTION') screensIn(n).forEach(add);
      else add(topScreen(n));
    });
    // Nothing selected: the whole page.
    if (!roots.length) screensIn(figma.currentPage).forEach(add);
  }
  return roots;
}

// ---------- styles ----------
function serPaint(p, ctx) {
  var o = { type: p.type };
  if (p.visible === false) o.visible = false;
  var opacity = p.opacity === undefined ? 1 : p.opacity;
  if (opacity !== 1) o.opacity = round(opacity);
  if (p.blendMode && p.blendMode !== 'NORMAL') o.blendMode = p.blendMode;
  if (p.type === 'SOLID') {
    o.color = css(p.color, opacity);
  } else if (p.type.indexOf('GRADIENT') === 0) {
    o.stops = p.gradientStops.map(function (s) { return { position: round(s.position), color: css(s.color) }; });
    o.transform = p.gradientTransform;
  } else if (p.type === 'IMAGE' && p.imageHash) {
    ctx.imageHashes.add(p.imageHash);
    o.asset = 'img-' + p.imageHash;
    o.scaleMode = p.scaleMode;
    if (p.imageTransform) o.imageTransform = p.imageTransform;
  }
  if (p.boundVariables && p.boundVariables.color) {
    o.colorVariable = p.boundVariables.color.id;
    ctx.varIds.add(o.colorVariable);
  }
  return o;
}
function serPaints(arr, ctx) {
  if (arr === figma.mixed) return 'MIXED';
  if (!arr || !arr.length) return undefined;
  return arr.map(function (p) { return serPaint(p, ctx); });
}
function serEffects(arr) {
  if (!arr || arr === figma.mixed || !arr.length) return undefined;
  return arr.map(function (e) {
    var o = { type: e.type, radius: round(e.radius) };
    if (e.visible === false) o.visible = false;
    if (e.color) o.color = css(e.color);
    if (e.offset) o.offset = { x: round(e.offset.x), y: round(e.offset.y) };
    if (e.spread !== undefined) o.spread = round(e.spread);
    return o;
  });
}

// ---------- icônes ----------
function shapeOnly(n, st) {
  if (VECTOR_TYPES.indexOf(n.type) >= 0) { st.vec = true; return true; }
  if (n.type === 'ELLIPSE' || n.type === 'RECTANGLE') return true;
  if (CONTAINER_TYPES.indexOf(n.type) >= 0 && 'children' in n) {
    return n.children.every(function (c) { return shapeOnly(c, st); });
  }
  return false;
}
function isIcon(n) {
  if (VECTOR_TYPES.indexOf(n.type) >= 0) return true;
  if (CONTAINER_TYPES.indexOf(n.type) < 0 || !('children' in n) || !n.children.length) return false;
  if (n.width > ICON_MAX || n.height > ICON_MAX) return false;
  var st = { vec: false };
  return n.children.every(function (c) { return shapeOnly(c, st); }) && st.vec;
}

// ---------- composants ----------
async function registerComponent(main, ctx) {
  if (ctx.components[main.id]) return;
  var parent = null;
  try { parent = main.parent; } catch (e) { parent = null; }
  var isSet = !!parent && parent.type === 'COMPONENT_SET';
  ctx.components[main.id] = {
    id: main.id,
    name: main.name,
    key: get(main, 'key') || null,
    remote: !!get(main, 'remote'),
    setId: isSet ? parent.id : null,
    setName: isSet ? parent.name : null,
    variantProperties: get(main, 'variantProperties') || null
  };
  if (isSet && !ctx.componentSets[parent.id]) {
    var defs = null;
    try { defs = parent.componentPropertyDefinitions; } catch (e) { defs = null; }
    ctx.componentSets[parent.id] = {
      id: parent.id,
      name: parent.name,
      properties: defs,
      variants: parent.children.map(function (c) {
        return { id: c.id, name: c.name, variantProperties: get(c, 'variantProperties') || null };
      })
    };
    if (ctx.options.includeVariants) ctx.variantQueue.push(parent);
  }
}

// ---------- nœuds ----------
async function serNode(node, ctx, rootBox) {
  ctx.count++;
  if (ctx.count % 250 === 0) progress(ctx.count + ' ' + T('read'));
  var o = { id: node.id, name: node.name, type: node.type };
  if (node.visible === false) o.visible = false;

  var m = BINDING_RE.exec(node.name);
  if (m) {
    o.binding = m[1];
    ctx.bindings.push({
      nodeId: node.id, path: m[1], nodeType: node.type,
      sample: node.type === 'TEXT' ? node.characters : undefined
    });
  }

  var bb = get(node, 'absoluteBoundingBox');
  if (bb) o.box = { x: round(bb.x - rootBox.x), y: round(bb.y - rootBox.y), width: round(bb.width), height: round(bb.height) };
  if ('width' in node) { o.width = round(node.width); o.height = round(node.height); }
  if ('x' in node) { o.x = round(node.x); o.y = round(node.y); }
  if (get(node, 'rotation')) o.rotation = round(node.rotation);
  var op = get(node, 'opacity');
  if (op !== undefined && op !== 1) o.opacity = round(op);
  var bm = get(node, 'blendMode');
  if (bm && bm !== 'PASS_THROUGH' && bm !== 'NORMAL') o.blendMode = bm;
  if (get(node, 'isMask')) o.isMask = true;
  if ('clipsContent' in node) o.clipsContent = node.clipsContent;
  var ov = get(node, 'overflowDirection');
  if (ov && ov !== 'NONE') o.overflowDirection = ov;
  var cons = get(node, 'constraints');
  if (cons) o.constraints = cons;

  // coins
  if ('cornerRadius' in node) {
    if (node.cornerRadius === figma.mixed) {
      o.cornerRadii = [node.topLeftRadius, node.topRightRadius, node.bottomRightRadius, node.bottomLeftRadius];
    } else if (node.cornerRadius) {
      o.cornerRadius = node.cornerRadius;
    }
  }

  // remplissages, contours, effets
  if ('fills' in node) { var f = serPaints(node.fills, ctx); if (f) o.fills = f; }
  if ('strokes' in node) {
    var s = serPaints(node.strokes, ctx);
    if (s) {
      o.strokes = s;
      if (node.strokeWeight === figma.mixed) {
        o.strokeWeights = {
          top: get(node, 'strokeTopWeight'), right: get(node, 'strokeRightWeight'),
          bottom: get(node, 'strokeBottomWeight'), left: get(node, 'strokeLeftWeight')
        };
      } else {
        o.strokeWeight = node.strokeWeight;
      }
      o.strokeAlign = get(node, 'strokeAlign');
      var dash = get(node, 'dashPattern');
      if (dash && dash.length) o.dashPattern = dash;
    }
  }
  if ('effects' in node) { var e = serEffects(node.effects); if (e) o.effects = e; }

  // auto-layout (conteneur)
  var lm = get(node, 'layoutMode');
  if (lm && lm !== 'NONE') {
    o.layout = {
      mode: lm,
      wrap: get(node, 'layoutWrap'),
      primaryAlign: get(node, 'primaryAxisAlignItems'),
      counterAlign: get(node, 'counterAxisAlignItems'),
      gap: get(node, 'itemSpacing'),
      counterGap: get(node, 'counterAxisSpacing'),
      padding: [get(node, 'paddingTop'), get(node, 'paddingRight'), get(node, 'paddingBottom'), get(node, 'paddingLeft')],
      primarySizing: get(node, 'primaryAxisSizingMode'),
      counterSizing: get(node, 'counterAxisSizingMode'),
      reverseZIndex: get(node, 'itemReverseZIndex')
    };
  }
  // comportement dans le parent
  var sh = get(node, 'layoutSizingHorizontal');
  if (sh) o.sizing = { horizontal: sh, vertical: get(node, 'layoutSizingVertical') };
  var child = {};
  ['layoutAlign', 'layoutGrow', 'layoutPositioning', 'minWidth', 'maxWidth', 'minHeight', 'maxHeight'].forEach(function (k) {
    var v = get(node, k);
    if (v !== undefined && v !== null) child[k] = v;
  });
  if (Object.keys(child).length) o.child = child;

  // texte
  if (node.type === 'TEXT') {
    o.text = {
      characters: node.characters,
      alignH: get(node, 'textAlignHorizontal'),
      alignV: get(node, 'textAlignVertical'),
      autoResize: get(node, 'textAutoResize'),
      truncation: get(node, 'textTruncation'),
      maxLines: get(node, 'maxLines'),
      paragraphSpacing: get(node, 'paragraphSpacing')
    };
    try {
      o.text.segments = node.getStyledTextSegments(
        ['fontName', 'fontSize', 'fontWeight', 'lineHeight', 'letterSpacing', 'fills', 'textDecoration', 'textCase', 'hyperlink']
      ).map(function (seg) {
        ctx.fonts.add(seg.fontName.family + ' ' + seg.fontName.style);
        return {
          start: seg.start, end: seg.end, characters: seg.characters,
          fontFamily: seg.fontName.family, fontStyle: seg.fontName.style,
          fontSize: seg.fontSize, fontWeight: seg.fontWeight,
          lineHeight: seg.lineHeight, letterSpacing: seg.letterSpacing,
          fills: serPaints(seg.fills, ctx),
          textDecoration: seg.textDecoration, textCase: seg.textCase,
          hyperlink: seg.hyperlink || undefined
        };
      });
    } catch (err) {
      ctx.warnings.push('Unreadable text styles: ' + node.name);
    }
  }

  // instance de composant
  if (node.type === 'INSTANCE') {
    try {
      var main = await node.getMainComponentAsync();
      if (main) { o.component = main.id; await registerComponent(main, ctx); }
    } catch (err) {
      ctx.warnings.push('Main component not found: ' + node.name);
    }
    try { o.componentProperties = node.componentProperties; } catch (err) { /* ignoré */ }
  }

  // liens et interactions de prototype
  var reactions = get(node, 'reactions');
  if (reactions && reactions.length) {
    o.reactions = reactions.map(function (r) {
      var actions = r.actions || (r.action ? [r.action] : []);
      actions.forEach(function (a) {
        if (a && a.destinationId) ctx.destinations.add(a.destinationId);
        if (a && a.variableId) ctx.varIds.add(a.variableId);
      });
      return { trigger: r.trigger, actions: actions };
    });
  }

  // variables liées
  var bvAll = get(node, 'boundVariables');
  if (bvAll) {
    var bv = {};
    Object.keys(bvAll).forEach(function (k) {
      var v = bvAll[k];
      var ids = Array.isArray(v) ? v.map(function (x) { return x && x.id; }).filter(Boolean) : (v && v.id ? [v.id] : []);
      if (ids.length) {
        bv[k] = Array.isArray(v) ? ids : ids[0];
        ids.forEach(function (id) { ctx.varIds.add(id); });
      }
    });
    if (Object.keys(bv).length) o.variables = bv;
  }

  // icône → SVG, sinon enfants
  if (ctx.options.exportIcons && node !== ctx.currentRoot && isIcon(node)) {
    var key = 'svg-' + safeId(node.id);
    ctx.svgNodes.set(key, node);
    o.asset = key;
    return o;
  }
  if ('children' in node) {
    o.children = [];
    for (var i = 0; i < node.children.length; i++) {
      o.children.push(await serNode(node.children[i], ctx, rootBox));
    }
  }
  return o;
}

// ---------- variables ----------
function serVarValue(v, queue, seen) {
  if (v && typeof v === 'object') {
    if (v.type === 'VARIABLE_ALIAS') {
      if (!seen.has(v.id)) { seen.add(v.id); queue.push(v.id); }
      return { alias: v.id };
    }
    if ('r' in v && 'g' in v && 'b' in v) return css(v);
  }
  return v;
}
async function collectVariables(ctx) {
  var variables = {};
  var collections = {};
  var seen = new Set(ctx.varIds);
  var queue = Array.from(ctx.varIds);
  while (queue.length) {
    var id = queue.shift();
    try {
      var v = await figma.variables.getVariableByIdAsync(id);
      if (!v) continue;
      var coll = await figma.variables.getVariableCollectionByIdAsync(v.variableCollectionId);
      if (coll && !collections[coll.id]) {
        collections[coll.id] = { id: coll.id, name: coll.name, modes: coll.modes, defaultModeId: coll.defaultModeId };
      }
      var values = {};
      Object.keys(v.valuesByMode).forEach(function (mode) { values[mode] = serVarValue(v.valuesByMode[mode], queue, seen); });
      variables[id] = { id: id, name: v.name, collection: coll ? coll.id : null, type: v.resolvedType, valuesByMode: values };
    } catch (err) {
      ctx.warnings.push('Unreadable variable: ' + id);
    }
  }
  return { variables: variables, collections: collections };
}

// ---------- export ----------
async function runExport(options) {
  var ctx = {
    options: options, count: 0, bindings: [], warnings: [],
    destinations: new Set(), varIds: new Set(), imageHashes: new Set(),
    svgNodes: new Map(), components: {}, componentSets: {}, variantQueue: [],
    fonts: new Set(), currentRoot: null
  };

  var roots = await collectRoots(options.scope);
  if (!roots.length) {
    throw new Error(T('noScreen'));
  }
  var follow = options.followLinks || options.scope === 'flows';

  var screens = [];
  var done = new Set();
  var queue = roots.slice();
  while (queue.length) {
    var r = queue.shift();
    if (done.has(r.id)) continue;
    done.add(r.id);
    progress(T('screen') + ' ' + (screens.length + 1) + ' : ' + r.name);
    ctx.currentRoot = r;
    var tree = await serNode(r, ctx, r.absoluteBoundingBox || { x: 0, y: 0 });
    var page = pageOf(r);
    screens.push({ id: r.id, name: r.name, page: page ? page.name : null, width: round(r.width), height: round(r.height), tree: tree });
    if (follow) {
      var dests = Array.from(ctx.destinations);
      for (var i = 0; i < dests.length; i++) {
        if (done.has(dests[i])) continue;
        var n = await figma.getNodeByIdAsync(dests[i]);
        if (isScreen(n) && !queue.some(function (q) { return q.id === n.id; })) queue.push(n);
      }
    }
  }

  // variantes (états des composants)
  if (options.includeVariants) {
    while (ctx.variantQueue.length) {
      var set = ctx.variantQueue.shift();
      progress(T('variants') + ' : ' + set.name);
      var entry = ctx.componentSets[set.id];
      for (var j = 0; j < set.children.length; j++) {
        var variant = set.children[j];
        ctx.currentRoot = variant;
        try {
          entry.variants[j].tree = await serNode(variant, ctx, variant.absoluteBoundingBox || { x: 0, y: 0 });
        } catch (err) {
          ctx.warnings.push('Unreadable variant: ' + set.name + ' / ' + variant.name);
        }
      }
    }
  }

  // écrans ciblés par des liens mais absents de l'export
  var missingScreens = [];
  var destList = Array.from(ctx.destinations);
  for (var d = 0; d < destList.length; d++) {
    if (done.has(destList[d])) continue;
    var dn = await figma.getNodeByIdAsync(destList[d]);
    if (isScreen(dn)) missingScreens.push({ id: dn.id, name: dn.name });
  }

  progress(T('variables'));
  var vars = await collectVariables(ctx);

  var assets = {};
  var files = [];

  if (options.exportImages) {
    var hashes = Array.from(ctx.imageHashes);
    for (var h = 0; h < hashes.length; h++) {
      progress(T('images') + ' ' + (h + 1) + '/' + hashes.length);
      try {
        var img = figma.getImageByHash(hashes[h]);
        var bytes = await img.getBytesAsync();
        var t = sniff(bytes);
        var file = 'assets/img-' + hashes[h] + '.' + t.ext;
        assets['img-' + hashes[h]] = { kind: 'image', mime: t.mime, file: file };
        files.push({ path: file, bytes: bytes });
      } catch (err) {
        ctx.warnings.push('Image not exported: ' + hashes[h]);
      }
    }
  }

  if (options.exportIcons) {
    var svgSeen = {};
    var svgKeys = Array.from(ctx.svgNodes.keys());
    for (var k = 0; k < svgKeys.length; k++) {
      if (k % 20 === 0) progress(T('icons') + ' ' + (k + 1) + '/' + svgKeys.length);
      try {
        var svg = await ctx.svgNodes.get(svgKeys[k]).exportAsync({ format: 'SVG_STRING' });
        var svgFile = svgSeen[svg];
        if (!svgFile) {
          svgFile = 'assets/' + svgKeys[k] + '.svg';
          svgSeen[svg] = svgFile;
          files.push({ path: svgFile, text: svg });
        }
        assets[svgKeys[k]] = { kind: 'svg', mime: 'image/svg+xml', file: svgFile };
      } catch (err) {
        ctx.warnings.push('Icon not exported: ' + ctx.svgNodes.get(svgKeys[k]).name);
      }
    }
  }

  if (options.previews) {
    for (var p = 0; p < screens.length; p++) {
      progress(T('previews') + ' ' + (p + 1) + '/' + screens.length);
      try {
        var sn = await figma.getNodeByIdAsync(screens[p].id);
        var png = await sn.exportAsync({ format: 'PNG', constraint: { type: 'SCALE', value: options.scale || 1 } });
        var pf = 'previews/' + safeName(screens[p].name) + '-' + safeId(screens[p].id) + '.png';
        screens[p].preview = pf;
        files.push({ path: pf, bytes: png });
      } catch (err) {
        ctx.warnings.push('Preview not exported: ' + screens[p].name);
      }
    }
  }

  var fileKey = null;
  try { fileKey = figma.fileKey || null; } catch (err) { fileKey = null; }

  var payload = {
    format: 'figma-proto-export',
    version: 1,
    source: {
      fileName: figma.root.name,
      fileKey: fileKey,
      page: figma.currentPage.name,
      exportedAt: new Date().toISOString(),
      plugin: 'Proto Export'
    },
    options: options,
    flows: figma.currentPage.flowStartingPoints.map(function (fl) { return { name: fl.name, screenId: fl.nodeId }; }),
    screens: screens,
    components: ctx.components,
    componentSets: ctx.componentSets,
    variables: vars.variables,
    variableCollections: vars.collections,
    bindings: ctx.bindings,
    fonts: Array.from(ctx.fonts).sort(),
    assets: assets,
    missingScreens: missingScreens,
    warnings: ctx.warnings
  };
  return { payload: payload, files: files };
}

// ---------- JSON de l'API Figma (REST) ----------
// Le même JSON que l'API REST de Figma (GET /v1/files/:key/nodes), lisible par tout outil qui la connaît :
// (exportAsync JSON_REST_V1), complété de la géométrie des icônes, des images et des rendus.
var REST_SHAPES = ['VECTOR', 'BOOLEAN_OPERATION', 'STAR', 'POLYGON', 'REGULAR_POLYGON', 'LINE', 'ELLIPSE'];

function restGeometry(list) {
  if (!list || list === figma.mixed) return [];
  return list.map(function (g) { return { path: g.data, windingRule: g.windingRule }; });
}
function dataUrl(bytes) {
  return 'data:' + sniff(bytes).mime + ';base64,' + figma.base64Encode(bytes);
}
// L'export JSON_REST_V1 rend vides (null) les textes des interactions « définir une variable » et des
// conditions : ils sont repris dans le calque.
function hasEmpty(value) {
  if (Array.isArray(value)) return value.some(hasEmpty);
  if (!value || typeof value !== 'object') return false;
  if (value.type === 'STRING' && value.value === null) return true;
  return Object.keys(value).some(function (key) { return hasEmpty(value[key]); });
}
function fillEmpty(rest, live) {
  if (!rest || !live || typeof rest !== 'object' || typeof live !== 'object') return;
  if (Array.isArray(rest)) {
    if (Array.isArray(live) && live.length === rest.length) rest.forEach(function (item, i) { fillEmpty(item, live[i]); });
    return;
  }
  if (rest.type && live.type && rest.type !== live.type) return;
  if (rest.type === 'STRING' && rest.value === null && typeof live.value === 'string') { rest.value = live.value; return; }
  Object.keys(rest).forEach(function (key) { fillEmpty(rest[key], live[key]); });
}
async function enrichRest(doc, info) {
  var stack = [doc];
  while (stack.length) {
    var n = stack.pop();
    (n.fills || []).forEach(function (p) { if (p && p.type === 'IMAGE' && p.imageRef) info.images.add(p.imageRef); });
    (n.interactions || []).forEach(function (i) {
      (i.actions || []).forEach(function (a) { if (a && a.destinationId) info.destinations.add(a.destinationId); });
    });
    if (hasEmpty(n.interactions)) {
      try {
        var source = await figma.getNodeByIdAsync(n.id);
        fillEmpty(n.interactions, (source && source.reactions || []).map(function (r) {
          return { trigger: r.trigger, actions: r.actions || (r.action ? [r.action] : []) };
        }));
      } catch (e) {
        info.warnings.push('Unreadable interactions: ' + n.name);
      }
    }
    if (n.transitionNodeID) info.destinations.add(n.transitionNodeID);
    if (REST_SHAPES.indexOf(n.type) >= 0 && !n.fillGeometry) {
      try {
        var live = await figma.getNodeByIdAsync(n.id);
        if (live && 'fillGeometry' in live) {
          n.fillGeometry = restGeometry(live.fillGeometry);
          n.strokeGeometry = restGeometry(live.strokeGeometry);
        }
      } catch (e) {
        info.warnings.push('Unreadable geometry: ' + n.name);
      }
    }
    (n.children || []).forEach(function (c) { stack.push(c); });
  }
}

// Variables used by the screens (texts, colours, visibility, « set variable », conditions), and the
// local ones, in the format of the REST API (GET /v1/files/:key/variables/local).
async function referencedVariables(nodes) {
  var ids = new Set(JSON.stringify(nodes).match(/VariableID:[^"\\]+/g) || []);
  try { (await figma.variables.getLocalVariablesAsync()).forEach(function (v) { ids.add(v.id); }); } catch (e) { /* ignoré */ }
  var meta = { variables: {}, variableCollections: {} };
  var queue = Array.from(ids);
  var seen = new Set(queue);
  while (queue.length) {
    var id = queue.shift();
    var v = null;
    try { v = await figma.variables.getVariableByIdAsync(id); } catch (e) { v = null; }
    if (!v) continue;
    meta.variables[v.id] = { id: v.id, name: v.name, resolvedType: v.resolvedType, variableCollectionId: v.variableCollectionId, valuesByMode: v.valuesByMode };
    Object.keys(v.valuesByMode).forEach(function (mode) {
      var value = v.valuesByMode[mode];
      if (value && value.type === 'VARIABLE_ALIAS' && !seen.has(value.id)) { seen.add(value.id); queue.push(value.id); }
    });
    if (!meta.variableCollections[v.variableCollectionId]) {
      try {
        var c = await figma.variables.getVariableCollectionByIdAsync(v.variableCollectionId);
        if (c) meta.variableCollections[c.id] = { id: c.id, name: c.name, defaultModeId: c.defaultModeId, modes: c.modes.map(function (m) { return { modeId: m.modeId, name: m.name }; }) };
      } catch (e) { /* ignoré */ }
    }
  }
  return Object.keys(meta.variables).length ? { meta: meta } : null;
}

async function runRestExport(options) {
  var roots = await collectRoots(options.scope);
  if (!roots.length) {
    throw new Error(T('noScreen'));
  }
  var follow = options.followLinks || options.scope === 'flows';
  var info = { images: new Set(), destinations: new Set(), warnings: [] };
  var nodes = {};
  var names = {};
  var done = new Set();
  var queue = roots.slice();
  while (queue.length) {
    var r = queue.shift();
    if (done.has(r.id)) continue;
    done.add(r.id);
    progress(T('screen') + ' ' + done.size + ' : ' + r.name);
    var rest;
    try {
      rest = await r.exportAsync({ format: 'JSON_REST_V1' });
    } catch (e) {
      throw new Error(T('noRest'));
    }
    await enrichRest(rest.document, info);
    nodes[r.id] = {
      document: rest.document,
      components: rest.components || {},
      componentSets: rest.componentSets || {},
      styles: rest.styles || {}
    };
    names[r.id] = r.name;
    if (follow) {
      var dests = Array.from(info.destinations);
      for (var i = 0; i < dests.length; i++) {
        if (done.has(dests[i])) continue;
        var n = await figma.getNodeByIdAsync(dests[i]);
        if (isScreen(n) && !queue.some(function (q) { return q.id === n.id; })) queue.push(n);
      }
    }
  }

  var images = {};
  if (options.exportImages) {
    var refs = Array.from(info.images);
    for (var k = 0; k < refs.length; k++) {
      progress(T('images') + ' ' + (k + 1) + '/' + refs.length);
      try {
        var img = figma.getImageByHash(refs[k]);
        if (img) images[refs[k]] = dataUrl(await img.getBytesAsync());
      } catch (e) {
        info.warnings.push('Image not exported: ' + refs[k]);
      }
    }
  }

  var renders = {};
  if (options.previews) {
    var ids = Object.keys(nodes);
    for (var p = 0; p < ids.length; p++) {
      progress(T('renders') + ' ' + (p + 1) + '/' + ids.length);
      try {
        var sn = await figma.getNodeByIdAsync(ids[p]);
        renders[ids[p]] = dataUrl(await sn.exportAsync({ format: 'PNG', constraint: { type: 'SCALE', value: options.scale || 1 } }));
      } catch (e) {
        info.warnings.push('Render not exported: ' + names[ids[p]]);
      }
    }
  }

  progress(T('variables'));
  var missingScreens = [];
  var destList = Array.from(info.destinations);
  for (var d = 0; d < destList.length; d++) {
    if (done.has(destList[d])) continue;
    var dn = await figma.getNodeByIdAsync(destList[d]);
    if (isScreen(dn)) missingScreens.push({ id: dn.id, name: dn.name });
  }

  var fileKey = null;
  try { fileKey = figma.fileKey || null; } catch (e) { fileKey = null; }
  return {
    payload: {
      format: 'figma-rest-export',
      version: 1,
      name: figma.root.name,
      source: { fileName: figma.root.name, fileKey: fileKey, page: figma.currentPage.name, exportedAt: new Date().toISOString(), plugin: 'Proto Export' },
      screens: Object.keys(nodes).map(function (id) { return { id: id, name: names[id] }; }),
      flows: (figma.currentPage.flowStartingPoints || []).map(function (fl) { return { name: fl.name, screenId: fl.nodeId }; }),
      nodes: nodes,
      variables: await referencedVariables(nodes),
      images: images,
      renders: renders,
      missingScreens: missingScreens,
      warnings: info.warnings
    },
    files: []
  };
}

// ---------- bibliothèque (composants + variables) ----------
function libraryRootsIn(pages) {
  var roots = [];
  function scan(container) {
    container.children.forEach(function (c) {
      if (c.type === 'COMPONENT' || c.type === 'COMPONENT_SET') roots.push(c);
      else if (c.type === 'SECTION') scan(c);
      else if ((c.type === 'FRAME' || c.type === 'GROUP') &&
        c.findAllWithCriteria({ types: ['COMPONENT', 'COMPONENT_SET'] }).length) roots.push(c);
    });
  }
  pages.forEach(scan);
  return roots;
}

async function localVariables() {
  var collections = await figma.variables.getLocalVariableCollectionsAsync();
  var variables = await figma.variables.getLocalVariablesAsync();
  if (!variables.length) return null;
  var meta = { variableCollections: {}, variables: {} };
  collections.forEach(function (c) {
    meta.variableCollections[c.id] = {
      id: c.id, name: c.name, defaultModeId: c.defaultModeId,
      modes: c.modes.map(function (m) { return { modeId: m.modeId, name: m.name }; })
    };
  });
  variables.forEach(function (v) {
    meta.variables[v.id] = {
      id: v.id, name: v.name, variableCollectionId: v.variableCollectionId,
      resolvedType: v.resolvedType, valuesByMode: v.valuesByMode
    };
  });
  return { meta: meta };
}

async function runLibraryExport(options) {
  var pages;
  if (options.libScope === 'page') {
    pages = [figma.currentPage];
  } else {
    progress(T('pages'));
    await figma.loadAllPagesAsync();
    pages = figma.root.children;
  }
  var roots = libraryRootsIn(pages);
  var variables = options.libVariables ? await localVariables() : null;
  if (!roots.length && !variables) {
    throw new Error(options.libScope === 'page' ? T('noComponentPage') : T('noComponentFile'));
  }
  var info = { images: new Set(), destinations: new Set(), warnings: [] };
  var nodes = {};
  var components = 0;
  for (var i = 0; i < roots.length; i++) {
    progress(T('components') + ' ' + (i + 1) + '/' + roots.length + ' : ' + roots[i].name);
    var rest;
    try {
      rest = await roots[i].exportAsync({ format: 'JSON_REST_V1' });
    } catch (e) {
      throw new Error(T('noRest'));
    }
    await enrichRest(rest.document, info);
    nodes[roots[i].id] = {
      document: rest.document,
      components: rest.components || {},
      componentSets: rest.componentSets || {},
      styles: rest.styles || {}
    };
    components += Object.keys(rest.components || {}).filter(function (id) { return !(rest.components[id] || {}).remote; }).length;
  }
  var fileKey = null;
  try { fileKey = figma.fileKey || null; } catch (e) { fileKey = null; }
  var payload = {
    format: 'figma-library-export',
    version: 1,
    name: figma.root.name,
    source: { fileName: figma.root.name, fileKey: fileKey, exportedAt: new Date().toISOString(), plugin: 'Proto Export' },
    nodes: nodes,
    variables: variables,
    stats: { roots: roots.length, components: components, variables: variables ? Object.keys(variables.meta.variables).length : 0 },
    warnings: info.warnings
  };
  return { payload: payload, files: [] };
}

// ---------- messages ----------
async function selectionInfo() {
  var selected = figma.currentPage.selection.length > 0;
  var roots = await collectRoots('selection');
  return { count: roots.length, page: !selected || !figma.currentPage.selection.some(function (n) { return n.type === 'SECTION' || topScreen(n); }), names: roots.slice(0, 3).map(function (r) { return r.name; }) };
}

figma.ui.onmessage = async function (msg) {
  if (msg.type === 'init') {
    var settings = null;
    try { settings = await figma.clientStorage.getAsync(SETTINGS_KEY); } catch (e) { settings = null; }
    figma.ui.postMessage({ type: 'init', settings: settings || null, selection: await selectionInfo() });
  } else if (msg.type === 'export') {
    LANG = msg.options && msg.options.lang === 'fr' ? 'fr' : 'en';
    try { await figma.clientStorage.setAsync(SETTINGS_KEY, msg.options); } catch (e) { /* ignoré */ }
    try {
      var result = msg.options.mode === 'library' ? await runLibraryExport(msg.options)
        : msg.options.destination === 'rest' ? await runRestExport(msg.options) : await runExport(msg.options);
      figma.ui.postMessage({ type: 'result', payload: result.payload, files: result.files });
    } catch (e) {
      figma.ui.postMessage({ type: 'error', message: String((e && e.message) || e) });
    }
  } else if (msg.type === 'notify') {
    figma.notify(msg.text, msg.error ? { error: true } : undefined);
  } else if (msg.type === 'resize') {
    figma.ui.resize(340, Math.max(200, Math.min(720, Math.round(msg.height) || 230)));
  } else if (msg.type === 'close') {
    figma.closePlugin();
  }
};

figma.on('selectionchange', async function () {
  figma.ui.postMessage({ type: 'selection', selection: await selectionInfo() });
});
