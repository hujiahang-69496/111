ALTER TABLE agent_grants ADD COLUMN IF NOT EXISTS used_tokens integer NOT NULL DEFAULT 0;
