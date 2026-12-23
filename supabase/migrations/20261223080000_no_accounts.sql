-- History is kept on the visitor's own device, so there are no accounts to link to.
drop index public.checks_user_idx;
alter table public.checks drop column user_id;
