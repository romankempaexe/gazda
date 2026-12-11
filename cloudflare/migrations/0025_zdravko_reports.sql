-- Zdravko: história správ od lekára rozobraných cez AI (výsledok rozboru + fotka správy).
CREATE TABLE zdravko_reports (
  id TEXT PRIMARY KEY,
  household_id TEXT NOT NULL,
  member_id TEXT NOT NULL,
  report_date TEXT NOT NULL DEFAULT '',
  data TEXT NOT NULL,
  image TEXT NOT NULL DEFAULT '',
  created_by TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX zdravko_reports_household ON zdravko_reports(household_id, report_date);

CREATE TRIGGER zdravko_reports_rev_insert AFTER INSERT ON zdravko_reports
BEGIN
  UPDATE households SET zdravko_rev = zdravko_rev + 1 WHERE id = NEW.household_id;
END;
CREATE TRIGGER zdravko_reports_rev_update AFTER UPDATE ON zdravko_reports
BEGIN
  UPDATE households SET zdravko_rev = zdravko_rev + 1 WHERE id = NEW.household_id;
END;
CREATE TRIGGER zdravko_reports_rev_delete AFTER DELETE ON zdravko_reports
BEGIN
  UPDATE households SET zdravko_rev = zdravko_rev + 1 WHERE id = OLD.household_id;
END;
