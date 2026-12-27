#!/bin/bash
# 同一启动入口。上线并明确启用之前不扫描任何真实笔记，不提交或推送。
set -eu
umask 077
cd -- "$(dirname -- "$0")"
exec /usr/bin/python3 -B ./public_sync.py "$@"
