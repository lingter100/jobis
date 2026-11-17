package com.jobis.api.testsupport;

import java.lang.annotation.ElementType;
import java.lang.annotation.Retention;
import java.lang.annotation.RetentionPolicy;
import java.lang.annotation.Target;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.test.context.jdbc.Sql;
import org.springframework.test.context.jdbc.SqlConfig;

// 같은 설정의 컨텍스트 하나를 재사용하고 매 시험 전에 참조 순서대로 DB 상태를 비운다.
@Target(ElementType.TYPE)
@Retention(RetentionPolicy.RUNTIME)
@SpringBootTest(properties = {
    "spring.datasource.url=jdbc:h2:mem:shared-career;MODE=MySQL;DATABASE_TO_LOWER=TRUE;DB_CLOSE_DELAY=-1",
    "spring.jpa.hibernate.ddl-auto=none",
    "spring.sql.init.mode=always",
    "spring.sql.init.schema-locations=classpath:experience-test-schema.sql,classpath:career-interest-test-schema.sql,classpath:application-profile-test-schema.sql,classpath:cover-letter-test-schema.sql"
})
@AutoConfigureMockMvc
@Sql(scripts = "classpath:shared-career-cleanup.sql",
    config = @SqlConfig(transactionMode = SqlConfig.TransactionMode.ISOLATED))
public @interface CareerContextTest {}
