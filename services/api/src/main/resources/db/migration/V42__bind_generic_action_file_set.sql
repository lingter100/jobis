ALTER TABLE automation_action_lease
  ADD COLUMN material_set_json MEDIUMTEXT NULL;
ALTER TABLE automation_action_lease
  ADD COLUMN read_only_match BOOLEAN NOT NULL DEFAULT FALSE;
