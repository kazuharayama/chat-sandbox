CREATE EXTENSION IF NOT EXISTS vector;
CREATE TABLE IF NOT EXISTS sessions (
 id uuid PRIMARY KEY, title text NOT NULL, created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS messages (
 id uuid PRIMARY KEY, session_id uuid NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
 role text NOT NULL CHECK (role IN ('user','assistant')), content text NOT NULL, sources jsonb NOT NULL DEFAULT '[]', created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS messages_session_idx ON messages(session_id,created_at,id);
CREATE TABLE IF NOT EXISTS tasks (
 id uuid PRIMARY KEY, title text NOT NULL, description text, status text NOT NULL CHECK(status IN ('todo','in_progress','done')),
 sort_order integer NOT NULL DEFAULT 0, created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS documents (
 id uuid PRIMARY KEY, filename text NOT NULL, size bigint NOT NULL, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS chunks (
 document_id uuid NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
 ordinal integer NOT NULL, content text NOT NULL, model text NOT NULL, embedding vector NOT NULL,
 PRIMARY KEY(document_id, ordinal)
);
