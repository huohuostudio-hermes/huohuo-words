/* A separate player. Never send a private word to the public pronunciation path. */
(() => {
  "use strict";
  if(!window.PrivateStore || !window.Reader || !window.Phones || !window.WordContext)return;
  const store=PrivateStore, voices=["ryan","aiden","heart"];
  const fmt=v=>v[0].toUpperCase()+v.slice(1);
  const kind={word:"单词",phrase:"短语",sentence:"句子"};
  const icons={
    play:'<path fill="currentColor" stroke="none" d="M6 4.7a1.2 1.2 0 011.84-1L21 11a1.2 1.2 0 010 2L7.84 20.3A1.2 1.2 0 016 19.3Z"/>',
    pause:'<path stroke-width="4" d="M8 5v14m8-14v14"/>',
    prev:'<path d="M5 5v14m14-14L9 12l10 7z"/>', next:'<path d="M19 5v14M5 5l10 7-10 7z"/>',
    repeat:'<path d="M17 3l3 3-3 3M4 11V9a3 3 0 013-3h13M7 21l-3-3 3-3m13-2v2a3 3 0 01-3 3H4"/>',
    again:'<path d="M4 10a8 8 0 111.3 7M4 4v6h6"/>',
    history:'<path d="M3 11a9 9 0 111.8 6M3 5v6h6m3-4v5l3 2"/>',
    arrow:'<path d="M14 5l-7 7 7 7"/>',right:'<path d="M9 5l7 7-7 7"/>',
    keep:'<path d="M4 15v5h16v-5M12 3v13m-5-5 5 5 5-5"/>',
    check:'<path d="m4 12 5 5L20 6"/>',
    sound:'<path d="M3 10v4m4-8v12m5-15v18m5-15v12m4-8v4"/>',
    sync:'<path d="M20 4v6h-6M4 20v-6h6M4 10a8 8 0 0115.4-1M20 14a8 8 0 01-15.4 1"/>',
    note:'<path d="M5 4h10l4 4v12H5zM9 10h5m-5 4h5"/>'
  };
  const icon=(name,size=21)=>`<svg aria-hidden="true" width="${size}" height="${size}" viewBox="0 0 24 24" stroke="currentColor" fill="none" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">${icons[name]}</svg>`;
  const by=id=>document.getElementById(id);
  const day=stamp=>{
    const d=new Date(stamp);
    return d.getFullYear()+"-"+String(d.getMonth()+1).padStart(2,"0")+"-"+String(d.getDate()).padStart(2,"0");
  };
  const dateTitle=d=>d===todayStr()?"今日收藏":d.slice(5,7)+" 月 "+d.slice(8)+" 日";
  const timeText=ts=>new Date(ts).toLocaleTimeString("zh-CN",{hour:"2-digit",minute:"2-digit",hour12:false});
  const clock=(n,total)=>{
    const tenths=Math.max(0,Math.round(n*10));
    return Math.floor(tenths/600)+":"+String(Math.floor(tenths/10)%60).padStart(2,"0")+
      (total>0 && total<10?"."+tenths%10:"");
  };
  const prefs=()=>progress.listening ||= {reviews:{}};
  const review=id=>(prefs().reviews||={})[id]||={};
  const pinned=id=>!!progress.listening?.reviews?.[id]?.saved;
  const rowsFor=d=>store.list().filter(r=>day(r.starredAt)===d);
  const shortError=e=>["TypeError","AbortError","NetworkError"].includes(e.name)?
    "暂时连不上 Mac。请检查家庭网络、证书和地址，已有内容仍可用。":
    e.name==="QuotaExceededError"?"设备空间不足，原记录未更改":e.message;
  let loaded=false, starting, active=false, rows=[], idx=0, currentDay, scope="text", voice;
  let player, blobUrl, generation=0, timer, endAt, mode="idle", message="", seek=0, lastSaved=-1;
  let audioContext, source, sourceBegan=0, sourceTick, preferBuffer=false;
  const elapsed=()=>source?Math.max(0,Math.min(source.buffer.duration,audioContext.currentTime-sourceBegan)):player?.currentTime||0;
  function stopSource() {
    clearInterval(sourceTick);
    if(!source)return;
    source.onended=null;
    try{source.stop();}catch{}
    source.disconnect();
    source=null;
  }
  let loadSequence=0, noteTimer, autoplayOnArrival=false, observedDay=day(Date.now());
  let reveal, hintLevel=0, viewKey="", deferred=false, gapLeft=0;
  let backgrounded=false, sleepTimer;
  const guessing=()=>prefs().hideZh!==false;
  function fresh(){reveal=undefined;hintLevel=0;viewKey="";}
  const row=()=>rows[idx];
  const clip=()=>row()?.audio[scope]?.[voice];
  const gap=()=>prefs().gap??2;
  const listening=()=>["playing","loading","gap"].includes(mode);
  function summary() {
    const today=rowsFor(todayStr());
    const position=progress.listening?.position;
    const i=today.findIndex(r=>r.id===position?.id);
    const description=today.length ? (i>=0?"从第 "+(i+1)+" 条继续":"轻点开始听 · 留空跟读") :
      store.fault?"私人储存暂不可用":store.paired?"今天还没有新收藏":store.list().length?"可回听以前的收藏":"在 Mac 上点星，回来就能听";
    return `<span class="t-wave">${icon("sound",25)}</span>
      <span class="t-home-text"><b>今日收藏${today.length?`<em>${today.length}</em>`:""}</b>
      <small>${esc(description)}</small></span><span class="t-home-play">${icon(today.length?"play":"right",20)}</span>`;
  }
  function home() {
    return `<button id="today-listen" class="t-home" onclick="Today.open()" aria-label="今日收藏，开始听">${summary()}</button>`;
  }
  function refresh(what) {
    if (by("today-listen")) by("today-listen").innerHTML=summary();
    if (by("private-panel")) {
      if (what==="device" && !!by("private-sync")!==store.paired) by("private-panel").outerHTML=connection();
      updateSettings();
    }
    if (by("t-status")) by("t-status").textContent=store.status;
    if (!active) return;
    if (what==="data" && Reader.active) {deferred=true;return;}
    if (what==="data") {
      const candidate=rowsFor(currentDay), old=row();
      const selected=candidate.findIndex(r=>r.id===old?.id);
      rows=candidate;
      idx=selected>=0?selected:0;
      if (old && selected<0) {
        stop(false);
        scope="text";voice=preferredVoice();
        render();
      } else if (!old && row()) {
        choosePosition();
        render();
        if(autoplayOnArrival){autoplayOnArrival=false;play(seek);}
      } else if (old && row() && !by("t-note")?.matches(":focus")) {
        if (old.revision!==row().revision) {
          if (old.text!==row().text || old.sentence!==row().sentence){Reader.silence();stop(false);}
          render();
        } else refreshPlayer();
      }
    }
    if (what==="cache" || what==="status") refreshPlayer();
  }
  function start() {
    if (!starting) {
      starting=store.open({pinned, references:Reader.references, change:refresh, saved:ids=>{
        for(const id of ids)review(id).saved=true;
        if(ids.length)save();
      }}).then(()=>{
        loaded=true;
        refresh("data");
        store.sync().catch(()=>{});
      }).catch(()=>{starting=null;refresh("data");});
    }
    return starting;
  }
  function prime() {
    clearTimeout(sleepTimer);
    // Unlock and resume within the tap. A queued suspend from the previous
    // screen must not win the race when history immediately opens this row.
    if(preferBuffer)audioContext?.resume().catch(()=>{});
    if (!player) {
      player=new Audio();
      player.preload="auto";
      player.setAttribute("playsinline","");
    }
    if (preferBuffer || player.currentSrc || player.getAttribute("src")) return;
    // Unlock this exact element during the tap, before an IndexedDB read.
    const wav=new ArrayBuffer(44+800), header=new DataView(wav);
    function label(offset,s){for(let i=0;i<s.length;i++)header.setUint8(offset+i,s.charCodeAt(i));}
    label(0,"RIFF");header.setUint32(4,836,true);label(8,"WAVEfmt ");
    header.setUint32(16,16,true);header.setUint16(20,1,true);header.setUint16(22,1,true);
    header.setUint32(24,8000,true);header.setUint32(28,16000,true);header.setUint16(32,2,true);
    header.setUint16(34,16,true);label(36,"data");header.setUint32(40,800,true);
    blobUrl=URL.createObjectURL(new Blob([wav],{type:"audio/wav"}));
    player.src=blobUrl;
    player.play()?.catch(()=>{});
  }
  function release() {
    if (blobUrl) URL.revokeObjectURL(blobUrl);
    blobUrl=null;
  }
  function remember(seconds=seek) {
    if (!row() || !active) return;
    seek=Number.isFinite(seconds)?Math.max(0,seconds):0;
    prefs().position={id:row().id,date:currentDay,scope,seconds:seek,voice};
    save();
  }
  function stop(persist=true) {
    if(persist && row() && active && (mode==="playing"||mode==="paused"))
      remember(mode==="playing"?elapsed():seek);
    generation++;gapLeft=0;
    clearInterval(timer);
    stopSource();
    if(player) {
      player.ontimeupdate=player.onended=player.onerror=player.onloadedmetadata=player.onpause=null;
      player.pause();
      player.removeAttribute("src");
      player.load();
    }
    release();
    mode="idle"; seek=0; message="";
  }
  function leave() {
    if(!active)return;
    Reader.close(false);fresh();deferred=false;
    loadSequence++;
    stop();
    clearTimeout(sleepTimer);
    sleepTimer=setTimeout(()=>{
      if(!active && audioContext?.state==="running")audioContext.suspend().catch(()=>{});
    },500);
    active=false;rows=[];autoplayOnArrival=false;
    flushNote();
  }
  function choosePosition() {
    const mark=prefs().position;
    let found=rows.findIndex(r=>r.id===mark?.id);
    idx=found>=0?found:0;
    scope=found>=0 && mark.scope==="sentence" && row()?.sentence?"sentence":"text";
    voice=preferredVoice();
    seek=found>=0 && mark.voice===voice ? mark.seconds||0 : 0;
  }
  async function open(date=todayStr(),playNow=true) {
    leave();
    stopPublicAudio();
    if(typeof leaveGraph==="function")leaveGraph();
    session=null;tab="today";updateBrand(tab);
    active=true;
    currentDay=date;
    const seq=++loadSequence;
    if(playNow)prime();
    if (!loaded) {
      by("main").innerHTML='<div class="t-muted" role="status">正在打开收藏…</div>';
      await start();
    }
    if(seq!==loadSequence||!active)return;
    rows=rowsFor(date);
    choosePosition();
    render();
    window.scrollTo(0,0);
    if(row()&&playNow)play(seek);
    else if (!row() && store.paired) {
      autoplayOnArrival=playNow;
      try {await store.sync(true);} finally {autoplayOnArrival=false;}
    }
  }
  function freeze(){
    autoplayOnArrival=false;
    if(listening())pause();
    else if(mode!=="paused" && row()){mode="paused";message="";refreshPlayer();}
  }
  function backToSource(){
    if(deferred){deferred=false;refresh("data");}
  }
  function translation(r) {
    const text=r[scope],zh=scope==="sentence"?r.translation:r.meaning;
    const hint=guessing() && !reveal?WordContext.hint(text):null;
    return `<div class="t-help">
      ${hint && hintLevel<2?`<button class="t-link" id="t-hint" data-action="hint">${Reader.icon("hint",16)} ${hintLevel?"看提示义":"提示"}</button>`:""}
      ${zh?`<button class="t-zh" id="t-zh" data-action="translation" aria-expanded="${reveal}">${reveal?"收起译文":"显示译文"}</button>`:""}
      ${LessonSchema.ranges(text).length>1?`<button class="t-link" data-study="analyze-today">拆解这句</button>`:""}
      <button class="t-link t-pref" id="t-guess" data-action="guess" aria-label="切换先猜再看与双语显示" aria-pressed="${guessing()}">${guessing()?"先猜再看":"双语显示"}${Reader.icon("refresh",13)}</button>
    </div>${reveal && zh?`<div class="t-answer">${esc(zh)}</div>`:hint && hintLevel===2?`<div class="t-clue">${esc(text.slice(hint.start,hint.end))} · ${esc(hint.meaning)}</div>`:""}`;
  }
  function updateCopy(){
    const text=row()[scope],en=by("t-english");
    const y=en.scrollTop;
    en.innerHTML=Reader.words(text,-1,hintLevel && !reveal?WordContext.hint(text):null);
    en.scrollTop=y;
    by("t-translate").innerHTML=translation(row());
    if(hintLevel && !reveal){
      const word=en.querySelector(".clue");
      if(word && en.scrollHeight>en.clientHeight)en.scrollTop=word.offsetTop-en.clientHeight/2;
    }
  }
  function render() {
    if(!active)return;
    const r=row();
    const nextKey=r && JSON.stringify([r.id,scope,r[scope]]);
    const same=nextKey && viewKey===nextKey;
    const expanded=same && document.querySelector(".t-examples")?.open;
    const lineScroll=same?by("t-english")?.scrollTop:0;
    const noteOpen=same && by("t-note") && !by("t-note").hidden;
    if(!same){viewKey=nextKey;hintLevel=0;reveal=!guessing();}
    Reader.set(r,scope,freeze,backToSource);
    const header=`<div class="t-head">
      <button class="t-icon" aria-label="返回首页" id="t-back" data-action="back">${icon("arrow")}</button>
      <b>${dateTitle(currentDay)}</b>
      <button class="t-link" data-action="history" id="t-history">${icon("history",17)} 历史</button></div>`;
    const sync=`<div class="t-sync"><span id="t-status">${esc(store.status)}</span>
      ${store.paired?`<button data-action="sync" class="t-link" id="t-sync">${icon("sync",15)} 同步</button>`:
        '<button data-action="settings" class="t-link">私人同步设置</button>'}</div>`;
    let content;
    if(!r) {
      content=`<section class="panel t-empty"><div class="t-halo">${icon("sound",32)}</div>
        <h2>${store.fault?"私人收藏暂时无法打开":"这一天还没有收藏"}</h2>
        <p>${store.fault?"本机记录已保留，请检查设备储存空间。":store.paired?
          "在 Mac 的 SpeakFlow 点一下星标，回到这里就能听。":"配对后，白天在 SpeakFlow 点星的内容会出现在这里。"}</p>
        ${store.list().length?'<button class="btn primary" data-action="history">回听以前的收藏</button>':""}
        ${store.paired?'':`<button class="btn ${store.list().length?'':'primary'}" id="t-pair" data-action="pair">配对 Mac</button>`}
        <button class="btn" data-action="import">从「文件」导入离线包</button></section>`;
    } else {
      const text=r[scope], observations=prefs().reviews?.[r.id]||{}, feedback=observations.feedback, tiny=text.length>100;
      content=`<section id="t-player" class="t-player">
        <div class="t-between"><span class="t-meta">${idx+1} / ${rows.length} <i></i> ${timeText(r.starredAt)} · ${kind[r.kind]}</span>
          <button class="t-link" data-action="pin" id="t-pin">${icon(pinned(r.id)?"check":"keep",16)}${pinned(r.id)?"已保存":"存离线"}</button></div>
        ${r.sentence?`<div class="t-scope">${["text","sentence"].map(k=>`<button data-action="scope" data-value="${k}" aria-pressed="${scope===k}">${k==="text"?kind[r.kind]:"原句"}</button>`).join("")}</div>`:""}
        <div class="t-copy">
          <div lang="en" id="t-english" class="${tiny?"is-long":text.length<16?"is-short":""}">${Reader.words(text,-1,hintLevel && !reveal?WordContext.hint(text):null)}</div>
          ${r.ipa && scope==="text"?`<span class="t-ipa">${esc(r.ipa)}</span>`:""}
          <div id="t-translate">${translation(r)}</div>
        </div>
        <div class="t-voices" aria-label="选择发音">${voices.map(v=>`<button data-action="voice" data-value="${v}" id="voice-${v}" aria-pressed="${v===voice}"><i></i>${fmt(v)}</button>`).join("")}</div>
        <div class="t-muted t-availability"><span id="t-source"></span><button type="button" class="t-link" id="t-system" data-study="system-today" hidden>系统朗读</button></div>
        <div id="s-outside" role="status"></div>
        <div class="t-track"><span id="t-now">0:00</span><input id="t-seek" type="range" min="0" step="0.01" value="0" max="1" aria-label="播放位置"><span id="t-end">0:00</span></div>
        <div class="t-controls">
          <button class="t-icon" data-action="again" id="t-again" aria-label="重听">${icon("again")}</button>
          <button class="t-icon" data-action="prev" id="t-prev" aria-label="上一条" ${idx===0?"disabled":""}>${icon("prev",24)}</button>
          <button id="t-play" class="t-main-button" data-action="play" aria-label="播放">${icon("play",28)}</button>
          <button class="t-icon" data-action="next" id="t-next" aria-label="下一条" ${idx===rows.length-1?"disabled":""}>${icon("next",24)}</button>
          <button class="t-icon" data-action="repeat" id="t-repeat" aria-label="单条循环" aria-pressed="${!!prefs().loop}">${icon("repeat")}</button>
        </div>
        <div class="t-message" role="status" id="t-message"></div>
        <label class="t-gap">跟读留白<select id="t-gap" aria-label="跟读留白">${[0,2,4,6,8].map(n=>`<option value="${n}" ${n===gap()?"selected":""}>${n?n+" 秒":"不留白"}</option>`).join("")}</select></label>
      </section>
      <section class="t-feedback">
        <button data-action="feedback" data-value="again" aria-pressed="${feedback==="again"}">再练练</button>
        <button data-action="feedback" data-value="known" aria-pressed="${feedback==="known"}">记住了</button>
        <button data-action="note" id="t-note-open">${icon("note",17)} ${observations.note?"看笔记":"写笔记"}</button>
      </section>
      <textarea id="t-note" class="t-input" placeholder="给自己留一句提示" aria-label="我的笔记" maxlength="4000" hidden>${esc(observations.note||"")}</textarea>
      ${r.examples?.length?`<details class="panel t-examples"><summary>例句 · ${r.examples.length}</summary>${r.examples.map((e,i)=>Reader.example(e,i,r.id,!guessing())).join("")}</details>`:""}`;
    }
    by("main").innerHTML=`<div class="t-view" id="today-view">${header}${content}${sync}</div>`;
    if(expanded && document.querySelector(".t-examples"))document.querySelector(".t-examples").open=true;
    if(noteOpen)by("t-note").hidden=false;
    if(lineScroll)by("t-english").scrollTop=lineScroll;
    refreshPlayer();
  }
  function timeline() {
    if(!by("t-seek"))return;
    const known=clip()?.duration||0;
    const total=source?.buffer.duration||(!preferBuffer && player?.duration>0 &&
      Number.isFinite(player.duration) && Math.abs(player.duration-known)<.25?player.duration:known);
    const current=mode==="playing"?elapsed():mode==="gap"||gapLeft?total:seek;
    const input=by("t-seek");
    input.max=String(total||1);
    input.value=String(current);
    input.disabled=!total;
    input.style.setProperty("--played", Math.min(100,current/(total||1)*100)+"%");
    by("t-now").textContent=clock(current,total);
    by("t-end").textContent=clock(total,total);
  }
  function refreshPlayer() {
    if(!active || !row() || !by("t-player"))return;
    const m=clip();
    const source=m?.source==="original"?"当次发音":m?.source==="generated"?"重新合成":"";
    by("t-source").textContent=m?.state==="ready" ? source+" · "+(store.has(m)?"已下载":"未下载") :
      !store.homeAvailable?"专用声音未下载":
      m?.state==="onDemand"?"按需准备 · 轻点播放申请":m?.state==="failed"?"准备失败 · 点播放重试":
      m?.state==="waiting"?"Mac 正在准备":"专用声音未下载";
    by("t-system").hidden=store.has(m) || !Reader.canReadLocally || LessonSchema.ranges(row()[scope]).length<2;
    for(const v of voices) {
      const b=by("voice-"+v);
      b.setAttribute("aria-pressed",String(v===voice));
      const saved=store.has(row().audio[scope]?.[v]);
      b.classList.toggle("cached",saved);
      b.setAttribute("aria-label",fmt(v)+(saved?" 已下载":" 未下载"));
    }
    const b=by("t-play");
    b.setAttribute("aria-label",listening()?"暂停":seek>0?"继续播放":"播放");
    b.innerHTML=icon(listening()?"pause":"play",27);
    by("t-message").textContent=message || (mode==="loading"?"正在取音频…":mode==="paused"?(gapLeft?"跟读留白已暂停":"已暂停"):
      mode==="playing"?"正在播放":seek>0?"继续上次的位置":"");
    timeline();
  }
  function gapStart() {
    mode="gap";endAt=Date.now()+(gapLeft||gap()*1000);gapLeft=0;
    const tick=()=>{
      if(!active||mode!=="gap")return;
      const s=Math.ceil((endAt-Date.now())/1000);
      if(s>0){message="轮到你跟读 · "+s+" 秒";refreshPlayer();return;}
      clearInterval(timer);
      if(prefs().loop)play();
      else if(idx+1<rows.length)move(1);
      else {mode="idle";message="已听完，随时可以再听一次";remember(0);refreshPlayer();}
    };
    clearInterval(timer);
    timer=setInterval(tick,200);tick();
  }
  function advance(turn) {
    if(turn!==generation||mode!=="playing")return;
    timeline();
    const position=elapsed();
    if(Math.abs(position-lastSaved)>=2){lastSaved=position;remember(position);}
  }
  // Some WebKit builds report ended at 1 ms despite a full duration at loadedmetadata.
  // Decode the same verified bytes locally. Never advance the queue on a false end.
  async function buffered(turn,data,seconds) {
    if(turn!==generation||!active)return;
    mode="loading";preferBuffer=true;
    player.onended=player.ontimeupdate=player.onpause=player.onerror=player.onloadedmetadata=null;
    player.pause();
    release();
    let timeout;
    try {
      const AudioAPI=window.AudioContext||window.webkitAudioContext;
      if(!AudioAPI || clip().duration>180)throw Error();
      if(!audioContext || audioContext.state==="closed")audioContext=new AudioAPI();
      if(audioContext.state!=="running")await Promise.race([audioContext.resume(),
        new Promise((_,reject)=>{timeout=setTimeout(()=>reject(Error()),1500);})]);
      const buffer=await audioContext.decodeAudioData(data.slice(0));
      if(turn!==generation||!active)return;
      if(Math.abs(buffer.duration-clip().duration)>.25||audioContext.state!=="running")throw Error();
      const position=seconds>0&&seconds<buffer.duration-.06?seconds:0;
      const node=audioContext.createBufferSource();
      source=node;
      node.buffer=buffer;
      node.connect(audioContext.destination);
      sourceBegan=audioContext.currentTime-position;
      const started=performance.now();
      node.onended=()=>{
        if(turn!==generation||source!==node||!active)return;
        const full=elapsed()+.09>=buffer.duration && performance.now()-started+120>=(buffer.duration-position)*1000;
        stopSource();
        if(!full){mode="paused";message="播放被中断，请点播放继续";refreshPlayer();return;}
        remember(0);gapStart();
      };
      node.start(0,position);
      mode="playing";remember(position);refreshPlayer();
      let tick=audioContext.currentTime, last=performance.now();
      sourceTick=setInterval(()=>{
        if(turn!==generation||source!==node)return;
        if(audioContext.currentTime>tick){tick=audioContext.currentTime;last=performance.now();}
        if(performance.now()-last>1750 || audioContext.state!=="running"){
          pause();message="音频已暂停，请检查输出后继续";refreshPlayer();
        } else advance(turn);
      },100);
    } catch {
      if(turn!==generation||!active)return;
      stopSource();
      mode="idle";message="本次没有正常播放，请轻点播放重试";refreshPlayer();
    } finally {clearTimeout(timeout);}
  }
  async function play(seconds=0) {
    if(!row() || Reader.active || backgrounded)return;
    Reader.silence();gapLeft=0;
    if(!player)prime();
    flushNote();
    clearInterval(timer);
    stopSource();
    const turn=++generation;
    player.onended=player.ontimeupdate=player.onpause=player.onerror=player.onloadedmetadata=null;
    player.pause();
    mode="loading";message="";seek=seconds;lastSaved=-1;
    refreshPlayer();
    try {
      const data=await store.ensure(row(),scope,voice);
      if(turn!==generation||!active)return;
      if(preferBuffer&&clip().duration<=180)return buffered(turn,data,seconds);
      release();
      blobUrl=URL.createObjectURL(new Blob([data],{type:"audio/mpeg"}));
      let recovering=false;
      const recover=()=>{
        if(turn!==generation||recovering||!active)return;
        recovering=true;
        buffered(turn,data,seconds);
      };
      player.onloadedmetadata=()=>{
        if(turn!==generation)return;
        if(seconds>0 && seconds<player.duration-.08) player.currentTime=seconds;
        timeline();
      };
      player.ontimeupdate=()=>advance(turn);
      player.onended=()=>{
        if(turn!==generation || !active)return;
        if(player.currentTime+.12<clip().duration || player.duration+.12<clip().duration)return recover();
        remember(0);gapStart();
      };
      player.onpause=()=>{
        if(turn!==generation||player.ended||mode!=="playing"||!player.paused)return;
        mode="paused";remember(player.currentTime);refreshPlayer();
      };
      player.onerror=recover;
      player.src=blobUrl;
      try{await player.play();}
      catch(err){if(recovering)return;if(err.name==="NotSupportedError")return recover();throw err;}
      if(turn!==generation||!active||recovering||mode==="gap")return;
      mode="playing";
      remember(seconds);refreshPlayer();
    } catch(e) {
      if(turn!==generation||!active)return;
      mode="idle";message=e.name==="NotAllowedError"?"请轻点播放继续":shortError(e);
      if(!store.has(clip()) && !store.homeAvailable && /未下载|Mac 正在准备|暂时连不上 Mac|尚未配对/.test(message)){
        message=Reader.canReadLocally && LessonSchema.ranges(row()[scope]).length>=2?
          "专用声音未下载，可点上方「系统朗读」":"专用声音未下载，连接 Mac 后可补齐";
      }
      refreshPlayer();
    }
  }
  function pause() {
    if(!listening())return;
    if(mode==="gap")gapLeft=Math.max(1,endAt-Date.now());
    const position=mode==="playing"?elapsed():mode==="loading"?seek:0;
    ++generation;
    stopSource();
    player.pause();clearInterval(timer);
    mode="paused";message="";remember(position);refreshPlayer();
  }
  function move(step) {
    if(idx+step<0 || idx+step>=rows.length)return;
    flushNote();stop(false);fresh();
    idx+=step;
    if(scope==="sentence" && !row().sentence)scope="text";
    voice=preferredVoice();
    render();remember(0);play();
  }
  function flushNote(){if(noteTimer){clearTimeout(noteTimer);noteTimer=null;save();}}

  function dialog(title,body,buttons,action) {
    Reader.silence();
    const dialog=document.createElement("dialog");
    dialog.className="t-dialog";
    dialog.innerHTML=`<form autocomplete="off"><div class="t-between"><h2>${esc(title)}</h2>
      <button type="button" class="t-icon" aria-label="关闭" id="t-close">×</button></div>
      ${body}<p class="t-error" role="alert"></p>${buttons?`<button id="t-submit" class="btn primary" type="submit">${esc(buttons)}</button>`:""}</form>`;
    document.body.append(dialog);
    const form=dialog.querySelector("form");
    const close=()=>dialog.close();
    dialog.querySelector("#t-close").onclick=close;
    dialog.onclose=()=>dialog.remove();
    form.onsubmit=async event=>{
      event.preventDefault();
      if(!action)return;
      const submit=dialog.querySelector("#t-submit"), error=dialog.querySelector(".t-error");
      error.textContent="";submit.disabled=true;
      try {if(await action(form)!==false)close();}
      catch (e){error.textContent=shortError(e);}
      finally {submit.disabled=false;}
    };
    dialog.showModal();
    return dialog;
  }
  const secret=(title,required=true,repeat=false)=>`<label>${title}
    <input type="password" name="${repeat?"confirmPassword":"password"}" class="t-input" maxlength="256"
      autocomplete="${repeat?"new-password":"off"}" ${required?"required":""}></label>`;
  function history() {
    Reader.silence();pause();
    const d=dialog("历史收藏",`<div class="t-shelves">${["回听","收藏的词","收藏的例句"].map((label,i)=>`<button type="button" aria-pressed="${!i}" data-shelf="${i}">${label}</button>`).join("")}</div><input type="search" placeholder="查单词、句子或中文" id="t-query" aria-label="查收藏" class="t-input">
      <div id="t-days"></div>`);
    let shelf=0;
    const list=by("t-days");
    const update=()=>{
      const term=by("t-query").value.trim().toLocaleLowerCase();
      if(shelf) {
        list.replaceChildren();
        const items=Reader.saved().filter(s=>s.type===(shelf===1?"word":"example") &&
          [s.word,s.sentence,s.meaning,s.lemma,s.translation,s.parent?.word||"",s.insight?.meaning||""].some(t=>t.toLocaleLowerCase().includes(term)));
        let i=0;
        const page=()=>{
          for(const s of items.slice(i,i+40)){
            const b=document.createElement("button");
            b.type="button";b.className="t-row s-saved";
            b.innerHTML=(s.word?`<b>${esc(s.word)}</b> ${s.ipa?`<small>/${esc(s.ipa)}/</small>`:""}`:"")+
              `<span lang="en">${esc(s.sentence.slice(0,s.start))}<mark>${esc(s.word)}</mark>${esc(s.sentence.slice(s.end))}</span><small>${day(s.at)} · ${timeText(s.at)}</small>`;
            b.onclick=()=>{d.close();Reader.openSaved(s);};
            list.append(b);
          }
          i+=40;
          if(i<items.length){
            const more=document.createElement("button");
            more.type="button";more.className="t-link";more.textContent="查看更多";
            more.onclick=()=>{more.remove();page();};list.append(more);
          }
        };
        if(!items.length)list.textContent=term?"没有找到收藏":shelf===1?"轻点英文，再点学习卡上的星标。":"在例句旁点星标，离线也能回看。";
        page();return;
      }
      const all=store.list();
      const grouped=new Map();
      for(const r of all) {
        if(term && ![r.text,r.meaning,r.sentence,r.translation].some(x=>x.toLocaleLowerCase().includes(term)))continue;
        const d=day(r.starredAt);
        if(!grouped.has(d))grouped.set(d,[]);
        grouped.get(d).push(r);
      }
      let page=0;
      const matches=Array.from(grouped);
      function more(){
        for(const [date,items] of matches.slice(page,page+30)) {
          const details=document.createElement("details");
          details.open=!!term && page===0 && !list.firstChild;
          details.innerHTML=`<summary>${date===todayStr()?"今天":date} · ${items.length} 条</summary>`;
          const expand=()=>{
            if(details.children.length>1)return;
            let i=0;
            function chunk(){
              for(const r of items.slice(i,i+40)) {
                const b=document.createElement("button");
                b.type="button";b.className="t-row";b.textContent=r.text;
                b.onclick=()=>{
                  d.close();
                  leave();
                  prefs().position={id:r.id,date,scope:"text",seconds:0,voice:preferredVoice()};
                  save();open(date);
                };
                details.append(b);
              }
              i+=40;
              if(i<items.length)moreButton(details,chunk);
            }
            chunk();
          };
          if(details.open)expand();
          details.ontoggle=()=>{if(details.open)expand();};
          list.append(details);
        }
        page+=30;
        if(matches.length>page)moreButton(list,more);
      }
      function moreButton(parent,fn) {
        const b=document.createElement("button");b.type="button";b.className="t-link";
        b.textContent="查看更多";b.onclick=()=>{b.remove();fn();};parent.append(b);
      }
      list.textContent=matches.length?"":"没有找到收藏";
      more();
    };
    const tabs=d.querySelectorAll("[data-shelf]");
    for(const b of tabs)b.onclick=()=>{
      shelf=+b.dataset.shelf;
      for(const other of tabs)other.setAttribute("aria-pressed",String(other===b));
      update();
    };
    by("t-query").oninput=update;
    update();
  }
  function pair() {
    pause();
    dialog("配对这台 Mac",`<p class="t-muted">使用同一个家庭网络。先核对并信任这台 Mac 的专用证书，再输入本机显示的一次性配对码。</p>
      <label>Mac 地址<input class="t-input" name="host" type="url" inputmode="url" autocomplete="off"
       autocapitalize="none" spellcheck="false" required placeholder="https://studio.local:8743"></label>
      <label>配对码<input class="t-input" type="password" name="code" autocomplete="off" required
        placeholder="16 位，有效期 5 分钟"></label>`,"配对并同步",async form=>{
      await store.pair(form.elements.host.value, form.elements.code.value);
      refresh("device"); if(active)render();
      navigator.storage?.persist?.().catch(()=>{});
    });
  }
  function fromFile() {
    pause();
    dialog("导入私人离线包",`<p class="t-muted">从「文件」选择 Mac 导出的 .hhpack。相同记录只保留较新版本，不会覆盖本机笔记。</p>
      <input type="file" class="t-input" name="pack" required aria-label="选择离线包">
      ${secret("离线包口令")}`,"解密并导入",async form=>{
      await store.fromPackage(form.elements.pack.files[0],form.elements.password.value);
      if(active)await open(todayStr(),false);else refresh("device");
    });
  }
  function connection() {
    return `<section class="panel" id="private-panel">
      <h3>SpeakFlow 私人收藏</h3>
      <div class="t-between"><span class="t-strong">精读方式</span>
        <button class="t-link" id="pref-guess" data-action="guess" aria-pressed="${guessing()}">${guessing()?"先猜再看":"双语显示"} ${Reader.icon("refresh",14)}</button></div>
      <a class="t-link" href="./phones/credits.html" target="_blank" rel="noopener noreferrer">词典与示范音来源</a>
      <div class="t-between"><span class="t-strong" id="t-device">${store.paired?"已配对":"未配对"}</span>
        <button class="t-link" id="t-pair-action" data-action="${store.paired?"unpair":"pair"}">${store.paired?"解除配对":"配对 Mac"}</button></div>
      <div class="t-muted" id="private-status" role="status">${esc(store.status)}</div>
      <div class="t-between"><span class="t-muted" id="private-count"></span>
        <button class="t-link" data-action="import" id="t-pack">导入离线包</button></div>
      ${store.paired?`<div class="t-buttons"><button class="btn small" data-action="sync" id="private-sync">同步收藏</button>
        <button class="btn small" id="private-pause" data-action="pause-download">${store.paused?"继续下载":"暂停下载"}</button></div>`:""}
      <div class="t-between t-storage"><span id="private-bytes"></span>
        <button class="t-link" data-action="clear" id="private-clear">清理音频</button></div>
      <div class="t-muted">自动缓存最近 7 天的声音，最多 48 MB。点词和例句按需缓存，另计最多 16 MB。手动保存的内容另计，清理不影响收藏和笔记。</div>
    </section>`;
  }
  function updateSettings() {
    if(!by("private-panel"))return;
    by("t-device").textContent=store.paired?"已配对 · "+new URL(store.host).hostname:"未配对";
    by("private-status").textContent=store.status+(store.lastSync?" · "+day(store.lastSync)+" "+timeText(store.lastSync):"");
    by("private-count").textContent=store.list().length+" 条私人收藏";
    const n=store.usage();
    by("private-bytes").textContent="离线音频 · "+(n>1048576?(n/1048576).toFixed(1)+" MB":Math.ceil(n/1024)+" KB");
    by("private-clear").disabled=n===0||store.busy;
    if(by("private-sync"))by("private-sync").disabled=store.busy;
    if(by("private-pause"))by("private-pause").textContent=store.paused?"继续下载":"暂停下载";
  }
  function settingsReady() {
    try {
      by("progress-rollback").hidden=!ProgressGuard.hasUndo;
      by("progress-legacy").hidden=!ProgressGuard.hasLegacy;
      by("progress-raw").hidden=!ProgressGuard.message;
    } catch {}
    start().then(()=>refresh("device"));
    updateSettings();
  }
  function backup(raw=false) {
    dialog(raw?"保存原始记录":"导出加密备份",`<p class="t-muted">${raw?"按原样保存设备中的记录，供后续恢复。":"含学习进度、笔记和手机收藏的词与例句，音频和配对单独保留。请把文件和口令分开保管，遗忘口令无法恢复。"}</p>
      ${secret("设置口令 · 至少 12 位")}${secret("再输入一次",true,true)}`,"加密并保存",async form=>{
      const f=form.elements;
      if(f.password.value!==f.confirmPassword.value)throw Error("两次口令不同");
      const text=raw ? ProgressGuard.raw : JSON.stringify(ProgressGuard.compose(progress));
      if(!text)throw Error("没有可导出的本机记录");
      const data=await ProgressGuard.lock(text,f.password.value);
      ProgressGuard.download(data,"火火英语库-"+(raw?"原始记录":"学习进度")+"-"+todayStr()+".json");
    });
  }
  function applyRestore(result) {
    progress=result.data; graphCollapsed=result.collapsed; upperMode=result.uppercase;
    renderMe();alert("已恢复，原有收藏配对与音频未变");
  }
  function restore() {
    dialog("恢复学习进度",`<p class="t-muted">选择备份文件，或粘贴旧版导出。先核对数量，确认后才替换。</p>
      <input type="file" name="backup" class="t-input" accept=".json,application/json" aria-label="选择备份">
      ${secret("备份口令 · 旧版无需填写",false)}
      <textarea class="t-input" name="pasted" placeholder="粘贴旧版进度 JSON" aria-label="粘贴旧版进度"></textarea>`,
      "检查并恢复",async form=>{
        const f=form.elements,file=f.backup.files[0];
        if((file?.size||f.pasted.value.length)>16*1024*1024)throw Error("备份文件过大");
        let value;
        try {value=await ProgressGuard.unlock(file?await file.text():f.pasted.value,f.password.value);}
        catch(e){if(e instanceof SyntaxError)throw Error("不是有效的进度备份");throw e;}
        const parsed=ProgressGuard.decode(value), data=parsed.progress;
        if(!confirm(`备份含 ${Object.keys(data.cards).length} 张学习卡、${data.favs?.length||0} 个本机收藏、${data.listening?.study?.length??"未记录"} 条点词与例句收藏。恢复后可撤回本次导入，是否继续？`))return false;
        applyRestore(ProgressGuard.restore(parsed,normalize));
      });
  }
  function undo(legacy=false) {
    if(!confirm(legacy?"恢复升级前的进度？":"恢复上次导入前的进度？"))return;
    try {applyRestore(ProgressGuard.undo(normalize,legacy));}catch(e){alert(shortError(e));}
  }
  async function action(b) {
    const value=b.dataset.value;
    switch(b.dataset.action){
      case "pair":return pair();
      case "unpair":
        if(confirm("解除这台 Mac 的配对？已下载的收藏还会留在本机。"))await store.disconnect();
        return;
      case "import":return fromFile();
      case "back":return switchTab("study");
      case "history":return history();
      case "settings":return renderMe();
      case "clear":
        if(!confirm("清理全部私人音频，包括手动保存的副本？收藏、笔记和进度继续保留。"))return;
        await store.clear();
        for(const r of Object.values(progress.listening?.reviews||{}))r.saved=false;
        save();return;
      case "pause-download":store.pause(!store.paused);refresh("cache");return;
      case "sync":
        b.disabled=true;
        try {await store.sync(true);if(active)refresh("data");}
        finally {b.disabled=false;}
        return;
      case "next":return move(1);
      case "prev":return move(-1);
      case "again":prime();return play();
      case "play":if(listening())pause();else if(gapLeft){Reader.silence();gapStart();}else{prime();await play(seek);}return;
      case "scope":
        if(!row()?.[value])return;
        stop(false);scope=value;render();prime();remember(0);return play();
      case "voice":
        if(!voices.includes(value))return;
        stop(false);voice=value;prefs().voice=value;remember(0);prime();return play();
      case "translation":reveal=!reveal;updateCopy();return;
      case "hint":hintLevel=Math.min(2,hintLevel+1);updateCopy();return;
      case "guess":{
        const was=guessing();
        prefs().hideZh=!was;
        if(!save()){prefs().hideZh=was;return;}
        if(active){hintLevel=0;reveal=was;updateCopy();}
        else refresh("device");
        return;
      }
      case "repeat":
        prefs().loop=!prefs().loop;save();b.setAttribute("aria-pressed",String(prefs().loop));return;
      case "feedback":{
        const owner=review(row().id);
        owner.feedback=owner.feedback===value?"":value;
        save();
        for(const el of document.querySelectorAll('[data-action="feedback"]'))
          el.setAttribute("aria-pressed",String(el.dataset.value===owner.feedback));
        return;
      }
      case "note":{
        pause();
        const note=by("t-note");note.hidden=!note.hidden;
        if(!note.hidden)note.focus();
        return;
      }
      case "pin":{
        const card=row(), owner=review(card.id);
        owner.saved=!owner.saved;save();
        b.disabled=true;
        try {
          if(owner.saved) {
            const missing=await store.pin(card);
            if(row()?.id===card.id) message=missing?"已保存可用声音，其余待 Mac 补齐":"已保存到这台设备";
            navigator.storage?.persist?.().catch(()=>{});
          } else {await store.trim();if(row()?.id===card.id)message="已取消长期保存";}
        } finally {if(active&&row()?.id===card.id)render();}
      }
    }
  }
  document.addEventListener("click",e=>{
    const b=e.target.closest("#today-view [data-action],#private-panel [data-action]");
    if(!b||b.disabled)return;
    action(b).catch(err=>{if(active){message=shortError(err);refreshPlayer();}else alert(shortError(err));});
  });
  document.addEventListener("input",e=>{
    if(!active||!row())return;
    if(e.target.id==="t-note"){
      review(row().id).note=e.target.value;
      clearTimeout(noteTimer);noteTimer=setTimeout(flushNote,350);
    }
    if(e.target.id==="t-seek"){
      const target=Number(e.target.value);
      if(mode==="playing"&&source){play(target);return;}
      if(mode==="gap"||mode==="loading")pause();
      gapLeft=0;seek=target;
      if(mode==="playing")player.currentTime=target;
      timeline();
    }
  });
  document.addEventListener("change",e=>{
    if(e.target.id==="t-gap"){prefs().gap=Number(e.target.value);save();}
    if(e.target.id==="t-seek")remember(seek);
    if(e.target.id==="t-note")flushNote();
  });
  function hidden() {
    backgrounded=true;autoplayOnArrival=false;
    Reader.silence();flushNote();
    if(active&&listening())pause();
  }
  function foreground(force=false) {
    if(document.hidden)return;
    backgrounded=false;
    if(!loaded||by("lock")?.style.display==="flex")return;
    const now=todayStr();
    if(now!==observedDay){
      const rollover=active&&currentDay===observedDay&&!document.querySelector("dialog[open]")&&
        !by("t-note")?.matches(":focus");
      observedDay=now;
      if(rollover)open(now,false);
      else if(active&&row()&&by("today-view")?.querySelector(".t-head b"))
        by("today-view").querySelector(".t-head b").textContent=dateTitle(currentDay);
    }
    refresh("data");
    store.sync(force).catch(()=>{});
  }
  window.addEventListener("pagehide",hidden);
  window.addEventListener("pageshow",e=>{if(e.persisted)foreground();});
  window.addEventListener("online",()=>foreground(true));
  window.addEventListener("offline",()=>{if(by("t-status"))by("t-status").textContent="离线中，可听已下载的声音";});
  document.addEventListener("visibilitychange",()=>document.hidden?hidden():foreground(true));
  window.Today={start,home,open,leave,connection,settingsReady,backup,restore,undo,
    get active(){return active;},get state(){return mode;}};
})();
