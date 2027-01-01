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
    list:'<path d="M8 6h13M8 12h13M8 18h13M3 6h.1M3 12h.1M3 18h.1"/>',
    arrow:'<path d="M14 5l-7 7 7 7"/>',right:'<path d="M9 5l7 7-7 7"/>',
    keep:'<path d="M4 15v5h16v-5M12 3v13m-5-5 5 5 5-5"/>',
    check:'<path d="m4 12 5 5L20 6"/>',
    sound:'<path d="M3 10v4m4-8v12m5-15v18m5-15v12m4-8v4"/>',
    loop:'<path d="m16 2 3 3-3 3M19 5H7a4 4 0 0 0-4 4v3m5 10-3-3 3-3m-3 3h12a4 4 0 0 0 4-4v-3M10 10l2-1v6"/>',
    note:'<path d="M5 4h10l4 4v12H5zM9 10h5m-5 4h5"/>'
  };
  const icon=(name,size=21)=>`<svg aria-hidden="true" width="${size}" height="${size}" viewBox="0 0 24 24" stroke="currentColor" fill="none" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">${icons[name]}</svg>`;
  const by=id=>document.getElementById(id);
  const day=stamp=>{
    const d=new Date(stamp);
    return d.getFullYear()+"-"+String(d.getMonth()+1).padStart(2,"0")+"-"+String(d.getDate()).padStart(2,"0");
  };
  const timeText=ts=>new Date(ts).toLocaleTimeString("zh-CN",{hour:"2-digit",minute:"2-digit",hour12:false});
  const prefs=()=>progress.listening ||= {reviews:{}};
  const review=id=>(prefs().reviews||={})[id]||={};
  const pinned=id=>!!progress.listening?.reviews?.[id]?.saved;
  const shortError=e=>["TypeError","AbortError","NetworkError"].includes(e.name)?
    "暂时连不上 Mac。请检查家庭网络、证书和地址，已有内容仍可用。":
    e.name==="QuotaExceededError"?"设备空间不足，原记录未更改":e.message;
  let loaded=false, starting, active=false, rows=[], idx=0, scope="text", voice;
  const pageSize=40;
  let browsing=false, listPosition, visibleCount=pageSize;
  const moreObserver=window.IntersectionObserver && new IntersectionObserver(entries=>{
    for(const entry of entries)if(entry.isIntersecting && entry.target.isConnected)entry.target.click();
  },{rootMargin:"400px"});
  let player, blobUrl, generation=0, mode="idle", message="", seek=0, lastSaved=-1;
  let audioContext, source, sourceBegan=0, sourceTick, preferBuffer=false;
  let route="",localLabel="",spokenAt=0,playedDuration=0;
  // A loop belongs to the displayed card only. Its clock and selected words
  // never become a cross-day bookmark, a study record or a backup field.
  let loop=null,selection=null,selectionPress=null;
  const requested=new WeakMap();
  let clipAllowed=true,correction=null;
  const clips=r=>Object.values(r.audio).flatMap(map=>Object.values(map));
  function availability(items){
    const audio=items.flatMap(clips);
    return {count:audio.length,saved:audio.filter(store.has).length,
      pending:audio.filter(m=>m.state==="waiting").length};
  }
  const knownDuration=()=>route==="cache"?playedDuration:route==="speech" || loop?.segment || !clipAllowed?0:playedDuration || clip()?.duration || 0;
  const elapsed=()=>route==="speech"?0:source?Math.max(0,Math.min(source.buffer.duration,audioContext.currentTime-sourceBegan)):player?.currentTime||0;
  function stopSource() {
    clearInterval(sourceTick);
    if(!source)return;
    source.onended=null;
    try{source.stop();}catch{}
    source.disconnect();
    source=null;
  }
  let loadSequence=0, noteTimer;
  let reveal, hintLevel=0, viewKey="", deferred=false;
  let backgrounded=false, sleepTimer;
  const guessing=()=>prefs().hideZh!==false;
  function fresh(){reveal=undefined;hintLevel=0;viewKey="";}
  const row=()=>rows[idx];
  const clip=()=>row()?.audio[scope]?.[voice];
  const listening=()=>mode==="playing"||mode==="loading";
  function summary() {
    const items=store.list(), count=items.length+Reader.saved().length;
    const current=items.find(r=>r.id===progress.listening?.position?.id);
    const description=current?"点播放键继续听":count?"单词、短语和例句":
      store.fault?"私人储存暂不可用":"点星标，收在这里";
    return `<button id="today-listen" onclick="Today.collection()"><span class="t-wave">${icon("sound",25)}</span>
      <span class="t-home-text"><b>我的收集${count?`<em>${count}</em>`:""}</b>
      <small>${esc(description)}</small></span>${items.length?"":icon("right",18)}</button>
      ${items.length?`<button id="t-resume" onclick="Today.open()" aria-label="${current?"继续播放":"开始播放"}"><span class="t-home-play">${icon("play",20)}</span></button>`:""}`;
  }
  function home() {
    if(location.hash==="#read-import")queueMicrotask(acceptReadingHandoff);
    const standalone=navigator.standalone || matchMedia("(display-mode: standalone)").matches;
    return `<div class="t-home" id="t-home">${summary()}</div>
      <a id="t-reading" href="./read.html"${standalone?' target="_blank" rel="noopener"':""}>
        <svg aria-hidden="true" width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round">
          <path d="M12 6Q7 3 2 5v14q5-2 10 1 5-3 10-1V5q-5-2-10 1v14"/><path d="M5 9h4m-4 4h4m6-4h4m-4 4h4"/>
        </svg>沉浸阅读<small>${standalone?"请在 Safari 打开":"网页双语 · 点词精读"}</small>${icon("right",16)}
      </a>`;
  }
  function refresh(what) {
    if (by("t-home") && (what==="data" || what==="device")) by("t-home").innerHTML=summary();
    if (by("private-panel")) {
      if (what==="device" && !!by("private-sync")!==store.paired) by("private-panel").outerHTML=connection();
      updateSettings();
    }
    if (!active) return;
    if (Reader.active && (what==="data" || what==="device")) {deferred=true;return;}
    if (browsing) {
      if (what==="data" || what==="device") renderCollection();
      return;
    }
    if (what==="data") {
      const candidate=store.list(), old=row();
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
      } else if (old && row() && !by("t-note")?.matches(":focus")) {
        if (old.revision!==row().revision) {
          if (old.text!==row().text || old.sentence!==row().sentence){
            Reader.silence();stop(false);
            if(!row()[scope])scope="text";
          }
          render();
        } else refreshPlayer();
      }
      if(row() && by("t-player"))updateQueue();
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
    Reader.preparePlayback();
    // Unlock and resume within the tap. A queued suspend from the previous
    // screen must not win the race when the list immediately opens this row.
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
    if(!blobUrl)return;
    // A speech fallback can start before the gesture-unlock WAV has even
    // been fetched. Detach it first so the browser never loads a revoked URL.
    if(player?.getAttribute("src")===blobUrl){
      player.removeAttribute("src");
      player.load();
    }
    URL.revokeObjectURL(blobUrl);
    blobUrl=null;
  }
  function remember(seconds=seek) {
    if (!row() || !active) return;
    seek=Number.isFinite(seconds)?Math.max(0,seconds):0;
    if(loop)return;
    // Older clients validate this field on restore. Only the ID selects a row.
    prefs().position={id:row().id,date:day(row().starredAt),scope,seconds:seek,voice};
    save();
  }
  function stop(persist=true,keepLoop=false) {
    if(persist && row() && active && (mode==="playing"||mode==="paused"))
      remember(mode==="playing"?elapsed():seek);
    generation++;
    if(!Reader.active)Reader.silence();
    clearSelection();
    if(!keepLoop)loop=null;
    clipAllowed=true;
    route="";localLabel="";spokenAt=0;playedDuration=0;
    stopSource();
    if(player) {
      player.ontimeupdate=player.onended=player.onerror=player.onloadedmetadata=player.onpause=null;
      player.pause();
    }
    release();
    mode="idle"; seek=0; message="";
  }
  function leave() {
    if(!active)return;
    moreObserver?.disconnect();
    Reader.close(false);fresh();deferred=false;
    loadSequence++;
    stop();
    clearTimeout(sleepTimer);
    sleepTimer=setTimeout(()=>{
      if(!active && audioContext?.state==="running")audioContext.suspend().catch(()=>{});
    },500);
    active=false;rows=[];browsing=false;listPosition=null;
    Reader.set(null);
    flushNote();
  }
  function choosePosition() {
    const mark=prefs().position;
    let found=rows.findIndex(r=>r.id===mark?.id);
    idx=found>=0?found:0;
    scope=found>=0 && mark.scope==="sentence" && row()?.sentence?"sentence":"text";
    voice=preferredVoice();
    // A voice preference may have changed inside a temporary loop. Preserve
    // the ordinary clock. Playback checks it against the actual new duration.
    seek=found>=0 ? mark.seconds||0 : 0;
  }
  function enter(list) {
    leave();
    stopPublicAudio();
    if(typeof leaveGraph==="function")leaveGraph();
    session=null;tab="today";updateBrand(tab);
    active=true;
    browsing=list;
    return ++loadSequence;
  }
  async function collection(restore) {
    const seq=enter(true);
    visibleCount=restore?.count||pageSize;
    if(!loaded){
      by("main").innerHTML='<div class="t-muted" role="status">正在打开收集…</div>';
      await start();
    }
    if(seq!==loadSequence||!active)return;
    renderCollection(restore);
    window.scrollTo(0,restore?.y||0);
    if(store.paired && !store.paused)store.sync().catch(()=>{});
  }
  async function open(playNow=true,selectedId) {
    const fromList=browsing?{query:by("t-query")?.value,count:visibleCount,y:window.scrollY}:null;
    const seq=enter(false);
    listPosition=fromList;
    if(playNow)prime();
    if (!loaded) {
      by("main").innerHTML='<div class="t-muted" role="status">正在打开收藏…</div>';
      await start();
    }
    if(seq!==loadSequence||!active)return;
    rows=store.list();
    choosePosition();
    if(selectedId) {
      const selected=rows.findIndex(r=>r.id===selectedId);
      if(selected<0)return collection(fromList);
      idx=selected;scope="text";seek=0;
      remember(0);
    }
    render();
    window.scrollTo(0,0);
    if(store.paired && !store.paused)store.sync().catch(()=>{});
    if(row()&&playNow)play(seek);
  }
  function freeze(){
    if(listening())pause();
    else if(mode!=="paused" && row()){mode="paused";message="";refreshPlayer();}
    clearSelection();
  }
  function backToSource(){
    if(deferred && !browsing)refresh("data");
    deferred=false;
  }
  function translation(r) {
    const text=r[scope],zh=scope==="sentence"?r.translation:correction?.meaning||r.meaning;
    const original=correction && r.meaning?`<small>收藏时为「${esc(r.meaning)}」 ${esc(r.ipa)}</small>`:"";
    const hint=guessing() && !reveal?WordContext.hint(text):null;
    const clue=h=>esc(text.slice(h.start,h.end))+" · "+esc(h.meaning);
    return `<div class="t-help">
      ${hint && hintLevel<2?`<button class="t-link" id="t-hint" data-action="hint">${Reader.icon("hint",16)} ${hintLevel?"看提示义":"提示"}</button>`:""}
      ${zh?`<button class="t-zh" id="t-zh" data-action="translation" aria-expanded="${reveal}">${reveal?"收起译文":"显示译文"}</button>`:""}
      ${LessonSchema.ranges(text).length>1?`<button class="t-link" data-study="analyze-today">拆解这句</button>`:""}
      <button class="t-link t-pref" id="t-guess" data-action="guess" aria-label="切换先猜再看与双语显示" aria-pressed="${guessing()}">${guessing()?"先猜再看":"双语显示"}${Reader.icon("refresh",13)}</button>
    </div>${reveal && zh?`<div class="t-answer">${esc(zh)}${original}</div>`:hint && hintLevel===2?`<div class="t-clue">${hint.contrast?"① "+clue(hint)+"　② "+clue(hint.contrast):clue(hint)}</div>`:""}`;
  }
  function updateCopy(){
    const text=row()[scope],en=by("t-english");
    const y=en.scrollTop;
    clearSelection();
    en.innerHTML=Reader.words(text,-1,hintLevel && !reveal?WordContext.hint(text):null);
    markSegment();
    en.scrollTop=y;
    by("t-translate").innerHTML=translation(row());
    if(hintLevel && !reveal && !loop?.segment){
      const word=en.querySelector(".clue");
      if(word && en.scrollHeight>en.clientHeight)en.scrollTop=word.offsetTop-en.clientHeight/2;
    }
  }
  function render() {
    if(!active)return;
    if(browsing)return renderCollection();
    const r=row();
    if(!r) {
      browsing=true;
      return renderCollection(listPosition);
    }
    const nextKey=JSON.stringify([r.id,scope,r[scope]]);
    const same=viewKey===nextKey;
    const expanded=same && document.querySelector(".t-examples")?.open;
    const lineScroll=same?by("t-english")?.scrollTop:0;
    const noteOpen=same && by("t-note") && !by("t-note").hidden;
    clearSelection();
    if(!same){viewKey=nextKey;hintLevel=0;reveal=!guessing();}
    Reader.set(r,scope,freeze,backToSource);
    correction=scope==="text" && r.kind==="word" && Reader.wordCorrection?.(r);
    if(correction)clipAllowed=false;
    const header=heading(listPosition?"library":"back",listPosition?"":`<button class="t-link" data-action="library" id="t-library">${icon("list",17)} 列表</button>`);
    const text=r[scope], observations=prefs().reviews?.[r.id]||{}, feedback=observations.feedback, tiny=text.length>100;
    const content=`<section id="t-player" class="t-player" aria-label="我的收集" aria-keyshortcuts="ArrowLeft ArrowRight">
      <div class="t-between"><span class="t-meta"></span>
        <button class="t-link" data-action="pin" id="t-pin">${icon(pinned(r.id)?"check":"keep",16)}${pinned(r.id)?"已保存":"存离线"}</button></div>
      ${r.sentence?`<div class="t-scope">${["text","sentence"].map(k=>`<button data-action="scope" data-value="${k}" aria-pressed="${scope===k}">${k==="text"?kind[r.kind]:"原句"}</button>`).join("")}</div>`:""}
      <div class="t-copy">
        <div lang="en" id="t-english" class="${tiny?"is-long":text.length<16?"is-short":""}">${Reader.words(text,-1,hintLevel && !reveal?WordContext.hint(text):null)}</div>
        ${r.ipa && scope==="text"?`<span class="t-ipa">${correction?`/${esc(correction.ipa)}/ · 已按原句更正`:esc(r.ipa)}</span>`:""}
        <div id="t-translate">${translation(r)}</div>
      </div>
      <div class="t-voices" aria-label="选择发音">${voices.map(v=>`<button data-action="voice" data-value="${v}" id="voice-${v}" aria-pressed="${v===voice}"><i></i>${fmt(v)}</button>`).join("")}</div>
      <div class="t-muted t-availability" id="t-source"></div>
      <div id="s-outside" role="status"></div>
      <div class="t-controls">
        <button id="t-selection" class="t-link" data-action="selection" hidden>${icon("sound",16)}循环听</button>
        <button id="t-play" class="t-main-button" data-action="play" aria-label="播放">${icon("play",28)}</button>
        <button id="t-loop" class="t-link" data-action="loop" aria-pressed="false">${icon("loop",18)}<span>单句循环</span></button>
      </div>
      <div class="t-message" role="status" id="t-message"></div>
    </section>
    <section class="t-feedback">
      <button data-action="feedback" data-value="again" aria-pressed="${feedback==="again"}">再练练</button>
      <button data-action="feedback" data-value="known" aria-pressed="${feedback==="known"}">记住了</button>
      <button data-action="note" id="t-note-open">${icon("note",17)} ${observations.note?"看笔记":"写笔记"}</button>
    </section>
    <textarea id="t-note" class="t-input" placeholder="给自己留一句提示" aria-label="我的笔记" maxlength="4000" hidden>${esc(observations.note||"")}</textarea>
    ${r.examples?.length?`<details class="panel t-examples"><summary>例句 · ${r.examples.length}</summary>${r.examples.map((e,i)=>Reader.example(e,i,r.id,!guessing())).join("")}</details>`:""}`;
    by("main").innerHTML=`<div class="t-view" id="today-view">${header}${content}</div>`;
    if(expanded && document.querySelector(".t-examples"))document.querySelector(".t-examples").open=true;
    if(noteOpen)by("t-note").hidden=false;
    if(lineScroll)by("t-english").scrollTop=lineScroll;
    markSegment();
    updateQueue();
    refreshPlayer();
  }
  function updateQueue(){
    document.querySelector("#t-player .t-meta").textContent=`${idx+1} / ${rows.length} · ${kind[row().kind]}`;
  }
  // Native selection supplies offsets in the same UTF-16 text used by Reader.
  // Derive offsets from DOM ranges, never indexOf (a phrase can occur twice).
  function selectedWords() {
    const box=by("t-english"),sel=document.getSelection();
    if(!box || !row() || Reader.active || sel?.rangeCount!==1 || sel.isCollapsed)return null;
    const range=sel.getRangeAt(0);
    if(!box.contains(range.commonAncestorContainer))return null;
    const prefix=document.createRange();
    prefix.selectNodeContents(box);
    prefix.setEnd(range.startContainer,range.startOffset);
    const a=prefix.toString().length,b=a+range.toString().length;
    const sentence=row()[scope];
    const words=LessonSchema.ranges(sentence).filter(m=>m.index<b && m.index+m[0].length>a);
    if(words.length<2)return null;
    const start=words[0].index,end=words.at(-1).index+words.at(-1)[0].length;
    return {sentence,start,end,text:sentence.slice(start,end)};
  }
  function clearSelection(){
    selection=selectionPress=null;
    const b=by("t-selection");
    if(b)b.hidden=true;
    const box=by("t-english"),sel=document.getSelection();
    if(box && sel?.rangeCount && box.contains(sel.anchorNode))sel.removeAllRanges();
  }
  function markSegment(){
    const part=loop?.segment;
    by("t-english")?.classList.toggle("has-segment",!!part);
    for(const el of document.querySelectorAll("#t-english .s-token")){
      const at=Number(el.dataset.start);
      el.classList.toggle("t-selected",!!part && at>=part.start && at<part.end);
    }
  }
  function selectionChanged(){
    const b=by("t-selection");
    if(!b || selectionPress)return;
    selection=selectedWords();
    b.hidden=!selection;
    // Stop on the first long-pressed word, before a second handle is dragged.
    // Otherwise a short recording could finish and replace the selection.
    const sel=document.getSelection();
    if(listening() && sel?.rangeCount && !sel.isCollapsed &&
       by("t-english")?.contains(sel.getRangeAt(0).commonAncestorContainer))pause();
  }
  document.addEventListener("selectionchange",selectionChanged);
  function beginLoop(segment=null){
    if(!row() || Reader.active)return;
    if(segment && !Reader.selectionAudio(segment.text,segment).canSpeak){
      clearSelection();
      message="本机没有可用的英语声音，仍可听整句";
      refreshPlayer();return;
    }
    if(listening())pause();
    const restore=loop?.restore || {scope,seek,spokenAt,route,voice};
    const part=!segment && row().sentence?"sentence":scope;
    stop(false);
    loop={segment,restore};
    if(scope!==part){
      scope=part;
      render();
    } else markSegment();
    prime();
    return play();
  }
  function endLoop(){
    const {segment,restore}=loop;
    const resume=listening();
    if(resume && !segment && scope===restore.scope){
      // Finish the current pass normally, without restarting a playing sentence.
      loop=null;
      remember(mode==="playing"?elapsed():seek);
      refreshPlayer();
      return;
    }
    stop(false);
    const changed=scope!==restore.scope;
    scope=restore.scope;
    seek=restore.seek;
    if(restore.route==="speech" && restore.voice===voice){
      route="speech";spokenAt=restore.spokenAt;
    }
    mode="paused";
    if(changed)render();
    else {markSegment();refreshPlayer();}
    if(resume){prime();return play(seek,true);}
  }
  function refreshPlayer() {
    if(!active || !row() || !by("t-player"))return;
    const m=clip();
    const original=m?.source==="original"?"当次发音":"重新合成";
    const output=by("t-source");
    const prepared=clipAllowed && store.has(m);
    if(prepared && !loop?.segment && route==="speech" && mode!=="playing" && mode!=="loading"){
      route="";spokenAt=0;
    }
    const inSpeech=route==="speech" && (mode==="playing" || mode==="loading" || mode==="paused" && !prepared);
    const system=inSpeech || !prepared && !localLabel && !(store.homeAvailable && m?.state==="ready");
    const loopButton=by("t-loop");
    loopButton.setAttribute("aria-pressed",String(!!loop));
    loopButton.querySelector("span").textContent=loop?"退出循环":"单句循环";
    output.dataset.local=String(system || !!loop);
    const sourceLabel=inSpeech?"系统朗读":localLabel || (prepared ? original+" · 已下载" :
      clipAllowed && m?.state==="ready" && store.homeAvailable?"正在接收 "+fmt(voice)+" 录音":
      !clipAllowed?"原录音读法待确认":Reader.canReadLocally?"系统朗读":"本机暂无这条录音");
    output.textContent=loop?.segment?"选段朗读 · 本机英语":(loop?"单句循环 · ":"")+sourceLabel;
    const pin=by("t-pin"),status=availability([row()]);
    const keep=pinned(row().id),done=status.count>0 && status.count===status.saved;
    const pinText=keep?(done?"已保存":status.saved?"已存 "+status.saved+"/"+status.count:"待补齐"):"存离线";
    if(pin.dataset.label!==pinText){
      pin.dataset.label=pinText;pin.innerHTML=icon(keep && done?"check":"keep",16)+pinText;
      pin.setAttribute("aria-pressed",String(keep));
    }
    for(const v of voices) {
      const b=by("voice-"+v);
      b.setAttribute("aria-pressed",String(v===voice));
      const saved=store.has(row().audio[scope]?.[v]);
      b.classList.toggle("cached",saved);
      b.setAttribute("aria-label",(loop?.segment?"整句声线 ":"")+fmt(v)+(saved?" 已下载":" 未下载"));
    }
    const b=by("t-play");
    b.setAttribute("aria-label",listening()?"暂停":seek>0||spokenAt>0?"继续播放":"播放");
    b.innerHTML=icon(listening()?"pause":"play",27);
    const statusLine=by("t-message");
    statusLine.classList.toggle("is-hint",!message);
    const label=message || (loop?.segment?"切换声线只影响整句":rows.length>1?"左滑下一条 · 右滑上一条":"");
    if(statusLine.textContent!==label)statusLine.textContent=label;
  }
  function completed(turn,take) {
    if(!current(turn))return;
    if(loop){
      // Only a natural end can hand an already-verified take directly to the
      // next pass. Pause, voice, scope and navigation invalidate this turn.
      const reuse=take?.card===row()?{...take,route,localLabel,playedDuration}:null;
      return play(0,false,true,reuse);
    }
    if(idx+1<rows.length)return move(1);
    ++generation;
    clearInterval(sourceTick);
    mode="idle";message="";remember(0);refreshPlayer();
  }
  function advance(turn) {
    if(turn!==generation||mode!=="playing")return;
    if(route==="speech")return;
    const position=elapsed();
    if(Math.abs(position-lastSaved)>=2){lastSaved=position;remember(position);}
  }
  async function bounded(task,ms) {
    let timeout;
    try {
      return await Promise.race([task,new Promise((_,reject)=>{
        timeout=setTimeout(()=>reject(Error("音频准备超时")),ms);
      })]);
    } finally {clearTimeout(timeout);}
  }
  // Some WebKit builds report ended at 1 ms despite a full duration at loadedmetadata.
  // Decode the same verified bytes locally. Never advance the queue on a false end.
  async function buffered(turn,data,seconds,decoded) {
    if(turn!==generation||!active)return;
    const card=row();
    mode="loading";clearInterval(sourceTick);
    player.onended=player.ontimeupdate=player.onpause=player.onerror=player.onloadedmetadata=null;
    player.pause();
    release();
    try {
      const AudioAPI=window.AudioContext||window.webkitAudioContext;
      if(!AudioAPI || knownDuration()>180)throw Error();
      if(!audioContext || audioContext.state==="closed")audioContext=new AudioAPI();
      if(audioContext.state!=="running")await bounded(audioContext.resume(),1500);
      if(!current(turn))return;
      const buffer=decoded || await bounded(audioContext.decodeAudioData(data.slice(0)),3000);
      if(!current(turn))return;
      if(knownDuration() && Math.abs(buffer.duration-knownDuration())>.25 || audioContext.state!=="running")throw Error();
      playedDuration=buffer.duration;
      const position=seconds>0&&seconds<buffer.duration-.06?seconds:0;
      const node=audioContext.createBufferSource();
      source=node;
      node.buffer=buffer;
      node.connect(audioContext.destination);
      sourceBegan=audioContext.currentTime-position;
      const started=performance.now();
      node.onended=()=>{
        if(!current(turn)||source!==node)return;
        const at=elapsed();
        const full=at+.09>=buffer.duration && performance.now()-started+120>=(buffer.duration-position)*1000;
        stopSource();
        if(!full){mode="paused";remember(at);message="播放被中断，请点播放继续";refreshPlayer();return;}
        completed(turn,{card,data,buffer});
      };
      node.start(0,position);
      preferBuffer=true;
      mode="playing";remember(position);refreshPlayer();
      let tick=audioContext.currentTime, last=performance.now();
      sourceTick=setInterval(()=>{
        if(turn!==generation||source!==node)return;
        if(audioContext.currentTime>tick){tick=audioContext.currentTime;last=performance.now();}
        if(performance.now()-last>1750 || audioContext.state!=="running"){
          pause();message="音频已暂停，请检查输出后继续";refreshPlayer();
        } else if(tick-sourceBegan>buffer.duration+.5)node.onended();
        else advance(turn);
      },250);
    } catch {
      if(!current(turn))return;
      stopSource();preferBuffer=false;
      useSpeech(turn,Reader.todayAudio(row(),scope,voice),0,true);
    }
  }
  const current=turn=>turn===generation && active && !Reader.active && !document.hidden && !backgrounded;
  function useSpeech(turn,plan,offset=0,broken=false) {
    if(!current(turn))return;
    player.onended=player.ontimeupdate=player.onpause=player.onerror=player.onloadedmetadata=null;
    player.pause();stopSource();release();
    route="speech";localLabel="";playedDuration=0;seek=0;spokenAt=offset;
    mode="loading";message="";refreshPlayer();
    const valid=()=>current(turn) && route==="speech";
    const available=plan.speak(valid,{
      offset,
      start(){
        if(!valid())return;
        mode="playing";remember(0);refreshPlayer();
      },
      boundary(at){if(valid())spokenAt=at;},
      end(failed,interrupted){
        if(!valid())return;
        if(interrupted){
          mode="paused";message="朗读已暂停，请点播放继续";
          refreshPlayer();return;
        }
        spokenAt=0;
        if(failed){
          mode="idle";route="";
          message="朗读已中断，请点播放重试";
          refreshPlayer();return;
        }
        completed(turn);
      }
    });
    if(!available && valid()){
      mode="idle";route="";
      message=loop?.segment?"本机英语声音不可用，可退出循环听整句":
        broken?"录音播放中断，请再点播放":
        !Reader.canReadLocally?"本机没有可用的英语声音，回家后可接收录音":
        "这条读音还需确认，请听原句或回家接收录音";
      refreshPlayer();
    }
  }
  async function play(seconds=0,resuming=false,repeat=false,reuse=null) {
    if(!row() || Reader.active || backgrounded || document.hidden)return;
    const offset=resuming && route==="speech"?spokenAt:0;
    Reader.silence();Reader.preparePlayback();
    if(!player)prime();
    flushNote();
    stopSource();
    const turn=++generation,card=row(),part=scope,v=voice,segment=loop?.segment;
    player.onended=player.ontimeupdate=player.onpause=player.onerror=player.onloadedmetadata=null;
    player.pause();
    mode="loading";message="";seek=seconds;lastSaved=-1;
    route=reuse?.route||"";localLabel=reuse?.localLabel||"";
    playedDuration=reuse?.playedDuration||0;spokenAt=0;
    let plan;
    try{plan=segment?Reader.selectionAudio(segment.text,segment):Reader.todayAudio(card,part,v);}
    catch{mode="idle";message="无法准备这条发音，请重试";refreshPlayer();return;}
    clipAllowed=plan.safeClip!==false;
    if(segment)return useSpeech(turn,plan,offset);
    const m=clipAllowed?clip():null;
    refreshPlayer();
    const atHome=!repeat && navigator.onLine!==false && store.homeAvailable && navigator.connection?.type!=="cellular";
    // The play gesture is also the speech gesture. Never wait for a missing
    // home service or a synthetic timer before starting a local voice.
    // The local Mac polls for a new clip after 2.4 s. A burst of taps or
    // switching away and back must not enqueue the same request each time.
    if(!store.has(m) && atHome && (m?.state==="onDemand" || m?.state==="failed") &&
      !(requested.get(m)>performance.now())){
      requested.set(m,performance.now()+10000);
      store.ensure(card,part,v).catch(()=>{});
    }
    let data=reuse?.data;
    try {
      // Share a single deadline across IndexedDB, local caches and a possible
      // download. A slow operation may finish caching, never start late audio.
      const deadline=performance.now()+(plan.canSpeak?1250:3500);
      const read=task=>bounded(task,deadline-performance.now()).catch(()=>null);
      const cached=store.has(m);
      if(!data && cached)data=await read(store.ensure(card,part,v));
      if(!current(turn))return;
      if(!data && plan.possible && performance.now()<deadline){
        const local=await read(plan.read());
        if(!current(turn))return;
        if(local){data=local.data;localLabel=local.label;route="cache";}
      }
      if(!data && !cached && atHome && m?.state==="ready" && performance.now()<deadline)
        data=await read(store.ensure(card,part,v));
      if(!current(turn))return;
      if(!data)return useSpeech(turn,plan,offset);
      if(!route){route="recording";playedDuration=m?.duration||0;}
      refreshPlayer();
      if(preferBuffer && knownDuration()<=180)return buffered(turn,data,seconds,reuse?.buffer);
      const rewind=reuse && blobUrl && player.getAttribute("src")===blobUrl;
      if(!rewind){
        release();
        const wav=new Uint8Array(data,0,Math.min(4,data.byteLength)).join()==="82,73,70,70";
        blobUrl=URL.createObjectURL(new Blob([data],{type:wav?"audio/wav":"audio/mpeg"}));
      }
      let recovering=false;
      const recover=(offset=seconds)=>{
        if(!current(turn)||recovering)return;
        recovering=true;
        buffered(turn,data,offset);
      };
      player.onloadedmetadata=()=>{
        if(!current(turn))return;
        if(route==="cache" && Number.isFinite(player.duration))playedDuration=player.duration;
        if(seconds>0 && seconds<player.duration-.08)player.currentTime=seconds;
      };
      player.ontimeupdate=()=>advance(turn);
      player.onended=()=>{
        if(!current(turn) || !player.ended)return;
        if(!knownDuration() || player.currentTime+.12<knownDuration() || player.duration+.12<knownDuration())return recover();
        completed(turn,{card,data});
      };
      player.onpause=()=>{
        if(!current(turn)||player.ended||mode!=="playing"||!player.paused)return;
        pause();
      };
      player.onerror=()=>recover();
      if(rewind)player.currentTime=0;
      else player.src=blobUrl;
      // Some media players neither reject play() nor advance the clock. Recover
      // from verified bytes at the last position, without waiting for an event.
      let tick=0,last=performance.now();
      sourceTick=setInterval(()=>{
        if(!current(turn)||recovering)return;
        if(player.currentTime>tick){tick=player.currentTime;last=performance.now();}
        else if(performance.now()-last>=1750)recover(tick||seconds);
      },300);
      try{await player.play();}
      catch(err){if(recovering)return;if(err.name==="NotSupportedError")return recover();throw err;}
      if(!current(turn)||recovering)return;
      mode="playing";
      remember(seconds>0 && seconds<player.duration-.08?seconds:0);refreshPlayer();
    } catch(e) {
      if(!current(turn))return;
      clearInterval(sourceTick);
      if(e.name==="NotAllowedError" && data){
        mode="idle";message="请轻点播放继续";refreshPlayer();return;
      }
      return useSpeech(turn,plan,offset,!!data);
    }
  }
  function pause() {
    if(!listening())return;
    const position=route==="speech"?0:mode==="playing"?elapsed():mode==="loading"?seek:0;
    ++generation;
    if(route==="speech")Reader.silence();
    stopSource();
    player.pause();
    mode="paused";message="";remember(position);refreshPlayer();
  }
  function move(step,manual=false) {
    if(idx+step<0 || idx+step>=rows.length)return;
    const ordinaryScope=loop?.restore.scope || scope;
    flushNote();stop(false);fresh();
    if(manual)prime();
    idx+=step;
    scope=ordinaryScope==="sentence" && row().sentence?"sentence":"text";
    voice=preferredVoice();
    render();remember(0);play();
  }
  // Keep taps on individual words native. Vertical movement and pinch gestures
  // belong to Safari, including the scrollable text of a long sentence.
  let swipe,skipClick=false,mouseToken=null;
  function restoreMouseToken(){
    if(mouseToken)mouseToken.setAttribute("tabindex","0");
    mouseToken=null;
  }
  window.addEventListener("blur",restoreMouseToken);
  document.addEventListener("pointerdown",e=>{
    restoreMouseToken();
    swipe=null;skipClick=false;
    selectionPress=null;
    const card=e.target.closest("#t-player");
    if(!card || Reader.active)return;
    if(e.target.closest("#t-selection") && e.button===0){
      // iOS can omit pointerup for the selection handle, mark the next tap
      // non-primary and collapse the range between mousedown and click.
      selectionPress=selectedWords() || selection;
      return;
    }
    if(!e.isPrimary || e.button!==0)return;
    if(e.target.closest("#t-english")){
      if(e.pointerType==="mouse"){
        // Blink won't start a native mouse selection inside a focusable
        // span. Keep every keyboard stop except the one under this press.
        mouseToken=e.target.closest('.s-token[tabindex="0"]');
        mouseToken?.removeAttribute("tabindex");
        return;
      }
      if(!document.getSelection()?.isCollapsed)return;
    }
    swipe={card,id:e.pointerId,x:e.clientX,y:e.clientY};
  },true);
  document.addEventListener("pointermove",e=>{
    if(!swipe || e.pointerId!==swipe.id)return;
    const dx=Math.abs(e.clientX-swipe.x),dy=Math.abs(e.clientY-swipe.y);
    if(Math.max(dx,dy)>10)skipClick=true;
    if(dy>12 && dy>=dx)swipe=null;
  },true);
  document.addEventListener("pointercancel",()=>{
    restoreMouseToken();
    swipe=null;
    if(selectionPress){selectionPress=null;selectionChanged();}
  },true);
  document.addEventListener("mousedown",e=>{
    if(e.button===0 && e.target.closest("#t-selection")){
      selectionPress=selectedWords() || selectionPress || selection;
      e.preventDefault();
    }
  },true);
  document.addEventListener("pointerup",e=>{
    restoreMouseToken();
    if(selectionPress){
      // A drag out of the button may never deliver a click. Release the
      // snapshot after the native tap sequence, including Safari's late click.
      const pressed=selectionPress;
      setTimeout(()=>{if(selectionPress===pressed){selectionPress=null;selectionChanged();}},600);
    }
    if(!swipe || e.pointerId!==swipe.id)return;
    const {card,x,y}=swipe;swipe=null;
    const dx=e.clientX-x,dy=e.clientY-y;
    if(Math.abs(dx)<48 || Math.abs(dx)<Math.abs(dy)*1.5)return;
    skipClick=true;
    if(!card.isConnected || Reader.active || document.getSelection()?.isCollapsed===false)return;
    move(dx<0?1:-1,true);
  },true);
  document.addEventListener("click",e=>{
    if(skipClick && e.detail && e.target.closest("#t-player")){
      e.preventDefault();e.stopImmediatePropagation();
    }
    skipClick=false;
  },true);
  document.addEventListener("keydown",e=>{
    if(!["ArrowLeft","ArrowRight"].includes(e.key) || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey ||
      !by("t-player") || Reader.active || !document.getSelection()?.isCollapsed ||
      e.target!==document.body && !e.target.closest("#t-player"))return;
    e.preventDefault();
    if(e.repeat)return;
    move(e.key==="ArrowRight"?1:-1,true);
    by("t-play")?.focus({preventScroll:true});
  });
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
  function heading(back,right="") {
    return `<div class="t-head">
      <button class="t-icon" aria-label="${back==="library"?"返回列表":"返回首页"}" id="t-back" data-action="${back}">${icon("arrow")}</button>
      <b>我的收集</b>${right}</div>`;
  }
  // Both kinds of handoff require the same explicit confirmation. No clipboard
  // access, link dereferencing, API requests, or changes to Mac-synced cards.
  const readingImport='<button class="t-link" id="t-read-import" data-action="read-import">导入摘录</button>';
  const readPrefix="网页摘录 · ";
  const excerpt=r=>typeof r.note==="string" && r.note.startsWith(readPrefix);
  function decodeReading(raw) {
    const invalid=()=>{throw Error("摘录格式有误。请在沉浸阅读的收藏中重新复制。");};
    if(raw.length>1000000)throw Error("摘录过长，请分批导入。");
    let payload;
    try{payload=JSON.parse(raw);}catch{invalid();}
    if(payload?.kind!=="huohuo-reading-v1" || !Array.isArray(payload.items) || !payload.items.length) invalid();
    if(payload.items.length>500)throw Error("一次最多导入 500 条摘录。");
    const clean=(value="",max)=>{
      if(typeof value!=="string" || value.length>max || /[\x00-\x08\x0b\x0c\x0e-\x1f\u202a-\u202e\u2066-\u2069]/.test(value))invalid();
      return value.trim();
    };
    const key=(sentence,target)=>JSON.stringify([sentence.trim().replace(/\s+/g," "),target.toLowerCase()]);
    const seen=new Set(Reader.saved().map(s=>key(s.sentence,s.word||(excerpt(s)?s.phrase:""))));
    const fresh=[];
    for(const data of payload.items) {
      if(!data || typeof data!=="object")invalid();
      const text=clean(data.text,4000),translation=clean(data.zh,4000),target=clean(data.word,160);
      const meaning=clean(data.meaning,500),site=clean(data.site,64)||"沉浸阅读";
      if(!text || (data.at!=null && (!Number.isSafeInteger(data.at)||data.at<1||data.at>8640000000000000)))invalid();
      const k=key(text,target);
      if(seen.has(k))continue;
      seen.add(k);
      // A study word points at exactly one LessonSchema token. Keep longer
      // expressions as replayable examples with their own phrase and gloss.
      const hit=target && LessonSchema.ranges(text).find(m=>m[0].toLowerCase()===target.toLowerCase());
      const word=hit?hit[0]:"",start=hit?hit.index:0;
      fresh.push({
        id:crypto.randomUUID(),at:Math.min(data.at||Date.now(),Date.now()),type:word?"word":"example",
        scope:"example",media:{},sentence:text,translation,word,meaning,start,end:start+word.length,
        note:readPrefix+site,phrase:word?"":target,sense:"",ipa:"",lemma:"",pos:""
      });
    }
    return {fresh,total:payload.items.length};
  }
  function importReading(prefill="") {
    const box=dialog("导入网页摘录",`<p class="t-muted">从沉浸阅读的收藏中复制摘录，粘贴到这里。只追加新内容，保留原有收藏。</p>
      <textarea class="t-input" name="extract" aria-label="网页摘录" autocomplete="off" spellcheck="false" autocorrect="off" autocapitalize="off" placeholder="长按粘贴摘录"></textarea>
      <div id="t-read-preview" role="status"></div><button type="button" class="t-link" id="t-read-replace" hidden>重新粘贴</button>`,"确认导入",form=>{
      const {fresh}=decodeReading(form.elements.extract.value);
      if(!fresh.length)throw Error("摘录已收藏，无需再次导入。");
      const candidate={...progress,listening:{...progress.listening,study:[...fresh,...Reader.saved()]}};
      let saved=false;
      try{ProgressGuard.compose(candidate);saved=ProgressGuard.save(candidate);}catch{}
      if(!saved)throw Error("未能保存，原有收藏仍在。请检查空间或重新打开。");
      progress.listening=candidate.listening;
      navigator.storage?.persist?.().catch(()=>{});
      collection();
    });
    const area=box.querySelector("textarea"),info=box.querySelector("#t-read-preview"),ok=box.querySelector("#t-submit");
    const replace=box.querySelector("#t-read-replace"),hint=box.querySelector(".t-muted");
    replace.onclick=()=>{
      area.hidden=hint.hidden=false;
      replace.hidden=true;
      area.value="";
      area.oninput();
      area.focus();
    };
    area.value=prefill;
    area.oninput=()=>{
      box.querySelector(".t-error").textContent="";
      ok.disabled=true;
      if(!area.value.trim()){info.textContent="";return;}
      try{
        const {fresh,total}=decodeReading(area.value);
        info.textContent=fresh.length?`新增 ${fresh.length} 条${total>fresh.length?"，跳过 "+(total-fresh.length)+" 条重复摘录":""}`:"全部摘录已收藏。";
        const list=document.createElement("div");
        for(const item of fresh){
          const row=document.createElement("p");
          row.textContent=item.word || item.phrase || item.sentence;
          const context=document.createElement("small");
          context.textContent=[item.note.slice(readPrefix.length),item.meaning||item.translation].filter(Boolean).join(" · ");
          row.append(context);list.append(row);
        }
        info.append(list);
        area.hidden=hint.hidden=true;
        replace.hidden=false;
        ok.disabled=!fresh.length;
      }catch(e){info.textContent=e.message;}
    };
    area.oninput();
  }
  function acceptReadingHandoff() {
    if(location.hash!=="#read-import" || !by("t-home") || by("lock")?.style.display==="flex")return;
    let data="";
    try{
      data=sessionStorage.getItem("huohuo-reading-import")||"";
      sessionStorage.removeItem("huohuo-reading-import");
    }catch{}
    history.replaceState(history.state,"",location.pathname+location.search);
    if(!document.querySelector("dialog[open]"))importReading(data);
  }
  window.addEventListener("hashchange",acceptReadingHandoff);
  function emptyCollection() {
    return `<section class="panel t-empty"><div class="t-halo">${icon("sound",32)}</div>
      <h2>${store.fault?"私人收藏暂时无法打开":"还没有收藏"}</h2>
      <p>${store.fault?"本机记录已保留，请检查设备储存空间。":"在 SpeakFlow 或学习卡上点星标，就能在这里找到。"}</p>
      ${store.paired?"":'<button class="btn primary" id="t-pair" data-action="pair">配对 Mac</button>'}
      <button class="btn" data-action="import">从「文件」导入离线包</button></section>`;
  }
  function renderCollection(restore) {
    moreObserver?.disconnect();
    Reader.set(null,"text",freeze,backToSource);
    const items=store.list(), saved=Reader.saved();
    if(!items.length && !saved.length){
      by("main").innerHTML=`<div class="t-view" id="today-view">${heading("back",readingImport)}${emptyCollection()}</div>`;
      return;
    }
    // Keep the same input while data arrives so typing and iOS focus survive.
    if(!by("t-list")){
      by("main").innerHTML=`<div class="t-view" id="today-view">
        ${heading("back",'<button class="t-link" id="t-continue" data-action="continue"></button>')}
        <div class="t-read-actions">
          <input type="search" placeholder="查单词、句子或中文" id="t-query" aria-label="查我的收集" class="t-input"
            autocomplete="off" autocapitalize="none" spellcheck="false">
          ${readingImport}
        </div>
        <div id="t-list"></div></div>`;
    }
    const resume=by("t-continue"),query=by("t-query"),list=by("t-list");
    const current=items.find(r=>r.id===progress.listening?.position?.id);
    resume.hidden=!items.length;
    resume.innerHTML=icon("play",15)+(current?"续听":"播放");
    if(restore)query.value=restore.query||"";
    const entries=[...items,...saved].sort((a,b)=>(b.starredAt??b.at)-(a.starredAt??a.at));
    const update=()=>{
      moreObserver?.disconnect();
      const term=query.value.trim().toLocaleLowerCase();
      const matches=term?entries.filter(r=>[r.text,r.word,r.sentence,r.meaning,r.lemma,r.translation,r.parent?.word,r.insight?.meaning,r.phrase,excerpt(r)?r.note:""]
        .some(x=>x?.toLocaleLowerCase().includes(term))):entries;
      list.textContent=matches.length?"":"没有找到收藏";
      let offset=0;
      const append=()=>{
        for(const r of matches.slice(offset,visibleCount)){
          const b=document.createElement("button");
          b.type="button";
          const record=r.starredAt!=null;
          b.className="t-row "+(record?"t-record":"s-saved");
          b.dataset.type=record?r.kind:r.type;
          const title=record?r.text:r.word||(excerpt(r)&&r.phrase)||r.sentence;
          const context=title!==r.sentence?r.sentence:"";
          b.innerHTML=`<span lang="en">${esc(title)}${excerpt(r)?`<small>${esc(r.note)}</small>`:""}${context?`<small>${esc(context)}</small>`:""}</span>${icon(record?"play":"right",17)}`;
          b.onclick=()=>record?open(true,r.id):Reader.openSaved(r);
          list.append(b);
        }
        offset=visibleCount;
        if(offset<matches.length) {
          const more=document.createElement("button");
          more.type="button";more.className="t-link";more.textContent="查看更多";
          more.onclick=()=>{moreObserver?.unobserve(more);more.remove();visibleCount+=pageSize;append();};
          list.append(more);
          moreObserver?.observe(more);
        }
      };
      append();
    };
    query.oninput=()=>{visibleCount=pageSize;update();};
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
      if(active)await collection();else refresh("device");
    });
  }
  function connection() {
    return `<section class="panel" id="private-panel">
      <h3>我的收集 · SpeakFlow</h3>
      <div id="private-voices"></div>
      <div class="t-between"><span class="t-strong">精读方式</span>
        <button class="t-link" id="pref-guess" data-action="guess" aria-pressed="${guessing()}">${guessing()?"先猜再看":"双语显示"} ${Reader.icon("refresh",14)}</button></div>
      <a class="t-link" href="./phones/credits.html" target="_blank" rel="noopener noreferrer">词典与示范音来源</a>
      <div class="t-between"><span class="t-strong" id="t-device">${store.paired?"已配对":"未配对"}</span>
        <button class="t-link" id="t-pair-action" data-action="${store.paired?"unpair":"pair"}">${store.paired?"解除配对":"配对 Mac"}</button></div>
      <div class="t-muted" id="private-status" role="status">${esc(store.status)}</div>
      <div class="t-between"><span class="t-muted" id="private-count"></span>
        <button class="t-link" data-action="import" id="t-pack">导入离线包</button></div>
      ${store.paired?`<div class="t-buttons"><button class="btn small" data-action="sync" id="private-sync">从 Mac 接收</button>
        <button class="btn small" id="private-pause" data-action="pause-download">${store.paused?"继续下载":"暂停下载"}</button></div>`:""}
      <div class="t-between t-storage"><span id="private-bytes"></span>
        <button class="t-link" data-action="clear" id="private-clear">清理音频</button></div>
      <div class="t-muted">自动缓存最近 7 天的声音，最多 48 MB。点词和例句按需缓存，另计最多 16 MB。手动保存的内容另计，清理不影响收藏和笔记。</div>
    </section>`;
  }
  function updateSettings() {
    if(!by("private-panel"))return;
    by("t-device").textContent=store.paired?"已配对 · "+new URL(store.host).hostname:"未配对";
    by("private-status").textContent=store.status+(store.lastSync?" · 上次接收 "+day(store.lastSync)+" "+timeText(store.lastSync):"");
    const items=store.list(),total=availability(items);
    by("private-count").textContent=items.length+" 条 SpeakFlow 收藏";
    const label=total.count?"收藏录音已存 "+total.saved+" / "+total.count+" 份":"收藏录音";
    by("private-voices").innerHTML=label+"<small>"+
      (total.count && total.count===total.saved?"录音都能离线听。":
        "在家连上 Mac 后自动接收。缺录音时，播放键会尝试用手机朗读。")+"</small>";
    const n=store.usage();
    by("private-bytes").textContent="收藏与精读录音 · "+(n>1048576?(n/1048576).toFixed(1)+" MB":Math.ceil(n/1024)+" KB");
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
      case "read-import":return importReading();
      case "back":return switchTab("study");
      case "library":return collection(listPosition);
      case "continue":return open();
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
      case "play":
        if(listening())pause();
        else{prime();await play(seek,mode==="paused");}
        return;
      case "loop":return loop?endLoop():beginLoop();
      case "selection":{
        const part=selectionPress || selectedWords() || (!b.hidden && selection);
        selectionPress=null;
        if(part && part.sentence===row()[scope])return beginLoop(part);
        return;
      }
      case "scope":
        if(!row()?.[value])return;
        stop(false);scope=value;render();prime();remember(0);return play();
      case "voice":
        if(!voices.includes(value))return;
        stop(false,true);voice=value;prefs().voice=value;
        if(loop)save();else remember(0);
        prime();return play();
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
            if(row()?.id===card.id) message=missing||!clips(card).length?"已标记保留，连上 Mac 后补齐录音":"已保存到这台设备";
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
  });
  document.addEventListener("change",e=>{
    if(e.target.id==="t-note")flushNote();
  });
  function hidden(event) {
    backgrounded=true;
    Reader.silence();flushNote();
    if(active&&listening())pause();
    if(event?.type==="pagehide"){
      if(loop)endLoop();
      clearSelection();
    }
  }
  function foreground(force=false) {
    if(document.hidden)return;
    backgrounded=false;
    if(!loaded||by("lock")?.style.display==="flex")return;
    refresh("data");
    store.sync(force).catch(()=>{});
  }
  window.addEventListener("pagehide",hidden);
  window.addEventListener("pageshow",e=>{if(e.persisted)foreground();});
  window.addEventListener("online",()=>foreground(true));
  window.addEventListener("offline",refreshPlayer);
  window.speechSynthesis?.addEventListener?.("voiceschanged",refreshPlayer);
  document.addEventListener("visibilitychange",()=>document.hidden?hidden():foreground(true));
  document.addEventListener("reader-closed",()=>{
    if(browsing || by("t-home"))refresh("data");
  });
  window.Today={start,home,collection,open,leave,connection,settingsReady,backup,restore,undo,
    get active(){return active;},get state(){return mode;},
    get elapsed(){return mode==="playing"?elapsed():seek;},get duration(){return knownDuration();}};
})();
