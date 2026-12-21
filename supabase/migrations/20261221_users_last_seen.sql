-- When the user last opened the app (stamped at most once a day per device by /api/seen).
-- Feeds the coach's daily "a week without the app" alert (email + WhatsApp).
alter table "Users" add column if not exists "LastSeenAt" timestamptz;
