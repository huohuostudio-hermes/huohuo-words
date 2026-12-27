/* Public audio only. The service worker owns downloads, integrity checks and Range playback.
   Nothing is fetched on mount. A new catalog, interrupted run or eviction reuses all matching URLs. */
(() => {
  "use strict";
  const root = new URL("./",location.href);
  const name = "huohuo-public-sound-v1:"+root.pathname;
  const voices = ["ryan","aiden","heart"];
  const size = n => n >= 1000000 ? (n/1000000).toFixed(1)+" MB" : Math.ceil(n/1000)+" KB";
  let panel, batch, selection="all", files=[], saved=new Set(), cache;
  const el = id => panel.querySelector("#voice-save-"+id);
  const selected = () => files.filter(f=>selection==="all" || f.voice===selection);
  function show(message="") {
    if (!panel?.isConnected) return;
    const button=el("button"), progress=el("progress"), choice=el("choice");
    const list=selected(), missing=list.filter(f=>!saved.has(f.url));
    const bytes=missing.reduce((sum,f)=>sum+f.bytes,0);
    const available=list.length-missing.length;
    choice.value=selection;
    choice.disabled=!!batch || !cache;
    button.disabled=!list.length || !cache || !!batch?.stop;
    button.textContent=batch ? (batch.stop?"正在暂停…":"暂停") :
      !list.length?"暂无发音":bytes?"补齐离线发音 · "+size(bytes):"核验离线发音";
    progress.max=list.length || 1;
    progress.value=batch?batch.done:available;
    el("count").textContent=batch ? "核验中 "+batch.done+" / "+list.length :
      "已缓存 "+available+" / "+list.length;
    el("note").textContent=message || (batch ? "请保持页面打开。已保存的发音可断网播放。" :
      !list.length ? "还没有这组发音，请联网后点下方的「检查更新」。" :
      bytes ? "按需补齐即可。换图标时，请先从旧图标完整备份，在这里恢复。" :
      "已缓存当前词表的发音。词表更新后可回这里补齐。");
  }

  // Read the bytes back from CacheStorage. A successful online response alone
  // does not mean the browser had room to persist it.
  async function verified(file) {
    const hit=await cache.match(file.url);
    if (!hit) return false;
    const bytes=await hit.arrayBuffer().catch(()=>null);
    if (hit.status===200 && bytes?.byteLength===file.bytes &&
        /^audio\/(mpeg|mp3)(?:;|$)/i.test(hit.headers.get("Content-Type")||"")) {
      const hash=await crypto.subtle.digest("SHA-256",bytes);
      if (Array.from(new Uint8Array(hash),b=>b.toString(16).padStart(2,"0")).join("")===file.sha256) return true;
    }
    await cache.delete(file.url);
    return false;
  }
  function pause(reason) {
    if (!batch || batch.stop) return;
    batch.stop=reason;
    for (const request of batch.fetching) request.abort();
    show(reason);
  }
  async function save(file) {
    // Do not count an unverified key as available if the cache read fails.
    saved.delete(file.url);
    if (await verified(file)) {saved.add(file.url);return;}
    if (batch.stop) return;
    if (navigator.onLine===false) return pause("当前已离线，联网后可继续。");
    if (!navigator.serviceWorker?.controller) return pause("离线程序尚未就绪，请联网重开后再试。");
    const request=new AbortController();
    batch.fetching.add(request);
    const timeout=setTimeout(()=>request.abort(),25000);
    try {
      const response=await fetch(file.url,{cache:"no-store",credentials:"omit",redirect:"error",
        referrerPolicy:"no-referrer",signal:request.signal});
      if (response.status!==200) throw Error("暂无法下载");
      await response.arrayBuffer();
      if (await verified(file)) saved.add(file.url);
      else pause("未能存入设备，请检查可用空间后重试。");
    } finally {
      clearTimeout(timeout);
      batch.fetching.delete(request);
    }
  }
  async function run() {
    if (batch) return pause("已暂停，下次只需补齐缺少的发音。");
    if (!navigator.serviceWorker?.controller) return show("离线程序尚未就绪，请联网重开后再试。");
    const list=selected();
    let next=0, failures=0, last=0;
    batch={done:0,stop:"",fetching:new Set()};
    show();
    async function worker() {
      while (!batch.stop && next<list.length) {
        try {await save(list[next++]);failures=0;}
        catch {if (++failures>=6) pause("连续下载失败，请检查网络后重试。");}
        if (!batch.stop) batch.done++;
        if (performance.now()-last>180) {last=performance.now();show(batch.stop);}
      }
    }
    await Promise.all([worker(),worker(),worker()]);
    const missing=list.filter(f=>!saved.has(f.url)).length;
    const message=batch.stop || (missing ? "还有 "+missing+" 份未保存，请联网重试。" :
      "全部核验通过，断网也能播放这组发音。");
    batch=null;
    show(message);
  }
  async function mount(target) {
    if (!target) return;
    panel=target;
    panel.innerHTML=`
      <h3>词库离线发音</h3>
      <p class="t-muted">这里下载单词本和词网的发音。「我的收集」的录音在下方单独显示。</p>
      <div class="setting t-gap" style="justify-content:space-between;border:none;padding:0 0 8px">
        <select id="voice-save-choice" aria-label="选择要离线保存的发音">
          <option value="all">全部三种</option>
          <option value="ryan">Ryan</option><option value="aiden">Aiden</option><option value="heart">Heart</option>
        </select>
        <span class="lbl" id="voice-save-count"></span>
      </div>
      <progress id="voice-save-progress" aria-label="离线保存进度" style="width:100%;accent-color:var(--accent)"></progress>
      <p id="voice-save-note" class="t-muted" role="status"></p>
      <button type="button" id="voice-save-button" class="btn"></button>`;
    el("choice").onchange=e=>{selection=e.target.value;show();};
    el("button").onclick=run;
    if (batch) return show(batch.stop);
    const data=window.LibraryAssets?.current;
    files=[];
    cache=null;
    saved=new Set();
    show("正在检查本机缓存…");
    for (const [key,info] of Object.entries(data?.files || {})) {
      if (/^[a-f0-9]{16}$/.test(key) && voices.includes(info?.voice) && /^[a-f0-9]{64}$/.test(info.sha256)
          && Number.isSafeInteger(info.bytes) && info.bytes>0)
        files.push({...info,url:new URL("audio/"+key+".mp3?h="+info.sha256,root).href});
    }
    if (!files.length) return show("暂时没有词库发音清单，请联网后点下方的「检查更新」。");
    if (data.transient) return show("词表尚未存入设备，请检查可用空间后重开。");
    try {
      const storage=await caches.open(name);
      const keys=await storage.keys();
      if (target!==panel) return;
      cache=storage;
      saved=new Set(keys.map(k=>k.url));
      show();
    } catch {if (target===panel) show("无法读取离线缓存，请检查浏览器的储存权限。");}
  }
  window.addEventListener("pagehide",()=>pause("已暂停，回到设置后可继续。"));
  window.addEventListener("offline",()=>pause("当前已离线，联网后可继续。"));
  // Import URLs are always computed from the active verified public catalog.
  // Untrusted backup metadata never becomes a URL, HTTP header or cache key.
  async function transfer() {
    if (batch) throw Error("请先暂停离线发音下载，再做完整备份或恢复。");
    const data=await LibraryAssets.open();
    if (!data || data.transient || !window.caches)
      throw Error("词库尚未存到手机。请先联网打开一次，等词库加载完再试。");
    const store=await caches.open(name), known=new Set((await store.keys()).map(k=>k.url));
    const catalog=new Map(), entries=[];
    for (const [id,m] of Object.entries(data.files)) {
      if(!/^[a-f0-9]{16}$/.test(id)||!voices.includes(m.voice)||!/^[a-f0-9]{64}$/.test(m.sha256))continue;
      const item={id,bytes:m.bytes,sha256:m.sha256};
      const url=new URL("audio/"+id+".mp3?h="+m.sha256,root).href;
      catalog.set(id,{...item,url});
      if (known.has(url)) entries.push(item);
    }
    function match(item) {
      const current=catalog.get(item.id);
      if (current && current.bytes===item.bytes && current.sha256===item.sha256) return current.url;
      return null;
    }
    async function read(item) {
      const url=match(item), response=url && await store.match(url);
      if(!response || response.status!==200 || !/^audio\/(mpeg|mp3)(?:;|$)/i.test(response.headers.get("Content-Type")||""))
        throw Error("词库发音缓存不完整。请在旧图标里核验离线发音后重试。");
      return response.arrayBuffer();
    }
    async function write(item,bytes) {
      const url=match(item);
      if(!url)throw Error("词库发音版本已变，请重新检查备份。");
      // The caller has verified the audio against the manifest before writing.
      // Replacing a matching entry is idempotent, including after an interruption.
      if(known.has(url)){
        const prior=await read(item).catch(()=>null);
        const expected=new Uint8Array(bytes);
        if(prior?.byteLength===item.bytes && new Uint8Array(prior).every((v,i)=>v===expected[i]))return;
      }
      await store.put(url,new Response(bytes,{headers:{"Content-Type":"audio/mpeg",
        "Content-Length":String(item.bytes),"Accept-Ranges":"bytes"}}));
    }
    return {entries,match,read,write};
  }
  window.VoiceCache={transfer,mount,get busy(){return !!batch;}};
})();
