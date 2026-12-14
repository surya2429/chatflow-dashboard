-- ============================================================================
-- 020_rcs_agents.sql
-- RCS Business Messaging: the Google agent a workspace connected, what Google sent us, and who said STOP.
-- The service-account key and the webhook client token are stored encrypted (AES-256-GCM, key from CONNECTIONS_SECRET / AI_SETTINGS_SECRET).
-- ============================================================================

CREATE TABLE rcs_agents (
  workspace_id        VARCHAR(100) PRIMARY KEY,
  agent_id            VARCHAR(200) NOT NULL,
  region              VARCHAR(10)  NOT NULL CHECK (region IN ('asia', 'europe', 'us')),
  client_email        VARCHAR(320) NOT NULL,
  key_enc             TEXT         NOT NULL,          -- the service-account key file
  client_token_enc    TEXT         NOT NULL,          -- signs what Google posts to our webhook
  hook_id             VARCHAR(40)  NOT NULL UNIQUE,   -- the unguessable part of the webhook address
  launch_state        VARCHAR(20)  NOT NULL DEFAULT 'UNKNOWN',
  webhook_verified_at TIMESTAMPTZ,
  connected_at        TIMESTAMPTZ  NOT NULL DEFAULT now(),
  updated_at          TIMESTAMPTZ  NOT NULL DEFAULT now()
);

-- Everything Google posts, once: Google delivers each event at least once, so the id is the key.
CREATE TABLE rcs_events (
  workspace_id VARCHAR(100) NOT NULL,
  event_id     VARCHAR(200) NOT NULL,
  kind         VARCHAR(20)  NOT NULL,
  phone        VARCHAR(20),
  payload      JSONB        NOT NULL,
  received_at  TIMESTAMPTZ  NOT NULL DEFAULT now(),
  PRIMARY KEY (workspace_id, event_id, kind)
);
CREATE INDEX idx_rcs_events_phone ON rcs_events (workspace_id, phone, received_at DESC);

-- People who wrote STOP (or whom Google reports as unsubscribed). Kept when an agent is disconnected.
CREATE TABLE rcs_optouts (
  workspace_id VARCHAR(100) NOT NULL,
  phone        VARCHAR(20)  NOT NULL,
  stopped_at   TIMESTAMPTZ  NOT NULL DEFAULT now(),
  PRIMARY KEY (workspace_id, phone)
);
