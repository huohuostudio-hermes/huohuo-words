#!/usr/bin/env python3
"""Content-addressed manifest for the public dictionary. No private data or network."""
from __future__ import annotations

import hashlib
import json
import os
import re
import stat
import tempfile
from pathlib import Path

NAME = re.compile(r"[0-9a-f]{16}")
HASH = re.compile(r"[0-9a-f]{64}")
SOURCES = {"legacy:unknown", "SpeakFlow Kokoro v1.0 af_heart",
           "macOS Evan (Enhanced)", "macOS Samantha"}


class Invalid(ValueError):
    """Do not include a file name, note, credential or subprocess stderr in errors."""


def digest(data):
    return hashlib.sha256(data).hexdigest()


def encoded(value):
    return json.dumps(value, ensure_ascii=False, separators=(",", ":"),
                      allow_nan=False).encode("utf-8")


def check_dir(directory, create=False):
    path = Path(directory).absolute()
    if path.resolve() != path:
        raise Invalid("目录路径含符号链接")
    if create:
        path.mkdir(mode=0o700, parents=True, exist_ok=True)
    if not path.is_dir():
        raise Invalid("目录不可用")
    return path


def safe_read(path, *, max_size=128 * 1024 * 1024):
    """Reject symlink/hardlink aliases, non-files and concurrent replacement."""
    path = Path(path).absolute()
    if path.is_symlink() or path.resolve() != path:
        raise Invalid("不允许文件链接")
    flags = os.O_RDONLY | os.O_NONBLOCK | getattr(os, "O_NOFOLLOW_ANY", os.O_NOFOLLOW)
    fd = os.open(path, flags)
    with os.fdopen(fd, "rb") as f:
        info = os.fstat(fd)
        if not stat.S_ISREG(info.st_mode) or info.st_nlink != 1 or info.st_size > max_size:
            raise Invalid("不是受支持的普通文件")
        value = f.read(info.st_size + 1)
        current = path.lstat()
        if (len(value) != info.st_size or info.st_mtime_ns != current.st_mtime_ns
                or (info.st_dev, info.st_ino) != (current.st_dev, current.st_ino)):
            raise Invalid("文件在读取途中变化")
        return value


def publish(path, data):
    """Single-file atomic replacement. Compare bytes to preserve unchanged mtimes."""
    path = Path(path)
    check_dir(path.parent, create=True)
    if path.is_symlink():
        raise Invalid("不允许写入链接")
    if path.exists() and safe_read(path) == data:
        return False
    fd, temp = tempfile.mkstemp(dir=path.parent, prefix=".huohuo-")
    try:
        with os.fdopen(fd, "wb") as stream:
            if stream.write(data) != len(data):
                raise Invalid("写入不完整")
            stream.flush()
            os.fsync(stream.fileno())
        if path.suffix == ".mp3" and safe_read(temp) != data:
            raise Invalid("临时音频与通过解码的内容不一致")
        os.replace(temp, path)
    finally:
        Path(temp).unlink(missing_ok=True)
    return True


def parse_words(data):
    """JSON only. No eval, extra script statements or ambiguous delimiter matching."""
    text = data.decode("utf-8")
    decoder = json.JSONDecoder()
    values, pos = [], 0
    for marker in ("window.WORDS = ", "window.SOURCES = "):
        if not text.startswith(marker, pos):
            raise Invalid("词表格式错误")
        value, pos = decoder.raw_decode(text, pos + len(marker))
        if not isinstance(value, list) or not text.startswith(";\n", pos):
            raise Invalid("词表不是数组或缺少结束标记")
        if not all(isinstance(item, dict) for item in value):
            raise Invalid("词条格式错误")
        pos += 2
        values.append(value)
    if pos != len(text):
        raise Invalid("词表尾部异常")
    return tuple(values)


def words_bytes(words, sources):
    # One object per line keeps insertions and replacements cheap to transfer.
    def array(items):
        return b"[\n" + b",\n".join(map(encoded, items)) + b"\n]"
    return (b"window.WORDS = " + array(words)
            + b";\nwindow.SOURCES = " + array(sources) + b";\n")


def references(words):
    result = {}
    for word in words:
        for item in [word] + word.get("senses", []):
            if "audioFile" not in item:
                continue
            name, text = item["audioFile"], item["word"].strip()
            if "clips" in item:
                if __package__:
                    from .voice_pack import spoken
                else:
                    from voice_pack import spoken
                if item["clips"].get("word",{}).get("ryan") != name:
                    raise Invalid("默认发音与 Ryan 不匹配")
                # Two annotated headwords may intentionally share the same English reading.
                text = spoken(text,"word")
            if not NAME.fullmatch(name) or not text or "\0" in text:
                raise Invalid("音频引用不合法")
            if result.setdefault(name, text).casefold() != text.casefold():
                raise Invalid("音频键冲突")
    return result


def difference(old, new):
    """Linear-time byte ranges over UTF-8 lines. The client must verify the final SHA."""
    offsets, pos = {}, 0
    for line in old.splitlines(keepends=True):
        offsets.setdefault(line, pos)
        pos += len(line)
    ops, literal = [], bytearray()
    for line in new.splitlines(keepends=True):
        if line not in offsets:
            literal.extend(line)
            continue
        if literal:
            ops.append(literal.decode("utf-8"))
            literal.clear()
        if ops and isinstance(ops[-1], list):
            start, length = ops[-1]
            if old.startswith(line, start + length):
                ops[-1][1] += len(line)
                continue
        ops.append([offsets[line], len(line)])
    if literal:
        ops.append(literal.decode("utf-8"))
    return {"schema": 1, "from": digest(old), "to": digest(new), "ops": ops}


def previous_manifest(root, word_hash):
    try:
        previous = json.loads(safe_read(root / "catalog.json", max_size=8192))
        delta = previous["delta"]
        name = "delta/" + word_hash + ".json"
        if (previous["words"] == word_hash and delta and delta["path"] == name
                and HASH.fullmatch(delta["from"]) and check_dir(root / "delta")
                and digest(safe_read(root / name)) == delta["sha256"]):
            return {"from": delta["from"], "path": name, "sha256": delta["sha256"]}
    except (FileNotFoundError, KeyError, TypeError, ValueError):
        pass
    return None


def voice_jobs(words):
    """An upgraded snapshot must be a complete, reproducible plan including source branches."""
    rows, sources = parse_words(words)
    if not any("clips" in row for row in rows + sources):
        return None
    if __package__:
        from .voice_pack import plan
    else:
        from voice_pack import plan
    expected, jobs = plan(words)
    if expected != words:
        raise Invalid("词表与三声线引用不相符")
    return jobs


def build_catalog(root, old_words=None, *, metadata=None):
    """Publish audio map + optional patch before changing the manifest pointer.

    metadata may be supplied by gen_audio after a full decode, to avoid re-decoding.
    Calling with only a directory performs an independent full decode.
    """
    root = check_dir(root)
    words = safe_read(root / "words.js")
    jobs = voice_jobs(words)
    refs = jobs if jobs is not None else references(parse_words(words)[0])
    if jobs:
        if __package__:
            from .voice_pack import matches
            from .gen_audio import inspect_mp3, previous_records
        else:
            from voice_pack import matches
            from gen_audio import inspect_mp3, previous_records
        inspect_all = metadata is None
        if inspect_all:
            metadata = previous_records(root)
    if metadata is None:
        if __package__:
            from .gen_audio import verified_map
        else:
            from gen_audio import verified_map
        metadata = verified_map(refs, root / "audio")
    files = {}
    if refs:
        check_dir(root / "audio")
    for name in sorted(refs):
        record = metadata.get(name, {})
        raw = safe_read(root / "audio" / (name + ".mp3"))
        if jobs:
            voice = jobs[name]["voice"]
            if (not matches(raw,record,voice) or
                    (inspect_all and inspect_mp3(raw)[0] != "usable")):
                raise Invalid("声线或文件校验失败")
            files[name] = {k: record[k] for k in ("sha256","source","bytes","voice")}
            continue
        if (not raw or record.get("sha256") != digest(raw)
                or record.get("source") not in SOURCES or record.get("bytes") != len(raw)):
            raise Invalid("在用音频未全部验证")
        files[name] = {k: record[k] for k in ("sha256", "source", "bytes")}
    audio = encoded({"schema": 1, "files": files}) + b"\n"
    sha = digest(words)
    marker = {"schema": 1, "words": sha, "audio": digest(audio), "delta": None}
    if jobs:
        marker["voices"] = 1
    if old_words and old_words != words:
        parse_words(old_words)
        delta = encoded(difference(old_words, words)) + b"\n"
        if len(delta) < len(words):
            name = "delta/" + sha + ".json"
            publish(root / name, delta)
            marker["delta"] = {"from": digest(old_words), "path": name, "sha256": digest(delta)}
    else:
        marker["delta"] = previous_manifest(root, sha)
    publish(root / "audio-map.json", audio)
    publish(root / "catalog.json", encoded(marker) + b"\n")
    return marker
