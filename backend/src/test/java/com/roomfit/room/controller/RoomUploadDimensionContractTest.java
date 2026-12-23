package com.roomfit.room.controller;

import com.jayway.jsonpath.JsonPath;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.ResultActions;

import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/** 폭 1.2m, 길이 2.1m 침대를 옆으로 돌려 북쪽 벽에 붙인 스캔. 방에서는 가로 2.1m, 세로 1.2m를 차지한다. */
@SpringBootTest
@AutoConfigureMockMvc
class RoomUploadDimensionContractTest {

    private static final String BED_ID = "3F2504E0-4F89-41D3-9A0C-0305E82C3301";

    @Autowired
    private MockMvc mockMvc;

    @ParameterizedTest
    @ValueSource(ints = {90, 270})
    void legacyAppScan_isConvertedToOwnSizeAndStaysInPlace(int rotation) throws Exception {
        expectBedKeptInPlace(upload("", BED_ID, 2.1, 1.2, rotation), rotation);
    }

    @ParameterizedTest
    @ValueSource(ints = {90, 270})
    void currentAppScan_keepsOwnSizeAndStaysInPlace(int rotation) throws Exception {
        expectBedKeptInPlace(upload("\"schemaVersion\":2,", BED_ID, 1.2, 2.1, rotation), rotation);
    }

    @Test
    void unversionedWebRoom_isNotMistakenForAnAppScan() throws Exception {
        upload("", "bed-1", 1.2, 2.1, 90)
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.data.furniture[0].width").value(1.2))
                .andExpect(jsonPath("$.data.furniture[0].depth").value(2.1));
    }

    @Test
    void webEditOfScannedFurniture_isNotConvertedAgain() throws Exception {
        String uploaded = upload("", BED_ID, 2.1, 1.2, 90)
                .andExpect(status().isCreated()).andReturn().getResponse().getContentAsString();
        int roomId = ((Number) JsonPath.read(uploaded, "$.data.roomId")).intValue();

        mockMvc.perform(put("/api/rooms/{roomId}/layout", roomId)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {"furniture":[{"id":"%s","type":"bed","width":1.2,"depth":2.1,"height":0.5,
                                  "position":{"x":2.1,"z":0.9},"rotation":90,"status":"USER_MODIFIED"}]}
                                """.formatted(BED_ID)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.furniture[0].width").value(1.2))
                .andExpect(jsonPath("$.data.furniture[0].depth").value(2.1));
    }

    @Test
    void unknownSchemaVersion_isRejected() throws Exception {
        upload("\"schemaVersion\":3,", BED_ID, 1.2, 2.1, 90)
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.error.code").value("INVALID_REQUEST_BODY"));
    }

    private void expectBedKeptInPlace(ResultActions result, int rotation) throws Exception {
        result.andExpect(status().isCreated())
                .andExpect(jsonPath("$.data.furniture[0].width").value(1.2))
                .andExpect(jsonPath("$.data.furniture[0].depth").value(2.1))
                .andExpect(jsonPath("$.data.furniture[0].rotation").value((double) rotation))
                .andExpect(jsonPath("$.data.furniture[0].position.x").value(2.0))
                .andExpect(jsonPath("$.data.furniture[0].position.z").value(0.8))
                .andExpect(jsonPath("$.data.importWarnings").isEmpty());
    }

    private ResultActions upload(String version, String id, double width, double depth, int rotation) throws Exception {
        return mockMvc.perform(post("/api/rooms/upload")
                .contentType(MediaType.APPLICATION_JSON)
                .content("""
                        {%s
                          "room":{"width":4.0,"depth":3.0,"height":2.4},
                          "furniture":[{"id":"%s","type":"bed","width":%s,"depth":%s,"height":0.5,
                            "position":{"x":2.0,"z":0.8},"rotation":%d}]}
                        """.formatted(version, id, width, depth, rotation)));
    }
}
