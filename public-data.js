/* Offline public dictionary. Only JSON is accepted, even from a legacy .js file. */
(() => {
  "use strict";
  const scope = new URL("./", location.href);
  const cacheName = "huohuo-data-v1:" + scope.pathname;
  const at = name => new URL("__library/" + name, scope).href;
  const shaRE = /^[a-f0-9]{64}$/, fileRE = /^[a-f0-9]{16}$/;
  const voices = ["ryan","aiden","heart"];
  const decoder = new TextDecoder("utf-8", {fatal:true});
  const encoder = new TextEncoder();
  let selected = null, loading = null, preparing = null, migration = null, lastCheck = 0;
  const check = valid => { if (!valid) throw Error("词表校验失败"); };
  async function sha(bytes) {
    const hash = await crypto.subtle.digest("SHA-256", bytes);
    return Array.from(new Uint8Array(hash), x => x.toString(16).padStart(2,"0")).join("");
  }
  async function fetchOne(file, allow404) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 20000);
    try {
      const response = await fetch(new URL(file, scope), {cache:"no-store", credentials:"omit",
        referrerPolicy:"no-referrer", redirect:"error", signal:controller.signal});
      if (allow404 && response.status === 404) return null;
      if (response.status !== 200 || response.type === "opaque") throw Error("资源未就绪");
      const bytes = new Uint8Array(await response.arrayBuffer());
      check(bytes.length && bytes.length <= 128 * 1024 * 1024);
      return bytes;
    } finally { clearTimeout(timeout); }
  }
  async function fetchWithTimeout(file,allow404=false) {
    try {return await fetchOne(file,allow404);}
    catch(error) {
      // Retry one foreground cold-start transport error. Bad hashes, HTTP errors
      // and an unavailable network keep the normal fallback.
      if (selected || navigator.onLine===false || document.hidden ||
          !["AbortError","TypeError","NetworkError"].includes(error.name)) throw error;
      await new Promise(resolve=>setTimeout(resolve,400));
      if(navigator.onLine===false || document.hidden)throw error;
      return fetchOne(file,allow404);
    }
  }
  const json = bytes => JSON.parse(decoder.decode(bytes));
  function parse(bytes) {
    const text = decoder.decode(bytes);
    const marker = /;\s*\nwindow\.SOURCES\s*=\s*/.exec(text);
    const header = /^window\.WORDS\s*=\s*/.exec(text);
    check(header && marker && /;\s*$/.test(text));
    const words = JSON.parse(text.slice(header[0].length, marker.index));
    const sources = JSON.parse(text.slice(marker.index + marker[0].length, text.lastIndexOf(";")));
    check(Array.isArray(words) && Array.isArray(sources) && words.length > 0);
    const validWord = w => w && typeof w.word === "string" && w.word.trim() &&
      (!w.audioFile || fileRE.test(w.audioFile)) &&
      ["ipa","zh","def","context","contextZh","category","example"].every(k => w[k] == null || typeof w[k] === "string");
    check(words.every(w => validWord(w) && (!w.senses || (Array.isArray(w.senses) && w.senses.every(validWord)))));
    check(sources.every(s => s && typeof s.text === "string" && (!s.branches ||
      (Array.isArray(s.branches) && s.branches.every(b => b && typeof b.word === "string")))));
    return {words, sources};
  }
  function mapOf(bytes) {
    const map = json(bytes);
    check(map.schema === 1 && map.files && typeof map.files === "object" &&
      Object.entries(map.files).every(([k,v]) => fileRE.test(k) && shaRE.test(v.sha256)
        && Number.isSafeInteger(v.bytes) && v.bytes > 0));
    return map.files;
  }
  async function verify(bytes, hash) {
    check(shaRE.test(hash) && bytes && await sha(bytes) === hash);
    return bytes;
  }
  async function cachedBytes(cache, hash) {
    if (!cache) throw Error("未启用本地缓存");
    const r = await cache.match(at(hash));
    check(r && r.ok);
    return verify(new Uint8Array(await r.arrayBuffer()), hash);
  }
  async function pointer(cache) {
    const p = cache && await cache.match(at("active"));
    return p ? p.json() : {};
  }
  function voiceIndex(entries, files) {
    const used=new Set(), index=new Map();
    function add(row, fields) {
      const groups=row.clips || {};
      if (fields.includes("word")) check(groups.word && groups.word.ryan===row.audioFile);
      for (const [field,group] of Object.entries(groups)) {
        check(fields.includes(field) && typeof row[field]==="string" && row[field].trim() &&
          group && Object.keys(group).length===voices.length);
        for (const v of voices) {
          const name=group[v];
          check(typeof name==="string" && fileRE.test(name) && files[name]?.voice===v);
          used.add(name);
        }
        const label=row[field].trim();
        if (!index.has(label)) index.set(label,group);
      }
    }
    // Headwords take precedence over identical text in another entry's example.
    for (const w of entries.words) {
      add(w,["word","context","example"]);
      index.set(w.word.trim(),w.clips.word);
      for (const row of w.senses || []) add(row,["word","context","example"]);
    }
    for (const source of entries.sources) {
      add(source,["text"]);
      for (const row of source.branches || []) add(row,["word"]);
    }
    check(used.size===Object.keys(files).length && used.size>0);
    return index;
  }
  function clip(text,voice,entry,requestedField) {
    if (!selected?.index || !voices.includes(voice) || typeof text!=="string") return null;
    const label=text.trim();
    let group;
    if (requestedField) {
      if (!["word","text","context","example"].includes(requestedField) ||
          entry?.[requestedField]?.trim()!==label || !entry?.clips?.[requestedField]) return null;
      group=entry.clips[requestedField];
    } else if (entry?.clips) {
      for (const field of ["word","text","context","example"]) {
        if (entry[field]?.trim()===label && entry.clips[field]) {group=entry.clips[field];break;}
      }
    }
    const id=(group||selected.index.get(label))?.[voice], meta=selected.files[id];
    if (!fileRE.test(id) || meta?.voice!==voice) return null;
    return "audio/"+id+".mp3?h="+meta.sha256;
  }
  function unpack(words, audio, version) {
    const entries = parse(words);
    const files = mapOf(audio);
    if (!version.legacy) {
      for (const w of entries.words) {
        check(!w.audioFile || files[w.audioFile]);
        if (w.senses) for (const sense of w.senses) check(!sense.audioFile || files[sense.audioFile]);
      }
    }
    const index=version.voices===1 ? voiceIndex(entries,files) : null;
    return {...entries, files, version, index};
  }
  async function read(cache, version) {
    const [words,audio] = await Promise.all([cachedBytes(cache,version.words), cachedBytes(cache,version.audio)]);
    return unpack(words, audio, version);
  }
  async function patched(cache, version, old) {
    const d = version.delta;
    check(d && old && old.words === d.from && d.path === "delta/" + version.words + ".json");
    const [prior, bytes] = await Promise.all([cachedBytes(cache,d.from), fetchWithTimeout(d.path)]);
    const delta = json(await verify(bytes,d.sha256));
    check(delta.schema === 1 && delta.to === version.words && delta.from === d.from && Array.isArray(delta.ops));
    let length = 0;
    const parts = delta.ops.map(op => {
      let piece;
      if (typeof op === "string") piece = encoder.encode(op);
      else {
        check(Array.isArray(op) && op.length === 2 && op.every(Number.isSafeInteger) &&
          op[0] >= 0 && op[1] > 0 && op[0] + op[1] <= prior.length);
        piece = prior.subarray(op[0], op[0] + op[1]);
      }
      length += piece.length;
      check(length <= 128 * 1024 * 1024);
      return piece;
    });
    const out = new Uint8Array(length);
    let pos = 0;
    for (const part of parts) { out.set(part, pos); pos += part.length; }
    return verify(out, version.words);
  }
  async function network(cache, prior, legacyAllowed) {
    lastCheck = Date.now();
    const raw = await fetchWithTimeout("catalog.json", legacyAllowed);
    let version, words, audio;
    if (raw) {
      version = json(raw);
      check(version.schema === 1 && shaRE.test(version.words) && shaRE.test(version.audio));
      if (prior && prior.words === version.words && prior.audio === version.audio) return null;
      const wordPromise = async () => {
        if (prior?.words === version.words) return cachedBytes(cache,version.words);
        if (version.delta && prior?.words === version.delta.from) {
          try { return await patched(cache, version, prior); } catch { /* fallback to validated full bytes */ }
        }
        return verify(await fetchWithTimeout("words.js"),version.words);
      };
      [words, audio] = await Promise.all([wordPromise(), prior?.audio === version.audio
        ? cachedBytes(cache,version.audio)
        : fetchWithTimeout("audio-map.json").then(bytes => verify(bytes,version.audio))]);
    } else {
      // First visit to an older installation that has not generated its first catalog.
      words = await fetchWithTimeout("words.js");
      audio = encoder.encode('{"schema":1,"files":{}}');
      version = {schema:1,legacy:true, words:await sha(words), audio:await sha(audio)};
    }
    const packed = unpack(words, audio, version);
    if (cache) {
      try {
        if (prior?.words !== version.words) await cache.put(at(version.words), new Response(words));
        if (prior?.audio !== version.audio) await cache.put(at(version.audio), new Response(audio));
        // The only commit point. Older tabs and failed downloads keep a complete version.
        const value = {current:version, previous:prior || null};
        await cache.put(at("active"),new Response(JSON.stringify(value)));
        const keep = new Set(["active", version.words, version.audio, prior?.words, prior?.audio]);
        for (const key of await cache.keys()) {
          const tail = key.url.slice(at("").length);
          if (key.url.startsWith(at("")) && shaRE.test(tail) && !keep.has(tail)) await cache.delete(key);
        }
      } catch (error) {
        if (prior) throw error;
        packed.transient = true;
      }
    } else packed.transient = true;
    return packed;
  }
  async function storage() {
    try { return await caches.open(cacheName); } catch { return null; }
  }
  async function fromPriorProgram() {
    // The first restart after a 2.9 -> 3.x update can already be offline.
    // Read only this path, parse strict JSON and leave the v14 cache untouched.
    const hit=await caches.match(new URL("words.js",scope).href,{cacheName:"huohuo-words-v14"});
    check(hit?.status===200 && !hit.redirected);
    const words=new Uint8Array(await hit.arrayBuffer());
    check(words.length>0 && words.length<=128*1024*1024);
    const audio=encoder.encode('{"schema":1,"files":{}}');
    const version={schema:1,legacy:true,words:await sha(words),audio:await sha(audio)};
    return {...unpack(words,audio,version),fromV14:true};
  }
  async function start() {
    const cache = await storage();
    const versions = await pointer(cache).catch(() => ({}));
    for (const item of [versions.current,versions.previous]) {
      if (!item) continue;
      try {
        selected = await read(cache,item);
        selected.fallback = item !== versions.current;
        // The upgraded program may open with a cached single-voice dictionary.
        // Give a verified new snapshot a short head start, while keeping startup
        // usable on a slow connection and never labelling legacy audio as Ryan.
        if (!selected.index && !item.legacy && Object.keys(selected.files).length && navigator.onLine!==false) {
          migration=network(cache,item,false).catch(()=>null);
          const fresh=await Promise.race([migration,new Promise(resolve=>setTimeout(resolve,2500))]);
          if (fresh?.index) selected=fresh;
        }
        return selected;
      } catch { /* try previous, then a strictly verified full download */ }
    }
    try {return selected = await network(cache, null, !versions.current);}
    catch(error) {
      if (versions.current || !window.caches)throw error;
      try {return selected=await fromPriorProgram();}catch {throw error;}
    }
  }
  function open() {
    if (!loading) loading = start().catch(e => { loading = null; throw e; });
    return loading;
  }
  async function refresh(force = false) {
    if (preparing) return preparing;
    if (!force && !migration && Date.now()-lastCheck < 180000) return false;
    preparing = (async () => {
      const active = await open();
      if (migration) {
        const fresh=await migration;
        migration=null;
        if (fresh?.index && fresh!==active) return true;
      }
      if (!force && Date.now()-lastCheck < 180000) return false;
      const cache = await storage();
      const current = await pointer(cache).catch(() => ({}));
      const prior = active.fallback ? active.version : current.current || (active.fromV14?null:active.version);
      const next = await network(cache, prior, false);
      if (next?.transient) throw Error("储存空间不足");
      const v = next?.version || prior;
      return !!active.fromV14 || v.words !== active.version.words || v.audio !== active.version.audio;
    })().finally(() => { preparing = null; });
    return preparing;
  }
  window.LibraryAssets = {open,refresh,clip,hasClip:(text,entry)=>!!clip(text,"ryan",entry),
    get current() { return selected; }};
})();
