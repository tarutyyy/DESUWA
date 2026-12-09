#!/bin/sh
# 使用量を見る(ミニ PC の ~/DESUWA で実行する)。
#   ./deploy/usage.sh        契約の枠(5時間の枠・週の枠)と、直近 1 日の会話の量
#   ./deploy/usage.sh 7      直近 7 日の会話の量
H="docker compose exec -T hermes /opt/hermes/.venv/bin/hermes"
$H usage 2>&1 | grep -v "install out of sync"
echo
$H insights --days "${1:-1}" 2>&1 | grep -v "install out of sync"
