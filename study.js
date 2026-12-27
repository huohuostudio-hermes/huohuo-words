/* Word targets are UTF-16 spans, as in SpeakFlow. All private text stays on
   the device except an explicit audio request to the already paired bridge. */
(() => {
  "use strict";
  const get=id=>document.getElementById(id);
  const voices=["ryan","aiden","heart"], name=v=>v[0].toUpperCase()+v.slice(1);
  const lower=s=>s.toLowerCase().replace(/[’‘ʼ＇]/g,"'").replace(/[‑‐]/g,"-");
  const ipa=s=>(s||"").trim().replace(/^[/\[]|[/\]]$/g,"");
  const eqSound=s=>ipa(s).replace(/[ˈˌ.ː\s]/g,"").replaceAll("ɹ","r").replaceAll("ɡ","g").replaceAll("ər","ɚ").replace(/e(?!ɪ)/g,"ɛ");
  const span=/[\p{Script=Latin}0-9][\p{Script=Latin}\p{M}0-9]*(?:['’‘ʼ＇‑‐-][\p{Script=Latin}0-9][\p{Script=Latin}\p{M}0-9]*)*/gu;
  const ranges=text=>Array.from(text.matchAll(span)).filter(m=>/\p{Script=Latin}/u.test(m[0]));
  function words(text,selected=-1,hint=null) {
    let out="",end=0;
    for(const m of ranges(text)) {
      out+=esc(text.slice(end,m.index));
      end=m.index+m[0].length;
      const hot=m.index===selected?" hot":hint && m.index>=hint.start && end<=hint.end?" clue":"";
      out+='<span class="s-token'+hot+'" role="button" tabindex="0" data-start="'+m.index+'">'+esc(m[0])+'</span>';
    }
    return out+esc(text.slice(end));
  }
  const glyphs={
    sound:'<path d="M3 9v6h4l5 4V5L7 9H3Z M16 8a6 6 0 0 1 0 8 M19 5a10 10 0 0 1 0 14"/>',
    star:'<path d="m12 3 2.9 5.8 6.4.9-4.7 4.6 1.1 6.4-5.7-3-5.7 3 1.1-6.4-4.7-4.6 6.4-.9z"/>',
    close:'<path d="m6 6 12 12M6 18 18 6"/>',back:'<path d="m15 5-7 7 7 7"/>',
    arrow:'<path d="m6 9 6 6 6-6"/>',wave:'<path d="M3 10v4m4-8v12m5-15v18m5-15v12m4-8v4"/>',
    quotes:'<path d="M4 6h16v12H9l-5 3V6zm4 4h8m-8 4h5"/>',
    hint:'<path d="M9 17c0-3-4-3.5-4-8a7 7 0 1 1 14 0c0 4.5-4 5-4 8ZM10 21h4"/>',
    refresh:'<path d="M4 10a8 8 0 1 1 1 7M4 4v6h6"/>'
  };
  const icon=(id,size=20)=>'<svg aria-hidden="true" width="'+size+'" height="'+size+'" viewBox="0 0 24 24" stroke="currentColor" fill="none" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">'+glyphs[id]+'</svg>';
  const button=(act,title,content,attrs="")=>'<button type="button" data-study="'+act+'" aria-label="'+esc(title)+'" '+attrs+'>'+content+'</button>';
  const mediaOf=(r,k)=>Object.fromEntries(voices.flatMap(v=>{
    const m=r.audio[k]?.[v];
    return m?.state==="ready"?[[v,{sha256:m.sha256,bytes:m.bytes}]]:[];
  }));
  const sourceOf=(r,k)=>({id:r.id,scope:k,sentence:r[k],translation:k==="text"?r.meaning:r.translation,media:mediaOf(r,k)});
  const exSource=(id,e)=>({id,scope:"example",sentence:e.sentence,translation:e.translation||"",media:{}});
  let origin, suspend, notifyClose, root, frames=[], voice, firstFocus, scrollY;
  const top=()=>frames.at(-1);
  const saved=()=>progress.listening?.study||[];
  const same=(a,b)=>a.type===b.type && a.id===b.id && a.scope===b.scope && a.sentence===b.sentence &&
    a.start===b.start && a.end===b.end && a.sense===b.sense;
  const references=()=>saved().flatMap(s=>Object.values(s.media).map(m=>m.sha256));
  function record(f) {
    const {id,scope,sentence,translation,media}=f.source;
    const item={type:f.word?"word":"example",id,scope,sentence,translation,media,at:Date.now(),start:f.start||0,end:f.end||0};
    for(const key of ["word","meaning","lemma","sense","phrase","note","ipa","pos"])item[key]=f[key]||"";
    return item;
  }
  const exampleRecord=(id,e)=>record({source:exSource(id,e)});
  function starButton(item,index="") {
    const on=saved().some(s=>same(s,item));
    const label=(on?"取消收藏":"收藏")+(item.type==="word"?"单词":"例句");
    return button("star",label,icon("star",index===""?24:19),'class="s-star" aria-pressed="'+on+'" data-index="'+index+'"');
  }
  function changeStar(item,b) {
    const before=saved(), next=before.filter(s=>!same(s,item));
    const add=before.length===next.length;
    if(add)next.unshift(item);
    // One backwards-readable value under ProgressGuard's write barrier and
    // encrypted backup journal. Commit before painting the new star.
    const candidate={...progress,listening:{...progress.listening,study:next}};
    if(!ProgressGuard.save(candidate)){
      const msg="未保存，原收藏仍在。请检查空间或重新打开。";
      if(root)get("s-error").textContent=msg;else voiceNotice(msg);
      return;
    }
    progress.listening=candidate.listening;
    if(root)get("s-error").textContent="";
    const i=b.dataset.index;
    b.outerHTML=starButton(item,i);
    if(add)navigator.storage?.persist?.().catch(()=>{});
    if(top()?.word && i==="")top().starred=add;
    updateExamples();
  }
  function exactEntry(word) {
    const key=lower(word);
    return window.WORDS?.find(w=>lower(w.word)===key);
  }
  function findSource(source,start,word) {
    if(source.scope!=="text" || lower(source.sentence)!==lower(word))return null;
    const card=PrivateStore.list().find(r=>r.id===source.id && r.text===source.sentence && r.kind==="word");
    if(!card?.sentence)return null;
    const matches=ranges(card.sentence).filter(m=>lower(m[0])===lower(word));
    if(matches.length!==1)return null;
    return {source:sourceOf(card,"sentence"),start:matches[0].index};
  }
  function analyze(source,start,snapshot) {
    const target=ranges(source.sentence).find(m=>m.index===start);
    if(!target)return;
    const alt=!snapshot && findSource(source,start,target[0]);
    if(alt){source=alt.source;start=alt.start;}
    const sentence=source.sentence;
    const word=ranges(sentence).find(m=>m.index===start)[0], end=start+word.length;
    const facts=WordContext.analyze(sentence,start,end)||{};
    const row=PrivateStore.list().find(r=>r.id===source.id && r.kind==="word" && lower(r.text)===lower(word) &&
      (r.sentence===sentence || r.text===sentence || r.examples.some(e=>e.sentence===sentence)));
    const known=exactEntry(word);
    const entry=known?.senses?.find(s=>s.context===sentence || s.example===sentence) || known;
    const dict=Phones.gloss?.(word);
    const synced=row && (!facts.ipa || !row.ipa || eqSound(facts.ipa)===eqSound(row.ipa));
    const unconfirmed=!!facts.note && !facts.meaning && !snapshot?.ipa && !row?.ipa;
    const reading=ipa(snapshot?.ipa || facts.ipa || (synced && row.ipa) || (!unconfirmed && entry?.ipa));
    const sound=unconfirmed ? {} : Phones.lookup(word,reading)||{};
    const meaning=snapshot?.meaning || facts.meaning || (synced && row.meaning) || entry?.zh || dict?.meaning || sound.meaning || "";
    const f={source,start,end,word,reading,sound,entry,unconfirmed,
      ipa:reading||sound.ipa||"",sense:snapshot?.sense || facts.sense || meaning,
      lemma:snapshot?.lemma || facts.lemma || dict?.lemma || "",
      meaning,pos:snapshot?.pos || facts.pos || dict?.pos || sound.pos || "",
      note:snapshot?.note || (synced && row.ipa && !facts.meaning?"":facts.note) || "",phrase:snapshot?.phrase || facts.phrase || "",
      origin:snapshot?"收藏":facts.meaning?"本句":synced && row.meaning?"随句同步":entry?.zh?"词库":"词典",
      group:0,tab:"",bySound:false,selected:-1,shown:new Set(),scroll:0,
      prior:synced?row.examples:[]};
    return f;
  }
  function available(f) {
    const {sentence}=f.source;
    const n=WordContext.count(sentence,f.start,f.end);
    const existing=f.prior.filter(e=>e.sentence && e.sentence!==sentence);
    const w=f.entry;
    if(!n && !existing.length && w?.context && w?.contextZh && w.context!==sentence && !w.senses?.length)
      existing.push({sentence:w.context,translation:w.contextZh});
    const rows=[...existing];
    for(let i=0;i<n;i++)rows.push(...WordContext.examples(sentence,f.start,f.end,i));
    const seen=new Set([lower(sentence.trim())]);
    const distinct=rows.filter(e=>{
      const key=lower(e.sentence.trim());
      if(!key||seen.has(key))return false;
      seen.add(key);return true;
    });
    f.groupCount=Math.max(1,Math.floor(distinct.length/3));
    f.examples=distinct.slice(f.group*3,f.group*3+3);
  }

  // Separate Web Audio source, with synchronous gesture unlock, one generation
  // check after every async boundary and no browser speech or public fetch.
  let context,node,ticket=0,timer,repeat=null;
  function status(text,again=false) {
    const target=get("s-status")||get("s-outside");
    if(!target)return;
    target.textContent=text;
    if(again && repeat)target.insertAdjacentHTML("beforeend",button("retry","重试发音","重试"));
  }
  function silence() {
    ++ticket; clearTimeout(timer);
    if(node){node.onended=null;try{node.stop();}catch{}node.disconnect();node=null;}
    repeat=null;
    status("");
    document.querySelectorAll(".s-speaking").forEach(el=>el.classList.remove("s-speaking"));
  }
  async function publicBytes(f,v) {
    if(!f?.entry || !window.caches || !window.LibraryAssets)return;
    const w=f.entry;
    if(w.senses?.length>1 || (f.ipa && w.ipa && eqSound(f.ipa)!==eqSound(w.ipa)) ||
       /^(bass|read|live|lead|wind|tear|bow|record|close|present|use)$/i.test(f.word) && (!f.ipa||!w.ipa))return;
    const path=LibraryAssets.clip(w.word,v,w,"word");
    if(!path)return;
    const hit=await caches.match(new URL(path,location.href).href,{cacheName:"huohuo-public-sound-v1:"+new URL("./",location.href).pathname});
    if(!hit?.ok)return;
    const data=await hit.arrayBuffer();
    const hash=Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",data)),b=>b.toString(16).padStart(2,"0")).join("");
    if(path.endsWith("?h="+hash))return data;
  }
  async function resolveAudio(job,valid) {
    const {unit,frame:f,source,voice:v}=job;
    if(!source && f?.unconfirmed)throw Error("uncertain");
    if(job.sequence) {
      await Phones.ready;
      const data=await Promise.all(job.sequence.map(x=>Phones.bytes(x.sound)));
      if(!data.every(Boolean))throw Error("missing");
      return {data,label:"独立示范音"};
    }
    if(unit && !Phones.audio(unit.sound))await Phones.ready;
    if(unit && Phones.audio(unit.sound))return {data:await Phones.bytes(unit.sound),label:unit.variant?"独立音节示范":"独立示范音"};
    if(unit && !unit.variant)throw Error("missing");
    const spec=unit?{text:f.word,voice:"heart",ipa:"",syllable:unit.variant}:
      {text:source?source.sentence:f.word,voice:v,ipa:source?"":f.ipa};
    const label=unit?"Heart 音节示范":name(v);
    if(!unit) {
      let m=source?.media?.[v];
      if(!source) {
        const owner=PrivateStore.list().find(r=>r.id===f.source.id);
        const match=PrivateStore.list().find(r=>r.kind==="word" && lower(r.text)===lower(f.word) &&
          (!f.ipa || !r.ipa || eqSound(r.ipa)===eqSound(f.ipa)) &&
          (owner===r && (!r.sentence || r.sentence===f.source.sentence) || (r.ipa && eqSound(r.ipa)===eqSound(f.ipa))));
        m=match?.audio.text[v];
      }
      if(m && PrivateStore.has(m)) {
        const data=await PrivateStore.snapshot(m).catch(()=>null);
        if(data)return {data,label:label+" · 离线"};
      }
      if(!source){
        const bytes=await publicBytes(f,v).catch(()=>null);
        if(bytes)return {data:bytes,label:label+" · 词库离线"};
      }
    }
    const cached=await PrivateStore.studySound(spec,false);
    if(cached)return {data:cached.data,label:label+" · 离线"};
    if(!valid())throw Error();
    if(!unit && !source && f.sound.sound && !Phones.audio(f.sound.sound))await Phones.ready;
    const sample=!unit && !source && f.sound.sound && Phones.audio(f.sound.sound);
    if(sample && (v==="heart" || !PrivateStore.paired || navigator.onLine===false))
      return {data:await Phones.bytes(f.sound.sound),label:v==="heart"?"Heart · 整词示范":"Heart 示范 · "+name(v)+" 未缓存"};
    if(!valid())throw Error();
    if(!PrivateStore.paired || navigator.onLine===false)throw Error("offline");
    status("正在向 Mac 请求 "+label+"…");
    try {
      const request=PrivateStore.studySound(spec);
      let timeout,result;
      try {
        // A public connection need not reach a sleeping home Mac. Prefer a
        // labelled offline example to leaving the listener waiting for TCP.
        result=await Promise.race([request,new Promise((_,reject)=>
          timeout=setTimeout(()=>reject(Error("late")),sample?4500:12000))]);
      } finally {clearTimeout(timeout);}
      return {data:result.data,label:label+" · "+result.origin};
    } catch(e) {
      if(sample && valid())return {data:await Phones.bytes(f.sound.sound),label:"Heart 示范 · "+name(v)+" 暂不可用",retry:true};
      throw e;
    }
  }
  function audition(job,delay=0) {
    suspend?.();silence();
    if(document.hidden)return;
    const turn=ticket,valid=()=>turn===ticket && !document.hidden;
    repeat=job;
    try {
      if(!context || context.state==="closed")context=new (window.AudioContext||window.webkitAudioContext)();
      if(context.state!=="running")context.resume().catch(()=>{});
    } catch {status("请轻点喇叭重试",true);return;}
    const go=async()=>{
      if(!valid())return;
      job.button?.classList.add("s-speaking");
      let late;
      try {
        const {data,label,retry}=await resolveAudio(job,valid);
        if(!valid())return;
        const parts=Array.isArray(data)?data:[data];
        const buffers=await Promise.all(parts.map(bytes=>context.decodeAudioData(bytes.slice(0))));
        let buffer=buffers[0];
        if(buffers.length>1){
          // Keep independently recorded phonemes separate, never slice the word.
          const gap=Math.round(context.sampleRate*.075);
          buffer=context.createBuffer(1,buffers.reduce((n,x)=>n+x.length,0)+gap*(buffers.length-1),context.sampleRate);
          let at=0;
          for(const part of buffers){buffer.copyToChannel(part.getChannelData(0),0,at);at+=part.length+gap;}
        }
        if(!valid())return;
        if(context.state!=="running")await Promise.race([context.resume(),new Promise((_,reject)=>late=setTimeout(()=>reject(Error("tap")),1400))]);
        if(!valid())return;
        node=context.createBufferSource();
        node.buffer=buffer;node.connect(context.destination);
        node.onended=()=>{if(valid()){job.button?.classList.remove("s-speaking");node.disconnect();node=null;}};
        node.start();
        status(label,!!retry);
      } catch(e) {
        if(!valid())return;
        job.button?.classList.remove("s-speaking");
        status(e.message==="uncertain"?"读法未确定，可听原句":e.message==="missing"?"暂无单独示范，可听整词":e.message==="tap"?"请轻点喇叭继续":
          e.message==="offline"?"暂无离线发音，请连接已配对的 Mac":"暂未取到发音，请检查 Mac 同步服务",!["uncertain","missing"].includes(e.message));
      } finally{clearTimeout(late);}
    };
    if(delay)timer=setTimeout(go,delay);else go();
  }
  function readWord(f=top(),delay=0) {
    if(f?.word)audition({frame:f,voice,button:get("s-hear")},delay);
    else if(f)audition({source:f.source,voice,button:get("s-hear")},delay);
  }
  function example(e,i,id,visible=false) {
    return '<div class="s-example" data-example="'+i+'"><div class="s-extext" lang="en">'+words(e.sentence)+'</div>'+
      (visible && e.translation?'<div class="s-translation">'+esc(e.translation)+'</div>':"")+
      '<div class="s-actions">'+button("hear-example","朗读例句",icon("sound",17)+" 朗读")+
      (e.translation?button("ex-zh","切换本条译文",visible?"收起译文":"看译文",'aria-expanded="'+visible+'"'):"")+
      starButton(exampleRecord(id,e),String(i))+'</div></div>';
  }
  function updateExamples() {
    document.querySelectorAll(".t-examples .s-example").forEach(el=>{
      const i=+el.dataset.example,e=origin?.row.examples[i];
      if(e)el.querySelector(".s-star").outerHTML=starButton(exampleRecord(origin.row.id,e),String(i));
    });
  }
  function examples(f) {
    if(!f.examples)available(f);
    return f.examples.length?'<div class="s-rows">'+f.examples.map((e,i)=>example(e,i,f.source.id,f.shown.has(i))).join("")+
      (f.groupCount>1?button("refresh","换一组例句",icon("refresh",16)+" 换一组",'class="s-refresh"'):"")+'</div>':
      '<p class="s-foot">本地暂无匹配这个义项的例句。可在 Mac 上把带例句的词加入收藏，再同步。</p>';
  }
  function practice(f) {
    const units=f.bySound?f.sound.groups:f.sound.syllables;
    if(!units?.length)return '<p class="s-foot">暂无可靠切分，可点喇叭重听整词。</p>';
    const rows=units.map((u,i)=>{
      const label=u.letters??u.text, accent=u.stress===1 && !f.bySound && units.length>1;
      if(u.separator)return '<span class="s-separator">'+esc(u.letters)+'</span>';
      const parts=u.sounds?.length?u.sounds:[u];
      const mark=f.selected===i;
      const attrs=' data-unit="'+i+'" aria-pressed="'+mark+'"';
      return '<div class="s-unit'+(mark?" active":"")+(accent?" stress":"")+'">'+
        button("unit",label+(accent?"，重读":""),esc(label),attrs)+
        '<div>'+parts.map((p,j)=>button("unit",p.ipa||"不发音",
          p.ipa?esc((accent?"ˈ":"")+p.ipa):"静音",attrs+' data-part="'+j+'"')).join("")+'</div></div>';
    });
    return '<div class="s-practice"><div class="s-mode">'+[false,true].map((x,i)=>button(x?"phones":"syllables",x?"音素":"音节",x?"音素":"音节",'aria-pressed="'+(f.bySound===x)+'"')).join("")+
      '<small>'+(f.bySound?"点字母或音标":"美式发音")+'</small></div><div class="s-units">'+rows.join("")+'</div>'+
      '<p class="s-foot">'+(f.bySound?"音素使用独立示范音":units.length>1?"ˈ 表示重读音节 · 轻点分开听":"单音节词 · 轻点重听整词")+'</p></div>';
  }
  function detail(f,key,title,glyph,body) {
    const on=f.tab===key;
    return '<section class="s-section">'+button(key,title,icon(glyph,19)+title+icon("arrow",17),
      'class="s-disclose" aria-expanded="'+on+'"')+(on?body(f):"")+'</section>';
  }
  function draw(reset=false) {
    const f=top(),parent=frames.at(-2);
    const back=parent?button("parent","返回上一个词",icon("back",16)+esc(parent.word||"例句"),'class="s-parent"'):"";
    const source=f.source, excerpt=source.scope==="example";
    const term=f.word?'<div class="s-title"><h2 lang="en" id="s-word">'+esc(f.word)+'</h2>'+
      button("word","重听整词",icon("sound",23),'id="s-hear"')+starButton(record(f))+'</div>'+
      '<div class="s-meta">'+(f.ipa?'<span lang="en">/'+esc(f.ipa)+'/</span>':"")+
      (f.pos?'<small>'+esc(f.pos)+'</small>':"")+
      (f.lemma && lower(f.lemma)!==lower(f.word)?'<small>原形 '+esc(f.lemma)+'</small>':"")+'</div>':
      '<div class="s-title"><h2 id="s-word">收藏的例句</h2>'+button("word","朗读例句",icon("sound",22),'id="s-hear"')+starButton(record(f))+'</div>';
    const meaning=f.word?'<div class="s-gloss">'+
      (f.phrase?'<div class="s-phrase" lang="en">'+esc(f.phrase)+'</div>':"")+
      (f.meaning?'<div>'+(["词典","词库"].includes(f.origin)?'<small>'+f.origin+'义</small> ':"")+esc(f.meaning)+'</div>':
        '<div class="s-foot">暂无可靠释义，试试句中的其他词。</div>')+
      (f.note?'<p>'+esc(f.note)+'</p>':"")+'</div>':
      source.translation?button("show","切换例句译文",f.reveal?esc(source.translation):"显示译文",'class="s-reveal"'):"";
    root.innerHTML='<section id="s-wrap"><div class="s-top"><div class="s-topline">'+
      (back||'<span>'+(excerpt?"例句":"原句")+'</span>')+
      button("source","听来源句",icon("sound",16)+(excerpt?" 听例句":" 听原句"),'class="s-listen"')+'</div>'+
      '<div id="s-line" lang="en">'+words(source.sentence,f.word?f.start:-1)+'</div></div>'+
      '<section id="s-sheet"><div class="s-grip" aria-hidden="true"><i></i></div>'+
      '<div class="s-bar"><label><select id="s-voice" aria-label="切换声线重听">'+
      voices.map(v=>'<option value="'+v+'" '+(v===voice?"selected":"")+'>'+name(v)+'</option>').join("")+'</select>'+icon("arrow",14)+'</label>'+
      '<span id="s-status" role="status"></span>'+button("close","收起学习卡",icon("close",21),'id="s-close"')+'</div>'+
      '<div id="s-content">'+term+'<div role="alert" id="s-error"></div>'+meaning+
      (f.word?detail(f,"practice","拆开练发音","wave",practice)+detail(f,"examples","语境拓展","quotes",examples):'<p class="s-foot">轻点上方英文，继续查词。</p>')+
      '</div></section></section>';
    const head=root.querySelector(".s-title");
    get("s-sheet").insertBefore(head,get("s-content"));
    const line=get("s-line"),hot=line.querySelector(".hot");
    if(hot)line.scrollTop=Math.max(0,hot.offsetTop-line.clientHeight/2+hot.offsetHeight/2);
    get("s-content").scrollTop=reset?0:f.scroll;
    if(reset)get("s-close").focus({preventScroll:true});
  }
  function revealTarget() {
    const line=get("s-line"),hot=line?.querySelector(".hot");
    if(hot && (hot.offsetTop<line.scrollTop || hot.offsetTop+hot.offsetHeight>line.scrollTop+line.clientHeight))
      line.scrollTop=hot.offsetTop+(hot.offsetHeight-line.clientHeight)/2;
  }
  window.addEventListener("resize",()=>{if(root)requestAnimationFrame(revealTarget);});
  function redraw() {
    const f=top(), line=get("s-line").scrollTop, info=get("s-status").textContent;
    f.scroll=get("s-content").scrollTop;
    draw();get("s-line").scrollTop=line;revealTarget();
    if(info)status(info.replace(/重试$/,""),info.endsWith("重试"));
  }
  function display(f,push=false) {
    if(!f)return;
    suspend?.();silence();
    if(!root) {
      voice=preferredVoice();
      scrollY=window.scrollY;
      firstFocus=document.activeElement;
      root=document.createElement("dialog");
      root.id="study-card";root.setAttribute("aria-labelledby","s-word");
      root.oncancel=e=>{e.preventDefault();close();};
      root.onclose=e=>{if(e.target===root)close();};
      document.body.append(root);
      document.documentElement.classList.add("studying");
      root.showModal();
    }
    if(push && top()) {
      top().scroll=get("s-content").scrollTop;
      top().lineScroll=get("s-line").scrollTop;
      if(frames.length>=32)frames.splice(1,1);
    } else frames.pop();
    frames.push(f);
    draw(true);
    readWord(f,125);
    // Hydrate a first tap made while the local dictionary is still unpacking.
    if(f.word && !f.sound.ipa)Phones.ready.then(()=>{
      if(top()!==f || !root || f.tab || f.starred)return;
      const richer=analyze(f.source,f.start);
      if(!richer || (!richer.sound.ipa && !richer.meaning))return;
      if(!f.meaning){f.meaning=richer.meaning;f.pos=richer.pos;f.sense=richer.sense;}
      f.sound=richer.sound;f.ipa||=richer.ipa;
      redraw();
    }).catch(()=>{});
  }
  function close(restore=true) {
    silence();
    if(!root)return;
    const old=root;root=null;frames=[];
    old.close();old.remove();
    document.documentElement.classList.remove("studying");
    if(restore){
      firstFocus?.focus?.({preventScroll:true});
      window.scrollTo(0,scrollY);
      notifyClose?.();
    }
    firstFocus=null;
  }
  function openSaved(item) {
    if(item.type==="word")display(analyze(item,item.start,item));
    else display({source:item,word:"",scroll:0});
  }
  function select(target) {
    if(!target?.isConnected || !window.getSelection()?.isCollapsed)return;
    const start=+target.dataset.start,ex=target.closest(".s-example"),inside=target.closest("#study-card");
    const f=top(),rows=inside?f?.examples:origin?.row?.examples;
    const selected=inside?f.source:origin?.source;
    if(!selected || (!!inside!==!!root))return;
    const src=ex?exSource(selected.id,rows[+ex.dataset.example]):selected;
    if(!ex && f?.word && f.start===start){readWord();return;}
    display(analyze(src,start),!!inside && (!!ex||!f.word));
  }
  function touchUnit(f,b) {
    const idx=+b.dataset.unit;
    f.selected=idx;
    const list=f.bySound?f.sound.groups:f.sound.syllables;
    const unit=list[idx];
    for(const cell of get("s-content").querySelectorAll(".s-unit")){
      const i=+cell.firstElementChild.dataset.unit;
      cell.classList.toggle("active",i===idx);
      for(const part of cell.querySelectorAll("button"))part.setAttribute("aria-pressed",String(i===idx));
    }
    if(!f.bySound && list.length===1)return readWord();
    if(!unit.ipa){silence();status("这里不发音");return;}
    if(b.dataset.part==null && unit.sounds?.length>1)return audition({frame:f,sequence:unit.sounds,button:b,voice});
    const part=unit.sounds?.[Number(b.dataset.part||0)]||unit;
    audition({frame:f,unit:part,button:b,voice});
  }
  function action(b) {
    const act=b.dataset.study, f=top(),ex=b.closest(".s-example");
    if(act==="retry"){
      const job=repeat;
      if(job){
        Phones.retry().then(()=>{if(root && top()===f && f?.word && !f.sound.ipa){
          const refreshed=analyze(f.source,f.start);
          if(refreshed?.sound.ipa)display(refreshed);
        }}).catch(()=>{});
        audition(job);
      }
      return;
    }
    if(ex){
      const i=+ex.dataset.example, id=f?f.source.id:origin.row.id, e=(f?f.examples:origin.row.examples)[i];
      if(act==="star")return changeStar(exampleRecord(id,e),b);
      if(act==="hear-example")return audition({source:exSource(id,e),voice:f?voice:preferredVoice(),button:b});
      if(act==="ex-zh"){
        const show=b.getAttribute("aria-expanded")!=="true";
        if(f)show?f.shown.add(i):f.shown.delete(i);
        ex.outerHTML=example(e,i,id,show);return;
      }
    }
    if(!f)return;
    switch(act) {
      case "close":return close();
      case "source":return audition({source:f.source,voice,button:b});
      case "star":return changeStar(record(f),b);
      case "parent":
        silence();frames.pop();draw();get("s-line").scrollTop=top().lineScroll||0;return;
      case "word":return readWord();
      case "unit":return touchUnit(f,b);
      case "show":f.reveal=!f.reveal;redraw();return;
      case "practice":case "examples":
        silence();f.tab=f.tab===act?"":act;redraw();
        if(f.tab) {
          const section=get("s-content").querySelector('[aria-expanded="true"].s-disclose').parentNode;
          const box=get("s-content");
          const topGap=section.getBoundingClientRect().top-box.getBoundingClientRect().top;
          if(section.getBoundingClientRect().bottom>box.getBoundingClientRect().bottom)
            box.scrollTop+=topGap;
        }
        return;
      case "syllables":case "phones":silence();f.bySound=act==="phones";f.selected=-1;redraw();return;
      case "refresh":silence();f.group=(f.group+1)%f.groupCount;f.shown.clear();available(f);redraw();return;
    }
  }
  let press,drag;
  document.addEventListener("pointerdown",e=>{
    press={x:e.clientX,y:e.clientY,at:performance.now(),target:e.target.closest(".s-token"),bad:!e.isPrimary};
    if(!root||!e.isPrimary||!e.target.closest(".s-grip,.s-bar")||e.target.closest("button,select,label"))return;
    drag={y:e.clientY,id:e.pointerId,at:performance.now()};
    e.target.setPointerCapture(e.pointerId);
  },true);
  document.addEventListener("pointermove",e=>{
    if(press && Math.hypot(e.clientX-press.x,e.clientY-press.y)>8)press.bad=true;
    if(drag && root && drag.id===e.pointerId){
      drag.dy=Math.max(0,e.clientY-drag.y);
      get("s-sheet").style.transform="translateY("+drag.dy+"px)";
    }
  },true);
  function finish(e) {
    if(e.type==="pointercancel"&&press)press.bad=true;
    if(!drag||drag.id!==e.pointerId)return;
    const {dy,at}=drag;drag=null;
    if(!root)return;
    if(e.type!=="pointercancel" && (dy>85 || dy>32 && dy/(performance.now()-at)>.5))close();
    else get("s-sheet").style.transform="";
  }
  document.addEventListener("pointercancel",finish,true);
  document.addEventListener("pointerup",finish,true);
  document.addEventListener("keydown",e=>{
    if(e.target.matches(".s-token") && ["Enter"," "].includes(e.key)){e.preventDefault();select(e.target);}
  });
  document.addEventListener("click",e=>{
    const token=e.target.closest(".s-token"),b=e.target.closest("[data-study]");
    if(token){
      if(e.detail && press && (press.bad||press.target!==token||performance.now()-press.at>625))return;
      select(token);
    } else if(b)action(b);
  });
  document.addEventListener("change",e=>{
    if(e.target.id!=="s-voice" || !top())return;
    voice=e.target.value;
    if(repeat?.source)return audition({...repeat,voice});
    readWord();
  });
  window.Reader={words,example,icon,close,silence,openSaved,saved,references,
    set(row,scope,pause,after){origin=row?{row,source:sourceOf(row,scope)}:null;suspend=pause;notifyClose=after;},
    get active(){return !!root;}};
})();
