/* Keep the original v1 key readable by older versions. A journal protects multi-key restores. */
(() => {
  "use strict";
  const KEY = "huohuo-words-progress-v1";
  const SAFETY = KEY + "-restore", JOURNAL = KEY + "-pending", LEGACY = KEY + "-legacy";
  const prefs = {uppercase:"huohuo-words-uppercase",collapsed:"huohuo-words-graph-collapsed"};
  const kind = "huohuo-progress";
  const packKind = "huohuo-progress-encrypted";
  const object = v => v && typeof v === "object" && !Array.isArray(v);
  const check = valid => { if (!valid) throw Error("备份格式不正确或版本不兼容"); };
  const safeText = x => typeof x === "string" && x.length <= 24000 && !x.includes("\u0000");
  const date = x => typeof x === "string" && /^\d{4}-\d\d-\d\d$/.test(x);
  const uuid = x => /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(x);
  let expected, readOnly = false, unsaved = false, migrated = false;
  let warning = "";
  function show(message) {
    warning = message;
    const banner = document.getElementById("progress-warning");
    if (banner) {
      banner.hidden = !message;
      banner.textContent = message;
    }
  }
  function validate(p) {
    check(object(p) && object(p.cards));
    for (const k of ["stats","settings","catOverride","catNames","listening"]) {
      check(p[k] === undefined || object(p[k]));
    }
    for (const k of ["hidden","permaHidden","favs","customCats","deletedCats"]) {
      if (p[k] !== undefined) check(Array.isArray(p[k]) && p[k].every(safeText));
    }
    for (const k of ["catOverride","catNames"]) {
      for (const [tag,value] of Object.entries(p[k] || {})) check(safeText(tag) && safeText(value));
    }
    for (const [key,c] of Object.entries(p.cards)) {
      check(safeText(key) && object(c));
      check(c.state == null || c.state === "learning" || c.state === "mastered");
      for (const k of ["learnedOn","masteredOn"]) if (c[k]) check(date(c[k]));
    }
    const target = p.settings?.dailyNew;
    if (target != null) check(Number.isInteger(target) && target >= 1 && target <= 100);
    if (p.stats?.streak != null) check(Number.isSafeInteger(p.stats.streak) && p.stats.streak >= 0);
    if (p.stats?.lastDay) check(date(p.stats.lastDay));
    if (p.listening) {
      const a = p.listening;
      if (a.hideZh != null) check(typeof a.hideZh==="boolean");
      if (a.study !== undefined) {
        check(Array.isArray(a.study));
        for (const s of a.study) {
          check(object(s) && uuid(s.id) && ["text","sentence","example"].includes(s.scope));
          check(["word","example"].includes(s.type) && Number.isSafeInteger(s.at) && s.at>0);
          for (const k of ["sentence","word","translation","sense","meaning","ipa","pos","lemma","note","phrase"]) check(safeText(s[k]));
          check(s.sentence.trim() && Number.isSafeInteger(s.start) && Number.isSafeInteger(s.end) &&
            s.start>=0 && s.end>=s.start && s.end<=s.sentence.length && s.word===s.sentence.slice(s.start,s.end));
          check(s.type==="word" ? !!s.word : s.start===0 && s.end===0);
          if(s.choice!==undefined)check(safeText(s.choice) && s.choice.length<=42);
          for(const key of ["parent","insight"]){
            const source=s[key];
            if(source===undefined)continue;
            check(object(source) && ["meaning","pattern","usage","provider"].every(field=>safeText(source[field])));
            check(source.meaning.length<=42 && source.pattern.length<=110 && source.usage.length<=180 &&
              /^[a-zA-Z0-9 -]{1,32}$/.test(source.provider));
            if(key==="parent")check((source.scope===undefined || ["text","sentence","example"].includes(source.scope)) &&
              safeText(source.sentence) && safeText(source.word) && !!source.word &&
              Number.isSafeInteger(source.start) && Number.isSafeInteger(source.end) &&
              source.start>=0 && source.end<=source.sentence.length && source.end>source.start &&
              source.sentence.slice(source.start,source.end)===source.word && safeText(source.choice) && source.choice.length<=42);
          }
          check(object(s.media));
          for (const [voice,m] of Object.entries(s.media)) {
            check(["ryan","aiden","heart"].includes(voice) && object(m) && /^[a-f0-9]{64}$/.test(m.sha256) &&
              Number.isSafeInteger(m.bytes) && m.bytes>0 && m.bytes<=12*1024*1024);
          }
        }
      }
      if (a.voice) check(["ryan","aiden","heart"].includes(a.voice));
      if (a.gap != null) check([0,2,4,6,8].includes(a.gap));
      if (a.position) {
        check(uuid(a.position.id) && Number.isFinite(a.position.seconds) && a.position.seconds >= 0);
        check(["text","sentence"].includes(a.position.scope));
        check(date(a.position.date));
      }
      if (a.reviews) {
        check(object(a.reviews));
        for (const [id,r] of Object.entries(a.reviews)) {
          check(uuid(id) && object(r) && (r.note == null || safeText(r.note)));
          if (r.feedback != null) check(["again","known",""].includes(r.feedback));
        }
      }
    }
    return p;
  }
  function meaningful(p) {
    return ["cards","catOverride","catNames"].some(k => Object.keys(p[k] || {}).length) ||
      ["hidden","permaHidden","favs","customCats","deletedCats"].some(k => p[k]?.length) ||
      Object.keys(p.listening?.reviews || {}).length || p.listening?.study?.length || p.listening?.position || p.stats?.streak ||
      (p.settings?.dailyNew && p.settings.dailyNew !== 10);
  }
  function read(key) { return localStorage.getItem(key); }
  function put(key, value) {
    if (value == null) localStorage.removeItem(key);
    else localStorage.setItem(key,value);
    if (read(key) !== value) throw Error("无法核对本机写入");
  }
  function rawSnapshot() {
    return {progress:read(KEY), uppercase:read(prefs.uppercase),collapsed:read(prefs.collapsed)};
  }
  function replace(raw) {
    check(object(raw) && (raw.progress === null || typeof raw.progress === "string"));
    for (const [k,key] of Object.entries(prefs)) {
      check(raw[k] == null || ["0","1"].includes(raw[k]));
      put(key, raw[k] ?? null);
    }
    // Last: single atomic, backwards-readable value including listening notes.
    put(KEY,raw.progress);
  }
  function resolveJournal() {
    const journal = read(JOURNAL);
    if (journal === null) return;
    check(journal === "restore");
    const prior = JSON.parse(read(SAFETY));
    replace(prior);
    put(JOURNAL,null);
  }
  function load(normalize) {
    try {
      resolveJournal();
      expected = read(KEY);
      if (expected === null) return normalize({cards:{}});
      const data = validate(JSON.parse(expected));
      migrated = Object.values(data.cards).some(c => !c.state || !c.learnedOn);
      return normalize(data);
    } catch {
      readOnly = true;
      show("原进度未能完整读取，已停止写入。可在设置中保存原始副本或恢复。");
      return normalize({cards:{}});
    }
  }
  function save(data) {
    if (readOnly) return false;
    try {
      if (read(KEY) !== expected || read(JOURNAL) !== null || read(TRANSFER) !== null) {
        readOnly = true;
        show("其他窗口修改了进度，已暂停保存。请导出本页副本，再重新打开。");
        return false;
      }
      const next = JSON.stringify(data);
      if (migrated && expected && !read(LEGACY)) put(LEGACY,expected);
      put(KEY,next);
      migrated = false;
      expected = next;
      unsaved = false;
      show("");
      return true;
    } catch {
      unsaved = true;
      show("本次进度未保存，原记录仍在。请释放空间或导出本页副本。");
      return false;
    }
  }
  function compose(data) {
    validate(data);
    return {format:kind,version:3,exportedAt:new Date().toISOString(),progress:data,
      preferences:{uppercase:read(prefs.uppercase)==="1",collapsed:read(prefs.collapsed)!=="0"}};
  }
  function decode(text) {
    const v = JSON.parse(text);
    if (v?.format === kind) {
      check(v.version === 3 && object(v.preferences) && typeof v.preferences.uppercase === "boolean" &&
        typeof v.preferences.collapsed === "boolean");
      validate(v.progress);
      return v;
    }
    check(!v?.format && v?.version == null);
    return {progress:validate(v), preferences:null};
  }
  function restore(decoded, normalize, rollback=false) {
    const {progress:data,preferences} = decoded;
    validate(data);
    resolveJournal();
    const before = rawSnapshot();
    if (!readOnly && before.progress !== expected) throw Error("进度已在别处更新，请重新打开");
    let existing = null;
    try { existing = before.progress && validate(JSON.parse(before.progress)); } catch {}
    if (existing?.listening) {
      // The v3 envelope predates phone stars. Missing fields must not erase them.
      if (!data.listening) {
        data.listening={...existing.listening};
        if(rollback)delete data.listening.study;
      }
      else for (const field of ["study","hideZh"]) {
        if (!(rollback && field==="study") && data.listening[field]===undefined) data.listening[field]=existing.listening[field];
      }
    }
    if (!rollback && before.progress && !meaningful(decoded.progress) && (!existing || meaningful(existing)))
      throw Error("空进度不能覆盖原记录");
    if (!rollback && before.progress && !Object.keys(data.cards).length && (!existing || Object.keys(existing.cards).length))
      throw Error("没有学习卡的备份不能覆盖已有记录");
    const updated = normalize(data);
    const after = {progress:JSON.stringify(updated),uppercase:before.uppercase,collapsed:before.collapsed};
    if (preferences) for (const k in prefs) after[k] = preferences[k] ? "1" : "0";
    if (JSON.stringify(before) !== JSON.stringify(after)) {
      // No user-visible change until rollback material is written and read back.
      put(SAFETY,JSON.stringify({...before,studyTracked:true}));
      put(JOURNAL,"restore");
      try {
        replace(after);
        put(JOURNAL,null);
      } catch {
        try { resolveJournal(); }
        catch { readOnly = true; show("恢复被中断，原记录已留存。请释放空间后重开。"); }
        throw Error("本机写入失败，已保留恢复前的副本");
      }
    }
    expected = after.progress;
    migrated = readOnly = unsaved = false;
    show("");
    return {data:updated,uppercase:after.uppercase==="1",collapsed:after.collapsed!=="0"};
  }
  function undo(normalize, legacy = false) {
    const raw = legacy ? {...rawSnapshot(), progress:read(LEGACY)} : JSON.parse(read(SAFETY));
    if (!raw?.progress) throw Error("尚无可恢复的本地副本");
    return restore({progress:validate(JSON.parse(raw.progress)),
      preferences:{uppercase:raw.uppercase==="1",collapsed:raw.collapsed!=="0"}},normalize,!legacy && raw.studyTracked===true);
  }
  function download(text,name) {
    const a = document.createElement("a");
    const url = URL.createObjectURL(new Blob([text],{type:"application/json"}));
    a.href = url; a.download = name;
    a.click(); setTimeout(() => URL.revokeObjectURL(url),60000);
  }
  const bytes = new TextEncoder();
  function base64(arr) {
    let str = "";
    for(let i=0;i<arr.length;i+=16384) str += String.fromCharCode(...arr.subarray(i,i+16384));
    return btoa(str);
  }
  const decode64 = s => Uint8Array.from(atob(s),c => c.charCodeAt(0));
  async function key(password,salt) {
    const k = await crypto.subtle.importKey("raw",bytes.encode(password),"PBKDF2",false,["deriveKey"]);
    return crypto.subtle.deriveKey({name:"PBKDF2",salt,iterations:600000,hash:"SHA-256"},k,
      {name:"AES-GCM",length:256},false,["encrypt","decrypt"]);
  }
  async function lock(text,password) {
    if (password.length < 12 || password.length > 256) throw Error("口令需 12 至 256 位");
    const salt = crypto.getRandomValues(new Uint8Array(16)), iv = crypto.getRandomValues(new Uint8Array(12));
    const data = await crypto.subtle.encrypt({name:"AES-GCM",iv,additionalData:bytes.encode(packKind)},
      await key(password,salt),bytes.encode(text));
    return JSON.stringify({format:packKind,version:1,salt:base64(salt),iv:base64(iv),
      data:base64(new Uint8Array(data))});
  }
  async function unlock(text,password) {
    const obj = JSON.parse(text);
    if (obj.format !== packKind) return text;
    check(obj.version === 1);
    try {
      const result = await crypto.subtle.decrypt({name:"AES-GCM",iv:decode64(obj.iv),
        additionalData:bytes.encode(packKind)},await key(password,decode64(obj.salt)),decode64(obj.data));
      return new TextDecoder().decode(result);
    } catch { throw Error("口令不正确或文件不完整"); }
  }
  // A full transfer only targets an unused installation. The journal is tiny
  // (only the empty destination's previous state); no audio or credentials.
  const TRANSFER = KEY + "-full-transfer";
  function checkFresh(current) {
    if (readOnly || unsaved || read(JOURNAL) || read(TRANSFER) || expected !== read(KEY))
      throw Error("进度正在变动或未保存。请重新打开后再试。");
    if (meaningful(current) || (expected && meaningful(validate(JSON.parse(expected)))) ||
        read(LEGACY) || read(SAFETY))
      throw Error("这里已有学习记录或恢复副本。请在新图标里恢复，原有内容未改动。");
  }
  const transfer = {
    key,
    checkFresh,
    pending() {
      const raw = read(TRANSFER);
      if (!raw) return null;
      const task = JSON.parse(raw);
      check(/^[a-f0-9]{64}$/.test(task.id) && ["writing","done"].includes(task.phase) && object(task.before));
      return task;
    },
    begin(id,current) {
      checkFresh(current);
      put(TRANSFER,JSON.stringify({id,phase:"writing",before:rawSnapshot()}));
    },
    commit(id,decoded,normalize) {
      const task = transfer.pending();
      check(task?.id===id && task.phase==="writing" && read(KEY)===task.before.progress);
      const next=JSON.stringify(normalize(validate(decoded.progress)));
      replace({progress:next,uppercase:decoded.preferences.uppercase?"1":"0",
        collapsed:decoded.preferences.collapsed?"1":"0"});
      put(TRANSFER,JSON.stringify({...task,phase:"done"}));
      expected=next;
    },
    finish(id) {
      const task=transfer.pending();
      check(task?.id===id);
      if (task.phase==="writing") {
        replace(task.before);
        expected=task.before.progress;
      }
      put(TRANSFER,null);
    }
  };
  window.ProgressGuard = {transfer,load,save,compose,decode,restore,undo,download,lock,unlock,packKind,
    get raw() {return read(KEY);},get hasLegacy() {return !!read(LEGACY);},
    get hasUndo() {return !!read(SAFETY);},get blocked() {return readOnly || unsaved;},
    get message() {return warning;}};
})();
