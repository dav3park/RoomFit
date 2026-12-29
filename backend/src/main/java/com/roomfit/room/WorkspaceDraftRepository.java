package com.roomfit.room;

import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import org.springframework.transaction.annotation.Transactional;

import java.time.Instant;

public interface WorkspaceDraftRepository extends JpaRepository<WorkspaceDraft, Long> {

    /** 버전이 그대로일 때만 바꾼다. 확인과 저장이 한 문장이라 동시에 저장해도 하나만 성공한다. */
    @Transactional
    @Modifying(clearAutomatically = true)
    @Query("""
            update WorkspaceDraft d set d.layoutJson = :layoutJson, d.updatedAt = :updatedAt, d.version = d.version + 1
            where d.roomId = :roomId and d.version = :baseVersion
            """)
    int replace(@Param("roomId") Long roomId, @Param("baseVersion") long baseVersion,
                @Param("layoutJson") String layoutJson, @Param("updatedAt") Instant updatedAt);

    @Transactional
    @Modifying
    @Query("delete from WorkspaceDraft d where d.roomId = :roomId")
    void deleteByRoomId(@Param("roomId") Long roomId);
}
