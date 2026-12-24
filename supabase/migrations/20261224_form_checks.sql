-- Form checks: a photo of a trainee in an exercise, the joints found on it, the angles,
-- and the coach's review. Phase 1: ATG split squat, Romanian deadlift, seated good morning,
-- standing pancake. Run inside BEGIN; ... COMMIT;
--
-- The photo itself stays in Google Drive through the existing media flow (MediaFiles);
-- a form check only points at it by FileID.

-- 0) Find the ExerciseIDs to connect (step 4 below)
-- SELECT "ExerciseID", "Name" FROM "Exercises"
-- WHERE "Name" ILIKE '%split%' OR "Name" ILIKE '%ATG%' OR "Name" ILIKE '%romanian%' OR "Name" ILIKE '%RDL%'
--    OR "Name" ILIKE '%good morning%' OR "Name" ILIKE '%pancake%' OR "Name" ILIKE '%פנקייק%';

-- 1) Which exercises have a form check, and which measuring template each uses.
--    TemplateKey is one of the templates in lib/form-check/templates.ts: 'atg' | 'rdl' | 'sgm' | 'pancake_standing'
create table if not exists "ExerciseFormChecks" (
  "ExerciseID" integer primary key references "Exercises"("ExerciseID") on delete cascade,
  "TemplateKey" text not null,
  "IsActive" boolean not null default true,
  "CreatedAt" timestamptz not null default now()
);

-- 2) Progression levels of an exercise (e.g. ATG: elevated 15 cm -> elevated 5 cm -> floor).
--    Optional target: the level counts as reached when TargetMetricKey reaches TargetValue.
create table if not exists "FormProgressionLevels" (
  "LevelID" bigserial primary key,
  "ExerciseID" integer not null references "Exercises"("ExerciseID") on delete cascade,
  "LevelOrder" smallint not null,
  "Name" text not null,
  "TargetMetricKey" text,
  "TargetValue" numeric,
  "TargetDirection" text not null default 'max' check ("TargetDirection" in ('max','min')),
  unique ("ExerciseID", "LevelOrder")
);

-- 3) One photo-based check.
create table if not exists "FormChecks" (
  "FormCheckID" bigserial primary key,
  "Email" text not null references "Users"("Email") on delete cascade,   -- the trainee
  "ExerciseID" integer not null references "Exercises"("ExerciseID") on delete cascade,
  "LevelID" bigint references "FormProgressionLevels"("LevelID") on delete set null,
  "HandSide" text check ("HandSide" in ('Right','Left')),                -- front leg in ATG; null otherwise
  "CalendarID" integer,                                                  -- the workout it came from, when there is one
  "FileID" integer,                                                      -- MediaFiles."FileID" (photo in Drive)
  "Keypoints" jsonb not null,               -- [[x,y], ...] 0..1 of the photo; 33 body points + index 33 = toe tip
  "ImageAspect" real not null default 1,    -- photo width / height, to draw the skeleton undistorted
  "CameraSide" text check ("CameraSide" in ('Right','Left')),
  "CreatedBy" text not null,                -- who uploaded (trainee or coach)
  "AdjustedBy" text,                        -- who last moved points by hand
  "ReviewStatus" text not null default 'pending' check ("ReviewStatus" in ('pending','approved','needs_work')),
  "ReviewTags" text[] not null default '{}',
  "CoachNote" text,
  "ReviewedBy" text,
  "ReviewedAt" timestamptz,
  "CapturedAt" timestamptz not null default now(),
  "CreatedAt" timestamptz not null default now()
);
create index if not exists form_checks_email_exercise on "FormChecks" ("Email", "ExerciseID", "CapturedAt");
create index if not exists form_checks_pending on "FormChecks" ("ReviewStatus") where "ReviewStatus" = 'pending';

-- 4) One row per angle. AutoValueDeg = what the model measured before anyone moved a point.
create table if not exists "FormCheckMeasurements" (
  "MeasurementID" bigserial primary key,
  "FormCheckID" bigint not null references "FormChecks"("FormCheckID") on delete cascade,
  "MetricKey" text not null,
  "ValueDeg" numeric not null,
  "AutoValueDeg" numeric,
  "Adjusted" boolean not null default false,
  unique ("FormCheckID", "MetricKey")
);

-- 5) Row level security: own rows, a coach's active trainees, admin (same pattern as ExerciseLogs).
alter table "ExerciseFormChecks" enable row level security;
alter table "FormProgressionLevels" enable row level security;
alter table "FormChecks" enable row level security;
alter table "FormCheckMeasurements" enable row level security;

create or replace function form_check_can_access(target_email text) returns boolean
language sql stable security definer set search_path = public as $$
  select target_email = auth.jwt() ->> 'email'
      or exists (select 1 from "CoachTrainees" ct
                 where ct."CoachEmail" = auth.jwt() ->> 'email'
                   and ct."TraineeEmail" = target_email and ct."Active" = true)
      or exists (select 1 from "Users" u
                 where u."Email" = auth.jwt() ->> 'email' and lower(u."Role"::text) = 'admin');
$$;

create or replace function form_check_is_staff() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from "Users" u
                 where u."Email" = auth.jwt() ->> 'email' and lower(u."Role"::text) in ('admin','coach'));
$$;

-- Exercise settings and levels: everyone signed in reads; coaches and admins write.
drop policy if exists "efc_read" on "ExerciseFormChecks";
create policy "efc_read" on "ExerciseFormChecks" for select to authenticated using (true);
drop policy if exists "efc_write" on "ExerciseFormChecks";
create policy "efc_write" on "ExerciseFormChecks" for all to authenticated
  using (form_check_is_staff()) with check (form_check_is_staff());

drop policy if exists "fpl_read" on "FormProgressionLevels";
create policy "fpl_read" on "FormProgressionLevels" for select to authenticated using (true);
drop policy if exists "fpl_write" on "FormProgressionLevels";
create policy "fpl_write" on "FormProgressionLevels" for all to authenticated
  using (form_check_is_staff()) with check (form_check_is_staff());

-- Checks: the trainee, their active coach and admins.
drop policy if exists "fc_all" on "FormChecks";
create policy "fc_all" on "FormChecks" for all to authenticated
  using (form_check_can_access("Email")) with check (form_check_can_access("Email"));

drop policy if exists "fcm_all" on "FormCheckMeasurements";
create policy "fcm_all" on "FormCheckMeasurements" for all to authenticated
  using (exists (select 1 from "FormChecks" f where f."FormCheckID" = "FormCheckMeasurements"."FormCheckID"
                 and form_check_can_access(f."Email")))
  with check (exists (select 1 from "FormChecks" f where f."FormCheckID" = "FormCheckMeasurements"."FormCheckID"
                 and form_check_can_access(f."Email")));

drop policy if exists "fc_service" on "FormChecks";
create policy "fc_service" on "FormChecks" for all to service_role using (true) with check (true);
drop policy if exists "fcm_service" on "FormCheckMeasurements";
create policy "fcm_service" on "FormCheckMeasurements" for all to service_role using (true) with check (true);

-- 6) Connect the exercises (replace the IDs with the ones from step 0) and add ATG levels.
-- insert into "ExerciseFormChecks" ("ExerciseID","TemplateKey") values
--   (<ATG_ID>, 'atg'), (<RDL_ID>, 'rdl'), (<SGM_ID>, 'sgm'), (<PANCAKE_ID>, 'pancake_standing')
-- on conflict ("ExerciseID") do update set "TemplateKey" = excluded."TemplateKey", "IsActive" = true;
--
-- insert into "FormProgressionLevels" ("ExerciseID","LevelOrder","Name","TargetMetricKey","TargetValue") values
--   (<ATG_ID>, 1, 'מוגבה 15 ס״מ', 'atg_knee', 130),
--   (<ATG_ID>, 2, 'מוגבה 5 ס״מ',  'atg_knee', 130),
--   (<ATG_ID>, 3, 'רצפה',          'atg_knee', 135)
-- on conflict ("ExerciseID","LevelOrder") do nothing;
