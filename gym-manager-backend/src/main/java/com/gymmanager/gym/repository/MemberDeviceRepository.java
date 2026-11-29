package com.gymmanager.gym.repository;

import com.gymmanager.gym.domain.MemberDevice;
import org.springframework.data.jpa.repository.JpaRepository;

import java.util.List;

public interface MemberDeviceRepository extends JpaRepository<MemberDevice, Long> {
    List<MemberDevice> findByAccountId(Long accountId);
}
