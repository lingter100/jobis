package com.jobis.api.community.repository;

import com.jobis.api.community.domain.CommunityPollOption;
import java.util.List;
import org.springframework.data.jpa.repository.JpaRepository;

public interface CommunityPollOptionRepository extends JpaRepository<CommunityPollOption, Long> {

  List<CommunityPollOption> findByPostIdOrderBySortOrder(Long postId);
}
