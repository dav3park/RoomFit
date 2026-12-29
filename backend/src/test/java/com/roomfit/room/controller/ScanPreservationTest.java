package com.roomfit.room.controller;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.core.io.ClassPathResource;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.MockMvc;

import java.util.HashSet;
import java.util.Set;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.within;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/** 스캔한 가구는 겹치거나 방을 벗어나도 옮기거나 돌리거나 빼지 않고, 경고로만 알린다. */
@SpringBootTest
@AutoConfigureMockMvc
class ScanPreservationTest {

    /** 침대와 책상은 겹치고, 옷장은 오른쪽 벽을 10cm 넘는다. 의자는 문제없다. */
    private static final String BROKEN_SCAN = """
            {"name":"broken scan","schemaVersion":2,"room":{"width":4,"depth":4,"height":2.4},
             "walls":[
               {"id":"w1","start":{"x":0,"z":0},"end":{"x":4,"z":0},"height":2.4,"thickness":0},
               {"id":"w2","start":{"x":4,"z":0},"end":{"x":4,"z":4},"height":2.4,"thickness":0},
               {"id":"w3","start":{"x":4,"z":4},"end":{"x":0,"z":4},"height":2.4,"thickness":0},
               {"id":"w4","start":{"x":0,"z":4},"end":{"x":0,"z":0},"height":2.4,"thickness":0}],
             "openings":[],
             "furniture":[
               {"id":"bed","type":"bed","width":1.0,"depth":2.0,"height":0.5,"position":{"x":0.5,"z":1.0},"rotation":0},
               {"id":"desk","type":"desk","width":1.2,"depth":0.6,"height":0.7,"position":{"x":1.4,"z":0.3},"rotation":0},
               {"id":"wardrobe","type":"wardrobe","width":0.8,"depth":0.6,"height":2.0,"position":{"x":3.7,"z":2.0},"rotation":0},
               {"id":"chair","type":"desk_chair","width":0.5,"depth":0.5,"height":0.8,"position":{"x":2.5,"z":3.0},"rotation":90}
             ]}
            """;

    @Autowired
    private MockMvc mockMvc;
    private final ObjectMapper json = new ObjectMapper();

    @ParameterizedTest
    @ValueSource(strings = {"studio-kitchen-scan.json", "studio-desk-by-door-scan.json"})
    void realScan_keepsCountPositionAndRotation(String file) throws Exception {
        String body = new ClassPathResource("roomplan/" + file).getContentAsString(java.nio.charset.StandardCharsets.UTF_8);
        JsonNode saved = upload(body);
        assertSamePlacements(json.readTree(body).get("furniture"), saved.get("furniture"));
        assertSamePlacements(saved.get("furniture"), fetch(saved).get("furniture"));
    }

    @Test
    void overlappingAndOutOfBoundsFurniture_staysAndIsOnlyFlagged() throws Exception {
        JsonNode saved = upload(BROKEN_SCAN);

        assertSamePlacements(json.readTree(BROKEN_SCAN).get("furniture"), saved.get("furniture"));
        assertThat(saved.get("importStatus").asText()).isEqualTo("ACCEPTED_WITH_WARNINGS");
        assertThat(flagged(saved, "FURNITURE_OVERLAP")).containsExactlyInAnyOrder("bed", "desk");
        assertThat(flagged(saved, "FURNITURE_OUT_OF_BOUNDS")).containsExactly("wardrobe");
    }

    @Test
    void furnitureLargerThanTheRoom_stays() throws Exception {
        String body = """
                {"room":{"width":3,"depth":3,"height":2},"furniture":[
                  {"id":"too-large","type":"bed","width":4,"depth":4,"height":0.5,"position":{"x":1,"z":1}}]}
                """;
        JsonNode saved = upload(body);
        assertThat(saved.get("furniture")).hasSize(1);
        assertThat(flagged(saved, "FURNITURE_OUT_OF_BOUNDS")).containsExactly("too-large");
    }

    @Test
    void furnitureTouchingAWall_isNotFlagged() throws Exception {
        // 스캔한 벽 선은 벽의 안쪽 면이라 가구가 딱 붙어 있어도 방 안이다.
        JsonNode saved = upload(BROKEN_SCAN.replace("\"x\":3.7,\"z\":2.0", "\"x\":3.6,\"z\":2.0"));
        assertThat(flagged(saved, "FURNITURE_OUT_OF_BOUNDS")).isEmpty();
    }

    @Test
    void roomWithScanProblems_canStillBeEdited() throws Exception {
        JsonNode saved = upload(BROKEN_SCAN);
        ArrayNode furniture = saved.get("furniture").deepCopy();
        place(furniture, "chair", 2.8, 3.2);

        JsonNode edited = replace(saved, furniture, 200);

        assertSamePlacements(furniture, edited.get("furniture"));
    }

    @Test
    void movingFurnitureOutOfTheRoom_isStillRejected() throws Exception {
        JsonNode saved = upload(BROKEN_SCAN);
        ArrayNode chairOutside = saved.get("furniture").deepCopy();
        place(chairOutside, "chair", 3.95, 3.0);
        replace(saved, chairOutside, 400);

        // 원래 벗어나 있던 가구도 새로 옮기는 자리는 방 안이어야 한다.
        ArrayNode wardrobeFurtherOut = saved.get("furniture").deepCopy();
        place(wardrobeFurtherOut, "wardrobe", 3.8, 2.0);
        replace(saved, wardrobeFurtherOut, 400);
        assertSamePlacements(saved.get("furniture"), fetch(saved).get("furniture"));
    }

    private JsonNode upload(String body) throws Exception {
        return data(mockMvc.perform(post("/api/rooms/upload").contentType(MediaType.APPLICATION_JSON).content(body))
                .andExpect(status().isCreated()).andReturn().getResponse().getContentAsByteArray());
    }

    private JsonNode fetch(JsonNode room) throws Exception {
        return data(mockMvc.perform(get("/api/rooms/{id}", room.get("roomId").asLong()))
                .andExpect(status().isOk()).andReturn().getResponse().getContentAsByteArray());
    }

    private JsonNode replace(JsonNode room, ArrayNode furniture, int expected) throws Exception {
        ObjectNode body = json.createObjectNode();
        body.set("furniture", furniture);
        var result = mockMvc.perform(put("/api/rooms/{id}/layout", room.get("roomId").asLong())
                .contentType(MediaType.APPLICATION_JSON).content(json.writeValueAsBytes(body)))
                .andExpect(status().is(expected));
        if (expected == 400) result.andExpect(jsonPath("$.error.code").value("INVALID_FURNITURE_POSITION"));
        return data(result.andReturn().getResponse().getContentAsByteArray());
    }

    private JsonNode data(byte[] response) throws Exception {
        return json.readTree(response).get("data");
    }

    private void place(ArrayNode furniture, String id, double x, double z) {
        for (JsonNode item : furniture) {
            if (id.equals(item.get("id").asText())) ((ObjectNode) item.get("position")).put("x", x).put("z", z);
        }
    }

    private Set<String> flagged(JsonNode room, String code) {
        Set<String> ids = new HashSet<>();
        for (JsonNode warning : room.get("importWarnings")) {
            if (code.equals(warning.get("code").asText())) ids.add(warning.get("entityId").asText());
        }
        return ids;
    }

    private void assertSamePlacements(JsonNode expected, JsonNode actual) {
        assertThat(actual).hasSameSizeAs(expected);
        for (JsonNode item : expected) {
            JsonNode found = null;
            for (JsonNode other : actual) if (other.get("id").equals(item.get("id"))) found = other;
            assertThat(found).as(item.get("id").asText()).isNotNull();
            for (String axis : new String[]{"x", "z"}) {
                assertThat(found.get("position").get(axis).asDouble()).as(item.get("type").asText() + " " + axis)
                        .isCloseTo(item.get("position").get(axis).asDouble(), within(1e-9));
            }
            assertThat(found.get("rotation").asDouble()).isCloseTo(item.path("rotation").asDouble(0), within(1e-9));
        }
    }
}
