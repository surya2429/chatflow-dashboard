-- Dashboard sign-in: each account belongs to one client and may change only that client's bots.
CREATE TABLE client_users (
  email         VARCHAR(320) PRIMARY KEY CHECK (email = lower(email)),
  client_id     UUID NOT NULL REFERENCES clients(id) ON DELETE CASCADE,
  name          VARCHAR(256) NOT NULL,
  -- "scrypt$salt$hash" (hashPassword in src/billing/admin.ts)
  password_hash TEXT NOT NULL,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX idx_client_users_client ON client_users (client_id);
