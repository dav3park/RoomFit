package com.roomfit.room.controller;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.roomfit.client.ClientScopeService;
import com.roomfit.room.WorkspaceDraftRepository;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.ResultActions;

import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.Callable;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/** 작업실 편집본은 서버에 그대로 저장되고, 다른 기기가 먼저 저장했으면 덮어쓰지 않는다. */
@SpringBootTest(properties = {"roomfit.client-scope.enabled=true", "roomfit.client-scope.required=false"})
@AutoConfigureMockMvc
class WorkspaceDraftControllerTest {

    private static final String OWNER = "0c1c4a96-7f5b-48b7-9a01-333333333333";
    private static final String STRANGER = "0c1c4a96-7f5b-48b7-9a01-444444444444";
    /** 겹치거나 방을 벗어난 가구, 서버가 모르는 화면용 값도 그대로 남아야 한다. */
    private static final String LAYOUT = """
            {"id":"api-room-1","name":"내 방 🛏️","width":4,"depth":3,"walls":[],"doors":[],"windows":[],
             "appliedColorSchemeId":"warm","furniture":[
               {"id":"a","name":"침대","position":{"x":0.123456789012345,"z":-9.5},"rotationY":-1.5707963267948966,
                "demoVisualScale":[1.1,1,0.9],"material":{"type":"wood","color":"#ffffff"}},
               {"id":"b","name":"책상","position":{"x":0.123456789012345,"z":-9.5},"rotationY":0,"status":"deleted"}]}
            """;

    @Autowired
    private MockMvc mockMvc;
    @Autowired
    private WorkspaceDraftRepository drafts;
    private final ObjectMapper json = new ObjectMapper();

    @Test
    void newRoom_hasNoDraft() throws Exception {
        read(room(), OWNER).andExpect(status().isOk())
                .andExpect(jsonPath("$.data.version").value(0))
                .andExpect(jsonPath("$.data.layout").isEmpty());
    }

    @Test
    void savedDraft_comesBackUnchanged() throws Exception {
        long room = room();
        save(room, OWNER, 0, LAYOUT).andExpect(status().isOk()).andExpect(jsonPath("$.data.version").value(1));

        JsonNode draft = data(read(room, OWNER).andExpect(status().isOk()));
        assertThat(draft.get("version").asLong()).isEqualTo(1);
        assertThat(draft.get("updatedAt").asText()).endsWith("Z");
        assertThat(draft.get("layout")).isEqualTo(json.readTree(LAYOUT));

        save(room, OWNER, 1, LAYOUT.replace("내 방", "바꾼 방")).andExpect(jsonPath("$.data.version").value(2));
        assertThat(data(read(room, OWNER)).at("/layout/name").asText()).startsWith("바꾼 방");
    }

    @Test
    void savingOverANewerVersion_isRejectedAndKeepsTheNewerDraft() throws Exception {
        long room = room();
        save(room, OWNER, 0, LAYOUT).andExpect(status().isOk());
        save(room, OWNER, 1, LAYOUT.replace("내 방", "먼저 저장")).andExpect(status().isOk());

        for (long stale : new long[]{0, 1, 7}) {
            save(room, OWNER, stale, LAYOUT.replace("내 방", "늦게 저장")).andExpect(status().isConflict())
                    .andExpect(jsonPath("$.error.code").value("WORKSPACE_CONFLICT"));
        }
        JsonNode draft = data(read(room, OWNER));
        assertThat(draft.get("version").asLong()).isEqualTo(2);
        assertThat(draft.at("/layout/name").asText()).startsWith("먼저 저장");
    }

    @Test
    void savingAtTheSameTime_letsExactlyOneThrough() throws Exception {
        long room = room();
        assertThat(saveTogether(room, 0)).containsExactlyInAnyOrder(200, 409, 409, 409);
        assertThat(saveTogether(room, 1)).containsExactlyInAnyOrder(200, 409, 409, 409);
        assertThat(data(read(room, OWNER)).get("version").asLong()).isEqualTo(2);
    }

    @Test
    void otherClientsCannotReadOrWriteTheDraft() throws Exception {
        long room = room();
        save(room, OWNER, 0, LAYOUT).andExpect(status().isOk());
        for (String other : new String[]{STRANGER, null}) {
            read(room, other).andExpect(status().isNotFound()).andExpect(jsonPath("$.error.code").value("ROOM_NOT_FOUND"));
            save(room, other, 1, LAYOUT).andExpect(status().isNotFound());
        }
        read(999_999, OWNER).andExpect(status().isNotFound());
    }

    @Test
    void publicSamples_cannotHoldADraft() throws Exception {
        // 헤더 없는 예전 클라이언트는 샘플에 쓸 수 있지만, 편집본까지 받으면 모두가 같은 편집본을 보게 된다.
        save(1, null, 0, LAYOUT).andExpect(status().isForbidden())
                .andExpect(jsonPath("$.error.code").value("WORKSPACE_NOT_ALLOWED"));
        save(1, OWNER, 0, LAYOUT).andExpect(status().isNotFound());
        read(1, null).andExpect(jsonPath("$.data.version").value(0));
    }

    @Test
    void brokenDrafts_areRejected() throws Exception {
        long room = room();
        for (String layout : List.of("null", "[]", "\"text\"", "{}", "{\"furniture\":[],\"walls\":{}}",
                "{\"furniture\":[],\"walls\":[],\"name\":\"" + "가".repeat(1_000_001) + "\"}")) {
            save(room, OWNER, 0, layout).andExpect(status().isBadRequest())
                    .andExpect(jsonPath("$.error.code").value("INVALID_REQUEST_BODY"));
        }
        mockMvc.perform(put("/api/rooms/{id}/workspace", room).header(ClientScopeService.HEADER_NAME, OWNER)
                .contentType(MediaType.APPLICATION_JSON).content("{\"layout\":" + LAYOUT + "}")).andExpect(status().isBadRequest());
        read(room, OWNER).andExpect(jsonPath("$.data.version").value(0));
    }

    @Test
    void deletingTheRoom_deletesItsDraft() throws Exception {
        long room = room();
        save(room, OWNER, 0, LAYOUT).andExpect(status().isOk());
        assertThat(drafts.existsById(room)).isTrue();
        mockMvc.perform(delete("/api/rooms/uploads/{id}", room).header(ClientScopeService.HEADER_NAME, OWNER)).andExpect(status().isOk());
        assertThat(drafts.existsById(room)).isFalse();
    }

    private List<Integer> saveTogether(long room, long baseVersion) throws Exception {
        ExecutorService pool = Executors.newFixedThreadPool(4);
        try {
            List<Callable<Integer>> saves = new ArrayList<>();
            for (int i = 0; i < 4; i++) {
                saves.add(() -> save(room, OWNER, baseVersion, LAYOUT).andReturn().getResponse().getStatus());
            }
            List<Integer> statuses = new ArrayList<>();
            for (Future<Integer> result : pool.invokeAll(saves)) statuses.add(result.get());
            return statuses;
        } finally {
            pool.shutdownNow();
        }
    }

    private long room() throws Exception {
        return data(mockMvc.perform(post("/api/rooms/upload").header(ClientScopeService.HEADER_NAME, OWNER)
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"name\":\"draft\",\"room\":{\"width\":4,\"depth\":3,\"height\":2.4}}"))).get("roomId").asLong();
    }

    private ResultActions read(long room, String client) throws Exception {
        var request = get("/api/rooms/{id}/workspace", room);
        return mockMvc.perform(client == null ? request : request.header(ClientScopeService.HEADER_NAME, client));
    }

    private ResultActions save(long room, String client, long baseVersion, String layout) throws Exception {
        var request = put("/api/rooms/{id}/workspace", room).contentType(MediaType.APPLICATION_JSON)
                .content("{\"baseVersion\":" + baseVersion + ",\"layout\":" + layout + "}");
        return mockMvc.perform(client == null ? request : request.header(ClientScopeService.HEADER_NAME, client));
    }

    private JsonNode data(ResultActions result) throws Exception {
        return json.readTree(result.andReturn().getResponse().getContentAsString(StandardCharsets.UTF_8)).get("data");
    }
}
