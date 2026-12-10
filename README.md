# Chat Sandbox — Laravel / Rust / Go 移行版

既存の React UI を維持し、Python/FastAPI バックエンドを段階的に置換するローカル RAG チャット。**このブランチは初期移行版（MVP）であり、旧版と完全互換ではありません。Docker 実機での検証は未実施です。**

## 設計

- Laravel 12 / PHP 8.3: 公開 API、セッション・会話履歴・タスク管理、入力検証、SSE 中継。会話とタスクの DB 書き込みを担当。
- Rust / Axum / SQLx: UTF-8 文書のチャンク化、OpenAI 互換 Embedding、pgvector 類似度検索、文書管理。文書とベクトルの DB 書き込みを担当。
- Go: LLM の OpenAI 互換 API 呼び出し、検索→回答生成、SSE。標準ライブラリで実装し、将来の ADK Go / 自作エージェントループの境界を分離。
- React / TypeScript / Vite: 既存 UI。新版では /api を Vite が Laravel にプロキシ。
- PostgreSQL 16 + pgvector、Ollama、Docker Compose。Python アプリサービスは起動しない。推論サーバー内部の実装言語は制限しない。

```mermaid
flowchart LR
  UI[React] -->|HTTP / SSE| API[Laravel]
  API -->|run| GO[Go agent]
  API -->|documents| R[Rust retrieval]
  GO -->|search| R
  API --> PG[(PostgreSQL)]
  R --> PG
  R -->|embeddings| LLM[Ollama / OpenAI compatible]
  GO -->|stream| LLM
```

公開 API は Laravel のみ（ローカル開発では Vite 経由）。Go/Rust/DB は Compose 内部ネットワークのみ。サービス間は HTTP/JSON と SSE。各 DB テーブルの書き込み責任は分離する。

## チャット処理と進捗表示（現在の実装）

```mermaid
sequenceDiagram
  actor U as ユーザー
  participant UI as React / Vite
  participant API as Laravel
  participant GO as Go agent
  participant R as Rust retrieval
  participant PG as PostgreSQL / pgvector
  participant M as Ollama / OpenAI互換
  U->>UI: メッセージ送信
  UI->>API: POST /chat/stream
  API->>PG: セッションと履歴の取得
  API->>GO: POST /run
  opt RAG 有効
    GO-->>API: step / retrieve
    API-->>UI: 関連文書を検索
    GO->>R: POST /search
    R->>M: Embedding
    R->>PG: ベクトル類似度検索
    R-->>GO: 関連チャンク
  end
  GO-->>API: sources / step: answer
  API-->>UI: 参照元・LLMで回答生成
  GO->>M: chat completions / stream
  loop 応答トークン
    M-->>GO: delta
    GO-->>API: token
    API-->>UI: 回答テキスト
  end
  GO-->>API: done
  API->>PG: 会話履歴保存
  API-->>UI: done
```

現在は SSE の step イベントを React の ChatWindow でバッジとして表示する。検索と回答生成の開始を通知する方式で、完了チェックや進捗率・所要時間、履歴へのステップ永続化は未実装。内部推論の逐語表示ではない。エラー時は成功扱いしない。

### 将来のエージェント制御（未実装）

```mermaid
flowchart TD
  Q[質問受信] --> S[Supervisor / ルーティング]
  S --> P[検索計画]
  P --> R[ツール・RAG検索]
  R --> E{取得結果の評価}
  E -->|十分| A[回答生成]
  E -->|不足・上限内| P
  E -->|上限到達| F[不足を明示]
  A --> V[参照元・回答表示]
  F --> V
```

将来は各ステップの開始・完了・失敗、反復回数を SSE で表示できる設計とする。ADK Go の採否はローカル LLM 互換性の検証後に決める。

## 導入（Linux / macOS / Windows WSL2）

Git、Docker Engine または Docker Desktop、Compose v2、curl、bash が必要。CPU を既定とする。GPU 不要だが初回イメージ取得・モデル取得の容量と時間に注意。空き容量を確認してから実行。旧版と同時に起動すると 5174 が競合するので片方を止める。

```bash
git clone -b docs/laravel-rust-go-architecture https://github.com/kazuharayama/chat-sandbox.git
cd chat-sandbox
df -h
docker compose -p chat-polyglot -f compose.polyglot.yml up -d --build
docker compose -p chat-polyglot -f compose.polyglot.yml exec ollama ollama pull gemma2:2b
docker compose -p chat-polyglot -f compose.polyglot.yml exec ollama ollama pull nomic-embed-text
```

ブラウザ: http://127.0.0.1:5174 。テキストを送信し、履歴が保存されるか確認する。ドキュメント画面で UTF-8 の TXT/MD/CSV を登録し、その内容を質問する。タスク画面ではカンバンを操作する。

```bash
bash polyglot/smoke.sh
docker compose -p chat-polyglot -f compose.polyglot.yml logs --tail=100 api agent retrieval
docker compose -p chat-polyglot -f compose.polyglot.yml down
```

down はデータを保持する。**down -v は実行しない。** 旧版 DB とは別ボリュームで、履歴・文書の自動移行は行わない。既存データを上書きしない。DB 初期化 SQL は新規ボリュームでのみ実行されるため、後続の変更はマイグレーションを用意すること。

### RTX 3090 など NVIDIA GPU の PC

NVIDIA ドライバと Container Toolkit（または Docker Desktop の対応 GPU 環境）が必要。GPU 搭載機でだけ GPU override を使用する。

```bash
docker compose -p chat-polyglot -f compose.polyglot.yml -f compose.polyglot.gpu.yml up -d --build
```

モデル取得・ログ・停止は同じ project 名と compose ファイル指定で行う。ARM64 を含む各プラットフォームのイメージ可用性は未検証。

### 別 PC の LLM / vLLM

起動前に shell または git 管理外の .env に設定する。URL はコンテナから到達可能な OpenAI 互換 API の /v1 まで。ホスト PC の Ollama は host.docker.internal を使える構成。別 PC のサービスは実際の LAN IP と認証・FW を確認。未認証の LLM を公開ネットワークへ露出しない。

| 変数 | 既定値 |
|---|---|
| POLYGLOT_LLM_BASE_URL | http://ollama:11434/v1 |
| POLYGLOT_LLM_MODEL | gemma2:2b |
| POLYGLOT_LLM_API_KEY | 空 |
| EMBEDDING_URL | http://ollama:11434/v1 |
| EMBEDDING_MODEL | nomic-embed-text |
| EMBEDDING_API_KEY | 空 |

Embedding のモデル・次元変更時は文書を再登録する。同名モデルの内容が変わった場合も再登録が必要。

## 移行状況

| 機能 | 新版 |
|---|---|
| React チャット / 履歴 / SSE | 初期実装・実機未検証 |
| TXT/MD/CSV のベクトル RAG / ソース表示 | 初期実装・実機未検証 |
| カンバン | 初期実装・実機未検証 |
| Ollama / OpenAI互換 LLM | 初期実装・実機未検証 |
| PDF / 画像 / CLIP / Vision / 音声 | 未移行（UI の一部に旧機能が残る） |
| Entra ID、ユーザー分離、Azure Blob | 未移行 |
| 管理画面、Context Lab、Langfuse | 未移行 |
| Supervisor / Agentic RAG / ADK Go | 未移行（現状は検索→回答の固定フロー） |
| Redis、Terraform 新構成 | 未移行 |

本版は **単一ユーザー・localhost 専用**。認証未実装、開発用 DB パスワードと APP_KEY を使用するので LAN・本番公開禁止。文書は DB にチャンクとして保存（元ファイル・Azure Blob は未移行）。SSE 中断時に途中応答は保存しない。旧版は従来の docker-compose.yml を使う。

## 開発ロードマップ

[TODO / 開発バックログ](docs/TODO.md) が今後の開発の正本。優先順位 P0〜P3、固定 ID、現在の状態、受入条件で管理する。最初は CPU での起動とスモーク検証、次に既存機能の復元と Go エージェント化。GraphRAG、MCP、長期メモリ、自律開発は将来候補（採用未確定）。

## テスト・AI 引き継ぎ

```bash
cd polyglot/agent && go test ./...
cd ../retrieval && cargo test
cd ../../frontend && npm ci && npm run build
```

上記はユーザー環境で実行する手順で、今回の実行結果は未取得。依存 lockfile (Composer / Cargo) の生成・コミットも未完了。既存のスモークは旧版用。新版は polyglot/smoke.sh。スモークは実際に会話を作成する。

AI 開発ルール（共通の正本）: [AGENTS.md](AGENTS.md)。ツール別入口: [Claude Code](CLAUDE.md)、[Gemini CLI](GEMINI.md)、[GitHub Copilot](.github/copilot-instructions.md)、[Cursor](.cursor/rules/project.mdc)。[端末間引き継ぎ・再開手順](docs/AI-HANDOFF.md) を参照。製品要件 [PRD](docs/PRD.md)、未完了 [TODO](docs/TODO.md)。旧設計・機能一覧は移行前の参照資料。
