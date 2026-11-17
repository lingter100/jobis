package com.jobis.api.formobservation;

import java.util.List;
import org.springframework.jdbc.core.JdbcTemplate;

/**
 * 연결 해제는 그 PC에 걸린 작업 표를 모두 정리한다. 시험마다 만드는 표가 달라, 그 시험이 만들지 않은 표는 해제가 읽는 열만 가진
 * 빈 표로 채운다. 이미 있는 표(전체 스키마)는 건드리지 않는다.
 */
final class PcDeviceWorkTables {
  private PcDeviceWorkTables() {}
  static void ensure(JdbcTemplate jdbc) {
    for(String ddl:List.of(
        "automation_input_observation(id CHAR(36) PRIMARY KEY,member_id BIGINT,device_id CHAR(36))",
        "automation_input_approval(id CHAR(36) PRIMARY KEY,member_id BIGINT,observation_id CHAR(36),state VARCHAR(16),revoked_at TIMESTAMP)",
        "automation_input_job(id CHAR(36) PRIMARY KEY,member_id BIGINT,device_id CHAR(36),state VARCHAR(24),error_code VARCHAR(64),updated_at TIMESTAMP)",
        "automation_action_program(id CHAR(36) PRIMARY KEY,job_id CHAR(36),member_id BIGINT,device_id CHAR(36),state VARCHAR(24),revoked_at TIMESTAMP)",
        "automation_draft_preparation(id CHAR(36) PRIMARY KEY,member_id BIGINT,device_id CHAR(36),state VARCHAR(24),updated_at TIMESTAMP)",
        "automation_draft_recheck(id CHAR(36) PRIMARY KEY,member_id BIGINT,device_id CHAR(36),state VARCHAR(32),completed_at TIMESTAMP)",
        "automation_action_recheck(id CHAR(36) PRIMARY KEY,job_id CHAR(36),member_id BIGINT,device_id CHAR(36),state VARCHAR(24),completed_at TIMESTAMP)"))
      jdbc.execute("CREATE TABLE IF NOT EXISTS "+ddl);
  }
}
