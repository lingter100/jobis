package com.jobis.api.membership;

/** 등급별 하루 한도를 거는 AI 작업. ai_usage.task_type 값과 같다 (ADR-0149). */
public enum AiTaskType {
  DRAFT,
  REVISION
}
