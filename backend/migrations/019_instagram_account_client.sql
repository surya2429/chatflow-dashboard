-- Each connected Instagram account belongs to a client. Accounts connected before this belong to the first client.
ALTER TABLE instagram_accounts
  ADD COLUMN client_id UUID NOT NULL DEFAULT '00000000-0000-0000-0000-000000000001' REFERENCES clients(id) ON DELETE CASCADE;
ALTER TABLE instagram_accounts ALTER COLUMN client_id DROP DEFAULT;

CREATE INDEX idx_instagram_accounts_client ON instagram_accounts (client_id);
