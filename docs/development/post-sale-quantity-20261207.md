# 売却後のEC在庫連携・保管場所別在庫合算（2026-12-07）

- Orchestrator task: `task_91487677449ad4bf47`。隔離worktree: `E:/bello-worktrees/post-sale-quantity-20261207`、基準 `1514cf36`。
- 実装: Codex delegated worker / gpt-6.1-sol / medium。Orchestratorには外部workerの実行記録を残し、eco run成功とは扱っていない。
- 同一在庫の分割系譜、または明示された同一EC親商品・出品IDを使い、保管場所を横断して販売可能数を合算する。商品名やbarcodeの類似だけでは所属を決定しない。同じ親への販路追加を競合扱いしない。同じ販路の異なる出品ID、異なる親への紐付けは混在させない。
- 売却済み、発送済み・発送完了、破棄・廃棄、無償提供、保留・取り置き、入金待ち、業販専用、出庫中・到着待ち等を販売可能数から除外。数量不明、単位や状態の相違は保留する。
- 元在庫に正の残数があるまま発送済み・保留等へ変更された場合は、0在庫と推測せず連携全体を保留する。Yahoo数量繰延予約の販売可能残数は維持し、実際の全数売却による残数0とは区別する。
- 初回reviewで候補を発見し、そのID・版・所属を保存。実行・PC照合の再確認は対象IDの強整合読取と版確認を行い、全件scanを反復しない。元在庫の版は既存の売却・入金継続ガードで保護し、他場所在庫の変更は合算fingerprintで拒否する。
- 未送信のdispatch記録があるBASE停止は最大2回の再確認を許容する。送信の有無が不明な旧受付は読取照合を維持する。明示復旧用APIは旧token・同一出品ID・販売可能数0・最新公式状態・新しい停止確認を要求し、旧履歴を保持する。
- 旧PC在庫受付の自動化: 既存schedulerはEC段階のPostSaleErrorから、保存済みの未書込STOCK受付だけを1回再開する。最新在庫・注文・画像・live出品IDを再照合し、同一IDで新しい可用性期間を1回だけ作る。旧snapshotを履歴に保持し、既存preflightのNORMAL_UIへ戻す。書込開始済みは再開しない。手動処理済み注文除外を維持する。

## 検証

- 独立レビュー: 親Codexが6集約境界・実stock server・PostSale safetyを再実行してPASSを確認。
- 集約境界6件、desktop関連39件、sale automation35件、既存manual STOP9件、sale adjustment10件がPASS。
- 実stock server、実worker entryのIAM読取、実schedulerの1回再開、実desktopJobs/storeの期限切れ受付再開、PostSale安全回帰、API409境界、worker bundleチェックがPASS。
- Web source型検査（app/components/lib/amplify）PASS。通常の全体tscは既存のQA fixtureからmobile依存が不足する5件で失敗。AWS標準フルビルドはmobile依存を別途インストールする既存ルートで確認する。
- 隔離UI `http://127.0.0.1:43297/` と `/?unknown=1` は実PostSaleConfirmation＋架空データ。HTTP200、POST405、外部接続を禁止するCSPを確認。実在庫やECへの試験書込なし。
- SOLO・MARUNIは再処理していない。旧BASE2件の停止結果不明は未送信と断定できず、自動再送しない。

## 未確認部分

本番ビルド・deploy・verify、稼働worker設定、最新リリースの読取確認は公開後に別途記録する。実PC上での対象商品照合・実EC在庫変更の完了はローカルfixtureの合格とは区別する。
