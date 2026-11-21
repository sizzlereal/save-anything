(() => {
  if (window.__saveAnything) return;
  window.__saveAnything = true;

  // ---------- 1. Stop pages from blocking right-click, selection, drag, copy ----------
  for (const type of ['selectstart', 'dragstart', 'copy']) {
    window.addEventListener(type, e => e.stopImmediatePropagation(), true);
  }

  // Players (MediaElement.js etc.) stack invisible layers over <video>/<img>, so a right-click lands on a
  // layer and Safari's menu has no "Download Video". On right-click (or ctrl-click) make everything above the
  // media click-through for a moment so Safari's native menu targets the media itself.
  let restore = [];
  let lastRC = 0;
  const unthrough = () => { for (const [el, prev] of restore) el.style.pointerEvents = prev; restore = []; };
  const setPE = (el, v) => { restore.push([el, el.style.pointerEvents]); el.style.setProperty('pointer-events', v, 'important'); };
  const isRightClick = e => e.button === 2 || (e.button === 0 && e.ctrlKey);
  function retarget(x, y) {
    unthrough();
    const media = [...document.querySelectorAll('video, img, audio, canvas')].filter(m => {
      const r = m.getBoundingClientRect(), cs = getComputedStyle(m);
      return r.width > 8 && r.height > 8 && x >= r.left && x <= r.right && y >= r.top && y <= r.bottom &&
             cs.visibility !== 'hidden' && cs.display !== 'none';
    });
    if (!media.length) return;
    // Prefer a video, then the smallest (most specific) element.
    media.sort((a, b) => (b.tagName === 'VIDEO') - (a.tagName === 'VIDEO') ||
      a.getBoundingClientRect().width * a.getBoundingClientRect().height - b.getBoundingClientRect().width * b.getBoundingClientRect().height);
    const target = media[0];
    if (getComputedStyle(target).pointerEvents === 'none') setPE(target, 'auto');
    for (const el of document.elementsFromPoint(x, y)) {
      if (el === target) break;
      if (el.contains(target) || target.contains(el)) continue;   // keep ancestors so events still reach the player
      setPE(el, 'none');
    }
  }
  window.addEventListener('mousedown', e => {
    if (!isRightClick(e)) { unthrough(); return; }
    lastRC = Date.now();
    retarget(e.clientX, e.clientY);
    e.stopImmediatePropagation();                                 // pages sometimes preventDefault on right mousedown
  }, true);
  window.addEventListener('mouseup', e => { if (isRightClick(e)) e.stopImmediatePropagation(); }, true);
  window.addEventListener('contextmenu', () => setTimeout(unthrough, 400), true);

  const style = document.createElement('style');
  style.textContent = `
    * { -webkit-user-select: auto !important; user-select: auto !important; -webkit-touch-callout: default !important; }
    #__sa_menu { position: fixed; z-index: 2147483647; background: #1c1c1e; color: #fff; font: 13px -apple-system, system-ui, sans-serif;
      border-radius: 8px; box-shadow: 0 6px 24px rgba(0,0,0,.45); padding: 4px; min-width: 220px; }
    #__sa_menu div { padding: 7px 12px; border-radius: 5px; cursor: pointer; white-space: nowrap; }
    #__sa_menu div:hover { background: #0a84ff; }
    #__sa_menu .sa_dim { opacity: .55; cursor: default; }
    #__sa_menu .sa_dim:hover { background: none; }
    #__sa_menu.sa_touch { font-size: 17px; min-width: 270px; border-radius: 14px; }
    #__sa_menu.sa_touch div { padding: 13px 16px; border-radius: 9px; }
    #__sa_menu .sa_head { font-weight: 600; }
    #__sa_toast { position: fixed; right: 16px; bottom: 16px; z-index: 2147483647; background: #1c1c1e; color: #fff;
      font: 13px -apple-system, system-ui, sans-serif; padding: 10px 14px; border-radius: 8px; box-shadow: 0 6px 24px rgba(0,0,0,.45); }
    #__sa_dialog { position: fixed; inset: 0; z-index: 2147483647; background: rgba(0,0,0,.4); display: flex; align-items: center; justify-content: center;
      font: 13px -apple-system, system-ui, sans-serif; }
    #__sa_dialog form { background: #1c1c1e; color: #fff; padding: 18px; border-radius: 12px; width: 420px; box-shadow: 0 12px 40px rgba(0,0,0,.5); }
    #__sa_dialog h3 { margin: 0 0 4px; font-size: 15px; }
    #__sa_dialog p { margin: 0 0 12px; opacity: .65; }
    #__sa_dialog input { width: 100%; box-sizing: border-box; padding: 8px 10px; border-radius: 6px; border: 1px solid #444; background: #2c2c2e; color: #fff; font: inherit; }
    #__sa_dialog .row { display: flex; gap: 8px; justify-content: flex-end; margin-top: 14px; }
    #__sa_dialog button { padding: 6px 16px; border-radius: 6px; border: 0; font: inherit; cursor: pointer; background: #3a3a3c; color: #fff; }
    #__sa_dialog button.go { background: #0a84ff; }
  `;
  (document.head || document.documentElement).appendChild(style);

  // ---------- 2. Discover media ----------
  const abs = (u, base) => { try { return new URL(u.replace(/&amp;/g, '&'), base || location.href).href; } catch { return null; } };
  // Pages embed links in JSON as https:\/\/host\/f.mp4?a=1\u0026v=2; decode so the whole link (incl. &v=) is kept.
  const unescapeJson = s => s.replace(/\\u0026/gi, '&').replace(/\\u003d/gi, '=').replace(/\\\//g, '/');
  const height = u => { const n = (u.match(/(\d{3,4})p/) || [])[1]; return n ? parseInt(n, 10) : 0; };

  // Returns { mp4: [url...], hls: [master url...] } found in the DOM and in the page's own JSON config.
  function pageMedia() {
    const mp4 = new Set(), hls = new Set();
    for (const v of document.querySelectorAll('video, video source')) {
      for (const a of ['src', 'currentSrc']) {
        const u = v[a] && abs(v[a]);
        if (!u || u.startsWith('blob:')) continue;
        if (/\.m3u8/i.test(u)) hls.add(u); else if (!/thumb\.mp4/i.test(u)) mp4.add(u);
      }
    }
    const html = unescapeJson(document.documentElement.innerHTML);
    const re = /https?:\\?\/\\?\/[^"'\s<>\\]+?\.(mp4|m3u8|webm|mov|m4v)(?:\?[^"'\s<>\\]*)?/gi;
    for (const m of html.matchAll(re)) {
      const u = abs(m[0].replace(/\\\//g, '/'));
      if (!u || /thumb\.mp4/i.test(u) || /preview/i.test(new URL(u).hostname)) continue;
      if (/\.m3u8/i.test(u)) hls.add(u); else mp4.add(u);
    }
    return { mp4: [...mp4].sort((a, b) => height(b) - height(a)), hls: [...hls] };
  }

  function imageAt(el) {
    for (let n = el; n && n !== document; n = n.parentElement) {
      if (n.tagName === 'IMG') return n.currentSrc || n.src;
      const bg = getComputedStyle(n).backgroundImage;
      const m = bg && bg.match(/url\(["']?(.*?)["']?\)/);
      if (m) return abs(m[1]);
    }
    return null;
  }
  function mediaUnder(x, y) {
    const stack = document.elementsFromPoint(x, y);
    let video = stack.find(e => e.tagName === 'VIDEO');
    if (!video) video = stack.map(e => e.querySelector && e.querySelector('video')).find(Boolean);
    let img = null;
    for (const e of stack) { img = imageAt(e); if (img) break; }
    return { video, img };
  }

  // ---------- 3. HLS: list qualities and assemble to MP4 ----------
  const okOrThrow = r => { if (!r.ok) throw new Error(`server refused the file (HTTP ${r.status} from ${new URL(r.url).hostname})`); return r; };
  // Video hosts differ: some want no cookies (CORS *), some want the login cookie, some check the referrer.
  // Try each way in turn and only give up when all of them are refused.
  async function fetchMedia(u, refreshed) {
    const ways = [{ credentials: 'omit' }, { credentials: 'include' }, { credentials: 'include', referrer: location.href, referrerPolicy: 'unsafe-url' }];
    let last = null;
    for (const w of ways) {
      try {
        const r = await fetch(u, w);
        if (r.ok) return r;
        last = new Error(`server refused the file (HTTP ${r.status} from ${new URL(u).hostname})`);
        if (![401, 403, 410].includes(r.status)) break;
      } catch (e) { last = new Error(`could not reach ${new URL(u).hostname} (${e.message || e})`); }
    }
    // Signed links expire (often on the hour). Reload this page's HTML in the background for a freshly signed link.
    if (!refreshed) {
      const f = await freshLink(u);
      if (f) return fetchMedia(f, true);
    }
    throw last;
  }
  const linkKey = u => { try { return new URL(u).pathname.split('/').slice(-2).join('/'); } catch { return ''; } };
  async function freshLink(u) {
    try {
      const html = unescapeJson(await (await fetch(location.href, { credentials: 'include', cache: 'no-store' })).text());
      const key = linkKey(u);
      const re = /https?:\\?\/\\?\/[^"'\s<>\\]+?\.(mp4|m3u8|webm|mov|m4v)(?:\?[^"'\s<>\\]*)?/gi;
      for (const m of html.matchAll(re)) {
        const x = abs(m[0].replace(/\\\//g, '/'));
        if (x && x !== u && linkKey(x) === key) return x;
      }
    } catch (e) { console.warn('Save Anything: refresh', e); }
    return null;
  }
  const getText = async u => (await fetchMedia(u)).text();
  const getBytes = async u => new Uint8Array(await (await fetchMedia(u)).arrayBuffer());
  const withQuery = (u, master) => { const q = new URL(master).search; return u.includes('?') || !q ? u : u + q; };

  const hlsCache = new Map();
  function hlsVariants(master) {
    if (!hlsCache.has(master)) hlsCache.set(master, (async () => {
      const res = await fetchMedia(master);
      master = res.url || master;                 // a refreshed link if the old one had expired
      const txt = await res.text();
      const lines = txt.split('\n').map(l => l.trim());
      const audioLine = lines.find(l => l.startsWith('#EXT-X-MEDIA') && /TYPE=AUDIO/.test(l) && /URI="/.test(l));
      const audio = audioLine ? withQuery(abs(audioLine.match(/URI="([^"]+)"/)[1], master), master) : null;
      const out = [];
      lines.forEach((l, i) => {
        if (!l.startsWith('#EXT-X-STREAM-INF')) return;
        const res = (l.match(/RESOLUTION=(\d+)x(\d+)/) || [])[2];
        const uri = lines.slice(i + 1).find(x => x && !x.startsWith('#'));
        if (uri) out.push({ height: res ? parseInt(res, 10) : height(uri), url: withQuery(abs(uri, master), master), audio });
      });
      return out.sort((a, b) => b.height - a.height);
    })().catch(e => { hlsCache.delete(master); throw e; }));
    return hlsCache.get(master);
  }

  async function playlistSegments(u) {
    const res = await fetchMedia(u); u = res.url || u;
    const txt = await res.text();
    return txt.split('\n').map(l => l.trim()).filter(l => l && !l.startsWith('#')).map(l => withQuery(abs(l, u), u));
  }
  async function fetchAll(urls, onTick) {
    const out = new Array(urls.length); let next = 0, done = 0;
    await Promise.all(Array.from({ length: 4 }, async () => {
      while (next < urls.length) { const i = next++; out[i] = await getBytes(urls[i]); onTick(++done); }
    }));
    return out;
  }
  async function assembleHls(variant) {
    const vSegs = await playlistSegments(variant.url);
    const aSegs = variant.audio ? await playlistSegments(variant.audio) : [];
    const total = vSegs.length + aSegs.length;
    const tick = n => toast(`Downloading… ${Math.round(100 * n / total)}%`, true);
    const vBytes = await fetchAll(vSegs, tick);
    const aBytes = aSegs.length ? await fetchAll(aSegs, n => tick(vSegs.length + n)) : [];
    toast('Assembling MP4…', true);
    const tx = new muxjs.mp4.Transmuxer({ keepOriginalTimestamps: true });
    let init = null; const parts = [];
    tx.on('data', s => { if (!init) init = s.initSegment; parts.push(s.data); });
    // Video and audio chunks share PID 0x100, so merge each pair into one TS chunk first.
    for (let i = 0; i < vBytes.length; i++) {
      tx.push(aBytes[i] ? SaveAnythingTs.merge(vBytes[i], aBytes[i]) : vBytes[i]);
      tx.flush();
    }
    if (!init) throw new Error('mux failed');
    return new Blob([init, ...parts], { type: 'video/mp4' });
  }

  // ---------- 4. UI: toast, Save As dialog, saving ----------
  function toast(msg, sticky) {
    document.getElementById('__sa_toast')?.remove();
    const t = document.createElement('div'); t.id = '__sa_toast'; t.textContent = msg;
    document.documentElement.appendChild(t);
    if (!sticky) setTimeout(() => t.remove(), 4000);
  }
  const clean = s => s.replace(/[\/\\:*?"<>|]+/g, ' ').replace(/\s+/g, ' ').trim();
  function suggestName(url, label, ext) {
    let base = '';
    try { const f = decodeURIComponent(new URL(url).pathname.split('/').pop()); if (/^[^.]+\.[a-z0-9]{2,4}$/i.test(f) && !/^\d+_/.test(f)) base = f.replace(/\.[^.]+$/, ''); } catch {}
    if (!base) base = clean(document.title.split('|')[0]) || 'download';
    return `${base}${label ? ' ' + label : ''}.${ext}`;
  }
  function askName(defaultName) {
    return new Promise(resolve => {
      document.getElementById('__sa_dialog')?.remove();
      const d = document.createElement('div'); d.id = '__sa_dialog';
      d.innerHTML = '<form><h3>Save As</h3><p>Your browser decides the folder (Safari ▸ Settings ▸ General ▸ File download location).</p><input name="n" autofocus><div class="row"><button type="button" class="cancel">Cancel</button><button class="go">Save</button></div></form>';
      const input = d.querySelector('input'); input.value = defaultName;
      const done = v => { d.remove(); resolve(v); };
      d.querySelector('.cancel').onclick = () => done(null);
      d.querySelector('form').onsubmit = e => { e.preventDefault(); done(clean(input.value) || defaultName); };
      d.addEventListener('keydown', e => { e.stopPropagation(); if (e.key === 'Escape') done(null); }, true);
      d.addEventListener('contextmenu', e => e.stopPropagation(), true);
      document.documentElement.appendChild(d);
      input.focus(); input.setSelectionRange(0, defaultName.replace(/\.[^.]+$/, '').length);
    });
  }
  function deliver(blob, name) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = name;
    document.documentElement.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 120000);
  }
  // Native bridge: the Safari extension's helper shows the standard macOS Save panel and writes the file.
  const rt = (typeof browser !== 'undefined' && browser.runtime) || (typeof chrome !== 'undefined' && chrome.runtime);
  const native = payload => new Promise(resolve => {
    try {
      const p = rt.sendMessage({ __sa: true, payload }, r => resolve(r || { error: 'no response' }));
      if (p && p.then) p.then(r => resolve(r || { error: 'no response' }), e => resolve({ error: String(e) }));
    } catch (e) { resolve({ error: String(e) }); }
  });
  const toB64 = bytes => { let s = ''; for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000)); return btoa(s); };
  async function nativeSave(defaultName, getBlob, cmd = 'begin') {
    // Start downloading now, while the Save panel is open: signed video links can expire within seconds.
    const blobP = getBlob(); blobP.catch(() => {});
    const begin = await native({ cmd, name: defaultName });
    if (begin.cancelled) return 'cancelled';
    if (!begin.id) return null;                       // helper unavailable: use the fallback
    try {
      toast('Downloading…', true);
      const bytes = new Uint8Array(await (await blobP).arrayBuffer());
      const CH = 512 * 1024;
      for (let o = 0; o < bytes.length; o += CH) {
        const r = await native({ cmd: 'chunk', id: begin.id, data: toB64(bytes.subarray(o, o + CH)) });
        if (r.error) throw new Error(r.error);
        toast(`Saving… ${Math.round(100 * Math.min(o + CH, bytes.length) / bytes.length)}%`, true);
      }
      const end = await native({ cmd: 'end', id: begin.id });
      if (end.error) throw new Error(end.error);
      toast('Saved: ' + (end.path || defaultName));
      return 'saved';
    } catch (err) {
      await native({ cmd: 'abort', id: begin.id });
      throw err;
    }
  }

  async function saveAs(defaultName, fetchOnce, fallbackUrl, quick) {
    let p = null; const getBlob = () => p || (p = fetchOnce());   // fetch once, shared by both paths
    try {
      const r = await nativeSave(defaultName, getBlob, quick ? 'quick' : 'begin');
      if (r) return;
      // Fallback: in-page filename box + normal browser download.
      const name = quick ? defaultName : await askName(defaultName);
      if (!name) return;
      toast('Downloading…', true);
      deliver(await getBlob(), name);
      if (matchMedia('(pointer: coarse)').matches) {
        // iPhone/iPad: Safari asks View or Download. View can't play this in-memory copy, so say which to pick.
        toast('Tap Download. To watch it now, use "Open video in new tab" instead of View.', true);
        setTimeout(() => document.getElementById('__sa_toast')?.remove(), 12000);
      } else toast('Saved: ' + name);
    } catch (err) {
      console.warn('Save Anything:', err);
      if (fallbackUrl && !/refused/.test(String(err && err.message))) { toast('Could not fetch directly; opening file (press ⌘S)'); window.open(fallbackUrl, '_blank'); }
      else toast('Download failed: ' + (err && err.message || err));
    }
  }
  // Fetch a video file. If its signed link was refused, look for a fresher link of the same quality on the page.
  async function fetchBlob(u) {
    try { return await (await fetchMedia(u)).blob(); }
    catch (err) {
      const h = height(u), path = (() => { try { return new URL(u).pathname; } catch { return ''; } })();
      const fresh = pageMedia().mp4.filter(x => x !== u && (height(x) === h || new URL(x).pathname === path));
      for (const v of document.querySelectorAll('video')) if (v.currentSrc && !v.currentSrc.startsWith('blob:') && v.currentSrc !== u && !fresh.includes(v.currentSrc) && height(v.currentSrc) === h) fresh.push(v.currentSrc);
      for (const x of fresh) { try { return await (await fetchMedia(x)).blob(); } catch {} }
      throw err;
    }
  }

  // ---------- 5. Our own right-click menu ----------
  function closeMenu() { document.getElementById('__sa_menu')?.remove(); }
  window.addEventListener('contextmenu', async e => {
    // Default: just stop the page's handlers so Safari's own full right-click menu appears.
    // Hold Option while right-clicking to get the Save Anything quality menu instead.
    if (!e.altKey) { e.stopImmediatePropagation(); return; }
    const { video, img } = mediaUnder(e.clientX, e.clientY);
    const media = video ? pageMedia() : { mp4: [], hls: [] };
    if (!media.mp4.length && !media.hls.length && !img) { e.stopImmediatePropagation(); return; } // normal Safari menu
    e.preventDefault(); e.stopImmediatePropagation();
    closeMenu();
    const menu = document.createElement('div'); menu.id = '__sa_menu';
    const add = (label, fn, dim) => {
      const d = document.createElement('div'); d.textContent = label;
      if (dim) d.className = 'sa_dim'; else d.onclick = () => { closeMenu(); fn(); };
      menu.appendChild(d); return d;
    };
    const seen = new Set();
    for (const u of media.mp4) {
      const h = height(u); seen.add(h);
      add(`Save Video As… ${h ? h + 'p' : ''}`, () => saveAs(suggestName(u, h ? h + 'p' : '', 'mp4'), () => fetchBlob(u), u));
    }
    if (img) add('Save Image As…', () => saveAs(suggestName(img, '', (img.match(/\.(jpe?g|png|gif|webp|avif)(\?|$)/i) || [, 'jpg'])[1].toLowerCase()), () => fetchBlob(img), img));
    add('Copy media link', () => navigator.clipboard.writeText(media.mp4[0] || media.hls[0] || img));
    document.documentElement.appendChild(menu);
    const place = () => {
      menu.style.left = Math.max(4, Math.min(e.clientX, innerWidth - menu.offsetWidth - 8)) + 'px';
      menu.style.top = Math.max(4, Math.min(e.clientY, innerHeight - menu.offsetHeight - 8)) + 'px';
    };
    place();

    // Extra qualities from the HLS stream arrive a moment later.
    if (media.hls.length) {
      const loading = add('Looking for other qualities…', null, true); place();
      for (const master of media.hls) {
        try {
          const variants = await hlsVariants(master);
          if (!menu.isConnected) return;
          const anchor = menu.firstChild;
          for (const v of variants) {
            if (seen.has(v.height)) continue; seen.add(v.height);
            const d = document.createElement('div'); d.textContent = `Save Video As… ${v.height}p (assembled)`;
            d.onclick = () => { closeMenu(); saveAs(suggestName(v.url, v.height + 'p', 'mp4'), () => assembleHls(v)); };
            menu.insertBefore(d, anchor);
          }
          if (variants.length) break;
        } catch (err) { console.warn('Save Anything: HLS', err); }
      }
      loading.remove(); place();
    }
  }, true);
  window.addEventListener('click', e => { if (!e.target.closest?.('#__sa_menu')) closeMenu(); }, true);
  window.addEventListener('scroll', closeMenu, true);

  // ---------- 6. Entries in Safari's own right-click menu (Save Anything ▸ ...) ----------
  function copyText(t) {
    const fallback = () => { const a = document.createElement('textarea'); a.value = t; a.style.cssText = 'position:fixed;opacity:0';
      document.documentElement.appendChild(a); a.select(); try { document.execCommand('copy'); } catch {} a.remove(); };
    try { navigator.clipboard.writeText(t).catch(fallback); } catch { fallback(); }
  }
  async function handleAction(action) {
    try {
      const m = pageMedia();
      if (!m.mp4.length && !m.hls.length) { toast('No video found here'); return; }
      if (action === 'copy') { copyText(m.mp4[0] || m.hls[0]); toast('Video address copied'); return; }
      if (action === 'tab') { rt.sendMessage({ __saOpen: m.mp4[0] || m.hls[0] }); return; }
      let pick = null;
      const want = /^q\d+$/.test(action) ? parseInt(action.slice(1), 10) : 0;
      if (want) {
        const u = m.mp4.find(x => height(x) === want);
        if (u) pick = { label: want + 'p', mp4: u };
        else for (const master of m.hls) {
          const v = (await hlsVariants(master)).find(x => x.height === want);
          if (v) { pick = { label: want + 'p', hls: v }; break; }
        }
        if (!pick) { toast(`No ${want}p version of this video`); return; }
      } else if (m.mp4.length) {
        const h = height(m.mp4[0]); pick = { label: h ? h + 'p' : '', mp4: m.mp4[0] };
      } else {
        const vs = await hlsVariants(m.hls[0]);
        if (vs.length) pick = { label: vs[0].height + 'p', hls: vs[0] };
      }
      if (!pick) { toast('No downloadable version found'); return; }
      const name = suggestName(pick.mp4 || pick.hls.url, pick.label, 'mp4');
      const getBlob = pick.mp4 ? () => fetchBlob(pick.mp4) : () => assembleHls(pick.hls);
      await saveAs(name, getBlob, pick.mp4, action !== 'as');
    } catch (err) { console.warn('Save Anything:', err); toast('Download failed: ' + (err && err.message || err)); }
  }
  if (rt && rt.onMessage) rt.onMessage.addListener(msg => {
    if (msg && msg.__saAction && Date.now() - lastRC < 120000) handleAction(msg.__saAction);
    if (msg && msg.__saMenu) showToolbarMenu();
  });

  // ---------- 7. Toolbar button: iPhone and iPad have no right-click, so tapping Save Anything ----------
  // in Safari's toolbar shows the download choices on the page instead. Works on the Mac too.
  async function showToolbarMenu() {
    closeMenu();
    const m = pageMedia();
    const menu = document.createElement('div'); menu.id = '__sa_menu';
    if (matchMedia('(pointer: coarse)').matches) menu.className = 'sa_touch';
    const add = (label, fn, cls, before) => {
      const d = document.createElement('div'); d.textContent = label;
      if (cls) d.className = cls;
      if (fn) d.onclick = e => { e.stopPropagation(); closeMenu(); fn(); };
      menu.insertBefore(d, before || null); return d;
    };
    const place = () => {
      menu.style.left = Math.max(8, (innerWidth - menu.offsetWidth) / 2) + 'px';
      menu.style.top = Math.max(12, (innerHeight - menu.offsetHeight) / 3) + 'px';
    };
    add('Save Anything', null, 'sa_dim sa_head');
    const cancel = add('Cancel', () => {});
    document.documentElement.appendChild(menu);
    if (!m.mp4.length && !m.hls.length) { add('No video found on this page', null, 'sa_dim', cancel); place(); return; }
    const seen = new Set();
    for (const u of m.mp4) {
      const h = height(u); if (seen.has(h)) continue; seen.add(h);
      add(h ? `Download ${h}p` : 'Download video', () => handleAction(h ? 'q' + h : 'best'), null, cancel);
    }
    const copy = add('Copy video address', () => handleAction('copy'), null, cancel);
    add('Open video in new tab', () => handleAction('tab'), null, cancel);
    place();
    if (m.hls.length) {
      const loading = add('Looking for other qualities…', null, 'sa_dim', copy); place();
      for (const master of m.hls) {
        try {
          const variants = await hlsVariants(master);
          if (!menu.isConnected) return;
          for (const v of variants) {
            if (seen.has(v.height)) continue; seen.add(v.height);
            add(`Download ${v.height}p (assembled)`, () => handleAction('q' + v.height), null, loading);
          }
          if (variants.length) break;
        } catch (err) { console.warn('Save Anything: HLS', err); }
      }
      loading.remove(); place();
    }
  }
})();
