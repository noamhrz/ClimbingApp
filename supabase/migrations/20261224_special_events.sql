-- Special events (competition, outdoor trip...) marked in the calendar.
-- 1) the trainee's own name and description of the event, on the calendar row
alter table "Calendar" add column if not exists "EventName" text;
alter table "Calendar" add column if not exists "EventDescription" text;

-- 2) one shared workout row that every event is scheduled under (like the free session).
--    Identified in code by Category = 'אירוע' (lib/special-event.ts). Not assigned to anyone.
insert into "Workouts" ("Name", "Category", "Description", "WhenToPractice", "WorkoutNotes", "VideoURL",
                        "containClimbing", "containExercise", "EstimatedClimbingTime", "EstimatedTotalTime",
                        "CalculatedExercisesTime", "IsActive", "CreatedBy", "UpdatedAt")
select 'אירוע', 'אירוע', 'אירוע מיוחד: תחרות, טריפ סלעים, יום מבחן...', '', '', '',
       false, false, 0, 0, 0, true, 'noam.hrz@gmail.com', now()
where not exists (select 1 from "Workouts" where "Category" = 'אירוע');

select "WorkoutID", "Name" from "Workouts" where "Category" = 'אירוע';
