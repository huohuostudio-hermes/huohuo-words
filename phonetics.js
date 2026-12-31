/* Offline study resources. Only two fixed public requests, never a spelling,
 * selected occurrence or per-sound URL. Attribution is in phones/credits.html.
 * Dictionary and audio work independently. A missing map never invents sounds. */
(() => {
  "use strict";
  const spelling = word => word.toLowerCase().replace(/[’‘ʼ＇]/g,"'").replace(/[‑‐]/g,"-");
  const ipaKey = ipa => ipa.replace(/[\/\[\].\sː:]/g,"").replaceAll("ɹ","r").replaceAll("ɡ","g")
    .replaceAll("ɜr","ɝ").replaceAll("ər","ɚ").replace(/e(?!ɪ)/g,"ɛ");
  // The same comparison is used for pronunciation selection and audio reuse.
  // Primary stress is part of a reading, even when the vowels happen to match.
  const sameReading=(a,b)=>!!a && !!b && ipaKey(a)===ipaKey(b);
  const symbols = {
    AA:"ɑ",AE:"æ",AH:"ʌ",AO:"ɔ",AW:"aʊ",AY:"aɪ",B:"b",CH:"tʃ",D:"d",DH:"ð",
    EH:"ɛ",ER:"ɝ",EY:"eɪ",F:"f",G:"ɡ",HH:"h",IH:"ɪ",IY:"iː",JH:"dʒ",K:"k",
    L:"l",M:"m",N:"n",NG:"ŋ",OW:"oʊ",OY:"ɔɪ",P:"p",R:"ɹ",S:"s",SH:"ʃ",T:"t",
    TH:"θ",UH:"ʊ",UW:"uː",V:"v",W:"w",Y:"j",Z:"z",ZH:"ʒ",AX:"ə",AXR:"ɚ"
  };
  // Keep common units tappable while the larger index is still loading.
  const basics = new Map(Object.entries({
    bass:["B EY1 S|B AE1 S","名词","低音；鲈鱼"],read:["R IY1 D|R EH1 D","动词","读、阅读"],
    become:["B IH0 K AH1 M","动词","变成、变得"],cuts:["K AH1 T S","动词","切、剪","cut"],
    cut:["K AH1 T","动词","切、剪"],through:["TH R UW1","介词","穿过、通过"],
    mix:["M IH1 K S","名词","混合物、混音"],the:["DH AH0|DH AH1|DH IY0","冠词","特指已知的人或事物"],
    love:["L AH1 V","动词","喜爱"],i:["AY1","代词","我"],how:["HH AW1","副词","怎样、如何"],
    "don't":["D OW1 N T|D OW1 N","缩写","不、不要（do not）"],"i'm":["AY1 M|AH0 M","缩写","我是、我正在（I am）"],
    sounds:["S AW1 N D Z|S AW1 N Z","动词","听起来","sound"],warm:["W AO1 R M","形容词","温暖的"],
    caught:["K AO1 T|K AA1 T","动词","抓住了、捕获了","catch"],a:["AH0|EY1","冠词","一个"],
    every:["EH1 V R IY0|EH1 V ER0 IY0","限定词","每一"],day:["D EY1","名词","天、白天"],
    it:["IH1 T|IH0 T","代词","它、这件事"],yesterday:["Y EH1 S T ER0 D EY2|Y EH1 S T ER0 D IY0","副词","昨天"],
    "well-known":["W EH1 L N OW1 N","形容词","知名的"],"high-quality":["HH AY2 K W AA1 L AH0 T IY0","形容词","高质量的"],
    "guitar":["G IH0 T AA1 R","名词","吉他"],music:["M Y UW1 Z IH0 K","名词","音乐"],
    // Keep variant selection available even on the first tap, before the
    // compressed dictionary is ready. These are whole CMU variants, not
    // respellings for an operating-system voice.
    lead:["L EH1 D|L IY1 D","名词、动词或形容词","铅、带领或主要的"],
    live:["L AY1 V|L IH1 V","形容词或动词","现场的、生活"],
    wind:["W AY1 N D|W IH1 N D","动词或名词","缠绕、风"],
    record:["R AH0 K AO1 R D|R EH1 K ER0 D|R IH0 K AO1 R D","名词或动词","记录、唱片或录制"],
    close:["K L OW1 S|K L OW1 Z","形容词或动词","近的、关闭"],
    use:["Y UW1 S|Y UW1 Z","名词或动词","用途、使用"],
    minute:["M IH1 N AH0 T|M AY0 N UW1 T|M AY0 N Y UW1 T","名词或形容词","分钟、细微的"],
    content:["K AA1 N T EH0 N T|K AH0 N T EH1 N T","名词或形容词","内容、满意的"],
    turn:["T ER1 N","动词或名词","转动、转弯"],
    turns:["T ER1 N Z","动词或名词","转动、转弯","turn"],
    turned:["T ER1 N D","动词","转动、转弯","turn"],
    turning:["T ER1 N IH0 NG","动词或名词","转动、转弯","turn"],
    down:["D AW1 N","副词","向下"],up:["AH1 P","副词","向上"],
    cutting:["K AH1 T IH0 NG","动词","切、剪","cut"],
    am:["AE1 M","动词","是、处于","be"],are:["AA1 R|ER0","动词","是、处于","be"],
    is:["IH1 Z|IH0 Z","动词","是、处于","be"],be:["B IY1|B IY0","动词","是、成为"],
    "can't":["K AE1 N T","缩写","不能（cannot）"],"won't":["W OW1 N T","缩写","不会（will not）"],
    "it's":["IH1 T S|IH0 T S","缩写","it is 或 it has"],"you're":["Y UH1 R|Y UW1 R","缩写","你是、你们是（you are）"],
    "ice-cream":["AY1 S K R IY2 M","名词","冰淇淋"]
  }));

  // Everyday and music senses often precede rarer noun or technical senses.
  // Keep these separate from the CMU index so no pronunciation is overwritten.
  const everyday=new Map(Object.entries({
    "i'd":["缩写","I would 或 I had"],"i've":["缩写","I have"],"i'll":["缩写","I will"],
    "he's":["缩写","he is 或 he has"],"she's":["缩写","she is 或 she has"],
    "we're":["缩写","we are"],"they're":["缩写","they are"],"we'll":["缩写","we will"],
    "you've":["缩写","you have"],"you'll":["缩写","you will"],"what's":["缩写","what is 或 what has"],
    "isn't":["缩写","不是（is not）"],"wasn't":["缩写","过去不是（was not）"],
    "wouldn't":["缩写","不会、不愿意（would not）"],"couldn't":["缩写","不能（could not）"],
    "shouldn't":["缩写","不应该（should not）"],"doesn't":["缩写","不（does not）"],
    "didn't":["缩写","没有（did not）"],"aren't":["缩写","不是（are not）"],
    "adorable":["形容词","可爱的"],tough:["形容词","艰难的、坚韧的"],cooked:["形容词","煮熟的"],
    leave:["动词","离开、留下"],try:["动词","尝试、试着做"],open:["动词","打开"],
    fly:["动词","飞、乘飞机"],swift:["形容词","迅速的"],loud:["形容词","响亮的、大声的"],
    running:["动词","跑步、运行"],playing:["动词","玩、演奏"],perfect:["形容词","完美的"],
    walk:["动词","走路、散步"],swimming:["名词","游泳"],instrument:["名词","乐器、工具"],
    loudness:["名词","响度"],bassline:["名词","低音声部、贝斯线"],bassist:["名词","贝斯手"],
    groove:["名词","律动、凹槽"],basslines:["名词","低音声部、贝斯线"],
    headphones:["名词","耳机"],rhythm:["名词","节奏、韵律"],musical:["形容词","音乐的、悦耳的"],
    player:["名词","演奏者、播放器"],recording:["名词","录音、录制"],tune:["名词","曲调、旋律"],
    speaker:["名词","说话者、扬声器"],internet:["名词","互联网"],version:["名词","版本"],
    full:["形容词","满的、完整的"],quiet:["形容词","安静的、轻柔的"],close:["形容词","近的、亲密的"]
  }));
  let dictionary="", bank, pending;
  const clips = new Map(), urls = new Map();
  const decoder = new TextDecoder("utf-8",{fatal:true});
  async function resource(file,limit) {
    const abort = new AbortController(), timer = setTimeout(()=>abort.abort(),10000);
    try {
      const response = await fetch("phones/"+file+".bin",{credentials:"omit",redirect:"error",
        referrerPolicy:"no-referrer",signal:abort.signal});
      if (!response.ok) throw Error();
      const bytes=await response.arrayBuffer();
      if (bytes.byteLength > limit) throw Error();
      return bytes;
    } finally {clearTimeout(timer);}
  }
  async function loadIndex(){
    const data = await resource("dictionary",2500000);
    const stream = new Blob([data]).stream().pipeThrough(new DecompressionStream("gzip"));
    const index = await new Response(stream).text();
    if(!index.startsWith("HH-US-1\n") || !index.endsWith("\n"))throw Error();
    dictionary = index;
  }
  async function loadBank(){
    const data = await resource("samples",3000000);
    if(decoder.decode(new Uint8Array(data,0,8))!=="HH-AUD-1")throw Error();
    const n = new DataView(data).getUint32(8,true);
    if(n>16384)throw Error();
    const entries = Object.entries(JSON.parse(decoder.decode(new Uint8Array(data,12,n))));
    const audio = new Blob([data]);
    for (const [id,[offset,len]] of entries) {
      const start = 12+n+offset;
      if(!Number.isSafeInteger(offset)||offset<0||!Number.isSafeInteger(len)||len<=44||start+len>audio.size||
          decoder.decode(new Uint8Array(data,start,4))!=="RIFF")throw Error();
      clips.set(id,[start,start+len]);
    }
    bank = audio;
  }
  function prepare(){
    if(!pending) pending=Promise.allSettled([dictionary||loadIndex(),bank||loadBank()])
      .then(()=>({dictionary:!!dictionary, samples:!!bank})).finally(()=>{pending=null;});
    return pending;
  }
  function bytes(id) {
    const part=clips.get(id);
    return part && bank ? bank.slice(...part).arrayBuffer() : null;
  }
  function audio(id){
    if(!bank || !clips.has(id)) return "";
    if(!urls.has(id)) urls.set(id,URL.createObjectURL(bank.slice(...clips.get(id),"audio/wav")));
    return urls.get(id);
  }

  // One sorted string, binary search per lookup. Avoid a six-figure object graph.
  function entry(word){
    if(basics.has(word))return basics.get(word);
    let lo=8,hi=dictionary.length;
    while(lo<hi){
      const mid=(lo+hi)>>1;
      const start=dictionary.lastIndexOf("\n",mid-1)+1;
      const end=dictionary.indexOf("\n",mid);
      const row=dictionary.slice(start,end);
      const k=row.slice(0,row.indexOf("\t"));
      if(k===word)return row.split("\t").slice(1);
      if(k<word)lo=end+1;
      else hi=start;
    }
    return [];
  }
  function gloss(word){
    if(typeof word!=="string" || !word || word.length>96)return null;
    const key=spelling(word);
    const [,pos,meaning,lemma]=entry(key);
    const local=everyday.get(key);
    if(local)return {pos:local[0],meaning:local[1],...(lemma?{lemma}:{})};
    if(meaning)return {pos,meaning,...(lemma?{lemma}:{})};
    if(lemma){
      const base=everyday.get(lemma);
      if(base)return {pos:base[0],meaning:base[1],lemma};
      const [,p,m]=entry(lemma);
      if(m)return {pos:p,meaning:m,lemma};
    }
    return null;
  }

  // SpeakFlow Pronunciation.onsets and GraphemePhonemeMapper, adapted for DOM
  // runs. The dictionary supplies every phone. Rules only align those phones.
  const clusters=new Set(("BL BR DR DW FL FR GL GR KL KR KW PL PR SK SL SM SN SP ST SW SHR TR TW "+
    "THR THW SKR SKW SPL SPR STR BY FY KY MY PY VY HHY").split(" "));
  function sequence(variant){
    const phones=variant.split(" ").map(token=>{
      const code=token.replace(/[012]$/,"");
      const stress=code===token?null:Number(token.at(-1));
      const sound=token==="AH0"?"AX":token==="ER0"?"AXR":code;
      return {code,stress,sound,ipa:symbols[sound],token};
    });
    const starts=[];
    let prev=-1;
    for(let i=0;i<phones.length;i++){
      if(phones[i].stress===null)continue;
      let start=prev+1;
      while(prev>=0 && start<i){
        const part=phones.slice(start,i).map(p=>p.code);
        if((part.length===1 && part[0]!=="NG") || (part.length>1 && clusters.has(part.join(""))))break;
        start++;
      }
      starts.push({start,stress:phones[i].stress});
      prev=i;
    }
    const marks=new Map(starts.length>1?starts.map(s=>[s.start,["","ˈ","ˌ"][s.stress]]):[]);
    const ipa=phones.map((p,i)=>(marks.get(i)||"")+p.ipa).join("");
    return {phones,starts,ipa,variant};
  }

  const rules=new Map();
  const mapping={
    a:"AE EY AA AO AH EH IH",e:"EH IY AH IH ER",i:"IH AY IY AH",o:"AA AO OW AH UW UH",
    u:"AH UH UW Y+UW IH",y:"Y IY IH AY AH",b:"B",c:"K S SH",d:"D T JH",f:"F",g:"G JH ZH",
    h:"HH",j:"JH",k:"K",l:"L",m:"M",n:"N NG",p:"P",q:"K",r:"R ER",s:"S Z SH ZH",
    t:"T SH CH",v:"V",w:"W",x:"K+S G+Z Z K+SH",z:"Z",
    bb:"B",cc:"K K+S",ck:"K",dd:"D",ff:"F",gg:"G JH",ll:"L",mm:"M",nn:"N",pp:"P",
    rr:"R",ss:"S Z SH",tt:"T",zz:"Z",ch:"CH K SH",sh:"SH",th:"TH DH",ng:"NG",ph:"F",
    qu:"K+W K",wh:"W HH",tch:"CH",dg:"JH",gh:"F G",sc:"S",sch:"SH S+K",ti:"SH",ci:"SH",
    si:"SH ZH",ai:"EY EH",ay:"EY",aw:"AO",au:"AO AA",air:"EH+R",ee:"IY IH",ei:"IY EY AY",
    ey:"IY EY",eu:"Y+UW UW",ew:"UW Y+UW",ie:"IY AY EH",oa:"OW AO",oe:"OW UW",oi:"OY W+AY",
    oy:"OY",oo:"UW UH AH",ou:"AW AH UW OW UH AO AA",ow:"OW AW",ue:"UW Y+UW",ui:"UW IH",
    igh:"AY",eigh:"EY",augh:"AO",ough:"AH+F AO+F",er:"ER",ir:"ER",ur:"ER",or:"ER",
    ar:"ER",ear:"ER",our:"ER",eo:"IY EH",ea:"IY EH EY IH",le:"AH+L",al:"AH+L",el:"AH+L",
    ion:"AH+N",ed:"T",eau:"Y+UW OW"
  };
  for(const [letters,list] of Object.entries(mapping)){
    const first=letters[0];
    if(!rules.has(first))rules.set(first,[]);
    for(const value of list.split(" "))rules.get(first).push([letters,value.split("+")]);
  }

  function align(word,phones){
    if(!/^[a-z'-]{1,48}$/.test(word)||!phones.length)return [];
    const memo=new Map(),codes=phones.map(p=>p.code);
    function solve(i,j){
      if(i===word.length)return j===phones.length?{cost:0,path:[]}:null;
      const id=i*(phones.length+1)+j;
      if(memo.has(id))return memo.get(id);
      let best=null;
      function take(n,count,cost){
        const suffix=solve(i+n,j+count);
        if(!suffix)return;
        const total=cost+suffix.cost;
        if(!best||total<best.cost){
          best={cost:total,path:[{i,n,j,count},...suffix.path],ambiguous:suffix.ambiguous};
        }else if(total===best.cost && (n!==best.path[0].n||count!==best.path[0].count))best.ambiguous=true;
      }
      for(const [letters,seq] of rules.get(word[i])||[]){
        if(word.startsWith(letters,i) && seq.every((p,k)=>p===codes[j+k]))
          take(letters.length,seq.length,seq.length-1);
      }
      const tail=word.slice(i),before=word[i-1];
      if(tail.startsWith("n't")&&codes[j]==="AH"&&codes[j+1]==="N")take(1,2,1);
      if(tail.startsWith("one")&&codes[j]==="W"&&codes[j+1]==="AH")take(1,2,1);
      if(tail.startsWith("gu")&&codes[j]==="G")take(2,1,1);
      if(tail==="m"&&word.endsWith("thm")&&codes[j]==="AH"&&codes[j+1]==="M")take(1,2,1);
      if(before==="t"&&tail.startsWith("wo")&&codes[j]==="UW")take(2,1,1);
      if(((!i||before==="-")&&/^(kn|wr|gn|ps|pn)/.test(tail)) ||
        /^(e|es|ed|ely)($|-)/.test(tail) || (before==="m" && /^bs?$/.test(tail)) ||
        (i===1&&before==="r"&&word[i]==="h") || (before==="u"&&/^(ld|bt)/.test(tail)) ||
        (before==="a"&&tail.startsWith("lk")) || (before==="s"&&tail.startsWith("wer")) ||
        ((before==="s"||before==="f")&&tail.startsWith("ten")) ||
        (before==="v"&&tail.startsWith("ery")) || (before==="m"&&tail.startsWith("eth"))) take(1,0,2);
      if((before==="i"||before==="u")&&tail.startsWith("gh"))take(2,0,2);
      if(word[i]==="'"||word[i]==="-")take(1,0,0);
      memo.set(id,best);
      return best;
    }
    const best=solve(0,0);
    return best&&!best.ambiguous?best.path:[];
  }

  function describe(text,result){
    const {ipa,variant,phones,starts}=result;
    const word=spelling(text),path=align(word,phones);
    const data={ipa,variant,groups:[],syllables:[],sound:variant};
    if(!path.length||!starts.length)return data;
    // Respect a written compound boundary instead of moving a consonant
    // from one word to the onset of the next (ice-cream, well-known).
    for(const {i,j} of path){
      if(word[i]!=="-")continue;
      const next=phones.slice(0,j).filter(p=>p.stress!==null).length;
      if(!next || !starts[next])return data;
      starts[next].start=j;
    }
    if(starts.some(s=>path.some(g=>g.j<s.start&&s.start<g.j+g.count))) return data;
    data.syllables=starts.map(({start,stress},idx)=>{
      const unit=phones.slice(start,starts[idx+1]?.start);
      const variant=unit.map(p=>p.token).join(" ");
      return {text:"",stress,ipa:unit.map(p=>p.ipa).join(""),variant,
        sound:unit.length===1?unit[0].sound:variant};
    });
    let syllable=0;
    for(const {i,n,j,count} of path){
      if((count||word[i-1]==="-") && starts[syllable+1]?.start===j)syllable++;
      const letters=text.slice(i,i+n);
      const sounds=phones.slice(j,j+count).map(({ipa,sound,stress})=>({ipa,sound,stress:stress||0}));
      const group={letters,syllable,ipa:sounds.map(p=>p.ipa).join(""),
        sound:sounds.length===1?sounds[0].sound:"",sounds,
        stress:sounds.find(p=>p.stress)?.stress||0};
      if(!count)group.separator=/^['-]$/.test(spelling(letters));
      data.groups.push(group);
      if(word[i]!=="-")data.syllables[syllable].text+=letters;
    }
    return data;
  }

  function lookup(word,reading=""){
    if(typeof word!=="string" || !word || word.length>96)return null;
    const key=spelling(word);
    const [variants]=entry(key);
    const meanings=gloss(word);
    const options=variants?variants.split("|").map(sequence):[];
    const target=ipaKey(String(reading||""));
    let chosen=target ? options.find(r=>ipaKey(r.ipa)===target) : options[0];
    if(!chosen && target && !/[ˈˌ]/.test(target)){
      const matches=options.filter(r=>ipaKey(r.ipa).replace(/[ˈˌ]/g,"")===target);
      if(matches.length===1)chosen=matches[0];
    }
    if(!chosen)return meanings?{...meanings,ipa:"",groups:[],syllables:[],sound:""}:null;
    const info=describe(word,chosen);
    if(key==="bass")return {...info,pos:"名词",meaning:info.ipa==="beɪs"?"低音、贝斯":"鲈鱼"};
    return {...meanings,...info};
  }
  window.Phones={lookup,gloss,sameReading,audio,bytes,ready:prepare(),retry:prepare};
})();
