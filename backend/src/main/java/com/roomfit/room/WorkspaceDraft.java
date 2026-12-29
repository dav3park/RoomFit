package com.roomfit.room;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import org.springframework.data.domain.Persistable;

import java.time.Instant;

/**
 * 웹 작업실의 편집본. 방마다 하나다.
 *
 * <p>화면에만 필요한 값(색, 상품 모형의 크기 비율 등)도 잃지 않도록 웹이 보낸 JSON을 해석하지 않고 그대로 둔다.
 * 스캔 원본인 {@link Room}은 바꾸지 않는다.
 */
@Entity
@Table(name = "workspace_draft")
public class WorkspaceDraft implements Persistable<Long> {

    @Id
    private Long roomId;
    /** 저장할 때마다 1씩 늘어난다. */
    @Column(nullable = false)
    private long version;
    @Column(nullable = false, columnDefinition = "text")
    private String layoutJson;
    @Column(nullable = false)
    private Instant updatedAt;

    protected WorkspaceDraft() {
    }

    WorkspaceDraft(Long roomId, String layoutJson, Instant updatedAt) {
        this.roomId = roomId;
        this.version = 1;
        this.layoutJson = layoutJson;
        this.updatedAt = updatedAt;
    }

    /** 항상 새 행으로 넣는다. 그래야 동시에 처음 저장할 때 하나가 다른 하나를 덮어쓰지 않고 실패한다. */
    @Override
    public boolean isNew() {
        return true;
    }

    @Override
    public Long getId() {
        return roomId;
    }

    public long getVersion() {
        return version;
    }

    public String getLayoutJson() {
        return layoutJson;
    }

    public Instant getUpdatedAt() {
        return updatedAt;
    }
}
