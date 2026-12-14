-- ============================================================================
-- 021_rcs_data.sql
-- RCS: settings, contacts (which double as conversations), messages, campaigns and automation rules. All per workspace.
-- ============================================================================

CREATE TABLE rcs_settings (
  workspace_id VARCHAR(100) PRIMARY KEY,
  settings     JSONB        NOT NULL,
  updated_at   TIMESTAMPTZ  NOT NULL DEFAULT now()
);

-- A contact is also the conversation with them: unread count, open/resolved and the last message live here.
CREATE TABLE rcs_contacts (
  workspace_id    VARCHAR(100) NOT NULL,
  phone           VARCHAR(20)  NOT NULL,
  name            VARCHAR(200) NOT NULL DEFAULT '',
  tags            TEXT[]       NOT NULL DEFAULT '{}',
  reach           VARCHAR(10)  NOT NULL DEFAULT 'unknown' CHECK (reach IN ('rcs', 'sms_only', 'unknown')),
  reach_checked_at TIMESTAMPTZ,
  status          VARCHAR(10)  NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'resolved')),
  unread          INTEGER      NOT NULL DEFAULT 0,
  last_preview    VARCHAR(200) NOT NULL DEFAULT '',
  last_message_at TIMESTAMPTZ,
  last_inbound_at TIMESTAMPTZ,
  created_at      TIMESTAMPTZ  NOT NULL DEFAULT now(),
  PRIMARY KEY (workspace_id, phone)
);
CREATE INDEX idx_rcs_contacts_recent ON rcs_contacts (workspace_id, last_message_at DESC) WHERE last_message_at IS NOT NULL;

CREATE TABLE rcs_campaigns (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id VARCHAR(100) NOT NULL,
  name         VARCHAR(200) NOT NULL,
  draft        JSONB        NOT NULL,
  tag          VARCHAR(100),                      -- audience: contacts with this tag, or everyone
  traffic      VARCHAR(20)  NOT NULL,
  sms_fallback BOOLEAN      NOT NULL DEFAULT false,
  status       VARCHAR(12)  NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'scheduled', 'sending', 'sent', 'failed', 'cancelled')),
  scheduled_at TIMESTAMPTZ,
  started_at   TIMESTAMPTZ,
  finished_at  TIMESTAMPTZ,
  error        TEXT,
  created_at   TIMESTAMPTZ  NOT NULL DEFAULT now()
);
CREATE INDEX idx_rcs_campaigns_ws ON rcs_campaigns (workspace_id, created_at DESC);

-- One row per person a campaign was planned for: what happened to them is kept, so a restart resumes and nobody gets it twice.
CREATE TABLE rcs_campaign_recipients (
  campaign_id UUID         NOT NULL REFERENCES rcs_campaigns(id) ON DELETE CASCADE,
  phone       VARCHAR(20)  NOT NULL,
  status      VARCHAR(10)  NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'sent', 'skipped', 'failed')),
  reason      VARCHAR(40),
  message_id  VARCHAR(100),
  PRIMARY KEY (campaign_id, phone)
);

CREATE TABLE rcs_messages (
  id           BIGSERIAL PRIMARY KEY,
  workspace_id VARCHAR(100) NOT NULL,
  phone        VARCHAR(20)  NOT NULL,
  direction    VARCHAR(3)   NOT NULL CHECK (direction IN ('in', 'out')),
  message_id   VARCHAR(100) NOT NULL,             -- Google's id for what they sent, ours for what we sent
  kind         VARCHAR(10)  NOT NULL,             -- text, card, carousel, tap, location, file
  body         JSONB        NOT NULL,
  via          VARCHAR(10),                       -- rcs, or rcs_text when the phone could not show the rich version
  traffic      VARCHAR(20),
  source       VARCHAR(12),                       -- inbox, campaign, rule, stop_reply, test
  campaign_id  UUID,
  status       VARCHAR(10)  NOT NULL DEFAULT 'sent' CHECK (status IN ('sending', 'sent', 'delivered', 'read', 'failed', 'expired')),
  error        TEXT,
  created_at   TIMESTAMPTZ  NOT NULL DEFAULT now(),
  delivered_at TIMESTAMPTZ,
  read_at      TIMESTAMPTZ,
  UNIQUE (workspace_id, direction, message_id)
);
CREATE INDEX idx_rcs_messages_chat ON rcs_messages (workspace_id, phone, created_at);
CREATE INDEX idx_rcs_messages_time ON rcs_messages (workspace_id, created_at);
CREATE INDEX idx_rcs_messages_campaign ON rcs_messages (campaign_id) WHERE campaign_id IS NOT NULL;

CREATE TABLE rcs_rules (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id VARCHAR(100) NOT NULL,
  position     BIGSERIAL,                         -- the first rule that fits answers: oldest first
  name         VARCHAR(200) NOT NULL,
  trigger      VARCHAR(10)  NOT NULL CHECK (trigger IN ('keyword', 'button', 'first', 'any')),
  words        TEXT[]       NOT NULL DEFAULT '{}',
  draft        JSONB        NOT NULL,
  active       BOOLEAN      NOT NULL DEFAULT true,
  hits         INTEGER      NOT NULL DEFAULT 0,
  created_at   TIMESTAMPTZ  NOT NULL DEFAULT now()
);
CREATE INDEX idx_rcs_rules_ws ON rcs_rules (workspace_id, position);
