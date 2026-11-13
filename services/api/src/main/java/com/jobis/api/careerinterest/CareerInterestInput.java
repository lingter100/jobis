package com.jobis.api.careerinterest;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.PositiveOrZero;
import jakarta.validation.constraints.Size;
import java.util.List;

/**
 * 이력·관심기업 화면 전체를 한 번에 교체 저장하는 요청. 값의 의미 검사(직무 목록·연차·기업 중복·개수)는 오류 코드를 구분하려고
 * 서비스에서 한다. 여기서는 요청 크기만 제한한다.
 */
public record CareerInterestInput(
    @NotBlank @Size(max = 19) String expectedOwnerId,
    @NotNull @PositiveOrZero Long revision,
    @Size(max = 20) String careerType,
    Integer totalCareerYears,
    @NotNull @Size(max = 50) List<@NotNull @Size(max = 100) String> jobCategories,
    @NotNull @Size(max = 50) List<@NotNull @Size(max = 200) String> companies) {}
