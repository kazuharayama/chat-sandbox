# TODO

## 新版移行（2026-12-10、最優先）

- [ ] 別 PC で README の CPU 起動手順、Docker build、モデル取得、polyglot/smoke.sh を実行して実測結果を残す。Go/Rust/React/PHP のビルド・単体テスト、Compose config を確認。Composer/Cargo の lockfile を生成し固定。
- [ ] RAG 文書登録→検索→削除、履歴復元、カンバン、失敗/中断 SSE の統合テスト。embedding 次元変更、同時チャット、文書登録の長時間処理、バックプレッシャーを検証。
- [ ] Go Agentic RAG: Supervisor、Plan/Retrieve/Evaluate/Answer、反復上限・タイムアウト・Tool Calling・承認境界。Google ADK Go の Ollama/OpenAI 互換接続を PoC で確認して採否を記録。
- [ ] Laravel Entra ID JWT/グループ検証とユーザー分離。公開前必須。DB の既存履歴/設定・文書移行を非破壊で設計。
- [ ] 管理 API・プロンプト版管理・モデル設定、Context Lab、PDF/画像/CLIP/Vision、STT/TTS、Azure Blob、Langfuse、Redis/ジョブ、Terraform の段階移行。旧 UI の未対応項目を整理。
- [ ] AI 向け共通ルールと README を実装に整合させる。

以下は旧 Python 版の残タスク。新版で完了したと扱わない。


端末横断の残タスク。**ここには「未完了」だけ書く**。終わったら消す。
詳細な経緯は `git log` と `docs/reviews/` を参照。
実行環境・承認が必要な操作は `AGENTS.md` と `docs/AI-HANDOFF.md` を参照。旧版記録の GPU 前提を別 PC に適用しない。

## ゴール

最終目標はループエンジニアリング（AI が自走して開発を回す仕組みを作る）。
土台としてハーネス → コンテキスト → プロンプト エンジニアリングが必要。
まず成否を機械が返す道具（`scripts/smoke.sh` / pytest = ハーネス）を固める。
個別タスクは、これに近づくかで優先順位づけする。

**最終更新**: 2026-08-04

## いますぐ

- [ ] **backend が起動できない（最優先ブロッカー / smoke.sh で判明）**
  - 症状: backend が `import langchain_ollama` でクラッシュ → アプリ全体が起動しない。`bash scripts/smoke.sh` は `RESULT: NG (backend unreachable)` を返す
  - 原因1: 現 backend イメージが **4ヶ月前**のもので langchain 0.1.x、**`langchain-ollama` が入っていない**（`requirements.txt` は langchain>=0.3.0 / langchain-ollama>=0.2.0 を要求）
  - 原因2: **再ビルドが失敗する** — `docker/backend/Dockerfile` の Piper モデル取得 URL が **HTTP 404**（HuggingFace `.../ja_JP/amitaro/medium/ja_JP-amitaro-medium.onnx`）。`wget` が exit 8 で止まる
  - 次の手順: ① Dockerfile の Piper 取得 URL を正しいものに直す（or 取得失敗を致命化しない）→ ② **再ビルド（ビルドは承認必須）** → ③ `bash scripts/smoke.sh` が `RESULT: OK` になるか確認
- [ ] **動作確認** — `openai_compatible` プロバイダーでチャット / `EMBEDDING_PROVIDER` 切替（アプリが起動できてから）

## あとで（既知のギャップ）

- [ ] chunk_size / overlap のハードコード解消（管理画面から変更可に）
- [ ] ユーザー単位のデータ分離（セッション・ドキュメントをユーザーに紐付け）
- [ ] `CLAUDE.md` から腐る記述を削る — ディレクトリ構成・API一覧は実装から読めるため必ずズレる。直近の「docs を実装に整合」コミット群の発生源
- [ ] Vitest 整備（フロントエンド）

## やらないこと

- **GitHub Actions / CI を作らない** — ローカル LLM 前提のアプリなので噛み合わない。判定はこのマシンの中で完結させる
- **重複ドキュメントを増やさない** — 仕様・進捗の正本は既存ファイルに足す。ユーザー指定の AI 向け入口・引き継ぎ手順は例外
- **未確認の値を書かない** — エンドポイント・ポート・環境変数名は grep して実物を見てから書く
- **報告を「たぶん動きます」で終わらせない** — 実行したコマンドと実際の出力を示す

---
_直近完了 (2026-08-04): pytest 導入（`backend/pytest.ini`・`conftest.py`・`tests/test_models.py`、1本 green）・`scripts/smoke.sh` 作成・CLAUDE.md に「実行環境」「変更後の確認」「破壊的操作」節を追加。_

_直近完了 (2026-06-17): ローカルLLM汎用化（`openai_compatible` 追加）・命名整理・DBスキーマ一本化・doc-review 指摘のドキュメント整合。_
