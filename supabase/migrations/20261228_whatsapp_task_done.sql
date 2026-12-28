-- "ביצעתי ✅" on a WhatsApp task reminder: which task the reminder was about
alter table "WhatsAppLog" add column if not exists "TodoTable" text;
alter table "WhatsAppLog" add column if not exists "TodoID" integer;
