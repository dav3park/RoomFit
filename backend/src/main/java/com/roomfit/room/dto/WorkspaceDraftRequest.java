package com.roomfit.room.dto;

import com.fasterxml.jackson.databind.JsonNode;

/** @param baseVersion 편집을 시작할 때 본 버전. 서버에 편집본이 없었으면 0 */
public record WorkspaceDraftRequest(Long baseVersion, JsonNode layout) {
}
