"""Deterministic, public-only three-voice plan. No text in logs or command arguments."""
from __future__ import annotations

import argparse
import concurrent.futures
import io
import json
import wave as wavfile
import os
from pathlib import Path
import re
import select
import subprocess
import time

if __package__:
    from . import catalog as c, gen_audio as audio
else:
    import catalog as c
    import gen_audio as audio

MODELS = {"ryan": "qwen3-tts-12hz-1.7b-customvoice-8bit-41d3337e",
          "aiden": "qwen3-tts-12hz-1.7b-customvoice-8bit-41d3337e",
          "heart": "kokoro-82m-v1.0"}
POLICY = 6
VOICES = tuple(MODELS)
VERSION = "public-english-v1"
HAN = re.compile(r"[\u3400-\u9fff]")
ENGLISH = re.compile(r"[A-Za-z]+(?:['’-][A-Za-z]+)*")
PARTS = re.compile(r"[A-Za-z0-9][A-Za-z0-9 .,!?:;%&'’/()_–—\-]*")
SOURCES = {v: "SpeakFlow " + v.title() + " " + m for v,m in MODELS.items()}


def spoken(value, field):
    text = re.sub(r"\s+", " ", value or "").strip()
    if not ENGLISH.search(text):
        return ""
    if HAN.search(text):
        # Never send Chinese notes or OCR markup to an English-only engine.
        parts = [x.strip(" .,/():_-") for x in PARTS.findall(text) if ENGLISH.search(x)]
        if field == "example":
            parts = [x for x in parts if len(ENGLISH.findall(x)) >= 2]
        text = ". ".join(filter(None,parts))
    text = re.sub(r"(?<=\w)\s*&\s*(?=\w)", " and ", text)
    text = re.sub(r"[<>|*_\x00-\x1f]", " ", text)
    text = re.sub(r"\s+", " ", text).strip()
    return text if ENGLISH.search(text) else ""


def plan(raw):
    words, sources = c.parse_words(raw)
    jobs, lookup = {}, {}
    def bind(row, field, context=""):
        value = row.get(field, "")
        text = spoken(value, field)
        if not text:
            if field == "word" and value.strip():
                raise c.Invalid("词头没有可读英文")
            return
        kind = ("sentence" if field != "word" else
                "word" if re.fullmatch(r"[A-Za-z]+(?:['’][A-Za-z]+)*",text) else "phrase")
        if field == "word" and not context and value in lookup and "senseId" not in row:
            group = lookup[value]
        else:
            group = {}
            for v in VOICES:
                job = dict(voice=v, kind=kind, text=text)
                if kind == "word" and context:
                    job["context"] = context[:2000]
                token = c.digest(c.encoded([VERSION, MODELS[v], POLICY, job]))
                key = token[:16]
                if jobs.setdefault(key, job) != job:
                    raise c.Invalid("发音键冲突")
                group[v] = key
            if field == "word":
                lookup.setdefault(value,group)
        row.setdefault("clips",{})[field] = group
        if field == "word":
            row["audioFile"] = group["ryan"]
    for w in words:
        for item in [w, *w.get("senses",[])]:
            item.pop("clips",None)
            item.pop("audioFile",None)
            bind(item,"word",spoken(item.get("context"),"context"))
            bind(item,"context")
            bind(item,"example")
    for s in sources:
        s.pop("clips",None)
        bind(s,"text")
        for item in s.get("branches",[]):
            item.pop("clips",None)
            item.pop("audioFile",None)
            bind(item,"word")
    return c.words_bytes(words,sources), jobs


class Renderer:
    def __init__(self, path):
        self.path, self.child = path, None

    def close(self):
        if self.child is not None:
            self.child.stdin.close()
            try:
                self.child.wait(timeout=4)
            except subprocess.TimeoutExpired:
                self.child.kill()
                self.child.wait()
            self.child.stdout.close()
            self.child = None

    def render(self, job):
        if not self.child:
            self.child = subprocess.Popen([str(self.path)],stdin=subprocess.PIPE,stdout=subprocess.PIPE,
                                          stderr=subprocess.DEVNULL)
        p = self.child
        p.stdin.write(c.encoded(job)+b"\n")
        p.stdin.flush()
        if not select.select([p.stdout],[],[],240)[0]:
            self.close()
            raise c.Invalid("本机合成超时")
        meta = json.loads(p.stdout.readline(2048))
        if not meta:
            raise c.Invalid("本机语音未完成")
        v = job["voice"]
        if not (meta["voice"] == v and meta["model"] == MODELS[v] and
                meta["policy"] == POLICY and 44 < meta["bytes"] <= 32*1024*1024):
            raise c.Invalid("模型或发音策略不匹配")
        data = p.stdout.read(meta["bytes"])
        if len(data) != meta["bytes"] or c.digest(data) != meta["sha256"]:
            raise c.Invalid("本机语音校验失败")
        return data


def encoded_mp3(wave):
    p = subprocess.run([audio.ffmpeg(), "-nostdin", "-v", "error", "-xerror", "-protocol_whitelist", "pipe",
                        "-threads","1","-f","wav","-i","pipe:0","-map_metadata","-1","-ac","1","-ar","24000",
                        "-codec:a","libmp3lame","-b:a","64k","-f","mp3","pipe:1"],
                       input=wave, capture_output=True, check=True, timeout=60)
    status, duration = audio.inspect_mp3(p.stdout)
    if status != "usable" or p.stderr:
        raise c.Invalid("音频解码失败")
    return p.stdout, round(duration,3)


def matches(data, info, voice):
    return (info.get("voice") == voice and info.get("source") == SOURCES[voice]
            and info.get("bytes") == len(data) and info.get("sha256") == c.digest(data)
            and audio.frames_ok(data))


def cached(folder, key, v):
    try:
        record = json.loads(c.safe_read(folder/(key+".json"),max_size=2048))
        if matches(c.safe_read(folder/(key+".mp3")),record,v):
            return record
    except (FileNotFoundError, ValueError):
        pass
    return None


def store(folder,key,job,wave):
    data, duration = encoded_mp3(wave)
    voice = job["voice"]
    info = dict(voice=voice, source=SOURCES[voice], sha256=c.digest(data), bytes=len(data),
                duration=duration, wavSha256=c.digest(wave), route="line" if job.get("retry") else job["kind"])
    c.publish(folder/(key+".mp3"),data)
    c.publish(folder/(key+".json"),c.encoded(info))
    return info


def attempts(job):
    # A short fragment can run into the local decoder's repetition limit.
    # Preserve the spelling and voice, supply a sentence boundary on retry.
    yield job
    if job["kind"] == "word":
        yield dict(job,retry=True)
    text = job["text"].rstrip(".,;:")
    if text and text[-1] not in "!?":
        for variant in dict.fromkeys([text+".", text[:1].upper()+text[1:]+".", text+"!"]):
            if variant != job["text"]:
                yield dict(job,text=variant,retry=True)
    if job["kind"]=="sentence" and re.fullmatch(r"[A-Za-z]+(?:['’][A-Za-z]+)*",text):
        yield dict(job,kind="word",text=text)
    plain = text.strip(" -–—→←•.\t")
    if plain!=text and ENGLISH.search(plain):
        yield dict(job,text=plain+".",retry=True)
    if re.fullmatch(r"[A-Z]{2,6}",text):
        yield dict(job,text=" ".join(text)+".",retry=True)
    if text.isalpha() and len(text)<40:
        for variant in dict.fromkeys([text.lower(),text.lower()+".",text.title()+",",text.lower()+"!"]):
            if variant!=job["text"]:
                yield dict(job,text=variant,retry=True)


def segmented(engine,job):
    """Keep the same speaker and every token of a long numeric / OCR passage.
    Put pauses between short groups instead of truncating a failed decoder run."""
    groups=[]
    for t in re.split(r"(?<=[.?!])\s+",job["text"]):
        if not t:continue
        if groups and (len(groups[-1])+len(t)<56 or not ENGLISH.search(t)):
            groups[-1]+=" "+t
        else:
            groups.append(t)
    if len(groups)<2 or not all(ENGLISH.search(x) for x in groups):
        raise c.Invalid("无法安全分段")
    output=io.BytesIO()
    with wavfile.open(output,"wb") as dest:
        dest.setparams((1,2,24000,0,"NONE","not compressed"))
        for i,text in enumerate(groups):
            for value in dict.fromkeys([text,re.sub(r"\. +",", ",text).rstrip(".,")+"!",
                                        text.replace("/"," ").replace("."," ").strip()+"."]):
                try:
                    data=engine.render(dict(job,text=value,retry=True))
                    break
                except c.Invalid:continue
            else:
                raise c.Invalid("分段合成失败")
            with wavfile.open(io.BytesIO(data)) as src:
                if (src.getnchannels(),src.getsampwidth(),src.getframerate())!=(1,2,24000):
                    raise c.Invalid("分段 PCM 格式不一致")
                if i:dest.writeframesraw(bytes(24000*2//5))
                dest.writeframesraw(src.readframes(src.getnframes()))
    return dict(job,retry=True),output.getvalue()


def synthesize(engine,job):
    options = list(attempts(job))
    if (job["kind"] != "word" and job["voice"] != "heart"
            and len(job["text"].split()) <= 4 and len(options)>1 and job["text"][-1].isalnum()):
        options[0], options[1] = options[1], options[0]
    if job["kind"] == "word" and len(options)>2:
        options[1],options[2]=options[2],options[1]
    shortest = None
    for candidate in options:
        try:
            wave=engine.render(candidate)
        except c.Invalid:
            if len(job["text"])>200 and job["text"].count(". ")>6:
                return segmented(engine,job)
            continue
        # Some unpunctuated natural presets stretch the last syllable. Only
        # retry unusually long single words and short English phrases.
        n=len(ENGLISH.findall(job["text"]))
        if (job["voice"]=="heart" or n>4 or not re.fullmatch(r"[A-Za-z'’ -]+",job["text"])
                or len(wave)<(2.0+n*.85)*48000):
            return candidate,wave
        if not shortest or len(wave)<len(shortest[1]):
            shortest=(candidate,wave)
    if shortest:
        return shortest
    raise c.Invalid("同声线重试未成功")


def generate(jobs,folder,renderer,workers=1):
    folder = c.check_dir(folder,create=True)
    pending = [(k,j) for k,j in jobs.items() if not cached(folder,k,j["voice"])]
    print("pending",len(pending),"of",len(jobs),flush=True)
    if not pending:
        return
    start = time.monotonic()
    def run(group):
        engine = Renderer(renderer)
        failed = 0
        try:
            for i,(key,job) in enumerate(group,1):
                try:
                    candidate,wave = synthesize(engine,job)
                    store(folder,key,candidate,wave)
                except (ValueError,OSError,KeyError,subprocess.SubprocessError) as exc:
                    failed+=1
                    print("failed",key,job["voice"],type(exc).__name__,flush=True)
                    engine.close()
                    if failed>=3 and failed==i:
                        raise c.Invalid("本机语音服务未就绪")
                if i%25==0 or i==1 or i==len(group):
                    print(job["voice"],i,len(group),failed,round(time.monotonic()-start,1),flush=True)
        finally:
            engine.close()
        return failed
    with concurrent.futures.ThreadPoolExecutor(max_workers=workers) as pool:
        groups = [pending] if workers==1 else [[x for x in pending if x[1]["voice"]==v] for v in VOICES]
        if sum(pool.map(run,groups)):
            raise c.Invalid("有缺失音频，需重试")


def prepare(jobs, root, out, cache, engine, verified=()):
    """Reuse proven objects only. A failed batch leaves the published tree untouched."""
    cache = c.check_dir(cache,create=True)
    dest = c.check_dir(out / "audio",create=True)
    previous = audio.previous_records(root)
    done, missing, trusted = {}, {}, set(verified)
    for key,job in jobs.items():
        name = key+".mp3"
        info = previous.get(key,{})
        data = audio.read_audio(root/"audio"/name)
        if (data and matches(data,info,job["voice"]) and
            (info["sha256"] in trusted or audio.inspect_mp3(data)[0]=="usable")):
            c.publish(dest/name,data)
            done[key] = info
        else:
            missing[key] = job
    if missing:
        generate(missing,cache,engine)
    for key,job in missing.items():
        info = cached(cache,key,job["voice"])
        name = key+".mp3"
        data = c.safe_read(cache/name)
        if not info or not matches(data,info,job["voice"]) or audio.inspect_mp3(data)[0]!="usable":
            raise c.Invalid("新音频未通过解码")
        c.publish(dest/name,data)
        done[key] = info
    return {"usable":len(jobs)-len(missing),"prepared":len(missing),"failed":0},done


if __name__ == "__main__":
    os.umask(0o077)
    p = argparse.ArgumentParser()
    p.add_argument("source",type=Path)
    p.add_argument("cache",type=Path)
    p.add_argument("engine",type=Path)
    p.add_argument("--workers",type=int,default=1,choices=(1,2,3))
    p.add_argument("--limit",type=int)
    args = p.parse_args()
    words,jobs = plan(c.safe_read(args.source))
    if args.limit:
        jobs = dict(list(jobs.items())[:args.limit])
    generate(jobs,args.cache,args.engine.resolve(),args.workers)
