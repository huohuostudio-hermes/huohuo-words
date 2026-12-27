/* App changes wait for a quiet window. Dictionary and private changes have independent cursors. */
(() => {
  "use strict";
  let registration, installing, checking, pendingProgram, pendingData=false;
  let lastCheck=0, applying=false, retryLibrary;
  let currentStatus = "回到前台时检查更新";
  function status(value) {
    currentStatus=value;
    const el=document.getElementById("update-status");
    if(el)el.textContent=value;
  }
  function safe() {
    return !session && !cardDeck && !window.Today?.active && !window.VoiceCache?.busy && !gFullscreen && !ProgressGuard.blocked &&
      !(audioEl && !audioEl.paused && !audioEl.ended) && !window.speechSynthesis?.speaking &&
      !document.hidden && !document.activeElement?.matches("input,textarea,[contenteditable=true]") &&
      !document.querySelector("dialog[open]");
  }
  function register() {
    if (!navigator.serviceWorker || !window.isSecureContext) return Promise.resolve();
    if (!installing) installing=navigator.serviceWorker.register("./sw.js",{updateViaCache:"none"})
      .then(r=>registration=r).catch(()=>{installing=null;status("离线程序未就绪，请稍后重试");});
    return installing;
  }
  async function requestVersion() {
    const timeout=new AbortController();
    const timer=setTimeout(()=>timeout.abort(),12000);
    try {
      const r=await fetch("./version.json",{cache:"no-store",credentials:"omit",redirect:"error",signal:timeout.signal});
      if(r.status!==200) throw Error("无法读取程序版本");
      const doc=await r.json();
      if(!/^\d+(?:\.\d+)+$/.test(doc.v) || !Array.isArray(doc.notes)) throw Error("版本清单无效");
      if(verCmp(doc.v,APP_VERSION)>0) pendingProgram=doc;
    } finally {clearTimeout(timer);}
  }
  async function poll(force=false) {
    if (checking) return checking;
    if (!force && (document.hidden || Date.now()-lastCheck < 180000)) return;
    lastCheck=Date.now();
    checking=(async()=>{
      if (navigator.onLine===false) {status("当前离线，继续使用已下载版本");return false;}
      try {
        const r=await register();
        const results=await Promise.allSettled([requestVersion(), LibraryAssets.refresh(force)]);
        if (results[1].status==="fulfilled" && results[1].value) pendingData=true;
        if (r && (force || pendingProgram)) await r.update();
        if (results.some(o=>o.status==="rejected")) throw Error();
        if (!r && !LibraryAssets.current?.legacy) throw Error();
        status(pendingProgram || r?.waiting || pendingData ?
          "有更新，空闲时点「检查更新」切换" : "程序和公开词表已是最新");
        if (!force && (pendingProgram || pendingData) && safe() && document.querySelector("#main .overview"))
          offerUpdate(pendingProgram?.v);
        return true;
      } catch {status("检查未完成，保留上次可用版本。请稍后重试");return false;}
    })().finally(()=>checking=null);
    return checking;
  }
  function waitForInstall(w) {
    return new Promise(resolve=>{
      if(!w || w.state!=="installing") return resolve();
      let t;
      const end=()=>{w.removeEventListener("statechange",end);clearTimeout(t);resolve();};
      w.addEventListener("statechange",end);
      t=setTimeout(end,15000);
    });
  }
  async function apply() {
    if (registration?.installing) await waitForInstall(registration.installing);
    if (!safe()) {status("已保留更新，朗读或输入结束后再点「检查更新」");return;}
    const waiting=registration?.waiting;
    if (waiting) {
      applying=true;
      const channel=new MessageChannel();
      const change=()=>{
        if (applying && safe()) location.reload();
        else status("新版已准备好，下次打开时使用");
        applying=false;
      };
      const timer=setTimeout(()=>{
        if (applying) status("尚未切换，可关闭其他英语库页面后再试");
        applying=false;
        navigator.serviceWorker.removeEventListener("controllerchange",change);
      },8000);
      navigator.serviceWorker.addEventListener("controllerchange",change,{once:true});
      channel.port1.onmessage=e=>{
        if(e.data==="deferred") {
          applying=false;
          clearTimeout(timer);
          navigator.serviceWorker.removeEventListener("controllerchange",change);
          status("还有其他英语库页面开着，已暂缓切换");
        }
      };
      waiting.postMessage({type:"APPLY_WHEN_IDLE"},[channel.port2]);
    } else if (pendingProgram) status("新版资源尚未全部就绪，稍后再试");
    else if (pendingData) location.reload();
  }
  async function manual(btn) {
    if (applying) return;
    if(btn){btn.disabled=true;btn.textContent="正在检查…";}
    try {
      if (!LibraryAssets.current && retryLibrary) await retryLibrary();
      const result=await poll(true);
      if (result) await apply();
    } catch {status("检查失败，保留上次可用版本");}
    finally {if(btn){btn.disabled=false;btn.textContent="检查更新";}}
  }
  function start(retry) {
    retryLibrary=retry;
    register();
    document.addEventListener("visibilitychange",()=>{if(!document.hidden)poll();});
    window.addEventListener("online",()=>{lastCheck=0;poll();});
    window.addEventListener("pageshow",e=>{if(e.persisted)poll();});
    poll();
  }
  window.AppUpdates={start,poll,manual,get status(){return currentStatus;}};
})();
