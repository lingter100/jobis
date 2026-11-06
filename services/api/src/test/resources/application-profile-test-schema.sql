CREATE TABLE application_profile (
  member_id BIGINT NOT NULL PRIMARY KEY,
  revision BIGINT NOT NULL CHECK (revision > 0),
  rows_json TEXT NOT NULL,
  updated_at DATETIME(6) NOT NULL,
  FOREIGN KEY (member_id) REFERENCES app_member(id)
);
