package com.roomfit.room;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.roomfit.common.CustomException;
import com.roomfit.common.ErrorCode;
import com.roomfit.room.dto.WorkspaceDraftRequest;
import com.roomfit.room.dto.WorkspaceDraftResponse;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.stereotype.Service;

import java.time.Instant;

@Service
public class WorkspaceDraftService {

    /** 가구를 최대로 놓은 방이 수십 KB라 넉넉한 값이다. */
    private static final int MAX_LAYOUT_LENGTH = 1_000_000;

    private final WorkspaceDraftRepository drafts;
    private final RoomAccessService roomAccessService;
    private final ObjectMapper objectMapper;

    public WorkspaceDraftService(WorkspaceDraftRepository drafts, RoomAccessService roomAccessService,
                                 ObjectMapper objectMapper) {
        this.drafts = drafts;
        this.roomAccessService = roomAccessService;
        this.objectMapper = objectMapper;
    }

    public WorkspaceDraftResponse find(Long roomId) {
        roomAccessService.findReadableRoom(roomId);
        return drafts.findById(roomId)
                .map(draft -> new WorkspaceDraftResponse(draft.getVersion(), draft.getUpdatedAt(), parse(draft.getLayoutJson())))
                .orElseGet(() -> new WorkspaceDraftResponse(0, null, null));
    }

    /** 겹치거나 방을 벗어난 가구가 있어도 저장한다. 작업실은 문제를 알려 주기만 하고 막지 않는다. */
    public WorkspaceDraftResponse save(Long roomId, WorkspaceDraftRequest request) {
        Room room = roomAccessService.findWritableRoom(roomId);
        if (room.getSource() == RoomSource.SAMPLE) {
            throw new CustomException(ErrorCode.WORKSPACE_NOT_ALLOWED);
        }
        String layout = validLayout(request);
        long baseVersion = request.baseVersion();
        Instant now = Instant.now();
        if (baseVersion == 0) {
            try {
                drafts.saveAndFlush(new WorkspaceDraft(roomId, layout, now));
            } catch (DataIntegrityViolationException e) {
                throw new CustomException(ErrorCode.WORKSPACE_CONFLICT);
            }
        } else if (drafts.replace(roomId, baseVersion, layout, now) == 0) {
            throw new CustomException(ErrorCode.WORKSPACE_CONFLICT);
        }
        return new WorkspaceDraftResponse(baseVersion + 1, now, null);
    }

    private String validLayout(WorkspaceDraftRequest request) {
        JsonNode layout = request.layout();
        if (request.baseVersion() == null || request.baseVersion() < 0 || layout == null
                || !layout.path("furniture").isArray() || !layout.path("walls").isArray()) {
            throw new CustomException(ErrorCode.INVALID_REQUEST_BODY);
        }
        String text = layout.toString();
        if (text.length() > MAX_LAYOUT_LENGTH) {
            throw new CustomException(ErrorCode.INVALID_REQUEST_BODY);
        }
        return text;
    }

    private JsonNode parse(String layoutJson) {
        try {
            return objectMapper.readTree(layoutJson);
        } catch (JsonProcessingException e) {
            throw new IllegalStateException("저장된 편집본을 읽지 못했습니다.", e);
        }
    }
}
