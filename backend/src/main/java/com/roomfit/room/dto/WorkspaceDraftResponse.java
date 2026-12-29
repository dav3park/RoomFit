package com.roomfit.room.dto;

import com.fasterxml.jackson.databind.JsonNode;

import java.time.Instant;

/** 편집본이 없으면 version은 0, layout과 updatedAt은 null이다. 저장 응답에는 layout을 넣지 않는다. */
public record WorkspaceDraftResponse(long version, Instant updatedAt, JsonNode layout) {
}
