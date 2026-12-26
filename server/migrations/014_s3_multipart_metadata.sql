ALTER TABLE upload_sessions ADD COLUMN IF NOT EXISTS storage_upload_id text;
ALTER TABLE upload_parts ADD COLUMN IF NOT EXISTS etag text;
