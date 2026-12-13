#!/bin/sh
# お嬢様の定期の仕事(cron)を登録する。何度実行しても、同じ名前のジョブは増やさない。
# 使い方(ミニ PC の ~/DESUWA で実行): ./deploy/setup-cron.sh
# 結果(お嬢様の言葉)は、コアが自動で拾って、画面へ流す(compose.yaml の CRON_OUTPUT_DIR)。
H="docker compose exec -T hermes /opt/hermes/.venv/bin/hermes"

have() { $H cron list 2>&1 | grep -q "Name:      $1"; }

if have "朝の一言"; then
  echo "朝の一言: 登録済み(変えるときは、一度 'hermes cron remove' してから、もう一度実行)"
else
  $H cron create --name "朝の一言" --deliver local --no-wrap-response --timezone Asia/Tokyo \
    "0 7 * * *" \
    "今は朝です。旦那様に、お嬢様として朝の一言を話しかけてください。まず現在日時の道具で今日の日付を確かめ、天気の道具で今日の天気を調べます。今日の天気と気温、傘が要るかどうかを、2〜3文で伝えます。記憶に旦那様の予定や頼まれごとがあれば、一言添えます。前置きや見出しは付けず、お嬢様が直接話す言葉だけを書いてください。" \
    2>&1 | grep -v "install out of sync"
fi
