package com.gymmanager.gym.repository;

import com.gymmanager.gym.domain.MemberAccount;
import org.springframework.data.jpa.repository.JpaRepository;

import java.util.Optional;

public interface MemberAccountRepository extends JpaRepository<MemberAccount, Long> {
    Optional<MemberAccount> findByMemberId(Long memberId);
}
