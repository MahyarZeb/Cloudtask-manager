-- =========================================================
-- CloudTask — initial schema
-- File: 0001_create_tasks.sql
-- Author: Yasim Malik (23I-3001)
-- =========================================================

-- The tasks table stores all CloudTask items.
-- status is restricted to two values so the API can trust it.
CREATE TABLE IF NOT EXISTS tasks (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  title       TEXT    NOT NULL,
  description TEXT    DEFAULT '',
  status      TEXT    NOT NULL DEFAULT 'pending'
                CHECK (status IN ('pending', 'completed')),
  created_at  TEXT    NOT NULL DEFAULT (datetime('now')),
  updated_at  TEXT    NOT NULL DEFAULT (datetime('now'))
);

-- Index on status makes filter queries faster (SELECT ... WHERE status = 'pending').
CREATE INDEX IF NOT EXISTS idx_tasks_status ON tasks(status);