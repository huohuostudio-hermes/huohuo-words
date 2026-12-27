/* Private stars never enter WORDS, the public SW, analytics, or a URL.
   Reader may speak a user-selected item with an explicitly local voice. */
(() => {
  "use strict";
  const VOICES = ["ryan","aiden","heart"], SCOPES = ["text","sentence"];
  const uuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/, token = /^[0-9a-f]{32}$/;
  const hex = /^[0-9a-f]{64}$/, utf8 = new TextEncoder(), decoder = new TextDecoder("utf-8",{fatal:true});
  const maxFile = 64*1024*1024, autoBudget = 48*1024*1024;
  const dbName = "huohuo-private-v1:" + new URL("./",location.href).pathname;
  let db, opening, device, stream, cursor=0, lastSync=0, clearedAt=0, syncing, loadingMedia;
  let state="尚未配对", paused=false, mediaEpoch=0, lastAttempt=0, fault=false, reachable=false;
  let hooks = {}, cards = new Map(), sizes = new Map();
  const requests = new Map();
  const studyJobs=new Map(), studyLimit=16*1024*1024;
  let studyBytes=0,studyIndex,studyRevision=0;
  function setStudyIndex(entries){
    studyIndex=new Set(entries.map(entry=>entry.key));
    studyBytes=entries.reduce((n,m)=>n+m.bytes,0);
    studyRevision++;
  }
  const require = (condition,message) => { if (!condition) throw Error(message || "私人数据校验未通过"); };
  const str = x => typeof x === "string" && x.length <= 24000;
  const validTime = x => Number.isSafeInteger(x) && x > 0 && x < 1e14;
  const changes = (what="status") => hooks.change?.(what);
  function info(s) { state = s; changes(); }
  function bytes64(array) {
    let s = "";
    for (let i=0;i<array.length;i+=8192) s += String.fromCharCode(...array.subarray(i,i+8192));
    return btoa(s);
  }
  async function verified(data,hash,n) {
    require(data.byteLength === n && n > 0 && n <= 12*1024*1024);
    const digest = new Uint8Array(await crypto.subtle.digest("SHA-256",data));
    require(Array.from(digest,x=>x.toString(16).padStart(2,"0")).join("") === hash, "音频不完整，稍后重试");
    return data;
  }
  function request(r) {
    return new Promise((resolve,reject) => {
      r.onsuccess = () => resolve(r.result);
      r.onerror = () => reject(r.error);
    });
  }
  const transferMarker="full-restore-id";
  function transact(names,work,mode="readwrite",transfer=false) {
    return new Promise((resolve,reject) => {
      // A second tab must not pair or change the database between the private
      // commit and the cross-store journal's commit/rollback.
      const guard=!transfer && mode==="readwrite";
      if (guard && !names.includes("meta")) names=[...names,"meta"];
      const tx = db.transaction(names,mode);
      const stores = Object.fromEntries(names.map(k=>[k,tx.objectStore(k)]));
      tx.oncomplete = () => resolve();
      tx.onabort = () => reject(tx.error || Error("存储空间不足，本次同步未写入"));
      const run=()=>{
        try { work(stores,tx); } catch (error) { tx.abort(); reject(error); }
      };
      if (!guard) return run();
      const pending=stores.meta.get(transferMarker);
      pending.onsuccess=()=>{
        if (pending.result!==undefined) {tx.abort();reject(Error("正在恢复完整备份，请稍后再试"));}
        else run();
      };
    });
  }
  function get(store,key) { return request(db.transaction(store).objectStore(store).get(key)); }
  function readAll(store) { return request(db.transaction(store).objectStore(store).getAll()); }
  async function startup() {
    require(window.isSecureContext && window.indexedDB && window.crypto?.subtle,
      "需要在安全网页中打开私人收藏");
    const openingDB = indexedDB.open(dbName,1);
    openingDB.onupgradeneeded = () => {
      const d = openingDB.result;
      d.createObjectStore("meta");
      d.createObjectStore("cards",{keyPath:"id"});
      d.createObjectStore("media");
      d.createObjectStore("sizes",{keyPath:"sha256"});
    };
    db = await request(openingDB);
    db.onversionchange = () => db.close();
    const [pair,saved,position,date,contents,manifest,cutoff] = await Promise.all([
      get("meta","device"),get("meta","stream"),get("meta","cursor"),get("meta","lastSync"),
      readAll("cards"),readAll("sizes"),get("meta","clearedAt")]);
    device = pair;
    stream = saved;
    cursor = position || 0;
    lastSync = date || 0;
    clearedAt = cutoff || 0;
    cards = new Map(contents.map(r=>[r.id,r]));
    sizes = new Map(manifest.map(m=>[m.sha256,m.bytes]));
    setStudyIndex((await get("meta","study-index"))||[]);
    state = device ? "已配对" : stream ? "已导入离线包" : "尚未配对";
    fault = false;
    changes("data");
  }
  function open(callbacks) {
    if (callbacks) hooks = callbacks;
    if (!opening) opening = startup().catch(e => {
      opening = null; fault = true;
      info("浏览器未能打开私人储存，原记录已保留");
      throw e;
    });
    return opening;
  }
  function validate(row) {
    require(row && uuid.test(row.id) && uuid.test(row.revision) && typeof row.favorite === "boolean"
      && validTime(row.updated) && validTime(row.created) && validTime(row.seq));
    if (!row.favorite) return;
    require(validTime(row.starredAt) && VOICES.includes(row.voice)
      && ["word","sentence","phrase"].includes(row.kind) &&
      ["text","meaning","sentence","translation","ipa"].every(k=>str(row[k])) &&
      row.text.trim() && Array.isArray(row.examples) && row.examples.length<=64 &&
      row.examples.every(e=>str(e.sentence)&&str(e.translation)));
    for (const scope of SCOPES) {
      require(row.audio?.[scope] && typeof row.audio[scope] === "object");
      for (const [name,m] of Object.entries(row.audio[scope])) {
        require(VOICES.includes(name) && ["ready","failed","waiting","onDemand"].includes(m.state));
        if (m.state === "ready") require(m.voice === name && str(m.model) && hex.test(m.sha256)
          && hex.test(m.wavSha256) && Number.isSafeInteger(m.bytes) && m.bytes>0 && m.bytes<=12*1024*1024
          && ["generated","original"].includes(m.source) && Number.isFinite(m.duration) && m.duration>0);
      }
    }
  }
  function permittedEndpoint(s) {
    const u = new URL(s.trim());
    require(u.protocol === "https:" && u.pathname === "/" && !u.hash && !u.search &&
      !u.username && !u.password && (/^([a-z0-9-]+\.)local$/.test(u.hostname) ||
      /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|127\.0\.0\.1$)/.test(u.hostname)
        && /^\d+(\.\d+){3}$/.test(u.hostname)),
      "请填写 Mac 的家庭网 HTTPS 地址，不能使用公网地址");
    return u.origin;
  }
  async function post(host,path,body,binary=false,timeout=binary?24000:8000) {
    const controller = new AbortController();
    const timer = setTimeout(()=>controller.abort(),timeout);
    try {
      const r = await fetch(permittedEndpoint(host)+path,{method:"POST",cache:"no-store",
        mode:"cors",credentials:"omit",redirect:"error",referrerPolicy:"no-referrer",
        headers:{"Content-Type":"application/json"},body:JSON.stringify(body),signal:controller.signal});
      if (r.status===401) throw Error("设备未获授权或配对码已失效");
      require(r.status===200, "Mac 暂时无法提供这条内容");
      if (!binary) return await r.json();
      require(/^audio\/mpeg/.test(r.headers.get("Content-Type")||"") &&
        Number(r.headers.get("Content-Length")) <= 12*1024*1024);
      return await r.arrayBuffer();
    } finally { clearTimeout(timer); }
  }
  async function signed(path,payload,probeTimeout) {
    const d = device;
    require(d,"尚未配对，已下载的内容仍可播放");
    const {challenge} = await post(d.host,"/v1/challenge",{id:d.id},false,probeTimeout);
    require(/^[0-9a-f]{48}$/.test(challenge));
    const message = JSON.stringify(payload);
    const value = ["Huohuo/1",location.origin,d.id,challenge,path,message].join("\n");
    const sig = await crypto.subtle.sign({name:"ECDSA",hash:"SHA-256"},d.key,utf8.encode(value));
    const data = await post(d.host,path,{id:d.id,challenge,message,
      signature:bytes64(new Uint8Array(sig))},path==="/v1/sound"||path==="/v1/study-sound");
    require(device===d, "设备已更改，请重试");
    return data;
  }
  async function pair(host,code) {
    await open();
    require(!window.FullBackup?.busy,"请等完整备份操作结束后再配对");
    require(!device,"请先解除现有配对");
    host=permittedEndpoint(host);
    require(/^[a-f0-9]{16}$/i.test(code.trim().replace(/-/g,"")),"请填写 16 位配对码");
    const keys = await crypto.subtle.generateKey({name:"ECDSA",namedCurve:"P-256"},false,["sign","verify"]);
    const publicKey = bytes64(new Uint8Array(await crypto.subtle.exportKey("raw",keys.publicKey)));
    // Fail before consuming a single-use code when the browser cannot persist CryptoKey.
    await transact(["meta"],({meta})=>{meta.put(keys.privateKey,"check-key");meta.delete("check-key");});
    const result = await post(host,"/v1/pair",{code,publicKey});
    require(token.test(result.id) && token.test(result.stream));
    const candidate = {id:result.id,host,key:keys.privateKey};
    device = candidate;
    reachable = false;
    try {
      require(!stream || stream===result.stream,"这台 Mac 的资料库与现有收藏不同，已停止合并");
      await transact(["meta"],({meta})=>{meta.put(candidate,"device");meta.put(result.stream,"stream");});
      stream = result.stream;
    } catch(error) {
      await signed("/v1/leave",{}).catch(()=>{});
      device = undefined;
      throw error;
    }
    changes("device");
    return sync(true);
  }
  async function disconnect() {
    await open();
    let revoked = !device;
    if (device) {
      try { revoked = (await signed("/v1/leave",{})).removed; } catch {}
    }
    await transact(["meta"],({meta})=>meta.delete("device"));
    device = undefined;
    reachable = false;
    mediaEpoch++;
    info(revoked ? "已解除配对，保留本机内容" : "仅本机已断开，请在 Mac 撤销旧设备");
    changes("device");
    return revoked;
  }
  function list() {
    return Array.from(cards.values()).filter(c=>c.favorite).sort((a,b)=>b.starredAt-a.starredAt || a.id.localeCompare(b.id));
  }
  function clips(row) {
    return SCOPES.flatMap(scope=>[row.voice,...VOICES.filter(v=>v!==row.voice)]
      .map(v=>row.audio[scope][v]).filter(m=>m?.state==="ready"));
  }
  async function apply(batch,media=new Map(),online=false) {
    require(batch.schema===1 && token.test(batch.stream) && Array.isArray(batch.records)
      && batch.records.length <= (online?32:1000) && (!stream || batch.stream===stream),
      "来源或版本不一致，现有收藏未改动");
    let checkpoint = online ? cursor : 0;
    const ids = new Set(), incoming = [];
    for (const row of batch.records) {
      validate(row);
      require(!ids.has(row.id));
      ids.add(row.id);
      if (online) { require(row.seq > checkpoint); checkpoint=row.seq; }
      const existing = cards.get(row.id);
      if (!existing || row.seq > existing.seq) incoming.push(row);
    }
    if (online) require(checkpoint===batch.cursor && typeof batch.more==="boolean" &&
      (!batch.more || batch.records.length));
    const now = Date.now();
    await transact(["cards","meta","media","sizes"],(stores,tx)=>{
      // A second tab must not take the cursor back or overwrite a later unstar.
      const live = stores.meta.get("cursor");
      live.onsuccess = () => {
        if ((live.result||0)!==cursor) {tx.abort();return;}
        const origin = stores.meta.get("stream");
        origin.onsuccess = () => {
          if (origin.result && origin.result!==batch.stream) {tx.abort();return;}
          for (const row of incoming) {
            const latest=stores.cards.get(row.id);
            latest.onsuccess=()=>{
              if (latest.result && latest.result.seq>row.seq) tx.abort();
              else stores.cards.put(row);
            };
          }
          for (const [sha256,data] of media) {
            stores.media.put(data,sha256);
            stores.sizes.put({sha256,bytes:data.byteLength});
          }
          stores.meta.put(batch.stream,"stream");
          if (online) {
            stores.meta.put(checkpoint,"cursor");
            stores.meta.put(now,"lastSync");
          }
        };
      };
    });
    if (online) {cursor=checkpoint;lastSync=now;}
    stream=batch.stream;
    for (const row of incoming) cards.set(row.id,row);
    for (const [hash,data] of media) sizes.set(hash,data.byteLength);
    if (incoming.length || media.size) changes("data");
  }
  function recent(row) {
    const day = new Date(); day.setHours(0,0,0,0); day.setDate(day.getDate()-6);
    return row.starredAt>=day.getTime();
  }
  const pinned = row => !!hooks.pinned?.(row.id);
  const usage = () => Array.from(sizes.values()).reduce((a,b)=>a+b,studyBytes);
  async function remove(keys,cutoff=0) {
    await transact(["media","sizes","meta"],stores=>{
      for(const key of keys) {stores.media.delete(key);stores.sizes.delete(key);}
      if (cutoff) stores.meta.put(cutoff,"clearedAt");
    });
    for (const key of keys) sizes.delete(key);
    if (cutoff) clearedAt=cutoff;
    changes("cache");
  }
  function retained() {
    const keep=new Set(hooks.references?.()||[]);
    let total=0;
    for(const r of list().sort((a,b)=>Number(pinned(b))-Number(pinned(a)))) {
      for(const clip of clips(r)) {
        if (keep.has(clip.sha256)) continue;
        if (pinned(r) || recent(r) && total+clip.bytes<=autoBudget) {
          keep.add(clip.sha256);
          if (!pinned(r)) total+=clip.bytes;
        }
      }
    }
    return keep;
  }
  async function trim(keep=retained()) {
    const stale=Array.from(sizes.keys()).filter(key=>!keep.has(key));
    if(stale.length) await remove(stale);
  }
  async function download(clip,epoch=mediaEpoch,persist=true) {
    require(clip?.state==="ready","这条声音还没准备好");
    const hash=clip.sha256;
    if (requests.has(hash)) {
      const operation=requests.get(hash);
      if(persist)operation.persist=true;
      return operation.promise;
    }
    const operation={persist};
    const pending=(async()=>{
      if (sizes.has(hash)) {
        try {return await verified(await get("media",hash),hash,clip.bytes);}
        catch {
          await remove([hash]);
          if(!reachable || paused || navigator.onLine===false)throw Error("这条录音需要重新接收");
        }
      }
      require(device && navigator.onLine!==false,"这条声音尚未下载，连接 Mac 后再试");
      const data=await verified(await signed("/v1/sound",{sha256:hash}),hash,clip.bytes);
      require(epoch===mediaEpoch, "本次下载已取消");
      if(!operation.persist)return data;
      await transact(["media","sizes"],stores=>{
        stores.media.put(data,hash);
        stores.sizes.put({sha256:hash,bytes:data.byteLength});
      });
      sizes.set(hash,data.byteLength);
      changes("cache");
      return data;
    })().finally(()=>requests.delete(hash));
    operation.promise=pending;
    requests.set(hash,operation);
    return pending;
  }
  async function fill(keep) {
    if (loadingMedia) await loadingMedia.catch(()=>{});
    if (paused || !device || document.hidden) return;
    const epoch=mediaEpoch;
    loadingMedia=(async()=>{
      const rows = list().filter(r=>pinned(r)||recent(r)&&r.starredAt>clearedAt);
      for (const row of rows) {
        for(const m of clips(row)) {
          if (epoch!==mediaEpoch || document.hidden || paused) return;
          if (!sizes.has(m.sha256) && keep.has(m.sha256)) await download(m,epoch);
        }
      }
    })().finally(()=>{loadingMedia=null;});
    return loadingMedia;
  }
  // A voice can finish after the first incremental fetch. Only look for a
  // bounded number of updates for work the Mac is already doing. No synthesis
  // is requested by this check. Leave stopped on pause, offline or tab hide.
  let followUp;
  function waitingForAudio(){
    return list().some(r=>(pinned(r) || recent(r) && r.starredAt>clearedAt) &&
      SCOPES.some(k=>VOICES.some(v=>r.audio[k]?.[v]?.state==="waiting")));
  }
  function checkLater(attempt=0){
    clearTimeout(followUp);
    const delay=[2400,4200,7000,11000,16000,24000][attempt];
    if(!delay || !device || !reachable || paused || document.hidden || navigator.onLine===false)return;
    followUp=setTimeout(()=>{
      if(device && reachable && !paused && !document.hidden && navigator.onLine!==false)
        sync(true,attempt+1).catch(()=>{});
    },delay);
  }
  async function sync(force=false,attempt=0) {
    await open();
    if (syncing) return syncing;
    if (window.FullBackup?.busy) return false;
    if (!device || (!force && (document.hidden || Date.now()-lastAttempt<15000))) return false;
    clearTimeout(followUp);
    lastAttempt=Date.now();
    syncing=(async()=>{
      // Internet reachability does not imply a route to the private Mac.
      if (navigator.onLine===false) {reachable=false;info("离线中，可听已下载的声音");return false;}
      info("正在连接 Mac…");
      try {
        do {
          const batch=await signed("/v1/changes",{after:cursor});
          reachable=true;
          await apply(batch,new Map(),true);
          if (!batch.more) break;
        } while (!document.hidden);
        const keep=retained();
        await trim(keep);
        info("收藏已更新，正在检查音频…");
        await fill(keep);
        const waiting=waitingForAudio();
        info(document.hidden ? "回到前台继续下载" : paused ? "已暂停下载" :
          waiting ? "Mac 正在准备录音，完成后自动接收" : "已与 Mac 同步");
        if(waiting)checkLater(attempt);
        return true;
      } catch(error) {
        reachable=false;
        info(error.name==="QuotaExceededError" ? "储存空间不足，原记录已保留" :
          error.message?.includes("授权") ? "配对已失效，请解除后重新配对" :
          ["TypeError","NetworkError","AbortError"].includes(error.name) ?
          "暂时连不上 Mac，回到家庭网络后会再试" : "接收未完成，已有收藏和录音不变");
        return false;
      }
    })().finally(()=>{syncing=null;changes();});
    return syncing;
  }
  async function fromPackage(file,password) {
    await open();
    require(!window.FullBackup?.busy,"请等完整备份操作结束后再导入");
    require(!syncing && !loadingMedia, "请等本次同步完成再导入");
    require(file && file.size<=maxFile && file.size>52,"请选择不超过 64 MB 的私人离线包");
    const bytes=new Uint8Array(await file.arrayBuffer());
    require(decoder.decode(bytes.slice(0,8))==="HHPRIV1\n","不是私人收藏包");
    let batch;
    try {
      const pass=await crypto.subtle.importKey("raw",utf8.encode(password),"PBKDF2",false,["deriveKey"]);
      const key=await crypto.subtle.deriveKey({name:"PBKDF2",salt:bytes.slice(8,24),iterations:600000,
        hash:"SHA-256"},pass,{name:"AES-GCM",length:256},false,["decrypt"]);
      const data=await crypto.subtle.decrypt({name:"AES-GCM",iv:bytes.slice(24,36),
        additionalData:bytes.slice(0,36)},key,bytes.slice(36));
      batch=JSON.parse(decoder.decode(data));
    } catch {throw Error("口令不正确或离线包已损坏，现有数据未改动");}
    require(Array.isArray(batch.records) && batch.records.length>0 && batch.records.length<=1000);
    const refs=new Map(), media=new Map(), saved=new Set();
    for(const row of batch.records) {
      validate(row);
      if (!row.favorite || (cards.get(row.id)?.seq||0)>row.seq) continue;
      for(const m of clips(row)) {
        if (Object.hasOwn(batch.media,m.sha256)) {
          refs.set(m.sha256,m.bytes);
          saved.add(row.id);
        }
      }
    }
    for (const [hash,n] of refs) {
      const raw=Uint8Array.from(atob(batch.media[hash]),c=>c.charCodeAt(0)).buffer;
      media.set(hash,await verified(raw,hash,n));
    }
    await apply(batch,media);
    hooks.saved?.([...saved]);
    info("已导入 " + batch.records.length + " 条记录和 " + media.size + " 份音频");
    changes("data");
  }
  async function ensure(row,scope,voice) {
    const clip=row.audio?.[scope]?.[voice];
    if (clip?.state==="ready") return download(clip,mediaEpoch,
      sizes.has(clip.sha256)||pinned(row)||(recent(row)&&retained().has(clip.sha256)));
    require(device && navigator.onLine!==false,"这条声音尚未下载，连接 Mac 后再试");
    if (clip?.state==="onDemand" || clip?.state==="failed") {
      await signed("/v1/request",{id:row.id,scope,voice});
      checkLater();
      throw Error("Mac 正在准备这条录音");
    }
    throw Error("Mac 正在准备这条录音");
  }
  async function pin(row) {
    let missing=0;
    for(const scope of SCOPES) for(const [voice,m] of Object.entries(row.audio[scope])) {
      if(sizes.has(m.sha256))continue;
      if(!device || !reachable || paused || navigator.onLine===false){missing++;continue;}
      if(m.state==="ready") await download(m);
      else {
        missing++;
        if (device && ["onDemand","failed"].includes(m.state)) await signed("/v1/request",{id:row.id,scope,voice});
      }
    }
    if(missing)checkLater();
    return missing;
  }
  // Isolated audio never goes through the public URL or CacheStorage. Keep DB
  // version 1 so a previous shell can still read both pairing and private cards.
  const checksum = async data => Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",data)),
    b=>b.toString(16).padStart(2,"0")).join("");
  async function cacheStudy(key,data,epoch) {
    const digest=await checksum(data);
    require(data.byteLength>80 && data.byteLength<=studyLimit && mediaEpoch===epoch);
    let total,nextIndex;
    await transact(["meta"],({meta})=>{
      const rec=meta.get("study-index");
      rec.onsuccess=()=>{
        const entries=(rec.result||[]).filter(item=>item.key!==key);
        entries.push({key,bytes:data.byteLength});
        total=entries.reduce((n,m)=>n+m.bytes,0);
        while(total>studyLimit || entries.length>500) {
          const first=entries.shift();
          total-=first.bytes;
          meta.delete(first.key);
        }
        meta.put({data,digest},key);
        meta.put(entries,"study-index");
        nextIndex=entries;
      };
    });
    setStudyIndex(nextIndex);
    changes("cache");
  }
  const studyKey=async spec=>"study:"+await checksum(utf8.encode(JSON.stringify([spec.voice,spec.text,spec.ipa,spec.syllable||""])));
  // Metadata only. Look up the visible examples' cache keys before a tap so
  // WebKit can start an installed voice inside the gesture when there is no clip.
  const inspected=new Map();
  function studyAvailable(spec){
    if(!studyIndex)return undefined;
    if(!studyIndex.size)return false;
    const key=JSON.stringify([spec.voice,spec.text,spec.ipa,spec.syllable||""]);
    const cached=inspected.get(key);
    if(cached?.revision===studyRevision)return cached.hit;
    const probe={revision:studyRevision};
    if(inspected.size>=24)inspected.delete(inspected.keys().next().value);
    inspected.set(key,probe);
    studyKey(spec).then(id=>probe.hit=studyIndex.has(id)).catch(()=>{});
    return undefined;
  }
  async function studySound(spec,fetchRemote=true,probeTimeout) {
    await open();
    const epoch=mediaEpoch;
    require(VOICES.includes(spec.voice) && str(spec.text) && str(spec.ipa));
    const key=await studyKey(spec);
    const hit=await get("meta",key);
    if(hit && hit.digest===await checksum(hit.data)) return {data:hit.data,origin:"离线"};
    if(!fetchRemote) return null;
    require(device && navigator.onLine!==false && !document.hidden && !paused && epoch===mediaEpoch,
      "未缓存，请连接已配对的 Mac 后重试");
    if(studyJobs.has(key))return studyJobs.get(key);
    const job=(async()=>{
      const data=await signed("/v1/study-sound",spec,probeTimeout);
      require(epoch===mediaEpoch);
      try {await cacheStudy(key,data,epoch);}
      catch {return {data,origin:"未能缓存，请检查储存空间"};}
      return {data,origin:"Mac"};
    })().finally(()=>studyJobs.delete(key));
    studyJobs.set(key,job);
    return job;
  }
  async function clearStudy() {
    await transact(["meta"],({meta})=>{
      const rec=meta.get("study-index");
      rec.onsuccess=()=>{
        for(const entry of rec.result||[])meta.delete(entry.key);
        meta.delete("study-index");
      };
    });
    setStudyIndex([]);inspected.clear();
  }
  async function snapshot(m) {
    require(m && sizes.has(m.sha256));
    return verified(await get("media",m.sha256),m.sha256,m.bytes);
  }

  // Only export the protocol's card fields, never the device row or arbitrary
  // meta keys. Withdrawals and media retained by a phone-only star are valid.
  const transferStores=["meta","cards","media","sizes"];
  const studyName=k=>typeof k==="string" && /^study:[a-f0-9]{64}$/.test(k);
  const digestName=k=>typeof k==="string" && hex.test(k);
  const allowed=(o,keys)=>o && Object.getPrototypeOf(o)===Object.prototype &&
    Object.keys(o).every(k=>keys.includes(k));
  const transferFields=["id","revision","favorite","created","updated","seq"];
  const starFields=[...transferFields,"starredAt","text","meaning","sentence","translation",
    "ipa","voice","kind","legacy","examples","audio"];
  function validateTransfer(m) {
    require(allowed(m,["stream","cursor","lastSync","clearedAt","cards","media","study"]) &&
      Array.isArray(m.cards) && m.cards.length<=100000 && Array.isArray(m.media) &&
      m.media.length<=600000 && Array.isArray(m.study) && m.study.length<=500 &&
      [m.cursor,m.lastSync,m.clearedAt].every(v=>v===0||validTime(v)) &&
      (m.stream===null ? !m.cards.length && !m.cursor && !m.lastSync :
        typeof m.stream==="string" && token.test(m.stream)));
    const ids=new Set(),lengths=new Map(),hashes=new Set(),names=new Set();
    const match=(hash,n)=>{
      require(digestName(hash) && Number.isSafeInteger(n) && n>0 &&
        (!lengths.has(hash) || lengths.get(hash)===n));
      lengths.set(hash,n);
    };
    for(const row of m.cards) {
      require(allowed(row,row?.favorite?starFields:transferFields) && typeof row.id==="string" &&
        typeof row.revision==="string" && !ids.has(row.id));
      ids.add(row.id);
      validate(row);
      if(!row.favorite)continue;
      require((row.legacy===undefined || typeof row.legacy==="boolean") &&
        row.examples.every(e=>allowed(e,["sentence","translation"])) && allowed(row.audio,SCOPES));
      for(const scope of SCOPES) {
        require(allowed(row.audio[scope],VOICES));
        for(const clip of Object.values(row.audio[scope])) {
          if(clip.state==="ready") {
            require(allowed(clip,["state","voice","source","model","duration","sha256","wavSha256","bytes"]) &&
              digestName(clip.wavSha256));
            match(clip.sha256,clip.bytes);
          } else require(allowed(clip,["state"]));
        }
      }
    }
    for(const item of m.media) {
      require(allowed(item,["sha256","bytes"]) && item.bytes<=12*1024*1024 && !hashes.has(item.sha256));
      match(item.sha256,item.bytes);
      hashes.add(item.sha256);
    }
    let total=0;
    for(const item of m.study) {
      require(allowed(item,["key","sha256","bytes"]) && studyName(item.key) &&
        !names.has(item.key) && item.bytes>80);
      match(item.sha256,item.bytes);
      names.add(item.key);
      total+=item.bytes;
    }
    require(total<=studyLimit);
  }
  async function captureTransfer(id) {
    await open();
    const tx=db.transaction(transferStores),meta=tx.objectStore("meta");
    const [source,position,date,cutoff,index,pending,rows,media,keys]=await Promise.all([
      ...["stream","cursor","lastSync","clearedAt","study-index",transferMarker].map(k=>request(meta.get(k))),
      request(tx.objectStore("cards").getAll()),request(tx.objectStore("sizes").getAll()),
      request(tx.objectStore("media").getAllKeys())]);
    require(pending===undefined || (digestName(id) && pending===id),"请先完成上次恢复");
    // Size keys and media keys are both returned in IndexedDB key order.
    require(keys.length===media.length && media.every((m,i)=>m.sha256===keys[i]),"私人录音索引不完整");
    const result={stream:source??null,cursor:position??0,lastSync:date??0,clearedAt:cutoff??0,
      cards:rows,media,study:[]};
    require(!index || Array.isArray(index) && index.length<=500);
    for(const item of index||[]) {
      require(studyName(item?.key));
      const cached=await get("meta",item.key);
      require(cached && item.bytes===cached.data?.byteLength,"点词录音不完整");
      result.study.push({key:item.key,bytes:item.bytes,sha256:cached.digest});
    }
    validateTransfer(result);
    return result;
  }
  async function checkTransferBytes(entry,data) {
    require(data instanceof ArrayBuffer && data.byteLength===entry.bytes &&
      await checksum(data)===entry.sha256,"备份中的私人录音不完整");
    return data;
  }
  async function readTransfer(entry) {
    await open();
    require(digestName(entry?.sha256));
    if(Object.hasOwn(entry,"key")) {
      require(studyName(entry.key));
      const cached=await get("meta",entry.key);
      require(cached?.digest===entry.sha256,"点词录音已变化，请重新备份");
      return checkTransferBytes(entry,cached.data);
    }
    return checkTransferBytes(entry,await get("media",entry.sha256));
  }
  // Serialize the empty-target check and writes in one transaction. A crash
  // leaves either an empty DB or an entire snapshot tagged with this import ID.
  async function transferTransaction(action,id,work) {
    await open();
    if(action!=="check")require(digestName(id));
    const empty=action==="check" || action==="restore";
    const occupied="这里已有私人收藏、录音或配对。请从新图标恢复，原资料未改动。";
    const idle=()=>!device && !stream && !cards.size && !sizes.size && !studyBytes &&
      !syncing && !loadingMedia && !requests.size && !studyJobs.size;
    if(empty) require(idle(),occupied);
    let changed=false,reason="";
    await transact(transferStores,(s,tx)=>{
      const counts=empty ? transferStores.map(k=>s[k].count()) : [];
      const pair=s.meta.count("device"),marker=s.meta.get(transferMarker);
      marker.onsuccess=()=>{
        if(empty) {
          if(!idle() || counts.some(r=>r.result)) {reason=occupied;tx.abort();return;}
        } else {
          if(marker.result===undefined)return;
          if(marker.result!==id || pair.result || device) {
            reason="恢复标记或配对已变化，已保留现有收藏";tx.abort();return;
          }
        }
        if(action==="restore") {
          s.meta.put(id,transferMarker);
          work(s);
        } else if(action==="undo") {
          for(const store of transferStores)s[store].clear();
        } else if(action==="finish")s.meta.delete(transferMarker);
        changed=true;
      };
    },action==="check"?"readonly":"readwrite",true).catch(error=>{
      throw reason ? Error(reason) : error;
    });
    return changed;
  }
  function adoptTransfer(m) {
    clearTimeout(followUp);mediaEpoch++;reachable=false;
    stream=m.stream??undefined;cursor=m.cursor;lastSync=m.lastSync;clearedAt=m.clearedAt;
    cards=new Map(m.cards.map(row=>[row.id,row]));
    sizes=new Map(m.media.map(item=>[item.sha256,item.bytes]));
    setStudyIndex(m.study);inspected.clear();
    state=stream?"已导入离线包":"尚未配对";
  }
  const transfer=Object.freeze({
    capture:captureTransfer,read:readTransfer,validate:validateTransfer,
    assertEmpty:()=>transferTransaction("check"),
    async restore(meta,buffers,id) {
      validateTransfer(meta);
      const m=structuredClone(meta);
      const data=new Map();
      for(const entry of [...m.media,...m.study]) {
        if(!data.has(entry.sha256))
          data.set(entry.sha256,await checkTransferBytes(entry,buffers.get(entry.sha256)));
      }
      await transferTransaction("restore",id,s=>{
        for(const row of m.cards)s.cards.add(row);
        for(const item of m.media) {
          s.media.add(data.get(item.sha256),item.sha256);
          s.sizes.add(item);
        }
        for(const item of m.study)s.meta.add({data:data.get(item.sha256),digest:item.sha256},item.key);
        if(m.study.length)s.meta.add(m.study.map(({key,bytes})=>({key,bytes})),"study-index");
        for(const k of ["stream","cursor","lastSync","clearedAt"])if(m[k])s.meta.add(m[k],k);
      });
      adoptTransfer(m);
    },
    async undo(id) {
      if(await transferTransaction("undo",id))
        adoptTransfer({stream:null,cursor:0,lastSync:0,clearedAt:0,cards:[],media:[],study:[]});
    },
    finish:id=>transferTransaction("finish",id)
  });
  window.PrivateStore = {transfer,open,list,sync,pair,disconnect,fromPackage,ensure,pin,trim,usage,studySound,studyAvailable,snapshot,
    has: m=>!!m && sizes.has(m.sha256), get hasStudyCache(){return studyBytes>0;},
    get paired(){return !!device;},get host(){return device?.host;},
    get homeAvailable(){return !!device && reachable && !paused && navigator.onLine!==false;},
    get lastSync(){return lastSync;},get status(){return state;},get busy(){return !!syncing;},
    get fault(){return fault;},get paused(){return paused;},
    async clear() {mediaEpoch++;await clearStudy();await remove([...sizes.keys()],Date.now());},
    pause(flag) {paused=flag;if (paused) {clearTimeout(followUp);mediaEpoch++;info("已暂停下载");} else sync(true);}
  };
})();
