ALTER TABLE findings ADD COLUMN IF NOT EXISTS reviewed_at timestamptz;
ALTER TABLE findings ADD COLUMN IF NOT EXISTS reviewed_by uuid REFERENCES employees(id);
CREATE TABLE IF NOT EXISTS workshop_review_delegation (
 singleton boolean PRIMARY KEY DEFAULT true CHECK(singleton),
 delegate_id uuid REFERENCES employees(id),
 delegated_by uuid REFERENCES employees(id),
 expires_at timestamptz,
 updated_at timestamptz NOT NULL DEFAULT now()
);
INSERT INTO workshop_review_delegation(singleton) VALUES(true) ON CONFLICT DO NOTHING;
CREATE INDEX IF NOT EXISTS findings_pending_review_idx ON findings(created_at DESC) WHERE kind='finding' AND reviewed_at IS NULL;
