-- GYM: celotelové tréningy zostavené AI. Tréningy sú osobné – patria prihlásenému používateľovi, nie rodine.

CREATE TABLE gym_workouts (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL,
  day TEXT NOT NULL,                    -- yyyy-MM-dd, na ktorý deň je tréning
  status TEXT NOT NULL DEFAULT 'open',  -- open = rozcvičený / pripravený, done = v histórii
  data TEXT NOT NULL,                   -- JSON: title, note, source (ai | random), settings, exercises s odcvičenými sériami
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  finished_at TEXT NOT NULL DEFAULT ''
);
CREATE INDEX gym_workouts_email ON gym_workouts(email, day);
-- naraz len jeden otvorený tréning
CREATE UNIQUE INDEX gym_workouts_open ON gym_workouts(email) WHERE status = 'open';

-- Posledné nastavenie generátora (cieľ, úroveň, čas, vybavenie, poznámka pre AI).
CREATE TABLE gym_prefs (
  email TEXT PRIMARY KEY,
  data TEXT NOT NULL
);
