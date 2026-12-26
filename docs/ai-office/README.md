# BELLO 社内AIオフィス 初期導入
旧メッセージの /inventory/messages を利用。在庫詳細から商品を指定可能。問い合わせの定期取得は本番停止を維持。旧問い合わせデータは移行・削除しない。
ログイン済みの /api/office → 既存問い合わせテーブル内 OFFICE#BELLO# 専用区画（room の config と task、chat、recent、pending、requests、locks、usage）→ SQS → inquiry-runtime。未配信は OfficeRecovery が毎分再確認。更新日時で競合を検知し、実行中のリースは210秒。最新40件、会話60件、待ち100件まで。
管理者は全担当・設定、編集者は自身の出品依頼と共有会話、閲覧者は共有会話の閲覧。設定の管理者欄は Cognito sub。承認は社内記録のみ。顧客送信、公開、実価格変更、Gitへの自動反映は未接続。共有会話に個人情報を記入しない。
出品は商品詳細から下書き、分析は対象月 YYYY-MM の登録額・滞留、開発は一時領域でカテゴリ名変更の差分検証。例 {"file":"lib/listing/commonCategories.json","categoryId":"dining-chair","from":"ダイニングチェア","to":"ダイニング用チェア"}。
Amplify ブランチへ通常デプロイ。既存の問い合わせランタイム設定と USER_POOL_ID を使用。OFFICE_AI_ENABLED は未設定、日次推論上限0。社内専用の予算承認・設定とモデル権限の検証までは有効化しない。既存顧客向け予算を転用しない。利用は設定と CloudWatch、AWS Cost Explorer で照合する。
障害時は管理者設定で全停止、個別停止後に結果を照合し再開。必要時は OfficeRecovery を停止し直前のリリースに戻す。MailPoll の停止を再確認する。
ローカルの業務・隔離開発・状態遷移・画面モデル19件合格。実推論、実機、全受入項目の完了を示すものではない。
