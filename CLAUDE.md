# Chat Sandbox — Claude Code

共通の開発指示は [AGENTS.md](AGENTS.md) を最初に読むこと。README.md は新版の起動・設計・対応状況、docs/TODO.md は優先順位の正本。端末間再開時は docs/AI-HANDOFF.md を読む。

@AGENTS.md

Claude 固有の注意:
- 初回は Plan を短く提示し、コードとテストの実物を確認してから編集。
- Docker build/pull、モデル取得、ボリューム削除、クラウド操作は AGENTS.md の承認ルールに従う。
- コンテキストをまたぐ場合は git diff、テスト結果、未完了タスクを残す。実行できていない検証を成功扱いしない。
- 旧版の Python/FastAPI 版は 2026-12-14 に削除した。必要なら git 履歴（コミット c38eb07）を見る。
