// Fonts (the browser's own FontFace), archives (fflate, MIT, and a tar reader here), 3D models
// (three.js, MIT) and map data (Leaflet, BSD-2, and togeojson, BSD-2). No map tiles are drawn:
// asking a tile server for them would tell it where the file's places are.
(() => {
  const S = window.Stage;
  const { el, ic, note, button } = S;
  const V = '/vendor';

  // ---------- fonts ----------
  let fontN = 0;
  S.renderers.font = async (ctx) => {
    fontN += 1;
    const family = `st-font-${fontN}`;
    const face = new FontFace(family, ctx.buffer);
    await face.load().catch(() => { throw new Error('This font file could not be read.'); });
    document.fonts.add(face);
    const use = `font-family: "${family}"`;
    const line = (size, text) => el('p', { class: 'st-font-line', style: `${use}; font-size: ${size}px` }, el('span', { class: 'st-font-size', style: 'font-family: var(--st-ui)' }, String(size)), text);
    const sample = 'The quick brown fox jumps over the lazy dog';
    const try1 = el('input', { class: 'st-font-try', type: 'text', value: sample, 'aria-label': 'Try some words', style: `${use}` });
    const big = el('p', { class: 'st-font-big', style: use }, sample);
    try1.addEventListener('input', () => { big.textContent = try1.value || sample; });
    const glyphs = el('div', { class: 'st-font-glyphs', style: use });
    for (const ch of 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789&@#%?!$€£¥.,:;“”‘’()[]{}+−×÷=<>*/\\|~') glyphs.append(el('span', {}, ch));
    ctx.view.append(el('div', { class: 'st-font-page' }, try1, big, [14, 18, 24, 36, 48, 72].map((s) => line(s, sample)), glyphs));
  };

  // ---------- archives ----------
  const MAX_INSIDE = 150e6;
  function tar(bytes) {
    const files = [];
    const dec = new TextDecoder();
    const str = (from, len) => dec.decode(bytes.subarray(from, from + len)).replace(/\0.*$/, '');
    let at = 0;
    let longName = '';
    while (at + 512 <= bytes.length && files.length < 20000) {
      const name = str(at, 100);
      if (!name) break;
      const size = parseInt(str(at + 124, 12).trim() || '0', 8) || 0;
      const type = String.fromCharCode(bytes[at + 156] || 48);
      const prefix = str(at + 257, 6) === 'ustar' ? str(at + 345, 155) : '';
      const start = at + 512;
      if (type === 'L') longName = dec.decode(bytes.subarray(start, start + size)).replace(/\0.*$/, '');
      else if (type === '0' || type === '5' || type === '\0') {
        const full = longName || (prefix ? `${prefix}/${name}` : name);
        longName = '';
        files.push({ name: full, size: type === '5' ? 0 : size, dir: type === '5' || full.endsWith('/'), read: () => bytes.slice(start, start + size) });
      }
      at = start + Math.ceil(size / 512) * 512;
    }
    return files;
  }
  // Unpacks .gz without letting a small file grow past what a tab can hold.
  function gunzip(F, bytes) {
    return new Promise((ok, no) => {
      const parts = [];
      let total = 0;
      let failed = false;
      const g = new F.Gunzip((chunk, final) => {
        if (failed) return;
        total += chunk.length;
        if (total > 400e6) { failed = true; no(new Error('This archive is too big to look inside.')); return; }
        parts.push(chunk);
        if (final) { const out = new Uint8Array(total); let o = 0; for (const p of parts) { out.set(p, o); o += p.length; } ok(out); }
      });
      try { for (let i = 0; i < bytes.length && !failed; i += 4194304) g.push(bytes.subarray(i, i + 4194304), i + 4194304 >= bytes.length); } catch { no(new Error('This archive could not be read.')); }
    });
  }
  S.renderers.archive = async (ctx) => {
    await S.script(`${V}/fflate/fflate.umd.js`);
    const F = window.fflate;
    let files = [];
    const zipped = ctx.bytes[0] === 0x50 && ctx.bytes[1] === 0x4b;
    if (zipped) {
      try {
        F.unzipSync(ctx.bytes, { filter: (f) => { if (files.length < 20000) files.push({ name: f.name, size: f.originalSize, dir: f.name.endsWith('/'), read: () => F.unzipSync(ctx.bytes, { filter: (x) => x.name === f.name })[f.name] }); return false; } });
      } catch { throw new Error('This archive could not be read. It may be locked with a password.'); }
    } else if (ctx.bytes[0] === 0x1f && ctx.bytes[1] === 0x8b) {
      const plain = await gunzip(F, ctx.bytes);
      const inner = ctx.name.replace(/\.t?gz$/i, (m) => (/tgz/i.test(m) ? '.tar' : ''));
      if (/\.tar$/i.test(inner) || (plain.length > 262 && new TextDecoder().decode(plain.subarray(257, 262)) === 'ustar')) files = tar(plain);
      else files = [{ name: inner || 'file', size: plain.length, dir: false, read: () => plain.slice() }];
    } else files = tar(ctx.bytes);
    files = files.filter((f) => !/(^|\/)(__MACOSX\/|\.DS_Store$)/.test(f.name));
    if (!files.length) { ctx.view.append(note('This archive is empty.')); return; }
    files.sort((a, b) => a.name.localeCompare(b.name));
    const total = files.reduce((n, f) => n + (f.size || 0), 0);
    const list = el('div', { class: 'st-arc', role: 'list' });
    for (const f of files) {
      const parts = f.name.replace(/\/$/, '').split('/');
      const depth = Math.min(parts.length - 1, 8);
      const row = el(f.dir ? 'div' : 'button', { class: `st-arc-row${f.dir ? ' dir' : ''}`, role: 'listitem', style: `padding-left: ${12 + depth * 16}px`, ...(f.dir ? {} : { type: 'button', title: f.name }) },
        ic(f.dir ? 'folder' : 'file'), el('span', { class: 'st-arc-name' }, parts[parts.length - 1]), f.dir ? null : el('span', { class: 'st-arc-size' }, S.sizeText(f.size)));
      if (!f.dir) {
        row.addEventListener('click', () => {
          if (f.size > MAX_INSIDE) { row.append(el('span', { class: 'st-arc-size' }, 'Too big to open here')); return; }
          try { const b = f.read(); if (b) S.inner(parts[parts.length - 1], b); } catch { row.append(el('span', { class: 'st-arc-size' }, 'Couldn’t open')); }
        });
      }
      list.append(row);
    }
    ctx.view.append(el('p', { class: 'st-arc-sum' }, `${files.filter((f) => !f.dir).length} files · ${S.sizeText(total)} unpacked`), list);
  };

  // ---------- 3D models ----------
  S.renderers.model = async (ctx) => {
    const T = await S.module(`${V}/three/build/three.module.js`);
    const { OrbitControls } = await S.module(`${V}/three/addons/controls/OrbitControls.js`);
    const { RoomEnvironment } = await S.module(`${V}/three/addons/environments/RoomEnvironment.js`);
    const load = async (file, name) => (await S.module(`${V}/three/addons/loaders/${file}.js`))[name];
    const plain = () => new T.MeshStandardMaterial({ color: 0x9aa3ad, roughness: 0.6, metalness: 0.1, side: T.DoubleSide });
    const solid = (geometry) => {
      if (!geometry.attributes.normal) geometry.computeVertexNormals();
      const coloured = !!geometry.attributes.color;
      const m = plain();
      if (coloured) { m.vertexColors = true; m.color.set(0xffffff); }
      return geometry.index || geometry.attributes.normal ? new T.Mesh(geometry, m) : new T.Points(geometry, new T.PointsMaterial({ size: 0.01, vertexColors: coloured }));
    };
    let object;
    const e = ctx.ext;
    if (e === 'glb' || e === 'gltf') {
      const GLTFLoader = await load('GLTFLoader', 'GLTFLoader');
      const gltf = await new Promise((ok, no) => new GLTFLoader().parse(ctx.buffer, '', ok, (err) => no(new Error(/draco|meshopt|ktx|basis/i.test(String(err?.message)) ? 'This model is packed in a way Beetle can’t open yet.' : 'This model could not be read. A .gltf that keeps its parts in other files needs them beside it; a .glb holds everything.'))));
      object = gltf.scene || gltf.scenes?.[0];
    } else if (e === 'stl') object = solid(new (await load('STLLoader', 'STLLoader'))().parse(ctx.buffer));
    else if (e === 'ply') object = solid(new (await load('PLYLoader', 'PLYLoader'))().parse(ctx.buffer));
    else if (e === 'obj') {
      object = new (await load('OBJLoader', 'OBJLoader'))().parse(ctx.text());
      object.traverse((o) => { if (o.isMesh) { if (!o.geometry.attributes.normal) o.geometry.computeVertexNormals(); o.material = plain(); } });
    } else if (e === '3mf') object = new (await load('3MFLoader', 'ThreeMFLoader'))().parse(ctx.buffer);
    else if (e === 'usdz') {
      const USDZLoader = await load('USDZLoader', 'USDZLoader');
      const out = new USDZLoader().parse(ctx.buffer);
      object = out?.then ? await out : out;
    }
    if (!object) throw new Error('This model could not be read.');
    if (!ctx.still()) return;

    const canvas = el('canvas', { class: 'st-model-canvas', 'aria-label': '3D model. Drag to turn it.' });
    ctx.view.append(canvas);
    const renderer = new T.WebGLRenderer({ canvas, antialias: true, alpha: true });
    renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 2));
    const scene = new T.Scene();
    const pmrem = new T.PMREMGenerator(renderer);
    scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.add(object);
    const box = new T.Box3().setFromObject(object);
    if (box.isEmpty()) throw new Error('This model has nothing in it.');
    const size = box.getSize(new T.Vector3());
    const centre = box.getCenter(new T.Vector3());
    const reach = Math.max(size.x, size.y, size.z) || 1;
    const camera = new T.PerspectiveCamera(40, 1, reach / 200, reach * 200);
    const controls = new OrbitControls(camera, canvas);
    controls.enableDamping = true;
    const home = () => {
      camera.position.copy(centre).add(new T.Vector3(reach * 1.2, reach * 0.8, reach * 1.9));
      controls.target.copy(centre);
      controls.update();
    };
    home();
    let wire = false;
    let spin = false;
    let dirty = true;
    const fit = () => {
      const w = ctx.view.clientWidth;
      const h = ctx.view.clientHeight;
      if (!w || !h) return;
      renderer.setSize(w, h, false);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      dirty = true;
    };
    new ResizeObserver(fit).observe(ctx.view);
    fit();
    controls.addEventListener('change', () => { dirty = true; });
    const loop = () => {
      if (!canvas.isConnected) { renderer.dispose(); return; }
      requestAnimationFrame(loop);
      controls.autoRotate = spin;
      if (controls.update() || dirty || spin) { dirty = false; renderer.render(scene, camera); }
    };
    loop();
    let tris = 0;
    object.traverse((o) => { if (o.isMesh && o.geometry) tris += (o.geometry.index ? o.geometry.index.count : o.geometry.attributes.position?.count || 0) / 3; });
    S.bar(
      S.chip(`${Math.round(tris).toLocaleString()} triangles`),
      button('arrows-clockwise', 'Turn by itself', (ev) => { spin = !spin; ev.currentTarget.setAttribute('aria-pressed', String(spin)); }),
      button('polygon', 'Show the mesh', (ev) => { wire = !wire; ev.currentTarget.setAttribute('aria-pressed', String(wire)); object.traverse((o) => { if (o.isMesh) for (const m of [].concat(o.material)) m.wireframe = wire; }); dirty = true; }),
      button('corners-in', 'Back to the start', home));
  };

  // ---------- map data ----------
  S.renderers.geo = async (ctx) => {
    await Promise.all([S.script(`${V}/leaflet/leaflet.js`), S.style(`${V}/leaflet/leaflet.css`)]);
    const L = window.L;
    let data;
    if (ctx.ext === 'kml' || ctx.ext === 'gpx') {
      await S.script(`${V}/togeojson/togeojson.umd.js`);
      const doc = new DOMParser().parseFromString(ctx.text(), 'application/xml');
      if (doc.getElementsByTagName('parsererror').length) throw new Error('This file could not be read.');
      data = window.toGeoJSON[ctx.ext](doc);
    } else data = JSON.parse(ctx.text());
    const holder = el('div', { class: 'st-map' });
    const side = el('aside', { class: 'st-map-side', hidden: true });
    ctx.view.append(holder, side);
    beetleFloat(side, null, { side: 'top', align: 'end', edge: 12 });
    const map = L.map(holder, { attributionControl: false, zoomSnap: 0.25, worldCopyJump: false, preferCanvas: true });
    const accent = getComputedStyle(document.documentElement).getPropertyValue('--st-accent').trim() || '#2563eb';
    const about = (props) => {
      const rows = Object.entries(props || {}).filter(([, v]) => v !== null && v !== '' && typeof v !== 'object').slice(0, 40);
      side.replaceChildren(el('button', { type: 'button', class: 'st-btn st-map-close', title: 'Close', 'aria-label': 'Close', onclick: () => { side.hidden = true; } }, ic('x')),
        rows.length ? el('dl', {}, rows.map(([k, v]) => [el('dt', {}, k), el('dd', {}, String(v).slice(0, 600))])) : note('Nothing is written about this place.'));
      side.hidden = false;
    };
    let count = 0;
    const layer = L.geoJSON(data, {
      style: () => ({ color: accent, weight: 2, fillOpacity: 0.15 }),
      pointToLayer: (f, at) => L.circleMarker(at, { radius: 6, color: '#fff', weight: 2, fillColor: accent, fillOpacity: 1 }),
      onEachFeature: (f, l) => { count += 1; l.on('click', () => about(f.properties)); },
    }).addTo(map);
    const bounds = layer.getBounds();
    if (!bounds.isValid()) throw new Error('There are no places in this file.');
    map.fitBounds(bounds, { padding: [32, 32], maxZoom: 16 });
    new ResizeObserver(() => map.invalidateSize()).observe(holder);
    S.bar(S.chip(`${count.toLocaleString()} ${count === 1 ? 'shape' : 'shapes'}`), button('corners-in', 'Show everything', () => map.fitBounds(bounds, { padding: [32, 32], maxZoom: 16 })));
  };
})();
