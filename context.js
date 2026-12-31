/* Offline, hand-authored word senses and examples. Everything stays in memory.
   Follow SpeakFlow's WordTarget: exact UTF-16 range in the original sentence.
   SentenceReading's short clause window keeps a neighbouring occurrence out. */
(() => {
  "use strict";
  const normalize = text => text.toLowerCase().replace(/[’‘ʼ＇]/g, "'").replace(/[‑‐]/g, "-");
  const tokens = text => Array.from(text.matchAll(/[\p{Script=Latin}0-9][\p{Script=Latin}\p{M}0-9]*(?:['’‘ʼ＇‑‐-][\p{Script=Latin}0-9][\p{Script=Latin}\p{M}0-9]*)*/gu),
    m => ({word:normalize(m[0]),start:m.index,end:m.index+m[0].length}));
  const split = /[.!?,;:。！？，；：…—–()（）]/;
  const joins = new Set(["but","while","whereas","although","and","yet","until","then","when","because","if","unless","though"]);
  const modal = new Set(("to can could must will would may might shall should do does did don't doesn't didn't please let's " +
    "can't won't shouldn't wouldn't couldn't mustn't").split(" "));
  const subject = new Set("i we you they he she it".split(" "));
  const det = new Set("the a an another my your his her our their this that these those its each every new old first last some".split(" "));
  const musical = new Set(("guitar bassline subwoofer speakers mix mixing drums drum kick treble chord band groove strings fret fretless amp track " +
    "solo synth vocal vocals riff instrument acoustic play plays played playing tone music song line clef octave frequency frequencies piano " +
    "singer sing voice baritone choir eq db hz khz sub compressor drummer speaker headphones sound sounds sounded sounding volume " +
    "record recorded recording microphone loud louder melody beat chorus mute muted rhythm verse notes punchy synths").split(" "));
  const fish = new Set(("fish fishing caught catch catching lake river hook bait pond angler lure trout smallmouth largemouth striped " +
    "fillet grill grilled sea tackle ocean swam swims swimming boat fried fresh tastes tasted ate menu").split(" "));
  const past = new Set(["yesterday","ago","previously","earlier","already"]);
  const usual = new Set(["usually","often","always","every","daily","regularly","sometimes","normally","tomorrow","tonight"]);
  const period = /\blast (?:night|week|month|year|summer|winter|spring|fall|monday|tuesday|wednesday|thursday|friday|saturday|sunday)\b/;
  const intervening = new Set("just already never ever often always usually really not yet".split(" "));
  const turnForm = /^turn(?:s|ed|ing)?$/;
  const direction = w=>w==="up"||w==="down";
  const turnLink = new Set(["before","after","as","since"]);
  const breakPair = new Set([...turnLink,..."to off around away toward towards slow slows slowed slowing".split(" ")]);
  const volume = new Set(("volume sound audio levels level music radio tv stereo speakers speaker monitors monitor headphones " +
    "vocals vocal bass treble drums snare kick guitar guitars piano synth amp amps microphone microphones mic mics mix track tracks gain").split(" "));
  const monitor = /^(?:headphones?|earbuds?|earphones?|headset|ears?|in-ears?|iems?|monitors?|mix|cans|cue|metronome|foldback)$/;
  const degree = /^(?:little|bit|touch|lot|notch)$/;
  const sessionTime = /^(?:(?:half ?way|midway|part ?way) (?:through|into)|at|during|before|after|for) (?:the |our )?(?:sound ?check|rehearsal|take|chorus|verse|session)\b/;
  // Click is a metronome cue only when the object and its immediate
  // complement support that use. A nearby music word is not sufficient.
  function clickLevel(object,tail,front) {
    const at=object.indexOf("click");
    if(at<0)return false;
    const rest=object.slice(at+1).join(" ");
    if(!/^(?:track(?: (?:level|volume))?|level|volume)?$/.test(rest))return false;
    if(object.slice(0,at).some(w=>/^(?:mouse|web|page|link|button|ad|double|single|keyboard)$/.test(w)))return false;
    // "a little in my ears" still modifies the same click, but don't
    // cross an unknown object such as "click rate" to find headphones.
    if(tail[0]==="just")tail=tail.slice(1);
    if(tail[0]==="a" && degree.test(tail[1]))tail=tail.slice(tail[2]==="more"?3:2);
    if(/^(?:slightly|gently|please)$/.test(tail[0]))tail=tail.slice(1);
    const monitorPhrase=words=>{
      if(!/^(?:in|on|for|through|inside|to)$/.test(words[0]))return false;
      for(const w of words.slice(1,6)){
        if(monitor.test(w))return true;
        if(!det.has(w) && !w.endsWith("'s") && !/^(?:left|right|own|stage|headphone|in-ear|drum|personal)$/.test(w))break;
      }
      return false;
    };
    const supported=words=>monitorPhrase(words) || sessionTime.test(words.slice(0,6).join(" "));
    return rest.startsWith("track") || object.includes("metronome") || supported(tail) || supported(front);
  }
  const arrivalTime = /^(?:(?:about|roughly|just|only|right|almost) )?(?:(?:half ?way|midway|part ?way) (?:through|into)|(?:\d+|one|two|three|five|ten|fifteen|twenty|thirty|an?|half an) (?:seconds?|minutes?|hours?) (?:into|before|after)|(?:in|near|at) the (?:beginning|start|middle|end) of|during|before|after)\b/;
  const arrivalOffset = /^(?:(?:very|really|too|quite|rather|pretty|fashionably|slightly|a little|a bit|as usual) |(?:(?:roughly|about|almost|just|nearly) )?(?:[a-z\d-]+|a few|half an|a couple of) (?:seconds?|minutes?|hours?|days?) )?(late|early)\b/;
  const proposal = new Set(("offer offers invitation invitations invite invites deal deals contract contracts proposal proposals request requests " +
    "job jobs opportunity opportunities chance role gig gigs position bid application audition promotion applicant applicants").split(" "));
  const paths = new Set("park alley woods yard field forest garden street plaza square market courtyard campus town lot lane playground".split(" "));
  const materials = new Set(("paper cardboard box tape rope wire cable cloth fabric plastic wood metal steel glass ice bread butter " +
    "leather foil rubber cake meat cheese stone").split(" "));
  const noises = new Set("mix noise chatter roar din silence fuzz static distortion".split(" "));
  // In "a minute pitch change", change is the noun. Never search beyond
  // the noun phrase for a convenient clue, e.g. "a minute to fix an error".
  const smallHead = /^(?:(?:detail|change|difference|adjustment|amount|variation|shift|movement|particle|fraction|tweak|trace|error|improvement|flaw|defect|deviation|discrepancy|distinction|imperfection|crack|scratch|gap|alteration|increase|decrease|delay|offset|fragment|fluctuation|misalignment|correction|vibration|speck|issue)s?|quantit(?:y|ies)|discrepancies|irregularit(?:y|ies)|inconsistenc(?:y|ies)|mismatch(?:es)?)$/;
  const smallModifier = new Set(("timing pitch phase level volume gain tuning frequency rhythmic tonal vocal tempo timing-related " +
    "speed time color colour pressure temperature surface structural manufacturing measurement design alignment " +
    "geometric chemical physical visual technical mechanical electrical optical sound balance amplitude dynamic " +
    "background control performance production audio recording input output processing calibration rounding").split(" "));
  const timeLead = new Set("a one 1 another each every last first next final whole single full per any this that same very half spare extra".split(" "));
  const timeTail = new Set(("ago later earlier long left more longer late early away remaining before after past by to until " +
    "of for in with from or at into as since between please hand hands mark marks timer timers passed passes went goes " +
    "took takes lasted lasts seemed felt was is has had can counts matters").split(" "));
  // Keep the noun phrase adjacent to the particle. A later prepositional
  // phrase or clause may name a completely different object.
  const nounEnd = new Set(("to at for from on by in into near over of with without as out after before during around through " +
    "under past behind about beside between across outside inside just again late early please too very").split(" "));
  function objectWords(words) {
    let end=0;
    while(end<words.length && end<6 && !nounEnd.has(words[end]) && !turnForm.test(words[end]) && !direction(words[end]))end++;
    return words.slice(0,end);
  }
  const leadParts = new Map([
    ["guitar","主音的，指主音吉他"],["guitarist","主音的，指主音吉他手"],
    ["synth","主奏的，指主奏合成器声部"],["synthesizer","主奏的，指主奏合成器声部"],
    ["synthesiser","主奏的，指主奏合成器声部"],
    ["vocal","主要的，指主唱声部"],["vocals","主要的，指主唱声部"],
    ["singer","领唱的，指主唱"],["vocalist","领唱的，指主唱"],
    ["melody","主要的，指主旋律"],["role","主要的，指主角"],
    ["actor","主要的，指男主角"],["actress","主要的，指女主角"]
  ]);
  // Only subgroups with enough authored examples to stand on their own.
  // The user's saved sense identifiers are broader, so keep those stable.
  const subgroups = new Map([
    ["lead.main",[["guitar",/\blead guitar(?:ist)?s?\b/],["vocal",/\blead vocals?\b/],
      ["synth",/\blead synth(?:esi[sz]er)?s?\b/]]],
    ["turn.down",[["click",/\bclick\b/],["gain",/\bgain\b/]]],
    ["turn.up",[["click",/\bclick\b/],["gain",/\bgain\b/]]],
    ["record.noun",[["best",/\b(?:world|new) record\b|\b(?:set|break|broke|holds|held) \w+ record\b/]]]
  ]);
  function usageOf(sense,phrase) {
    const parts=subgroups.get(sense);
    if (!parts) return "";
    const text=normalize(phrase);
    return sense+"."+(parts.find(([,pattern])=>pattern.test(text))?.[0]||"other");
  }
  const local = (lemma,ipa,pos,meaning,sense,note="",phrase="") => ({lemma,ipa,pos,meaning,sense,note,phrase});
  const dictionary = new Map();
  function entry(forms,lemma,pos,meaning,sense,note="") {
    for (const form of forms.split(" ")) dictionary.set(form,local(lemma,"",pos,meaning,sense,note));
  }
  entry("i","I","代词","我","i");
  entry("it","it","代词","它、这件事","it");
  entry("you","you","代词","你、你们","you");
  entry("we","we","代词","我们","we");
  entry("they","they","代词","他们、她们或它们","they");
  entry("my","my","限定词","我的","my");
  entry("your","your","限定词","你的、你们的","your");
  entry("our","our","限定词","我们的","our");
  entry("don't","do not","助动词缩写","不","dont","do not 的缩写，后接动词原形。");
  entry("doesn't","does not","助动词缩写","不","doesnt","后面的动词用原形。");
  entry("didn't","did not","助动词缩写","没有做","didnt","过去时间由 did 表示，后接动词原形。");
  entry("i'm","I am","缩写","我是、我正……","im","I 和 am 合起来说。");
  entry("you're","you are","缩写","你是、你正……","youre");
  entry("we're","we are","缩写","我们是、我们正……","were.are");
  entry("they're","they are","缩写","他们是、他们正……","they.are");
  entry("i'll","I will","缩写","我会……","ill");
  entry("i've","I have","缩写","我已经……","ive","常与过去分词一起表示已有的经历或结果。");
  entry("won't","will not","缩写","不会……","wont");
  entry("can't","cannot","缩写","不能、没法","cant");
  entry("let's","let us","缩写","咱们……吧","lets");
  entry("well-known","well-known","形容词","有名的","well-known","连字符把 well 和 known 连成一个形容词。");
  entry("high-quality","high-quality","形容词","高质量的","high-quality");
  entry("well-made","well-made","形容词","制作精良的","well-made");
  entry("part-time","part-time","形容词或副词","兼职的、非全日制的","part-time");
  entry("long-term","long-term","形容词","长期的","long-term");
  entry("noise-canceling noise-cancelling","noise-canceling","形容词","降噪的","noise-canceling");
  entry("rock-and-roll","rock-and-roll","名词","摇滚乐","rock-and-roll");
  entry("yesterday","yesterday","时间词","昨天","yesterday");
  entry("tomorrow","tomorrow","时间词","明天","tomorrow");
  entry("today","today","时间词","今天","today");
  entry("again","again","副词","再一次","again");
  entry("music","music","名词","音乐","music");
  entry("guitar guitars","guitar","名词","吉他","guitar");
  entry("piano pianos","piano","名词","钢琴","piano");
  entry("song songs","song","名词","歌曲","song");
  entry("singer singers","singer","名词","歌手","singer");
  entry("voice voices","voice","名词","嗓音、说话声","voice");
  entry("chatter","chatter","名词","嘈杂的交谈声","chatter");
  entry("crowd crowds","crowd","名词","人群","crowd");
  entry("studio studios","studio","名词","工作室、录音室","studio");
  entry("microphone microphones","microphone","名词","麦克风","microphone");
  entry("melody melodies","melody","名词","旋律","melody");
  entry("drum drums","drum","名词","鼓","drums");
  entry("headphones","headphones","名词","耳机","headphones");
  entry("acoustic","acoustic","形容词","原声的","acoustic");
  entry("loud","loud","形容词","响亮的","loud");
  entry("louder","loud","形容词 · 比较级","更响的","loud");
  entry("loudest","loud","形容词 · 最高级","最响的","loud");
  entry("quiet quieter quietest","quiet","形容词","安静的","quiet");
  entry("loudly","loudly","副词","大声地","loudly");
  entry("clearly","clearly","副词","清楚地","clearly");
  entry("slightly","slightly","副词","稍微","slightly");
  entry("boat boats","boat","名词","船","boat");
  entry("lake lakes","lake","名词","湖","lake");
  entry("river rivers","river","名词","河","river");
  entry("swim swam swims swimming","swim","动词","游泳、游动","swim");
  entry("copper","copper","名词","铜","copper");
  entry("blue","blue","形容词","蓝色的","blue");
  entry("under","under","介词","在……下面","under");
  entry("every","every","限定词","每一个","every");
  entry("day days","day","名词","天、日子","day");
  entry("everyday","everyday","形容词","日常的","everyday","连写的 everyday 用来修饰名词。");

  function inspect(sentence,spans,i) {
    const word = spans[i].word;
    let lo=i,hi=i+1;
    const boundary = k => split.test(sentence.slice(spans[k-1].end,spans[k].start));
    while (lo>0 && i-lo<9 && !boundary(lo) && !joins.has(spans[lo-1].word) && spans[lo-1].word!==word) lo--;
    while (hi<spans.length && hi-i<=9 && !boundary(hi) && !joins.has(spans[hi].word) && spans[hi].word!==word) hi++;
    const left=spans.slice(lo,i).map(t=>t.word),right=spans.slice(i+1,hi).map(t=>t.word);
    const prev=left.at(-1)||"",next=right[0]||"",localWords=[...left,...right];
    const has=(...words)=>words.some(w=>localWords.includes(w));
    const contains=set=>localWords.some(w=>set.has(w));
    const verb=modal.has(prev)||subject.has(prev)||/'(?:ll|d)$/.test(prev)||["often","always","usually","never","just","finally"].includes(prev)||
      (prev==="not"&&modal.has(left.at(-2)))||(left.at(-2)==="let"&&["me","us","him","her","them"].includes(prev));
    const noun=det.has(prev)||["on","in","of","vinyl","world"].includes(prev);
    const range=(index,length=1)=>({start:spans[index].start,end:spans[index+length-1].end});
    function phrase(index,length) {
      const r=range(index,length);
      return sentence.slice(r.start,r.end).replace(/\s+/g," ");
    }
    function mark(data,priority=1,index=i,length=1,meaning=data.meaning) {
      return {data,hint:{...range(index,length),meaning,priority}};
    }
    const simple = (...args)=>({data:local(...args)});
    const uncertain=note=>({data:{note}});
    if (word==="bass") {
      const fishCue=contains(fish),musicCue=contains(musical)||has("low-end","hear","heard","sings","warm","muddy")||(has("low")&&has("end"))||
        (left.some(w=>turnForm.test(w))&&has("up","down"));
      const swim=["swam","swims","swimming"].includes(next) || (["is","are","was","were"].includes(next)&&right[1]==="swimming");
      const action=det.has(prev)?left.at(-2):prev;
      const play=["play","plays","playing","played"].includes(action);
      const sing=["sing","sings","singing","sang"].includes(action);
      const low=["sound","sounds","sounded","frequency","frequencies","response"].includes(next)||
        (left.some(w=>turnForm.test(w))&&(direction(next)||direction(prev)||direction(left.at(-2))));
      if (swim || ["sea","striped","largemouth","smallmouth","grilled","fried"].includes(prev) ||
          ["caught","catch","catching","ordered","grilled","ate"].includes(action) || (fishCue&&!musicCue&&!play&&!sing&&!low))
        return mark(local("bass","bæs","名词","鲈鱼","bass.fish","指鱼时，元音和 cat 中的一样。"),3);
      const voice=sing||["singer","singers","voice","voices"].includes(next);
      const instrument=next==="guitar"||play;
      if (!voice&&!instrument&&!low&&(!musicCue||fishCue)) return uncertain("单看 bass 还不能确定是低音还是鲈鱼。");
      if (voice||!instrument&&!low&&has("choir","baritone","singer","sing")&&!has("guitar","amp"))
        return mark(local("bass","beɪs","名词","男低音","bass.voice"),3);
      if (instrument||!low&&has("play","plays","playing","played","strings","fretless","fret","amp","band"))
        return mark(local("bass","beɪs","名词","贝斯","bass.instrument","乐器名 bass 和 base 同音。"),3);
      return mark(local("bass","beɪs","名词","低音、低频声部","bass.low","这里指音乐里的低音，和 base 同音。"),3);
    }
    if (word==="read") {
      const core=left.filter(w=>!intervening.has(w)),aux=core.at(-1)||"";
      const inverted=subject.has(aux)?core.at(-2):"";
      const base=modal.has(aux)||aux.endsWith("'ll")||modal.has(inverted)||
        (!prev&&["it","this","these","that","the","me","aloud"].includes(next));
      const perfectAux=["have","has","had","haven't","hasn't","hadn't"];
      const perfect=perfectAux.includes(aux)||aux.endsWith("'ve")||
        perfectAux.includes(inverted)||(["he's","she's","it's"].includes(aux)&&!["by","aloud"].includes(next));
      const front=lo>0 && ["yesterday","earlier","previously"].includes(spans[lo-1].word) && /[,，]/.test(sentence.slice(spans[lo-1].end,spans[lo].start));
      const startsWithPeriod=lo>1&&/[,，]/.test(sentence.slice(spans[lo-1].end,spans[lo].start));
      const pastPeriod=period.test(spans.slice(startsWithPeriod?lo-2:lo,hi).map(t=>t.word).join(" "));
      const done=!base&&(perfect||front||pastPeriod||contains(past)||["he","she","it"].includes(aux));
      if (!base&&!done&&!contains(usual))
        return uncertain("read 的读音取决于时态，这里还不能确定，请听原句。");
      const score=next==="music"||right.includes("score")||right.join(" ").includes("sheet music");
      if (done) return mark(local("read","rɛd",perfect?"动词 · 过去分词":"动词 · 过去式",score?"读过乐谱":"读过、读了",score?"read.score.past":"read.past",
        perfect?"与 have、has 或 had 连用，读音和 red 相同。":"过去式拼写不变，读音和 red 相同。"),3);
      return mark(local("read","riːd",base?"动词 · 原形":"动词 · 现在时",score?"识谱、读谱":"阅读",score?"read.score":"read.present",
        base?"这里用动词原形，元音和 see 中的一样。":"这里用现在时，元音和 see 中的一样。"),3);
    }
    const cutIndex=word==="through"?i-1:i;
    if (((/^cut(?:s|ting)?$/.test(word)&&next==="through") || (word==="through"&&/^cut(?:s|ting)?$/.test(prev)))) {
      const form=spans[cutIndex].word, particle=word==="through";
      const ipa=particle?"θruː":form==="cuts"?"kʌts":form==="cutting"?"ˈkʌtɪŋ":"kʌt";
      const pos=particle?"介词":form==="cuts"?"动词 · 第三人称单数":form==="cutting"?"动词 · 现在分词":"动词";
      const objects=objectWords(spans.slice(cutIndex+2,hi).map(t=>t.word));
      const head=objects.findLastIndex(w=>paths.has(w)||materials.has(w)||noises.has(w));
      const target=objects[head];
      const collocation=phrase(cutIndex,head<0?2:3+head);
      const result=(meaning,sense,note)=>mark(local(particle?"through":"cut",ipa,pos,meaning,sense,note,collocation),6,cutIndex,2);
      if (paths.has(target))
        return result("抄近路穿过","cut.through.path","指为了少走些路而穿过某处。");
      if (materials.has(target))
        return result("切开、割穿","cut.through.slice","指刀刃等从一侧切到另一侧。");
      const before=spans.slice(Math.max(lo,cutIndex-3),cutIndex).map(t=>t.word);
      if (noises.has(target) || before.some(w=>["bass","guitar","snare","vocal","vocals","whistle","bell","siren","laugh","alarm","shout","clap","voice","sound"].includes(w)))
        return result(target==="mix"?"在混音中清楚地凸显出来":"在其他声音中清晰可辨","cut.through.audio",
          particle?"与 cut 连用，表示声音穿透背景声。":form==="cuts"?"主语是第三人称单数，所以 cut 加 s。":"形容某个声音很容易被听见。");
      if (before.some(w=>["knife","blade","saw","scissors"].includes(w)))
        return result("切开、割穿","cut.through.slice","指刀刃等从一侧切到另一侧。");
      return uncertain("还不能判断 cut through 在这里的意思，请结合原句。");
    }
    if (word==="cut"||word==="cuts"||word==="cutting") {
      if (has("cake","paper","bread","onion","hair","fabric","knife","slices"))
        return mark(local("cut","","动词","切、剪","cut.slice"));
      if (has("costs","price","prices","time","taxes","budget","spending"))
        return mark(local("cut","","动词","削减","cut.reduce"));
    }
    if (word==="mix") {
      if ((noun||["rough","final"].includes(prev)) && next!=="of" && (contains(musical)||has("bass","vocals","cuts","vocal","studio","master","snare","channel","guitars","muddy","reverb","punch","drum","levels","mono","stereo","rough","final")))
        return mark(local("mix","mɪks","名词","混音、混合后的整体声音","mix.audio","多条音轨调好音量、音色等之后听到的整体效果。"),2);
      if (verb||(!prev&&det.has(next))) return mark(local("mix","mɪks","动词",contains(musical)?"混音":"混合",contains(musical)?"mix.verb.audio":"mix.verb"));
      if (noun&&next==="of") return mark(local("mix","mɪks","名词","多种事物的组合","mix.combination"));
    }
    if (word==="rich"&&(contains(musical)||has("bass","saxophone","violin","cello","harmonies")))
      return mark(local("rich","","形容词","饱满、有层次的","rich.sound","形容声音有厚度，细节丰富。"),2);
    if (word==="muddy"&&(contains(musical)||has("bass","recording","snare")))
      return mark(local("muddy","","形容词","浑浊、不清晰的","muddy.sound","形容不同声音糊在一起，层次不分明。"),2);
    if (word==="whistle"&&(noun||has("hear","heard","noise","chatter")))
      return mark(local("whistle","","名词","哨声、口哨声","whistle.sound"),2);
    if (word==="snare"&&has("drum","cuts","mix","loud","beat","kick","play","sound","sounds","drums","turn","hits"))
      return mark(local("snare","","名词","军鼓","snare.drum","snare drum 常简称 snare。"),2);
    if (turnForm.test(word)||direction(word)) {
      // Resolve both taps from the same verb and its first particle. Do not
      // jump to a later turn or use the subject as evidence for the object.
      const particle=direction(word);
      const start=particle?lo+left.findLastIndex(w=>turnForm.test(w)):i;
      let end=start+1;
      while(end<hi && end-start<=7 && !direction(spans[end].word) && !turnForm.test(spans[end].word) && !breakPair.has(spans[end].word))end++;
      if (start>=lo && end<hi && end-start<=7 && direction(spans[end].word) && (!particle||end===i)) {
        const form=spans[start].word,up=spans[end].word==="up",length=end-start+1;
        const between=spans.slice(start+1,end).map(t=>t.word);
        const tail=spans.slice(end+1,hi).map(t=>t.word),edge=tail.findIndex(w=>turnLink.has(w));
        const after=edge<0?tail:tail.slice(0,Math.max(edge,1));
        const prior=spans.slice(lo,start).map(t=>t.word);
        const before=prior.slice(prior.findLastIndex(w=>turnLink.has(w))+1).filter(w=>!intervening.has(w)&&!w.endsWith("ly"));
        const aux=before.at(subject.has(before.at(-1))?-2:-1)||"";
        const passive=form==="turned" && !between.length && ["was","were","is","are","be","been","being","got"].includes(aux);
        const perfect=/^(?:have|has|had)(?:n't)?$|'(?:ve|s|d)$/.test(aux);
        const candidate=passive?before.slice(0,-1):between.length?between:after;
        const adverb=candidate.findIndex((w,j)=>/^(?:halfway|midway|partway|slightly|gently)$/.test(w) ||
          w==="a" && degree.test(candidate[j+1]));
        const obj=objectWords(adverb>0?candidate.slice(0,adverb):candidate);
        const complement=candidate.length>obj.length?candidate.slice(obj.length):after;
        let front=[];
        if(obj.includes("click") && lo>0 && /^\s*[,，]\s*$/.test(sentence.slice(spans[lo-1].end,spans[lo].start))){
          let from=lo-1;
          while(from>0 && lo-from<6 && !boundary(from) && !joins.has(spans[from-1].word))from--;
          front=spans.slice(from,lo).map(t=>t.word);
        }
        const click=clickLevel(obj,complement,front);
        const head=click?obj.length-1:obj.findLastIndex(w=>volume.has(w)||proposal.has(w)),target=obj[head];
        const ipa=({turn:"tɝn",turns:"tɝnz",turned:"tɝnd",turning:"ˈtɝnɪŋ",up:"ʌp",down:"daʊn"})[word];
        const pos=particle?"副词":form==="turns"?"动词 · 第三人称单数":form==="turning"?"动词 · 现在分词":
          form==="turned"?(passive||perfect?"动词 · 过去分词":"动词 · 过去式"):"动词";
        const result=(meaning,sense,note,extra=passive||between.length?0:head+1)=>
          mark(local(particle?word:"turn",ipa,pos,meaning,sense,note,phrase(start,length+extra)),5,start,length);
        if (!up && proposal.has(target))
          return result("拒绝、谢绝","turn.down.reject","turn down 表示不接受邀请、提议或机会。代词放中间，如 turn it down。");
        if (click){
          const take=result((up?"调高":"调低")+"节拍器音量",up?"turn.up":"turn.down",
            "这里的 click 指监听中用来跟拍的节拍声。");
          if(passive)take.data.phrase=phrase(lo,end-lo+1);
          return take;
        }
        if (volume.has(target)) {
          const what=/^monitors?$/.test(target)?"监听音量":/^vocals?$/.test(target)?"人声音量":
            target==="bass"?"低音":target==="treble"?"高音":target==="gain"?"增益":"音量";
          const take=result((up?"调大":"调小")+what,up?"turn.up":"turn.down",
            "说调节音量时，代词 it 放在 turn 和 "+(up?"up":"down")+" 之间。");
          // A mouse click sound has a volume too. Reuse the object decision
          // instead of reclassifying the phrase from a stray word like click.
          take.data.usage=take.data.sense+(target==="gain"?".gain":".other");
          return take;
        }
        if (up && !between.length && !passive) {
          const timing=after.slice(0,6),offset=arrivalOffset.exec(timing.join(" "));
          if (offset?.[1]==="late")
            return result("到场，这里指迟到","turn.up.arrive","turn up 是到场，late 表示晚了。",timing.indexOf("late")+1);
          if (offset?.[1]==="early" || arrivalTime.test(tail.slice(0,7).join(" ")) ||
              ["at","for","on","in","to","before","after","without","unexpectedly","eventually","unannounced","again","today","yesterday","tomorrow"].includes(after[0]) ||
              /^(?:(?:just|right) )?(?:on|in) time\b/.test(timing.join(" ")) ||
              (!after.length && start>lo && (form==="turned"||form==="turns"||subject.has(spans[start-1].word))))
            return result("出现、到场","turn.up.arrive","这里的 turn up 表示到场，后面可以接时间或地点。");
        }
        return uncertain("还不能判断 turn "+(up?"up":"down")+" 在这里的意思，请结合原句。");
      }
    }
    if ((/^(?:stand|stands|standing|stood)$/.test(word)&&next==="out")||(word==="out"&&/^(?:stand|stands|standing|stood)$/.test(prev))) {
      const start=word==="out"?i-1:i;
      return mark(local(word==="out"?"out":"stand","",word==="out"?"副词":"动词","格外突出、引人注意","stand.out","",phrase(start,2)),5,start,2);
    }
    if ((/^listen(?:s|ed|ing)?$/.test(word)&&next==="to")||(word==="to"&&/^listen(?:s|ed|ing)?$/.test(prev))) {
      const start=word==="to"?i-1:i;
      return mark(local(word==="to"?"to":"listen","",word==="to"?"介词":"动词","听、留心听","listen.to","listen 后面接所听的内容时要加 to。",phrase(start,2)),4,start,2);
    }
    if ((/^figure(?:s|d)?$/.test(word)&&next==="out")||(word==="out"&&/^figure(?:s|d)?$/.test(prev))) {
      const start=word==="out"?i-1:i;
      return mark(local(word==="out"?"out":"figure","",word==="out"?"副词":"动词","想明白、弄清楚","figure.out","",phrase(start,2)),5,start,2);
    }
    if (word==="love"||word==="loves"||word==="loved"||word==="how") {
      if ((word==="how"&&["love","loved","loves"].includes(prev))||(next==="how"&&word!=="how")) {
        const start=word==="how"?i-1:i, expression=phrase(start,2);
        return mark(local(word==="how"?"how":"love",word==="how"?"haʊ":"",word==="how"?"副词":"动词",
          word==="how"?"……的方式、样子":"很喜欢","love.how",
          "how 引出让人喜欢的具体表现，这里不用提问。",expression),4,start,2,"特别喜欢某件事表现出来的样子");
      }
      if (word!=="how"&&(verb||word==="loves")) return simple("love","","动词","喜欢、喜爱","love");
    }
    if ((/^slow(?:s|ed|ing)?$/.test(word)&&next==="down") || (word==="down"&&/^slow(?:s|ed|ing)?$/.test(prev))) {
      const start=word==="down"?i-1:i;
      return mark(local(word==="down"?"down":"slow","",word==="down"?"副词":"动词","放慢速度","slow.down","slow 和 down 合起来理解。",phrase(start,2)),5,start,2);
    }
    if ((word==="every"&&next==="day")||(word==="day"&&prev==="every")) {
      const start=word==="day"?i-1:i;
      return mark(local(word,"",word==="day"?"名词":"限定词","每天","every.day","分开写的 every day 表示频率。",phrase(start,2)),2,start,2);
    }
    if (["become","becomes","becoming","became"].includes(word)) {
      const adjective=["clear","easier","harder","clearer","quiet","louder","difficult","popular","famous","stronger","better","common","normal","normalized","important","comfortable","close","silent","more","less","too","cold","warm","familiar","friends"].includes(next);
      const title=next==="a"||next==="an"||next==="the";
      return mark(local("become",word==="become"?"bɪˈkʌm":"","动词",title?"成为":adjective?"变得":"变成、成为",title?"become.role":"become",
        title?"become 后接名词，表示身份的变化。":"become 表示逐渐或开始进入某种状态。"),2);
    }
    if (word==="the") return simple("the","","定冠词","特指后面的人或事物","the");
    if ((word==="a"||word==="an")&&next) return simple(word,"","不定冠词",["bass","fish"].includes(next)&&contains(fish)?"一条":"一个、一种","article."+word);
    if (["sound","sounds","sounded"].includes(word)&&(!noun||prev==="that"||prev==="this")&&
      (verb||word!=="sound"||prev==="bass"||prev==="voice")&&next&&!["of","from","in","on","at","to"].includes(next))
      return mark(local("sound","","系动词","听起来","sound.seem","后面可以用形容词说明听感。"));
    if (word==="warm"||word==="warmer") {
      if (contains(musical)||has("bass","tone","guitars","vocal")) return mark(local("warm","","形容词","温暖柔和的","warm.sound","形容音色圆润、听起来不刺耳。"),2);
      if (has("weather","water","room","hands","tea","milk","sun","coat","morning")) return simple("warm","","形容词","温暖的","warm");
    }
    if (["catch","caught","catches","catching"].includes(word)&&has("fish","bass","trout","salmon","carp"))
      return mark(local("catch",word==="caught"?"kɔt":"",word==="caught"?"动词 · 过去式":"动词","捕到、钓到","catch.fish"));
    if (word==="key" && has("pocket","door","house","copper","lock","car","spare","lost"))
      return mark(local("key","","名词","钥匙","key.door"),2);
    if (word==="key" && has("song","sing","scale","major","minor","chord","melody"))
      return mark(local("key","","名词","调、调性","key.music"),2);
    if (word==="left"&&subject.has(prev)&&!has("for","early","late")&&(det.has(next)||["it","them"].includes(next)))
      return mark(local("leave","","动词 · 过去式","把……留下、放在某处","left.object"),2);
    if (word==="speaker"&&has("blue","sound","wireless","loud","plug","turn","bluetooth","bass","desk","left","right","music"))
      return mark(local("speaker","","名词","音箱、扬声器","speaker.audio"),2);
    if (word==="line"&&has("last","first","read","sing","verse","poem","song","repeat","say"))
      return mark(local("line","","名词","一行文字、一句歌词或台词","line.words"));
    if (["play","played","plays","playing"].includes(word)&&has("piano","bass","guitar","drums","violin","flute","cello","saxophone"))
      return mark(local("play","","动词","演奏","play.instrument"));
    if (word==="track"&&contains(musical)) return mark(local("track","","名词","音轨","track.audio"));
    if (word==="vocals"||word==="vocal"&&contains(musical)) return mark(local("vocal","","名词","人声、演唱声部","vocals"));
    if (word==="chorus"&&(contains(musical)||has("last","next","repeat","again","practice","second","first","louder","sing")))
      return mark(local("chorus","","名词","副歌","chorus","歌曲里反复出现的核心段落。"));
    if (word==="beat"&&contains(musical)) return mark(local("beat","","名词","节拍","beat"));
    if (word==="noise"&&has("cut","cuts","music","traffic","loud","background","ambient","heard","hear","voice","block","blocks","street","outside","ignore"))
      return mark(local("noise","","名词","噪声、嘈杂声","noise"));
    if ((word==="hear"||word==="heard"||word==="hearing")&&has("bass","voice","music","noise","bell","sound","drums","guitar","it","me","you","anything","clearly"))
      return mark(local("hear","","动词","听见","hear"));
    // Further common heteronyms from SpeakFlow's SentenceReading. Skip conflicting evidence.
    if (word==="live") {
      const show=["music","performance","show","stream","broadcast","concert","recording","session","audience","band","album","set","feed","sound","events","video","version","vocals","drums","radio","news","coverage"].includes(next);
      const stage=["go","goes","going","went","perform","performs","performed","playing","plays","played","sing","sings","play","recorded","watch","stream","streams","streaming","broadcast","broadcasts","is","are","was","were","it's","we're","they're","i'm"].includes(prev);
      if (show||stage) return mark(local(word,"laɪv",show?"形容词":"副词","现场的、实况的","live.show"),3);
      if (verb||["with","alone","together","near","abroad","there","in","here"].includes(next)) return mark(local(word,"lɪv","动词","生活、居住","live.home"),3);
    }
    if (word==="lead") {
      const part=leadParts.get(next)||leadParts.get(next.replace(/s$/,""));
      if (part) return mark(local(word,"liːd","形容词",part,"lead.main","这里的 lead 修饰后面的名词。",phrase(i,2)),3);
      const madeOf=["of","from"].includes(prev) && left.slice(-4,-1).some(w=>["made","piece","sheet","amount","traces","levels","full"].includes(w));
      const substance=["paint","pipe","pipes","poisoning","bullet","bullets","weight","weights","ore","dust","metal"].includes(next) ||
        ["contain","contains","containing","contained","pencil","toxic","pure","molten"].includes(prev) ||
        (["in","from"].includes(next) && right.slice(1,4).some(w=>["paint","pipes","pipe","water","soil","gasoline"].includes(w))) ||
        (next==="is" && right.slice(1,5).some(w=>["metal","toxic","poisonous"].includes(w)));
      if (madeOf||substance) return mark(local(word,"lɛd","名词","铅","lead.metal"),3);
      if (verb||det.has(next)||["us","me","them","him","her","you"].includes(next))
        return mark(local(word,"liːd","动词","带领","lead.guide"),3);
      return uncertain("lead 的读音和意思要结合用法判断，请听原句。");
    }
    if (word==="wind") {
      if (verb||["it","them","up","around"].includes(next)||det.has(next)) return mark(local(word,"waɪnd","动词","缠绕、上弦","wind.turn"),3);
      if (noun||has("strong","blowing","blew","storm","breeze","cold")) return mark(local(word,"wɪnd","名词","风","wind.air"),3);
    }
    if (word==="record") {
      const best=prev==="world" || prev==="new"&&next==="for" || (noun && ["set","break","broke","holds","held"].includes(left.at(prev==="new"?-3:-2)));
      if (best) return mark(local(word,"ˈrɛkərd","名词","纪录、最好成绩","record.noun","",prev==="world"||prev==="new"?phrase(i-1,2):phrase(i-2,3)),3);
      if (next==="of") return mark(local(word,"ˈrɛkərd","名词","记录","record.noun"),3);
      if (verb||(!prev&&(det.has(next)||["it","me","us","them"].includes(next)))) return mark(local(word,"rɪˈkɔrd","动词","录制、记录","record.verb"),3);
      if (["deal","label","company","store","shop","player"].includes(next))
        return mark(local(word,"ˈrɛkərd","名词","唱片","record.music","",phrase(i,2)),3);
      if ((noun||prev==="favorite")&&has("vinyl","play","album","turntable","needle","player","studio","song","guitar","favorite")) return mark(local(word,"ˈrɛkərd","名词","唱片","record.music"),3);
      if (noun) return mark(local(word,"ˈrɛkərd","名词","记录、纪录","record.noun"),3);
      return uncertain("record 作名词和动词时重音不同，请听原句。");
    }
    if (word==="close") {
      if (next==="to"||["very","too","how","so","quite","stay","is","are","get"].includes(prev))
        return mark(local(word,"kloʊs","形容词","近的、接近的","close.near"),3);
      if (verb||(!prev&&det.has(next))) return mark(local(word,"kloʊz","动词","关闭","close.shut"),3);
    }
    if (word==="use") {
      if (verb||(!prev&&det.has(next))) return mark(local(word,"juːz","动词","使用","use.verb"),3);
      if (noun||next==="of"||prev==="main") return mark(local(word,"juːs","名词","用途、使用","use.noun"),3);
    }
    if (word==="minute") {
      let head=0;
      while(head<2 && smallModifier.has(right[head]))head++;
      if (smallHead.test(right[head]||"") && !["one","1"].includes(prev))
        return mark(local(word,"maɪˈnuːt","形容词","极微小的","minute.tiny",
          "这里的 minute 修饰 "+phrase(i+1,head+1)+"，重音在第二个音节。",phrase(i,head+2)),3);
      const duration=left.slice(-4,-1).some(w=>/^(?:spend|spent|waste|wasted|save|saved|took|take|takes|give|gave|need|needed|wait|waited)$/.test(w));
      if (timeLead.has(prev) && (!next || timeTail.has(next) || duration && /ing$/.test(next)) ||
          ["ago","later","long","hand","hands","mark","marks"].includes(next) ||
          ["one","1"].includes(prev) && !smallHead.test(right[head]||""))
        return mark(local(word,"ˈmɪnət","名词","分钟","minute.time","这里是时间单位，重音在第一个音节。"),3);
      return uncertain("minute 作时间单位和形容词时读音不同，请听原句。");
    }
    if (word==="content") {
      if (next==="with"||prev==="quite") return mark(local(word,"kənˈtɛnt","形容词","满意的","content.happy"),3);
      if (noun||has("video","create","online","digital","creator")) return mark(local(word,"ˈkɑntɛnt","名词","内容","content.media"),3);
    }
    if (["live","wind","close","use","content"].includes(word))
      return uncertain(word+" 有不同读音，这里还不能确定，请听原句。");
    const data=dictionary.get(word);
    return data ? {data:{...data}} : {data:{}};
  }

  function analyze(sentence,start,end) {
    if (typeof sentence!=="string"||!Number.isSafeInteger(start)||!Number.isSafeInteger(end)||start<0||end<=start||end>sentence.length) return {};
    const spans=tokens(sentence), index=spans.findIndex(t=>t.start===start&&t.end===end);
    if (index<0) return {};
    const data=inspect(sentence,spans,index).data;
    const usage=data.usage || usageOf(data.sense,data.phrase);
    return usage ? {...data,usage} : data;
  }
  // Resolve the speech hints in a single tokenization, including repeated
  // words in a long selection. No source text is retained between calls.
  function readings(sentence) {
    const spans=tokens(sentence),map=new Map();
    for(const [index,t] of spans.entries()){
      if(!/^(?:lead|read|bass|minute)$/.test(t.word))continue;
      const {ipa}=inspect(sentence,spans,index).data;
      if(ipa)map.set(t.start,{end:t.end,ipa});
    }
    return map;
  }
  function hint(sentence) {
    if (typeof sentence!=="string") return null;
    const spans=tokens(sentence);
    if (spans.length<3) return null;
    let best,target;
    for (let i=0;i<spans.length;i++) {
      const h=inspect(sentence,spans,i).hint;
      if (h && (h.start!==spans[0].start||h.end!==spans.at(-1).end) && (!best||h.priority>best.priority)) {
        best=h;target=spans[i];
      }
      if (best?.priority===6) break;
    }
    if (!best)return null;
    const clue={start:best.start,end:best.end,meaning:best.meaning};
    // A single gloss under two different readings is misleading. Keep the
    // original primary clue and pair it only with the same spelling in situ.
    if(best.priority===3 && target.start===best.start && target.end===best.end){
      for(let i=0;i<spans.length;i++){
        if(spans[i].word!==target.word || spans[i].start<=target.start)continue;
        const h=inspect(sentence,spans,i).hint;
        if(!h || h.meaning===best.meaning || h.start!==spans[i].start || h.end!==spans[i].end)continue;
        clue.contrast={start:h.start,end:h.end,meaning:h.meaning};
        break;
      }
    }
    return clue;
  }
  // Each row is written for one meaning. Unverified translations and unrelated
  // senses are never used as fillers. Keep a spare when the source is a row.
  const bank = new Map();
  function group(sense,...rows) {
    bank.set(sense,rows.map(row=>{
      const [sentence,translation]=row.split("|");
      return {sentence,translation};
    }));
  }
  group("bass.low",
    "The bass sounds rich on these headphones.|用这副耳机听，低音很饱满。",
    "Could you turn the bass down a little?|能把低音调小一点吗？",
    "The bass gets louder in the chorus.|到了副歌，低音就更响了。",
    "I can hear the bass through the wall.|我隔着墙都能听到低音。",
    "The drums leave room for the bass.|鼓声给低音留出了空间。",
    "The bass sounds muddy in my car.|在我车里听，低音有点浑浊。",
    "The bass sits nicely in this mix.|这版混音里的低音恰到好处。");
  group("bass.instrument",
    "Who plays bass in your band?|你们乐队谁弹贝斯？",
    "I’m learning to play bass at home.|我正在家学弹贝斯。",
    "She plugged her bass into the amp.|她把贝斯接到了音箱上。",
    "He played bass on our first album.|他在我们的第一张专辑里弹贝斯。");
  group("bass.voice",
    "My uncle sings bass in the choir.|我叔叔在合唱团唱男低音。",
    "The bass singer takes the last verse.|最后一段由男低音歌手来唱。",
    "Our choir needs another bass.|我们的合唱团还需要一名男低音。",
    "Do you sing bass or tenor?|你唱男低音还是男高音？");
  group("bass.fish",
    "We caught a bass before breakfast.|我们在早饭前钓到了一条鲈鱼。",
    "A bass swam under our boat.|一条鲈鱼游到了我们的船底下。",
    "They serve grilled sea bass here.|这里有烤海鲈鱼。",
    "The lake is full of bass.|湖里有很多鲈鱼。",
    "My first catch was a striped bass.|我钓到的第一条鱼是条条纹鲈。",
    "A small bass took the bait.|一条小鲈鱼上钩了。",
    "We went fishing for bass at dawn.|我们天刚亮就去钓鲈鱼了。");
  group("cut.through.audio",
    "Her voice cuts through the noise.|一片嘈杂中，她的声音依然清晰。",
    "That guitar really cuts through the mix.|那把吉他在混音里特别突出。",
    "A whistle cuts through the chatter.|人们正说着话，一声哨响格外清楚。",
    "The snare cuts through without sounding harsh.|军鼓声很突出，却不刺耳。",
    "One laugh cuts through the crowd noise.|人群的喧闹声中，一声笑格外清晰。",
    "His voice cuts through even on small speakers.|即使用小音箱，他的声音也很突出。",
    "A bell cuts through the morning traffic noise.|清晨的车流声中传来清晰的铃声。");
  group("cut.through.slice",
    "This knife cuts through butter with ease.|这把刀切黄油很轻松。",
    "The blade cuts through thick paper.|这刀片能割透厚纸。",
    "These scissors cut through fabric cleanly.|这把剪刀能把布料剪得很整齐。",
    "The saw cuts through wood in seconds.|这把锯几秒钟就能锯断木头。");
  group("cut.through.path",
    "We cut through the park after school.|放学后我们抄近路穿过公园。",
    "She cuts through the alley every morning.|她每天早上都抄近路穿过小巷。",
    "Let’s cut through the woods.|咱们抄近路穿过树林吧。",
    "The shortcut cuts through a field.|这条近路穿过一片田地。");
  group("cut.slice",
    "She cuts the cake into six pieces.|她把蛋糕切成六块。",
    "He cuts his own hair.|他自己给自己剪头发。",
    "This knife cuts bread well.|这把刀切面包很好用。",
    "I cut the paper in half.|我把纸剪成了两半。");
  group("cut.reduce",
    "This trick cuts prep time in half.|这个小窍门能让准备时间减半。",
    "We need to cut costs this month.|我们这个月得削减开支。",
    "The store cuts prices every Friday.|这家店每周五都降价。",
    "They cut the budget again.|他们又削减了预算。");
  group("mix.audio",
    "Her voice sits perfectly in the mix.|她的人声在混音里恰到好处。",
    "Can you send me the rough mix?|能把粗混版发给我吗？",
    "The drums sound closer in this mix.|这版混音里的鼓听起来更靠前。",
    "We checked the mix on small speakers.|我们用小音箱检查了混音效果。",
    "The guitar gets lost in the mix.|吉他声在混音里被淹没了。",
    "I kept the final mix in stereo.|我把最终混音保留为立体声。",
    "The bass feels right in the new mix.|新版混音里的低音感觉正好。");
  group("mix.verb",
    "Mix the flour with the sugar.|把面粉和糖混在一起。",
    "I mix blue and yellow to make green.|我把蓝色和黄色调成绿色。",
    "You can mix the two sauces.|你可以把这两种酱拌在一起。",
    "Mix the eggs in a separate bowl.|另拿一个碗把鸡蛋搅匀。");
  group("mix.verb.audio",
    "I mix music on headphones.|我戴着耳机做混音。",
    "Could you mix this track for me?|能帮我混一下这首曲子吗？",
    "We mix the drums first.|我们先给鼓做混音。",
    "I’ll mix your song tomorrow.|我明天给你的歌做混音。");
  group("mix.combination",
    "The crowd was a mix of ages.|人群里各个年龄段的人都有。",
    "It’s a mix of sweet and salty.|它吃起来又甜又咸。",
    "Try a mix of fresh herbs.|试试把几种新鲜香草搭配在一起。",
    "I felt a mix of joy and relief.|我既高兴又松了口气。");
  group("read.present",
    "I read a few pages every morning.|我每天早上读几页书。",
    "We usually read the comments together.|我们通常一起看评论。",
    "I often read aloud to my daughter.|我常常读书给女儿听。",
    "Do you read on the train?|你在火车上看书吗？",
    "I always read the last line twice.|最后一行我总会读两遍。",
    "Can you read this out loud?|你能把这个念出来吗？",
    "I’ll read the instructions first.|我会先看说明。");
  group("read.past",
    "I read your message last night.|我昨晚看了你的消息。",
    "She read the story aloud yesterday.|她昨天把故事念了出来。",
    "We read that book years ago.|我们很多年前就读过那本书了。",
    "I’ve already read the comments.|我已经看过评论了。",
    "I read that interview last week.|我上周读了那篇访谈。",
    "Have you read her new book?|你读过她的新书吗？",
    "He read the letter earlier.|他之前读过这封信。");
  group("read.score",
    "Can you read music?|你会识谱吗？",
    "I learned to read sheet music at school.|我在学校学会了看乐谱。",
    "We read the score together every week.|我们每周一起读谱。",
    "I’ll read the score before rehearsal.|我会在排练前先读谱。");
  group("read.score.past",
    "We read the score together yesterday.|昨天我们一起读了谱。",
    "I read the full score last week.|我上周看过总谱了。",
    "She read the score twice last night.|她昨晚把乐谱读了两遍。",
    "I’ve already read the score for the new piece.|新曲子的谱子我已经看过了。");
  group("every.day",
    "I walk to work every day.|我每天步行上班。",
    "We practice the chorus every day.|我们每天都练副歌。",
    "Do you cook every day?|你每天做饭吗？",
    "I learn something new every day.|我每天都会学到新东西。");
  group("love.how",
    "I love how you tell that story.|我很喜欢你讲那个故事的方式。",
    "I love how quiet it gets at night.|我喜欢这里到了晚上那份安静。",
    "We love how the drums come in.|我们很喜欢鼓进来的方式。",
    "I love how the light fills this room.|我喜欢阳光洒满这间屋子的样子。",
    "I love how easy this is to use.|我特别喜欢它这么好上手。",
    "I love how your voice sounds here.|我很喜欢你在这里的音色。",
    "They love how the song ends.|他们很喜欢这首歌的结尾。");
  group("love",
    "I love this song.|我喜欢这首歌。",
    "We love walking by the river.|我们很喜欢在河边散步。",
    "They love your new guitar.|他们很喜欢你的新吉他。",
    "She loves playing the piano.|她很喜欢弹钢琴。");
  group("slow.down",
    "Please slow down a little.|请稍微慢一点。",
    "We slow down before the last chorus.|我们在最后一段副歌之前放慢速度。",
    "Can you slow down near the school?|到学校附近能慢点开吗？",
    "I need to slow down this week.|这周我得放慢点节奏。");
  group("become",
    "It’s become easier with practice.|练得多了，这事就变容易了。",
    "The words become clearer the second time.|第二遍听，字词就清楚多了。",
    "When did this become so popular?|这个是什么时候这么流行的？",
    "The streets become quiet after ten.|十点过后，街道就安静了。",
    "These songs become familiar pretty quickly.|这些歌很快就会听熟。",
    "It can become too loud in here.|这里有时会变得太吵。",
    "Small changes become more obvious on headphones.|戴上耳机，细微的变化会更明显。");
  group("become.role",
    "She wants to become a teacher.|她想成为老师。",
    "How did you become a singer?|你是怎么成为歌手的？",
    "He’s become the face of the team.|他已经成了团队的代表人物。",
    "It might become a habit.|这可能会成为一种习惯。");
  group("sound.seem",
    "That sounds like a good idea.|听起来是个好主意。",
    "Your guitar sounds different today.|你的吉他今天听起来不一样。",
    "It sounds better in this room.|在这个房间里听起来更好。",
    "The piano sounds a little soft.|钢琴听起来有点轻。");
  group("warm.sound",
    "Her voice sounds warm and gentle.|她的声音听起来温暖柔和。",
    "I love the warm tone of this piano.|我很喜欢这架钢琴温暖的音色。",
    "The guitar sounds warm on this recording.|这段录音里的吉他听起来很温暖。",
    "Those speakers have a warm sound.|那对音箱的声音很温暖。");
  group("warm",
    "The water is still warm.|水还是温的。",
    "It’s a warm morning.|今天早晨很暖和。",
    "This coat keeps me warm.|这件外套让我很暖和。",
    "The room feels warm now.|屋里现在感觉暖和了。");
  group("catch.fish",
    "We caught two fish today.|我们今天钓到了两条鱼。",
    "She caught a trout in the river.|她在河里钓到了一条鳟鱼。",
    "Who caught the biggest bass?|谁钓到的鲈鱼最大？",
    "They caught a salmon at dawn.|他们在黎明时钓到了一条鲑鱼。");
  group("dont",
    "I don’t know the answer yet.|我还不知道答案。",
    "We don’t have to rush.|我们不用着急。",
    "Don’t turn the volume up too high.|别把音量调得太大。",
    "You don’t need to bring anything.|你什么都不用带。");
  group("im",
    "I’m on my way home.|我正在回家的路上。",
    "I’m learning to play the piano.|我正在学弹钢琴。",
    "I’m glad you liked it.|很高兴你喜欢。",
    "I’m ready when you are.|你准备好了我们就开始。");
  group("well-known",
    "She’s a well-known singer here.|她在这里是位知名歌手。",
    "We stopped at a well-known café.|我们在一家有名的咖啡馆停了下来。",
    "He played a well-known melody.|他演奏了一段大家耳熟能详的旋律。",
    "That’s a well-known local story.|那是当地一个家喻户晓的故事。");
  group("high-quality",
    "They use high-quality paper.|他们用优质纸张。",
    "You’ll need a high-quality recording.|你需要一份高质量的录音。",
    "This shop sells high-quality tools.|这家店卖优质工具。",
    "Can you send a high-quality photo?|能发一张清晰度高的照片吗？");
  group("key.door",
    "I left my key in the door.|我把钥匙忘在门上了。",
    "Is there a spare key?|有备用钥匙吗？",
    "The key was in my pocket.|钥匙在我口袋里。",
    "I found your house key.|我找到你家钥匙了。");
  group("key.music",
    "What key is this song in?|这首歌是什么调？",
    "I can sing it in a lower key.|我可以降个调唱。",
    "This melody changes key halfway through.|这段旋律在中途转调。",
    "Try the same chord in another key.|换个调试试同一级和弦。");
  group("left.object",
    "I left my phone on the bus.|我把手机落在公交车上了。",
    "We left the bags by the door.|我们把包放在门边了。",
    "She left a note on my desk.|她在我的书桌上留了张字条。",
    "I left the key in the car.|我把钥匙落在车里了。");
  group("speaker.audio",
    "The left speaker is too quiet.|左边音箱的声音太小了。",
    "Can you turn the speaker down?|能把音箱的声音调小吗？",
    "I keep a small speaker on my desk.|我在书桌上放了个小音箱。",
    "This wireless speaker sounds great.|这个无线音箱音质很棒。");
  group("line.words",
    "Can you repeat the last line?|你能重复最后一句吗？",
    "I read the first line twice.|第一行我读了两遍。",
    "Let’s sing that line together.|我们一起唱那句吧。",
    "I love the last line of this poem.|我很喜欢这首诗的最后一句。");
  group("play.instrument",
    "Do you play guitar?|你会弹吉他吗？",
    "I play the piano after work.|我下班后弹钢琴。",
    "They play drums in a band.|他们在乐队里打鼓。",
    "We play violin together on Fridays.|我们每周五一起拉小提琴。");
  group("hear",
    "Can you hear me now?|你现在能听到我说话吗？",
    "I can hear the drums clearly.|我能清楚地听到鼓声。",
    "We could hear music from the street.|我们能听到街上传来的音乐。",
    "I didn’t hear the bell.|我没听见铃声。");
  group("noise",
    "Can you hear that background noise?|你能听到那阵背景噪声吗？",
    "The traffic noise kept me awake.|车流声吵得我睡不着。",
    "These headphones block most street noise.|这副耳机能隔绝大部分街道噪声。",
    "I tried to ignore the noise outside.|我尽量不去理会外面的噪声。");
  group("live.show",
    "We heard live music after dinner.|晚饭后我们听了现场音乐。",
    "The band plays live every Friday.|乐队每周五都有现场演出。",
    "I prefer the live version.|我更喜欢现场版。",
    "They’re going live in a minute.|他们再过一分钟就要开播了。");
  group("live.home",
    "I live near the station.|我住在车站附近。",
    "Do you live alone?|你一个人住吗？",
    "We live in a small town.|我们住在一个小镇上。",
    "My parents live abroad.|我父母住在国外。");
  group("lead.guide",
    "Could you lead the way?|你能带路吗？",
    "I’ll lead the team this time.|这次由我来带队。",
    "She wants to lead the choir.|她想带领合唱团。",
    "Can you lead the discussion?|你能主持讨论吗？");
  group("lead.metal",
    "These old pipes contain lead.|这些老管道里含铅。",
    "That paint may contain lead.|那种油漆可能含铅。",
    "The weight was made of lead.|这个重物是铅做的。",
    "Lead is a heavy metal.|铅是一种重金属。");
  group("lead.main",
    "The lead synth comes in on the second beat.|主奏合成器在第二拍进入。",
    "I doubled the lead synth with a guitar.|我用吉他叠录了合成器的主奏声部。",
    "Try a softer sound for the lead synthesizer.|给主奏合成器换个柔和些的音色试试。",
    "Can you hear the lead synth over the drums?|鼓声这么响，你能听清主奏合成器吗？",
    "Who’s the lead singer?|谁是主唱？",
    "My sister plays lead guitar.|我姐姐弹主音吉他。",
    "He got the lead role.|他拿到了主角的戏份。",
    "The piano carries the lead melody.|钢琴负责主旋律。",
    "The lead actor won an award.|男主角得了奖。",
    "Who plays lead guitar on this track?|这首歌的主音吉他是谁弹的？",
    "The lead guitar comes in after the verse.|主歌结束后，主音吉他就进来了。",
    "I can hear the lead guitar clearly now.|我现在能听清主音吉他了。",
    "The lead vocal gets lost in the chorus.|副歌里主唱声部被盖住了。",
    "We recorded the lead vocal first.|我们先录了主唱声部。",
    "The lead vocal sits above the harmonies.|主唱声部比和声更突出。",
    "Keep the lead vocal in the center.|把主唱声部放在声场中央。");
  group("wind.air",
    "The wind woke me up.|风声把我吵醒了。",
    "A cold wind blew all night.|冷风刮了一整夜。",
    "Can you hear the wind outside?|你能听到外面的风声吗？",
    "The wind is getting stronger.|风越来越大了。");
  group("wind.turn",
    "Wind the cable around your hand.|把线缆绕在手上。",
    "Remember to wind the clock.|记得给钟上弦。",
    "You can wind it by hand.|你可以用手把它卷起来。",
    "I wind the string around a pencil.|我把细绳缠在铅笔上。");
  group("record.verb",
    "Can I record this part again?|这一段我能再录一次吗？",
    "We record our rehearsals on a phone.|我们用手机录下排练。",
    "I’ll record the guitar tomorrow.|我明天录吉他。",
    "Please record your voice here.|请在这里录下你的声音。");
  group("record.music",
    "Can you play that record again?|你能把那张唱片再放一遍吗？",
    "The needle touched the record.|唱针碰到了唱片。",
    "This is my favorite record.|这是我最喜欢的唱片。",
    "She bought a vinyl record.|她买了一张黑胶唱片。");
  group("record.noun",
    "He broke the world record.|他打破了世界纪录。",
    "Keep a record of each payment.|把每笔付款都记下来。",
    "That’s a new record for me.|这对我来说是个新纪录。",
    "I found the record online.|我在网上找到了这条记录。",
    "Our team set a new record.|我们队创下了新纪录。",
    "She still holds the world record.|她仍然保持着世界纪录。",
    "We need a record of the meeting.|我们需要一份会议记录。",
    "I saved a record of the call.|我保存了这次通话的记录。");
  group("close.near",
    "The station is close to my house.|车站离我家很近。",
    "Don’t stand too close.|别站得太近。",
    "Stay close to the door.|待在门旁边。",
    "How close are we to the station?|我们离车站有多近？");
  group("close.shut",
    "Please close the door.|请关上门。",
    "Can you close that window?|你能关上那扇窗户吗？",
    "I close my eyes when I listen.|我听的时候会闭上眼睛。",
    "Don’t close the app yet.|先别把应用关掉。");
  group("use.verb",
    "Can I use your headphones?|我能用一下你的耳机吗？",
    "We use this room for practice.|我们在这间屋子里练习。",
    "Please use the other door.|请走另一扇门。",
    "I use a notebook every day.|我每天都用笔记本。");
  group("use.noun",
    "What’s the main use of this tool?|这个工具主要有什么用途？",
    "This room is in use.|这个房间有人在用。",
    "I found a new use for this box.|我给这个盒子找到了新用途。",
    "That’s a good use of space.|这样很有效地利用了空间。");
  group("rich.sound",
    "The cello has a rich tone.|大提琴的音色很饱满。",
    "I love the rich sound of that piano.|我喜欢那架钢琴厚实的声音。",
    "Her voice is rich and warm.|她的声音饱满又温暖。",
    "Those harmonies sound so rich.|这些和声听起来很有层次。");
  group("muddy.sound",
    "The guitar sounds muddy in this room.|这把吉他在这个房间里听起来很浑浊。",
    "The mix gets muddy in the chorus.|一到副歌，混音就糊成一团了。",
    "Does the bass sound muddy to you?|你觉得低音听着浑浊吗？",
    "Too much reverb makes the vocals muddy.|混响太多会让人声变得模糊。");
  group("chorus",
    "Let’s sing the chorus again.|我们再唱一次副歌吧。",
    "The drums come in during the chorus.|到了副歌，鼓声才进来。",
    "I love the chorus of this song.|我喜欢这首歌的副歌。",
    "Can we repeat the last chorus?|我们能再来一遍最后那段副歌吗？");
  group("snare.drum",
    "The snare sounds too loud.|军鼓听起来太响了。",
    "Can you turn the snare up?|能把军鼓调大点吗？",
    "The snare hits on the second beat.|军鼓落在第二拍上。",
    "The snare sits well in this mix.|这版混音里的军鼓位置正好。");
  group("whistle.sound",
    "I heard a whistle outside.|我听到外面有一声口哨。",
    "A whistle broke the silence.|一声哨响打破了寂静。",
    "Wait for the whistle.|等听到哨声再开始。",
    "Did you hear that whistle?|你听见刚才的哨声了吗？");
  group("chatter",
    "I could hear the chatter downstairs.|我能听见楼下嘈杂的说话声。",
    "The chatter stopped when she walked in.|她一进来，大家就停止了交谈。",
    "We recorded some background chatter.|我们录了一些背景交谈声。",
    "The café was full of chatter.|咖啡馆里人声嘈杂。");
  group("turn.down",
    "Turn the input gain down a little.|把输入增益稍微调低一点。",
    "I turned down the gain on the preamp.|我调低了话放的增益。",
    "Can you turn the mic gain down?|能把麦克风增益调低吗？",
    "She turned the gain down to avoid clipping.|她调低增益，避免削波失真。",
    "Could you turn the click down in my ears?|能把我耳返里的节拍声调小点吗？",
    "Turn down the click track a little.|把节拍轨的音量稍微调低一点。",
    "She turned the click down in her monitor mix.|她把监听混音里的节拍声调小了。",
    "I turned the click track down for the quiet part.|到了安静的段落，我把节拍轨调低了。",
    "Can you turn the music down?|能把音乐调小点吗？",
    "Please turn down the radio.|请把收音机的音量调小。",
    "I turned the bass down a bit.|我把低音稍微调小了点。",
    "Let’s turn the volume down before bed.|睡前咱们把音量调小点吧。");
  group("turn.up",
    "Turn up the gain on the interface.|把音频接口上的增益调高。",
    "I turned the input gain up a little.|我把输入增益调高了一点。",
    "Could you turn up the mic gain?|能把麦克风增益调高吗？",
    "She turned the gain up for the quiet passage.|录那段轻声演奏时，她把增益调高了。",
    "Can you turn the click up in my monitor?|能把我监听里的节拍声调大点吗？",
    "Turn up the click track for the drummer.|把鼓手听到的节拍轨调大些。",
    "She turned the click up in her headphones.|她把耳机里的节拍声调大了。",
    "I turned the click track up a little.|我把节拍轨的音量稍微调大了一点。",
    "Could you turn the volume up?|能把音量调大点吗？",
    "I turned up the radio to hear the news.|我把收音机开大了点，好听清新闻。",
    "Turn up the vocals a little.|把人声稍微调大点。",
    "She turns the music up when she cooks.|她做饭时会把音乐开大。");
  group("turn.down.reject",
    "She turned down the job offer.|她谢绝了这份工作邀请。",
    "Why did you turn the invitation down?|你为什么谢绝了邀请？",
    "He rarely turns down a chance to perform.|他很少拒绝演出的机会。",
    "We’re turning down their proposal.|我们打算拒绝他们的提议。");
  group("turn.up.arrive",
    "He turned up late for rehearsal.|他排练迟到了。",
    "Only three people turned up at the meeting.|只有三个人来开会。",
    "Will they turn up on time?|他们会准时到吗？",
    "She always turns up early.|她总是提前到。");
  group("stand.out",
    "Your voice really stands out here.|这里你的声音特别突出。",
    "That red door stands out on this street.|那扇红门在这条街上很显眼。",
    "One comment stood out to me.|有一条评论特别引起了我的注意。",
    "The drums stand out in this version.|这个版本里的鼓声很突出。");
  group("listen.to",
    "I listen to music on the train.|我坐火车时听音乐。",
    "Listen to the last line again.|再听一遍最后一句。",
    "We listened to the rain all night.|我们听了一整夜的雨声。",
    "What are you listening to?|你在听什么？");
  group("figure.out",
    "I can’t figure out the last word.|我弄不明白最后那个词。",
    "She figured out how to fix it.|她想出了修好的办法。",
    "Let’s figure out what went wrong.|咱们来弄清楚哪里出了问题。",
    "Did you figure out the chords?|你把和弦琢磨出来了吗？");
  group("minute.time",
    "Can you wait a minute?|你能等一分钟吗？",
    "Give me one minute.|给我一分钟。",
    "We’ll start in a minute.|我们马上就开始。",
    "The walk takes a minute.|走过去要一分钟。");
  group("minute.tiny",
    "I noticed a minute difference.|我注意到一点细微的差别。",
    "She checks every minute detail.|她会检查每个细微之处。",
    "Minute changes can affect the sound.|细微的变化也会影响声音。",
    "We added a minute amount of salt.|我们只加了极少量的盐。");
  group("content.happy",
    "I’m content with the result.|我对结果很满意。",
    "She seems quite content here.|她在这里好像很满足。",
    "Are you content with this mix?|你对这版混音满意吗？",
    "We’re content with what we have.|我们对目前拥有的一切很知足。");
  group("content.media",
    "Who creates the video content?|谁负责创作视频内容？",
    "I like the content of this course.|我喜欢这门课的内容。",
    "They make digital content for kids.|他们给孩子们制作数字内容。",
    "The content changes every week.|内容每周都会更新。");
  group("yesterday",
    "I saw her yesterday.|我昨天见到她了。",
    "We finished the recording yesterday.|我们昨天录完了。",
    "Did you call yesterday?|你昨天打电话了吗？",
    "It was warmer yesterday.|昨天更暖和。");
  group("wont",
    "I won’t forget this song.|我不会忘记这首歌。",
    "We won’t be late.|我们不会迟到。",
    "The door won’t open.|门打不开。",
    "It won’t take long.|用不了多久。");
  group("cant",
    "I can’t hear the guitar.|我听不见吉他声。",
    "We can’t stay much longer.|我们没法再待太久了。",
    "She can’t find her key.|她找不到钥匙了。",
    "I can’t remember his name.|我想不起他的名字。");
  group("ive",
    "I’ve heard this song before.|我以前听过这首歌。",
    "I’ve been here twice.|我来过这里两次。",
    "I’ve just finished dinner.|我刚吃完晚饭。",
    "I’ve already sent the file.|我已经把文件发过去了。");
  group("didnt",
    "I didn’t see your message.|我没看到你的消息。",
    "We didn’t record that part.|我们没录那一段。",
    "They didn’t call back.|他们没回电话。",
    "I didn’t know that.|我之前不知道这件事。");
  group("doesnt",
    "It doesn’t sound right.|这听起来不对。",
    "He doesn’t drink coffee.|他不喝咖啡。",
    "She doesn’t live here anymore.|她已经不住在这里了。",
    "This key doesn’t fit.|这把钥匙不合适。");
  group("youre",
    "You’re doing great.|你做得很好。",
    "You’re right about the bass.|关于低音，你说得对。",
    "You’re welcome to join us.|欢迎你加入我们。",
    "You’re getting better every day.|你每天都在进步。");
  group("were.are",
    "We’re ready to go.|我们准备好出发了。",
    "We’re working on a new song.|我们正在做一首新歌。",
    "We’re almost there.|我们快到了。",
    "We’re glad you came.|我们很高兴你来了。");
  group("voice",
    "Your voice sounds so clear.|你的声音听起来很清晰。",
    "I knew her voice right away.|我一下就听出了她的声音。",
    "Please keep your voice down.|请小声一点。",
    "His voice is a little louder today.|他今天说话的声音稍微大了点。");
  group("headphones",
    "I left my headphones at home.|我把耳机落在家里了。",
    "These headphones feel too tight.|这副耳机戴着太紧了。",
    "Try listening with headphones.|试试戴上耳机听。",
    "Can I borrow your headphones?|我能借一下你的耳机吗？");
  group("the",
    "Could you open the window?|能把窗户打开吗？",
    "I missed the last train.|我错过了末班车。",
    "The song you sent is beautiful.|你发来的那首歌真好听。",
    "Let’s meet by the door.|我们在门边碰头吧。");
  group("copper",
    "The wire is made of copper.|这根电线是铜做的。",
    "She wears a copper bracelet.|她戴着一只铜手镯。",
    "We found a copper coin.|我们找到了一枚铜币。",
    "The kitchen has a copper sink.|厨房里有个铜水槽。");
  group("under",
    "Your bag is under the chair.|你的包在椅子下面。",
    "I left a note under your cup.|我在你的杯子下面留了张字条。",
    "The cat is hiding under the bed.|猫正躲在床底下。",
    "We waited under a tree.|我们在树下等。");
  group("blue",
    "I like the blue one.|我喜欢蓝色的那个。",
    "Look for a blue door.|找一扇蓝色的门。",
    "Your blue shirt looks great.|你的蓝衬衫很好看。",
    "She marked it with a blue pen.|她用蓝色的笔做了记号。");
  group("part-time",
    "She got a part-time job.|她找到了一份兼职。",
    "I work part-time at a café.|我在咖啡馆做兼职。",
    "He’s a part-time student.|他是非全日制学生。",
    "We need a part-time assistant.|我们需要一名兼职助理。");
  group("long-term",
    "What’s your long-term goal?|你的长期目标是什么？",
    "We need a long-term plan.|我们需要一个长期计划。",
    "It’s a long-term project.|这是一个长期项目。",
    "We’re looking for a long-term solution.|我们在寻找长久的解决办法。");
  group("tomorrow",
    "I’ll see you tomorrow.|明天见。",
    "Can we talk tomorrow?|我们明天聊好吗？",
    "The show starts tomorrow.|演出明天开始。",
    "Tomorrow is my day off.|我明天休息。");
  group("today",
    "I’m free today.|我今天有空。",
    "Did you practice today?|你今天练习了吗？",
    "Today was a good day.|今天过得很不错。",
    "We’re recording today.|我们今天录音。");
  group("quiet",
    "It’s so quiet here.|这里真安静。",
    "We found a quiet spot.|我们找了个安静的地方。",
    "Please keep the room quiet.|请保持室内安静。",
    "I like quiet mornings.|我喜欢安静的早晨。");
  group("melody",
    "Can you hum the melody?|你能哼一下那段旋律吗？",
    "The melody stays in my head.|这段旋律一直在我脑海里回响。",
    "She wrote the melody first.|她先写了旋律。",
    "I know the melody by heart.|我对这段旋律烂熟于心。");
  group("it",
    "I’ll bring it tomorrow.|我明天把它带来。",
    "Can you play it again?|你能再放一遍吗？",
    "I left it at home.|我把它落在家里了。",
    "Did you hear it too?|你也听到了吗？");
  // Reuse another authored sentence only when a real token has the same
  // spelling AND the same sense in that sentence. Index public text only.
  const secondary=new Map();
  function related(word,sense) {
    if (!secondary.size) {
      for (const rows of bank.values()) {
        for (const row of rows) {
          const spans=tokens(row.sentence);
          for (const token of new Set(spans.map(t=>t.word))) {
            if (!secondary.has(token)) secondary.set(token,[]);
            secondary.get(token).push({row,spans});
          }
        }
      }
    }
    const rows=[];
    for (const {row,spans} of secondary.get(word)||[]) {
      if (spans.some((t,i)=>t.word===word&&inspect(row.sentence,spans,i).data.sense===sense)) rows.push(row);
      if (rows.length===7) break;
    }
    return rows;
  }
  const key = text=>tokens(text).map(t=>t.word).join(" ");
  function rowsFor(sentence,start,end) {
    const {sense,usage}=analyze(sentence,start,end);
    if (!sense) return [];
    let rows=bank.get(sense)||related(normalize(sentence.slice(start,end)),sense);
    if (usage) rows=rows.filter(e=>usageOf(sense,e.sentence)===usage);
    const original=key(sentence);
    return rows.filter(e=>key(e.sentence)!==original);
  }
  function examples(sentence,start,end,group=0) {
    if (!Number.isSafeInteger(group)||group<0) return [];
    const rows=rowsFor(sentence,start,end);
    if (group>=Math.floor(rows.length/3)) return [];
    return rows.slice(group*3,group*3+3).map(e=>({...e}));
  }
  function count(sentence,start,end) {return Math.floor(rowsFor(sentence,start,end).length/3);}
  // The reader can show a partial last page without changing the old complete-group API.
  function all(sentence,start,end){return rowsFor(sentence,start,end).map(e=>({...e}));}
  // A manual choice has no trustworthy automatic sub-sense. Reuse only
  // authored examples containing that exact word with the chosen sense.
  function chosen(word,sense){
    return related(normalize(word),sense).map(e=>({...e}));
  }
  if(typeof window!=="undefined"){window.WordContext=Object.freeze({analyze,hint,examples,count,all,readings,chosen});}
  else globalThis.WordContext=Object.freeze({analyze,hint,examples,count,all,readings,chosen});
})();
