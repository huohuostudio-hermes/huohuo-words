#!/usr/bin/env python3
"""Audit/repair public MP3s locally. No browser history, HTTP requests, or cloud TTS."""
from __future__ import annotations

import argparse
import collections
import json
import os
import shutil
import struct
import subprocess
import tempfile
from functools import lru_cache
from pathlib import Path

if __package__:
    from .catalog import (Invalid, NAME, SOURCES, check_dir, digest, encoded, parse_words,
                          publish, references, safe_read, voice_jobs)
else:
    from catalog import (Invalid, NAME, SOURCES, check_dir, digest, encoded, parse_words,
                         publish, references, safe_read, voice_jobs)

HERE = Path(__file__).resolve().parent
SPEAKFLOW = (Path.home() / "Documents/Codex/2026-12-12/"
             "files-pasted-by-the-user-speakflow/outputs/SpeakFlow.app")
HEART = "SpeakFlow Kokoro v1.0 af_heart"
LEGACY = "legacy:unknown"
VALIDATOR = "ffmpeg-layer3-strict-v1"
MAX_FILE = 20 * 1024 * 1024
STATUS = ("usable", "missing", "empty", "corrupt", "undecodable")


@lru_cache(maxsize=1)
def ffmpeg():
    executable = shutil.which("ffmpeg")
    if not executable:
        # Use the preinstalled binary only. Never auto-install, fetch a model or use a paid API.
        import imageio_ffmpeg
        executable = imageio_ffmpeg.get_ffmpeg_exe()
    if not Path(executable).is_file():
        raise Invalid("缺少本地 FFmpeg")
    return executable


def frames_ok(data):
    """Check Layer III headers and frame boundaries, including a truncated last frame."""
    pos = 0
    if data.startswith(b"ID3"):
        if len(data) < 10 or any(x > 127 for x in data[6:10]):
            return False
        a, b, c, d = data[6:10]
        pos = 10 + (a << 21) + (b << 14) + (c << 7) + d
        if data[3] == 4 and data[5] & 16:
            pos += 10
    end = len(data)
    if data[-128:-125] == b"TAG":
        end -= 128
    count = 0
    while pos + 4 <= end:
        a, b, c = data[pos:pos + 3]
        version, layer, rate, index = (b >> 3) & 3, (b >> 1) & 3, (c >> 2) & 3, c >> 4
        if (a != 255 or b & 0xe0 != 0xe0 or version == 1 or layer != 1 or
                rate == 3 or index in (0, 15)):
            return False
        hz = (44100, 48000, 32000)[rate] // (1 if version == 3 else 2 if version == 2 else 4)
        bitrates = ((0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320)
                    if version == 3 else
                    (0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160))
        pos += (144000 if version == 3 else 72000) * bitrates[index] // hz + ((c >> 1) & 1)
        count += 1
    return pos == end and count > 1


def inspect_mp3(data):
    """Return a single mutually exclusive status and decoded seconds; no file paths in logs."""
    if data is None:
        return "missing", 0
    if not data:
        return "empty", 0
    if len(data) > MAX_FILE or not frames_ok(data):
        return "corrupt", 0
    try:
        probe = subprocess.run(
            [ffmpeg(), "-v", "error", "-nostdin", "-xerror", "-err_detect", "explode",
             "-f", "mp3", "-i", "pipe:0", "-map", "0:a:0", "-ar", "16000", "-ac", "1",
             "-t", "601", "-f", "s16le", "pipe:1"],
            input=data, stdout=subprocess.PIPE, stderr=subprocess.PIPE, timeout=40)
    except subprocess.TimeoutExpired:
        return "undecodable", 0
    pcm = probe.stdout
    seconds = len(pcm) / 32000
    if (probe.returncode or probe.stderr or not 0.06 <= seconds <= 600 or len(pcm) % 2
            or not any(abs(x) > 64 for x in memoryview(pcm).cast("h"))):
        return "undecodable", seconds
    return "usable", seconds


def read_audio(path):
    try:
        return safe_read(path, max_size=MAX_FILE)
    except FileNotFoundError:
        return None


def audit(refs, audio_dir):
    """Inspect all audio, including old unreferenced assets, without altering any."""
    folder = check_dir(audio_dir)
    used = {k + ".mp3" for k in refs}
    other = {p.name for p in folder.iterdir() if p.suffix.lower() == ".mp3"} - used
    result = {}
    for group, items in (("referenced", used), ("unreferenced", other)):
        counts = dict.fromkeys(STATUS, 0)
        size = 0
        lengths = []
        for item in sorted(items):
            data = read_audio(folder / item)
            size += len(data or b"")
            status, duration = inspect_mp3(data)
            counts[status] += 1
            if status == "usable":
                lengths.append(duration)
        result[group] = dict(total=len(items), bytes=size,
                             seconds=round(sum(lengths), 3), **counts)
    return result


def synthesize(text):
    """Run one low-priority offline utterance. Never put the text in argv or error output."""
    payload = text.encode("utf-8")
    if not payload or b"\0" in payload or len(payload) > 8192:
        raise Invalid("发音内容长度异常")
    app = SPEAKFLOW / "Contents"
    worker, resources = app / "Helpers/VoiceWorker", app / "Resources/Kokoro"
    if worker.is_file() and resources.is_dir() and len(payload) <= 2045:
        # Same framed stdin/WAVE protocol as LocalVoice.swift. Speaker 3 is af_heart.
        body = bytes([0, 3, int(" " in text)]) + payload
        try:
            job = subprocess.run(
                ["/usr/bin/nice", "-n", "15", worker, "--reading"], cwd=resources,
                input=struct.pack("<I", len(body)) + body, stdout=subprocess.PIPE,
                stderr=subprocess.DEVNULL, timeout=90)
            reply = job.stdout
            if (job.returncode == 0 and len(reply) > 48 and reply[4:8] == b"RIFF" and
                    struct.unpack("<I", reply[:4])[0] == len(reply) - 4):
                return reply[4:], HEART
        except (OSError, subprocess.TimeoutExpired):
            pass
    for voice in ("Evan (Enhanced)", "Samantha"):
        with tempfile.TemporaryDirectory(prefix="huohuo-speech-") as temp:
            path = Path(temp) / "speech.aiff"
            try:
                job = subprocess.run(["/usr/bin/say", "-v", voice, "-o", path],
                                     input=payload, stdout=subprocess.DEVNULL,
                                     stderr=subprocess.DEVNULL, timeout=90)
                if job.returncode == 0 and path.stat().st_size > 4096:
                    return path.read_bytes(), "macOS " + voice
            except (OSError, subprocess.TimeoutExpired):
                continue
    raise Invalid("本机声线暂不可用")


def render(text):
    raw, source = synthesize(text)
    job = subprocess.run(
        [ffmpeg(), "-v", "error", "-nostdin", "-i", "pipe:0", "-map_metadata", "-1",
         "-ac", "1", "-ar", "24000", "-c:a", "libmp3lame", "-b:a", "64k",
         "-f", "mp3", "pipe:1"],
        input=raw, stdout=subprocess.PIPE, stderr=subprocess.PIPE, timeout=90)
    if job.returncode or job.stderr:
        raise Invalid("音频编码失败")
    return job.stdout, source


def record(data, source):
    if source not in SOURCES:
        raise Invalid("未知来源")
    return {"sha256": digest(data), "source": source, "bytes": len(data)}


def previous_records(root):
    try:
        return json.loads(safe_read(Path(root) / "audio-map.json"))["files"]
    except (FileNotFoundError, KeyError, ValueError, TypeError):
        return {}


def control(folder, words_hash):
    try:
        state = json.loads(safe_read(folder / "receipt.json"))
        if (state.get("schema") != 1 or state.get("words") != words_hash
                or not isinstance(state.get("files"), dict)):
            raise Invalid("修复件与本次词表不匹配")
        return state
    except FileNotFoundError:
        return {"schema": 1, "words": words_hash, "files": {}}


def verified_map(refs, directory, *, previous=None, verified=None):
    """Only entries linked from the parsed public word list can be catalogued."""
    if not refs:
        return {}
    directory = check_dir(directory)
    if previous is None:
        previous = previous_records(directory.parent)
    output = {}
    for name in refs:
        data = read_audio(directory / (name + ".mp3"))
        sha = digest(data or b"")
        if not data or (sha not in (verified or {}) and inspect_mp3(data)[0] != "usable"):
            raise Invalid("有在用音频未通过解码检查")
        known = previous.get(name, {})
        source = known.get("source") if known.get("sha256") == sha else LEGACY
        output[name] = record(data, source)
    return output


def verify_set(words_data, source_dir, folder, *, apply=False):
    """Check every replacement and the baseline before copying even one file."""
    refs = references(parse_words(words_data)[0])
    source_dir, folder = check_dir(source_dir), check_dir(folder)
    state = control(folder, digest(words_data))
    if not state["files"] or not state["files"].keys() <= refs.keys():
        raise Invalid("修复清单为空或有未知引用")
    changes = {}
    lengths = []
    for name, item in state["files"].items():
        replacement = safe_read(folder / (name + ".mp3"), max_size=MAX_FILE)
        status, duration = inspect_mp3(replacement)
        if status != "usable" or item["record"] != record(replacement, item["record"]["source"]):
            raise Invalid("修复件损坏")
        lengths.append(duration)
        target = source_dir / (name + ".mp3")
        current = read_audio(target)
        if current == replacement:
            continue
        if ((digest(current) if current is not None else None) != item["before"]
                or inspect_mp3(current)[0] == "usable"):
            raise Invalid("原音频已变化，须重新核对")
        changes[target] = replacement
    if apply:
        for path, data in changes.items():
            now = read_audio(path)
            if (digest(now) if now is not None else None) != state["files"][path.stem]["before"]:
                raise Invalid("写入前原音频已变化")
            publish(path, data)
    return {"verified": len(lengths), "changed": len(changes) if apply else 0,
            "pending": 0 if apply else len(changes),
            "seconds": round(sum(lengths), 3), "min": round(min(lengths), 3),
            "max": round(max(lengths), 3)}


def prepare(words_data, audio_dir, folder, *, renderer=render, limit=None,
            verified=None, previous=None):
    """Private staging with a write-ahead receipt. Interrupted batches are resumable.

    Existing working assets are never overwritten here. A caller may explicitly install
    a verified repair set into its own staging tree, or use copy_verified().
    """
    refs = references(parse_words(words_data)[0])
    audio_dir = check_dir(audio_dir)
    folder = check_dir(folder, create=True)
    if folder == audio_dir or audio_dir in folder.parents:
        raise Invalid("临时输出必须与原音频目录分离")
    state = control(folder, digest(words_data))
    if previous is None:
        previous = previous_records(audio_dir.parent)
    counters = collections.Counter(generated=0, reused=0, resumed=0, failed=0, deferred=0)
    ready = {}
    for name, text in refs.items():
        current = read_audio(audio_dir / (name + ".mp3"))
        sha = digest(current) if current is not None else None
        if current and (sha in (verified or {}) or inspect_mp3(current)[0] == "usable"):
            known = previous.get(name, {})
            source = known.get("source") if known.get("sha256") == sha else LEGACY
            ready[name] = record(current, source)
            counters["reused"] += 1
            continue
        target = folder / (name + ".mp3")
        item = state["files"].get(name)
        cached = read_audio(target)
        if (item and item.get("before") == sha and cached and
                item["record"] == record(cached, item["record"]["source"])
                and inspect_mp3(cached)[0] == "usable"):
            ready[name] = item["record"]
            counters["resumed"] += 1
            continue
        if limit is not None and counters["generated"] + counters["failed"] >= limit:
            counters["deferred"] += 1
            continue
        try:
            data, source = renderer(text)
            if inspect_mp3(data)[0] != "usable":
                raise Invalid("新音频不可用")
            info = record(data, source)
            state["files"][name] = {"before": sha, "record": info}
            publish(folder / "receipt.json", encoded(state) + b"\n")
            publish(target, data)
            ready[name] = info
            counters["generated"] += 1
        except (OSError, subprocess.SubprocessError, Invalid):
            # Count failures without logging the word, its path or an exception payload.
            counters["failed"] += 1
    return dict(counters), ready


def copy_verified(ready, originals, repairs, dest):
    """For a separate preview/publication staging tree, copy only exact approved bytes."""
    originals, repairs, dest = check_dir(originals), check_dir(repairs), check_dir(dest, create=True)
    for name, metadata in ready.items():
        if not NAME.fullmatch(name):
            raise Invalid("音频键不合法")
        filename = name + ".mp3"
        for folder in (originals, repairs):
            data = read_audio(folder / filename)
            if data and record(data, metadata["source"]) == metadata:
                publish(dest / filename, data)
                break
        else:
            raise Invalid("校验后音频已变化")


def main():
    parser = argparse.ArgumentParser(description="只读清点、隔离修复，或显式应用已核对的修复集")
    parser.add_argument("--words", type=Path, default=HERE / "words.js")
    parser.add_argument("--audio", type=Path, default=HERE / "audio")
    group = parser.add_mutually_exclusive_group()
    group.add_argument("--audit", action="store_true")
    group.add_argument("--repair-to", type=Path)
    group.add_argument("--verify-set", type=Path)
    group.add_argument("--apply-set", type=Path)
    parser.add_argument("--limit", type=int)
    args = parser.parse_args()
    os.umask(0o077)
    words = safe_read(args.words)
    jobs = voice_jobs(words)
    if jobs and (args.repair_to or args.verify_set or args.apply_set):
        raise SystemExit("三声线词表请通过 public_sync.py 生成和核验，不能套用旧版单声线修复件。")
    if args.repair_to:
        result, _ = prepare(words, args.audio, args.repair_to, limit=args.limit)
    elif args.verify_set or args.apply_set:
        result = verify_set(words, args.audio, args.verify_set or args.apply_set,
                            apply=bool(args.apply_set))
    else:
        result = audit(jobs or references(parse_words(words)[0]), args.audio)
    print(json.dumps(result, ensure_ascii=False))
    return 1 if result.get("failed") or result.get("deferred") else 0


if __name__ == "__main__":
    try:
        raise SystemExit(main())
    except (OSError, ValueError, KeyError, TypeError, ImportError, RuntimeError,
            AttributeError, subprocess.SubprocessError):
        raise SystemExit("音频处理未完成。请检查本机声线、解码器、词表和目录，已有录音保留。")
