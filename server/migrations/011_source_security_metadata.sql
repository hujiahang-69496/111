ALTER TABLE sources ADD COLUMN IF NOT EXISTS object_key text;
ALTER TABLE sources ADD COLUMN IF NOT EXISTS encryption_key_id text;
ALTER TABLE sources ADD COLUMN IF NOT EXISTS sensitivity text NOT NULL DEFAULT 'T2' CHECK (sensitivity IN ('T1','T2','T3','T4'));
ALTER TABLE sources ADD COLUMN IF NOT EXISTS external_share_disabled boolean NOT NULL DEFAULT true;
CREATE INDEX IF NOT EXISTS sources_object_key_idx ON sources (tenant_id, object_key);
