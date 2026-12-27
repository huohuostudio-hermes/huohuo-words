#!/usr/bin/env python3
"""Publish the public dictionary only. Explicit opt-in, separate index and resumable push."""
from __future__ import annotations

import argparse
import contextlib
import fcntl
import io
import json
import os
import re
import subprocess
import tempfile
from pathlib import Path

if __package__:
    from . import gen_audio
    from .catalog import (build_catalog, check_dir, digest, encoded, parse_words,
                          previous_manifest, publish, references, safe_read, voice_jobs)
    from .sync_words import WORD_DIR, compile_words, public_files
else:
    import gen_audio
    from catalog import (build_catalog, check_dir, digest, encoded, parse_words,
                         previous_manifest, publish, references, safe_read, voice_jobs)
    from sync_words import WORD_DIR, compile_words, public_files

ROOT = Path(__file__).resolve().parent
ALLOWED = re.compile(r"(?:words\.js|catalog\.json|audio-map\.json|"
                     r"audio/[0-9a-f]{16}\.mp3|delta/[0-9a-f]{64}\.json)")
OID = re.compile("[0-9a-f]{40}(?:[0-9a-f]{24})?")


class Problem(Exception):
    """Only fixed, non-sensitive diagnostic strings may be displayed."""


def git(root, *args, stdin=None, label="Git 检查"):
    try:
        env = {k: v for k, v in os.environ.items()
               if k not in {"GIT_DIR", "GIT_WORK_TREE", "GIT_INDEX_FILE", "GIT_COMMON_DIR"}
               and not k.startswith("GIT_TRACE")}
        env["GIT_TERMINAL_PROMPT"] = "0"
        run = subprocess.run(["git", "-C", root, *args], input=stdin, capture_output=True,
                             timeout=120, env=env)
    except (OSError, subprocess.TimeoutExpired):
        raise Problem(label + "未完成")
    if run.returncode:
        raise Problem(label + "失败")
    return run.stdout


def oid(root, ref="HEAD"):
    value = git(root, "rev-parse", "--verify", ref + "^{commit}").decode().strip()
    if not OID.fullmatch(value):
        raise Problem("提交标识异常")
    return value


def origin(root):
    fetch = git(root, "remote", "get-url", "--all", "origin").splitlines()
    push = git(root, "remote", "get-url", "--push", "--all", "origin").splitlines()
    if len(fetch) != 1 or fetch != push:
        raise Problem("需要唯一且一致的 origin 收发地址")
    return digest(fetch[0])


def check_branch(root):
    if (Path(os.fsdecode(git(root, "rev-parse", "--show-toplevel").strip())) != root
            or git(root, "symbolic-ref", "--short", "HEAD").strip() != b"main"):
        raise Problem("仅可在正式词库 main 根目录发布")
    if git(root, "diff", "--cached", "--name-only", "-z"):
        raise Problem("检测到已有暂存内容，已保留并暂停")
    for state in ("MERGE_HEAD", "REBASE_HEAD", "CHERRY_PICK_HEAD", "rebase-merge", "rebase-apply"):
        if (root / ".git" / state).exists():
            raise Problem("检测到进行中的 Git 操作，已暂停")


def active_paths(root):
    """Allow unrelated untracked files, never read or stage them as generated audio."""
    raw = git(root, "status", "--porcelain", "-z", "--no-renames", "--untracked-files=all", "--ignored",
              "--", "words.js", "audio-map.json", "catalog.json", "audio", "delta")
    return {os.fsdecode(item[3:]) for item in raw.split(b"\0") if item}


@contextlib.contextmanager
def locked(state):
    state = check_dir(state, create=True)
    fd = os.open(state / "lock", os.O_RDWR | os.O_CREAT | os.O_NOFOLLOW, 0o600)
    try:
        try:
            fcntl.flock(fd, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except BlockingIOError:
            raise Problem("已有同步任务在运行，本次未执行")
        yield state
    finally:
        os.close(fd)


def read_state(state):
    try:
        settings = json.loads(safe_read(state / "state.json"))
        if settings["schema"] != 1:
            raise Problem("发布记录版本不匹配")
        return settings
    except FileNotFoundError:
        return {"schema": 1, "enabled": False}


def write_state(state, settings):
    publish(state / "state.json", encoded(settings) + b"\n")


def maybe(path):
    try:
        return safe_read(path)
    except FileNotFoundError:
        return None


def snapshot(source):
    info = public_files(source)
    return digest(encoded([(str(k), *v) for k, v in info.items()]))


def affected(words, marker):
    paths = {"words.js", "catalog.json", "audio-map.json"}
    paths.update("audio/" + name + ".mp3" for name in (voice_jobs(words) or references(parse_words(words)[0])))
    if marker["delta"]:
        paths.add(marker["delta"]["path"])
    if not all(ALLOWED.fullmatch(p) for p in paths):
        raise Problem("出现非公开产物路径")
    return paths


def seed_repaired(previous, audio, bundle, refs, dest, records):
    if previous is None:
        raise Problem("应用修复集前需先提供对应旧词表")
    gen_audio.verify_set(previous, audio, bundle)
    old = references(parse_words(previous)[0])
    receipt = gen_audio.control(bundle, digest(previous))
    check_dir(dest, create=True)
    for name, text in refs.items():
        path = name + ".mp3"
        if name in receipt["files"] and old.get(name) == text:
            data = safe_read(bundle / path)
            meta = receipt["files"][name]["record"]
            if gen_audio.record(data, meta["source"]) != meta:
                raise Problem("待用修复件已变化")
            records[name] = meta
        else:
            data = maybe(audio / path)
        if data:
            publish(dest / path, data)
    return dest


def build(root, source, out, state, settings, bundle=None, *, publishing=False):
    """All generated data goes into a fresh, separate tree, never the active index."""
    out = out.absolute()
    if (root == out or root in out.parents or out in root.parents or
            source == out or source in out.parents or out in source.parents):
        raise Problem("预演输出须为空目录且与词库及笔记隔离")
    out = check_dir(out, create=True)
    if any(out.iterdir()):
        raise Problem("预演输出须为空目录且与词库及笔记隔离")
    previous = maybe(root / "words.js")
    words = compile_words(source, previous)
    # Keep the original migration/repair path available for old-format repositories only.
    # Once upgraded, never silently substitute a single voice, even if a helper is missing.
    if settings.get("voices") or (previous and voice_jobs(previous)):
        if __package__:
            from . import voice_pack
        else:
            import voice_pack
        if bundle:
            raise Problem("三声线词表不接受旧版单声线修复包")
        words, jobs = voice_pack.plan(words)
    else:
        jobs = None
    refs = jobs or references(parse_words(words)[0])
    paths = {"audio/" + name + ".mp3" for name in refs}
    paths.update(("words.js", "catalog.json", "audio-map.json", "delta/" + digest(words) + ".json"))
    if publishing and active_paths(root) & paths:
        raise Problem("待更新的文件已有本地改动，未覆盖")
    audio = root / "audio"
    if not audio.exists():
        audio = state / "empty-audio"
        check_dir(audio, create=True)
    check_dir(audio)
    old_records = gen_audio.previous_records(root)
    if bundle:
        audio = seed_repaired(previous, audio, check_dir(bundle), refs, state / "input" / digest(words),
                              old_records)
    repairs = state / "repairs" / digest(words)
    validated = set(settings.get("verified", [])) if settings.get("validator") == gen_audio.VALIDATOR else set()
    if jobs:
        stats,ready = voice_pack.prepare(jobs,root,out,state/"voice-cache",
                                         root/".git"/"huohuo-words-v1"/"render",validated)
    else:
        stats, ready = gen_audio.prepare(words, audio, repairs, verified=validated,
                                         previous=old_records)
    if stats["failed"] or len(ready) != len(refs):
        raise Problem("音频未完整通过，成果已保留，待重试")
    if not jobs:
        gen_audio.copy_verified(ready, audio, repairs, out / "audio")
    publish(out / "words.js", words)
    if previous == words:
        delta = previous_manifest(root, digest(words))
        if delta:
            publish(out / delta["path"], safe_read(root / delta["path"]))
            publish(out / "catalog.json", safe_read(root / "catalog.json"))
    marker = build_catalog(out, old_words=previous, metadata=ready)
    allowed = affected(words, marker)
    changed = {p: digest(safe_read(out / p)) for p in sorted(allowed)
               if maybe(root / p) != safe_read(out / p)}
    return changed, stats, sorted({v["sha256"] for v in ready.values()})


def verify_commit(root, base, commit, changed):
    if (not OID.fullmatch(base) or not OID.fullmatch(commit)
            or git(root, "rev-list", "--parents", "-n", "1", commit).decode().split() != [commit, base]):
        raise Problem("自动提交的父版本不符")
    diff = git(root, "diff", "--no-renames", "--name-only", "-z", base, commit)
    paths = {os.fsdecode(k) for k in diff.split(b"\0") if k}
    if not paths or paths != changed.keys() or not all(ALLOWED.fullmatch(p) for p in paths):
        raise Problem("实际提交范围与预演不符")
    # Bound memory even if a batch contains large clips. Avoid spawning a Git process
    # per word during the initial repair or a long-delayed incremental publication.
    keys = list(changed)
    for index in range(0, len(keys), 16):
        group = keys[index:index + 16]
        spec = "".join(commit + ":" + k + "\n" for k in group).encode()
        blobs = io.BytesIO(git(root, "cat-file", "--batch", stdin=spec))
        for path in group:
            header = blobs.readline().split()
            if len(header) != 3 or header[1] != b"blob":
                raise Problem("实际提交对象异常")
            raw = blobs.read(int(header[2]))
            if blobs.read(1) != b"\n" or digest(raw) != changed[path]:
                raise Problem("实际提交内容与预演不符")


def make_commit(root, base, out, changed, temp):
    """A detached temporary checkout keeps the user's files, branch and index untouched."""
    stage = temp / "git-checkout"
    git(root, "worktree", "add", "--quiet", "--detach", stage, base, label="隔离检出")
    try:
        for path in changed:
            if not ALLOWED.fullmatch(path):
                raise Problem("拒绝非授权文件")
            publish(stage / path, safe_read(out / path))
        spec = b"".join(os.fsencode(k) + b"\0" for k in changed)
        flags = ("--pathspec-from-file=-", "--pathspec-file-nul")
        git(stage, "add", *flags, stdin=spec, label="隔离暂存")
        paths = git(stage, "diff", "--cached", "--name-only", "-z", "--no-renames")
        if {os.fsdecode(p) for p in paths.split(b"\0") if p} != changed.keys():
            raise Problem("候选文件范围不匹配，未提交")
        git(stage, "-c", "user.name=huohuo", "-c", "user.email=huohuo@users.noreply.github.com",
            "commit", "-q", "-m", "更新公开词表与已校验的发音", "--only", *flags,
            stdin=spec, label="提交")
        commit = oid(stage)
        verify_commit(stage, base, commit, changed)
        return commit
    finally:
        # The only checkout removed here was created above inside our private temporary dir.
        git(root, "worktree", "remove", "--force", stage, label="清理本轮隔离副本")


def remote_head(root):
    result = git(root, "ls-remote", "--exit-code", "--heads", "origin", "refs/heads/main",
                 label="远端版本核对").split()
    if len(result) != 2 or result[1] != b"refs/heads/main":
        raise Problem("未能核对远端分支")
    return result[0].decode()


def send_pending(root, state, settings):
    pending = settings["pending"]
    base, commit = pending["base"], pending["commit"]
    if settings["origin"] != origin(root):
        raise Problem("远端已变化，未发送")
    check_branch(root)
    verify_commit(root, base, commit, pending["changed"])
    if oid(root) == base:
        if active_paths(root) & pending["changed"].keys():
            raise Problem("本地候选文件已变化，未覆盖")
        git(root, "merge", "--quiet", "--ff-only", "--no-edit", commit, label="本地快进")
    if oid(root) != commit:
        raise Problem("本地分支已变化，未发送")
    remote = remote_head(root)
    if remote == base:
        git(root, "push", "--quiet", "origin", commit + ":refs/heads/main", label="推送")
        remote = remote_head(root)
    if remote != commit:
        raise Problem("远端版本不同，未确认推送")
    # A disconnect can leave the remote updated but the local tracking ref stale.
    if oid(root, "origin/main") != commit:
        git(root, "fetch", "--quiet", "--no-tags", "origin",
            "refs/heads/main:refs/remotes/origin/main", label="远端跟踪记录恢复")
        if oid(root, "origin/main") != commit:
            raise Problem("远端再次变化，未确认推送")
    del settings["pending"]
    write_state(state, settings)
    print("已确认远端 main 收到指定提交，网页部署与手机更新尚未核验。")


def run(root, source, args):
    if args.preview:
        with tempfile.TemporaryDirectory(prefix="huohuo-preview-") as d:
            tmp = Path(d).resolve()
            output = args.output.absolute() if args.output else tmp / "output"
            changed, stats, _ = build(root, source, output, tmp / "state", {}, args.repaired)
            print("本地预演完成，未提交或推送。", json.dumps(dict(stats, candidates=len(changed))))
        return
    if args.output or (args.repaired and not args.publish) or (args.source and not args.publish):
        raise Problem("自选来源和修复件仅供显式预演或单次发布")
    manual = args.publish or args.enable_automatic or args.disable_automatic
    state = root / ".git" / "huohuo-words-v1"
    if not manual and not (state / "state.json").is_file():
        print("自动发布未启用，本次未扫描、提交或推送。")
        return
    check_dir(root / ".git")
    with locked(state):
        settings = read_state(state)
        if args.disable_automatic:
            settings["enabled"] = False
            write_state(state, settings)
            print("自动发布已暂停，待发送记录保留。")
            return
        if not manual and not settings["enabled"]:
            print("自动发布未启用。")
            return
        check_branch(root)
        remote = origin(root)
        if args.enable_automatic:
            if settings.get("pending") or oid(root) != oid(root, "origin/main"):
                raise Problem("有待处理提交，未启用自动发布")
            settings.update(enabled=True, origin=remote)
            write_state(state, settings)
            print("已启用原词库任务的自动发布。尚未扫描、提交或推送。")
            return
        if settings.get("origin", remote) != remote:
            raise Problem("远端已变化，需要重新核对")
        settings["origin"] = remote
        if settings.get("pending"):
            send_pending(root, state, settings)
            return
        base = oid(root)
        if oid(root, "origin/main") != base:
            raise Problem("本地有其他提交或远端分叉，未自动推送")
        manifest = snapshot(source)
        if (not args.publish and settings.get("clean") == [base, manifest]
                and settings.get("validator") == gen_audio.VALIDATOR
                and not active_paths(root)):
            print("公开来源与已校验版本未变化，未访问网络。")
            return
        with tempfile.TemporaryDirectory(prefix="huohuo-build-") as d:
            temp = Path(d).resolve()
            out = temp / "output"
            changed, stats, verified = build(root, source, out, state, settings, args.repaired,
                                              publishing=True)
            if snapshot(source) != manifest or oid(root) != base:
                raise Problem("构建期间来源或分支发生变化，待重试")
            if json.loads(safe_read(out/"catalog.json")).get("voices") == 1:
                settings["voices"] = 1
            settings["verified"] = verified
            settings["validator"] = gen_audio.VALIDATOR
            if not changed:
                settings["clean"] = [base, manifest]
                write_state(state, settings)
                print("公开产物无变动，未推送。")
                return
            commit = make_commit(root, base, out, changed, temp)
            if oid(root) != base or snapshot(source) != manifest:
                raise Problem("候选构建后来源或分支变化，未合入")
            settings["pending"] = dict(base=base, commit=commit, changed=changed)
            settings["clean"] = [commit, manifest]
            write_state(state, settings)
            send_pending(root, state, settings)


def main():
    parser = argparse.ArgumentParser(description="仅处理公开词表；空参数入口须先显式启用")
    action = parser.add_mutually_exclusive_group()
    action.add_argument("--preview", action="store_true", help="隔离构建和候选检查，不调用 Git 或外网")
    action.add_argument("--publish", action="store_true", help="确已获准后单次提交并推送")
    action.add_argument("--enable-automatic", action="store_true", help="已获准时允许原任务持续更新")
    action.add_argument("--disable-automatic", action="store_true", help="保留待推送记录，停用自动发布")
    parser.add_argument("--source", type=Path)
    parser.add_argument("--output", type=Path)
    parser.add_argument("--repaired", type=Path)
    args = parser.parse_args()
    os.umask(0o077)
    run(ROOT, (args.source or Path(WORD_DIR)).absolute(), args)


if __name__ == "__main__":
    try:
        main()
    except Problem as exc:
        raise SystemExit(str(exc) + "。未确认上线。")
    except (OSError, ValueError, KeyError, TypeError, ImportError, AttributeError, RuntimeError):
        raise SystemExit("本次未完成，请检查公开来源、发音、目录与版本。未确认上线。")
