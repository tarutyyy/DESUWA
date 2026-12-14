#!/usr/bin/env bash
# ミニ PC を、GitHub の最新に更新する。置き場(チェックアウト)のブランチと同じ名前を追う。
#   本番: ~/DESUWA(main)    試験運用: ~/DESUWA-staging(staging)
#   ./deploy/update.sh           最新を取り込み、変わった部分だけ、箱を作り直して、元気になるまで待つ
#   ./deploy/update.sh --check   何が変わり、何をするかだけを見せる(何も変えない)
#   手元から: ssh <ユーザー>@<ミニ PC のアドレス> '~/DESUWA/deploy/update.sh'
#
# 変わったファイルで、やることを決める:
#   core/ gui/ .dockerignore        → コアの箱を作り直す(画面の試験が通らないと、箱はできない)
#   compose.yaml                    → docker compose up -d(定義が変わった箱が、作り直される)
#   deploy/hermes/                  → Hermes の箱を作り直す(設定は、起動のたびに箱へコピーされるため)
#   docs/ など                      → 何もしない
# 守ること: main と staging 以外のブランチ・作業ツリーに変更あり・手元が GitHub より進んでいる(分かれている)ときは、何も変えずに止まる。
set -euo pipefail

cd "$(dirname "$0")/.."
COMPOSE=${COMPOSE_CMD:-docker compose}       # 試験で差し替える
WAIT_SECONDS=${UPDATE_WAIT_SECONDS:-120}     # 元気になるのを待つ上限
SKIP_WAIT=${UPDATE_SKIP_WAIT:-0}             # 試験で、箱の確認を省く

die() { echo "止めました: $*" >&2; exit 1; }

check_only=0
case "${1:-}" in
  "") ;;
  --check) check_only=1 ;;
  -h|--help) sed -n '2,14p' "$0"; exit 0 ;;
  *) echo "使い方: deploy/update.sh [--check]" >&2; exit 2 ;;
esac

branch=$(git branch --show-current)
case "$branch" in
  main|staging) ;;
  *) die "main か staging ブランチではありません($branch)" ;;
esac
# 追跡しているファイルに変更があれば、止まる(取り込みに混ざらないように)。追跡外のファイルは、見ない。
if ! git diff --quiet || ! git diff --cached --quiet; then
  die "作業ツリーに、コミットしていない変更があります(git status で確認してください)"
fi

old=$(git rev-parse HEAD)
git fetch --quiet origin "$branch"
new=$(git rev-parse "origin/$branch")

if [ "$old" = "$new" ]; then
  echo "更新はありません(いま $(git rev-parse --short HEAD): $(git log -1 --format=%s))。"
  $COMPOSE ps 2>/dev/null || true
  exit 0
fi

git merge-base --is-ancestor "$old" "$new" || die "手元が GitHub と分かれています(手元にだけあるコミットがあります)。自動では更新しません"

echo "取り込むコミット:"
git log --oneline "$old..$new" | sed 's/^/  /'

changes=$(git diff --name-only "$old" "$new")
need_core=0; need_up=0; need_hermes=0
grep -qE '^(core/|gui/|\.dockerignore$)' <<<"$changes" && need_core=1
grep -qE '^compose\.yaml$' <<<"$changes" && need_up=1
grep -qE '^deploy/hermes/' <<<"$changes" && need_hermes=1

echo "やること:"
[ $need_core -eq 1 ]   && echo "  - コアの箱を作り直す(docker compose up -d --build core)"
[ $need_up -eq 1 ]     && echo "  - compose.yaml が変わったので、docker compose up -d"
[ $need_hermes -eq 1 ] && echo "  - Hermes の設定が変わったので、Hermes の箱を作り直す(--force-recreate hermes)"
[ $need_core -eq 0 ] && [ $need_up -eq 0 ] && [ $need_hermes -eq 0 ] && echo "  - 箱の作り直しは要りません(文書などだけの変更)"

if [ $check_only -eq 1 ]; then
  echo "(--check なので、何も変えていません)"
  exit 0
fi

git merge --ff-only --quiet "$new"
echo "取り込みました: $(git rev-parse --short HEAD)"

# うまくいかなかったときに、戻すためのコマンド(最後に必ず見せる)
rollback="cd $(pwd) && git reset --hard ${old} && $COMPOSE up -d --build core"
# 取り込みは済んでいるので、このスクリプトを、もう一度動かしても「更新はありません」になる。作り直しだけ、やり直すコマンドも見せる。
retry="cd $(pwd) && $COMPOSE up -d --build core"
fail() { echo "止めました: $*" >&2; echo "作り直しだけ、やり直すとき: $retry" >&2; echo "取り込み前に戻すとき: $rollback" >&2; exit 1; }
trap 'echo; echo "更新の途中で失敗しました。古い箱は、作り直しに成功するまで動き続けています。"; echo "作り直しだけ、やり直すとき: $retry"; echo "取り込み前に戻すとき: $rollback"' ERR

[ $need_core -eq 1 ]   && $COMPOSE up -d --build core
[ $need_up -eq 1 ]     && $COMPOSE up -d
[ $need_hermes -eq 1 ] && $COMPOSE up -d --force-recreate hermes

# 箱が元気(healthy)になるまで待つ
if [ "$SKIP_WAIT" != "1" ]; then
  for svc in core hermes; do
    id=$($COMPOSE ps -q "$svc")
    [ -n "$id" ] || fail "$svc の箱が見つかりません"
    status=""
    for _ in $(seq 1 "$WAIT_SECONDS"); do
      status=$(docker inspect -f '{{.State.Health.Status}}' "$id" 2>/dev/null || echo "?")
      [ "$status" = "healthy" ] && break
      sleep 1
    done
    [ "$status" = "healthy" ] || fail "$svc が ${WAIT_SECONDS} 秒たっても元気(healthy)になりません(いま: $status)"
    echo "  $svc: healthy"
  done
fi

trap - ERR
echo
$COMPOSE ps 2>/dev/null || true
echo "更新が終わりました: $(git log -1 --format='%h %s')"
echo "取り込み前に戻すとき: $rollback"
