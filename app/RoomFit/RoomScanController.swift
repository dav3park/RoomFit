import Foundation
import RoomPlan
import SceneKit
import simd
import UIKit

enum ScanPhase {
    case idle
    case preparing
    case scanning
    case processing
    case completed
}

/// LiDAR 스캔이 불가능한 기기를 위한 내장 샘플룸 2종.
enum SampleRoomKind: CaseIterable, Identifiable, Equatable {
    case empty
    case furnished

    var id: Self { self }

    var displayName: String {
        switch self {
        case .empty: return "빈 방"
        case .furnished: return "가구가 있는 방"
        }
    }

    var summary: String {
        switch self {
        case .empty: return "가구 없이 방 구조만 있는 샘플입니다."
        case .furnished: return "침대·책상·의자·수납장이 배치된 샘플입니다."
        }
    }

    var iconName: String {
        switch self {
        case .empty: return "square.dashed"
        case .furnished: return "bed.double.fill"
        }
    }
}

/// 업로드 JSON의 furniture.type 값. rawValue는 백엔드 canonical 타입과 1:1로 맞춘다
/// (가구는 furniture-catalog.json의 typeAliases, 고정설비는 백엔드 FixtureType.code).
enum RoomFitFurnitureType: String, CaseIterable {
    // 카탈로그 가구
    case bed
    case desk
    case multiTable = "multi_table"
    case deskChair = "desk_chair"
    case sofa
    case tv
    case wardrobe
    case bookshelf
    case drawerChest = "drawer_chest"
    /// RoomPlan이 못 잡는 타입 — 스캔 후 수동 수정 UI에서만 고를 수 있게 남겨둔다.
    case hanger

    // 고정설비: 카탈로그 상품이 아니라 옮길 수 없는 장애물. 백엔드는 배치·피드백에서 이동/삭제하지 않는다.
    case upperCabinet = "upper_cabinet"
    /// 싱크대·가스레인지가 올라앉은 붙박이 하부장(조리대). RoomPlan은 이걸 .storage로 잡는다.
    case baseCabinet = "base_cabinet"
    case sink
    case stove
    case oven
    case refrigerator
    case dishwasher
    case washerDryer = "washer_dryer"
    case toilet
    case bathtub
    case fireplace
    case stairs

    var isFixture: Bool {
        switch self {
        case .bed, .desk, .multiTable, .deskChair, .sofa, .tv, .wardrobe, .bookshelf, .drawerChest, .hanger:
            return false
        default:
            return true
        }
    }

    /// 바닥에서 떠 있는 물건인지. 업로드 시 mount=WALL + elevation을 같이 보낸다 — 백엔드 WALL은
    /// "바닥에서 elevation만큼 떠 있음"이라는 뜻이라, 높이가 겹치지 않는 아래 가구와 충돌로 보지 않는다.
    /// 상부장·TV는 항상, 고정설비는 조리대에 박힌 싱크대·가스레인지처럼 실제로 떠 있을 때만.
    func isFloating(elevation: Double) -> Bool {
        if self == .upperCabinet || self == .tv { return true }
        return isFixture && elevation > Self.floatingThreshold
    }

    static let floatingThreshold = 0.3

    /// RoomPlan은 소형 냉장고를 자주 .storage로 잡는다. 서랍장·책장보다 깊고 평면이 정사각형에
    /// 가까운 게 특징이라, 주방 근처에 있을 때만 이 모양을 냉장고로 본다.
    static func looksLikeRefrigerator(height: Double, width: Double, depth: Double) -> Bool {
        let short = min(width, depth), long = max(width, depth)
        return (0.8...2.1).contains(height) && short >= 0.5 && long <= 0.75 && long / short <= 1.2
    }

    var koreanLabel: String {
        switch self {
        case .bed: return "침대"
        case .desk: return "책상"
        case .multiTable: return "테이블"
        case .deskChair: return "의자"
        case .sofa: return "소파"
        case .tv: return "TV"
        case .wardrobe: return "옷장"
        case .bookshelf: return "책장"
        case .drawerChest: return "서랍장"
        case .hanger: return "행거"
        case .upperCabinet: return "상부장"
        case .baseCabinet: return "하부장"
        case .sink: return "싱크대"
        case .stove: return "가스레인지"
        case .oven: return "오븐"
        case .refrigerator: return "냉장고"
        case .dishwasher: return "식기세척기"
        case .washerDryer: return "세탁기"
        case .toilet: return "변기"
        case .bathtub: return "욕조"
        case .fireplace: return "벽난로"
        case .stairs: return "계단"
        }
    }

    /// RoomPlan 카테고리 + 스캔된 치수로 타입을 고른다. `.table`/`.storage`는 하나의 카테고리에
    /// 여러 가구가 섞여 있어서 높이·깊이·바닥에서 뜬 높이(elevation)로 세분화한다.
    static func classify(
        _ category: CapturedRoom.Object.Category,
        height: Double,
        footprintDepth: Double,
        elevation: Double,
        footprintWidth: Double = 0,
        underCountertopAppliance: Bool = false,
        nearKitchen: Bool = false,
        chairTuckedUnder: Bool = false
    ) -> RoomFitFurnitureType? {
        switch category {
        case .bed: return .bed
        case .table: return height < 0.6 ? .multiTable : .desk
        case .chair: return .deskChair
        case .sofa: return .sofa
        case .television: return .tv
        case .storage:
            if elevation > 0.8 { return .upperCabinet }
            // 위에 싱크대·가스레인지가 얹혀 있으면 서랍장이 아니라 주방 하부장이다 — 옮길 수 있는
            // 서랍장으로 보내면 백엔드가 싱크대와 겹친다며 다른 곳으로 재배치해 버린다.
            if underCountertopAppliance { return .baseCabinet }
            // 의자가 아래로 들어가 있는 "수납장"은 책상(위에 선반이 달린 책상 등)이다. 수납장으로 보내면
            // 의자와 겹친다며 업로드 때 다른 곳으로 옮겨진다.
            if chairTuckedUnder { return .desk }
            if nearKitchen && looksLikeRefrigerator(height: height, width: footprintWidth, depth: footprintDepth) {
                return .refrigerator
            }
            if height > 1.6 && footprintDepth > 0.5 { return .wardrobe }
            if footprintDepth < 0.45 || height > 1.2 { return .bookshelf }
            return .drawerChest
        case .sink: return .sink
        case .stove: return .stove
        case .oven: return .oven
        case .refrigerator: return .refrigerator
        case .dishwasher: return .dishwasher
        case .washerDryer: return .washerDryer
        case .toilet: return .toilet
        case .bathtub: return .bathtub
        case .fireplace: return .fireplace
        case .stairs: return .stairs
        @unknown default: return nil
        }
    }
}

@MainActor
final class RoomScanController: NSObject, ObservableObject {
    @Published var isScanning = false
    @Published var phase: ScanPhase = .idle
    @Published var capturedRoom: CapturedRoom?
    @Published var exportedFileURL: URL?
    @Published var jsonPreviewText: String?
    @Published var statusText = "스캔할 준비가 되었습니다."
    @Published var isUploadingToBackend = false
    @Published var uploadMessage: String?
    /// A snapshot of the finished 3D room model, taken once the scan completes —
    /// used as the thumbnail for this room in the uploaded-rooms list.
    @Published var lastThumbnail: UIImage?
    /// The finished scan exported as USDZ, ready to preview inline — shown in
    /// place of a flat capture image on the completed screen.
    @Published var lastModelURL: URL?
    /// Human-readable trace of how this scan's room/wall/furniture geometry was
    /// derived — shareable so it can be sent along when something looks off,
    /// without needing Xcode's console attached.
    @Published var lastDebugInfo: String?

    private weak var captureSession: RoomCaptureSession?
    private let roomBuilder = RoomBuilder(options: [.beautifyObjects])
    private let uploadService = RoomUploadService()
    private let uploadHistory: UploadedRoomStore
    private var debugLogLines: [String] = []

    init(uploadHistory: UploadedRoomStore) {
        self.uploadHistory = uploadHistory
    }

    var canExportJSON: Bool {
        capturedRoom != nil || jsonPreviewText != nil
    }

    func attach(_ captureSession: RoomCaptureSession) {
        self.captureSession = captureSession
        captureSession.delegate = self
    }

    func startScan() {
        guard RoomCaptureSession.isSupported else {
            statusText = "이 기기에서는 RoomPlan을 지원하지 않습니다."
            return
        }

        guard let captureSession else {
            statusText = "스캐너가 아직 준비되지 않았습니다."
            return
        }

        // 이전 세션이 아직 돌고 있으면 먼저 정지
        if isScanning {
            captureSession.stop()
        }

        // 상태 초기화
        capturedRoom = nil
        exportedFileURL = nil
        jsonPreviewText = nil
        uploadMessage = nil
        lastThumbnail = nil
        if let lastModelURL {
            try? FileManager.default.removeItem(at: lastModelURL)
        }
        lastModelURL = nil
        lastDebugInfo = nil
        debugLogLines = []
        resetLastSuccessfulRoom()
        isScanning = false  // 잠깐 false로 리셋

        // 약간의 딜레이 후 새 스캔 시작 (이전 세션 정리 시간 확보)
        phase = .preparing
        statusText = "스캐너를 준비하는 중..."
        Task { @MainActor in
            try? await Task.sleep(for: .milliseconds(500))

            var configuration = RoomCaptureSession.Configuration()
            configuration.isCoachingEnabled = true
            captureSession.run(configuration: configuration)
            isScanning = true
            phase = .scanning
            statusText = "스캔 중..."
        }
    }

    func stopScan() {
        guard isScanning else { return }

        isScanning = false  // 먼저 false로 바꿔서 UI 반응 즉시
        phase = .processing
        statusText = "스캔 결과를 처리하는 중..."
        captureSession?.stop()
    }

    func saveJSON() {
        do {
            let url = try exportJSON()
            statusText = "저장됨: \(url.lastPathComponent)"
        } catch {
            showError(error)
        }
    }

    /// 샘플룸을 고르거나 방 크기를 새로 입력하기 전, 이전에 준비된(하지만 아직
    /// 업로드하지 않은) 방 데이터를 지운다 — `startScan()`은 실제 RoomPlan 캡처
    /// 플로우 전용이라 이 대체 플로우에는 맞지 않는다.
    func resetPreparedRoom() {
        capturedRoom = nil
        exportedFileURL = nil
        jsonPreviewText = nil
        uploadMessage = nil
        resetLastSuccessfulRoom()
        phase = .idle
        statusText = "스캔할 준비가 되었습니다."
    }

    /// 새로 준비하는 방 데이터는 이전에 성공한 업로드와 별개이므로, 새 스캔/샘플
    /// 선택/수동 입력을 시작할 때마다 "마지막 성공 Room" 참조도 함께 지운다 —
    /// 그렇지 않으면 다른 방을 준비해놓고도 예전 방의 "웹에서 보기"가 계속
    /// 활성화되어 있는 것처럼 보인다.
    private func resetLastSuccessfulRoom() {
        lastSuccessfulRoomId = nil
        lastSuccessfulClientId = nil
        lastUploadHadWarnings = false
    }

    /// LiDAR 스캔이 불가능한 기기(iPhone Pro가 아닌 기종)를 위한 샘플룸 2종 — 실제
    /// RoomPlan 스캔 JSON(벽/문/창문 포함)을 그대로 내장해, 방 크기를 직접 입력하는 대신
    /// 바로 골라서 업로드할 수 있게 한다. 백엔드 RoomSampleDataInitializer가 시딩하는
    /// "가구가 있는 방"/"빈 방" 샘플과 동일한 방/벽/문/창문 형태를 쓴다.
    func loadSampleRoomJSON(_ kind: SampleRoomKind) {
        capturedRoom = nil
        exportedFileURL = nil
        jsonPreviewText = makeJSONString(from: Self.sampleRoomJSON(for: kind))
        uploadMessage = nil
        resetLastSuccessfulRoom()
        phase = .completed
        statusText = "\(kind.displayName) 샘플 데이터가 준비되었습니다."
    }

    private static func sampleRoomJSON(for kind: SampleRoomKind) -> RoomFitRoomJSON {
        let room = RoomFitRoom(width: 3.38, depth: 3.47, height: 2.28)
        let walls: [RoomFitWall] = [
            RoomFitWall(id: "wall-east", start: RoomFitPosition(x: 3.33, z: 0.06),
                        end: RoomFitPosition(x: 3.33, z: 3.47), height: 2.28, thickness: 0),
            RoomFitWall(id: "wall-north", start: RoomFitPosition(x: 3.33, z: 0.06),
                        end: RoomFitPosition(x: 0, z: 0.06), height: 2.28, thickness: 0),
            RoomFitWall(id: "wall-south", start: RoomFitPosition(x: 3.33, z: 3.47),
                        end: RoomFitPosition(x: 0.14, z: 3.47), height: 2.28, thickness: 0),
            RoomFitWall(id: "wall-west-upper", start: RoomFitPosition(x: 0, z: 1.51),
                        end: RoomFitPosition(x: 0, z: 0.06), height: 2.28, thickness: 0),
            RoomFitWall(id: "wall-west-lower-gap-fill", start: RoomFitPosition(x: 0, z: 1.51),
                        end: RoomFitPosition(x: 0, z: 3.47), height: 2.28, thickness: 0.1)
        ]
        // `wall` references a `walls[].id` above (not a cardinal side) and
        // `offset` is measured from that wall's own `start` toward `end` —
        // see `RoomFitOpening` / `extractOpenings`. Recomputed from the same
        // absolute positions the old north/south/east/west offsets used.
        let openings: [RoomFitOpening] = [
            RoomFitOpening(id: "sample-door", type: "door", wall: "wall-west-upper",
                            offset: 1.04, width: 0.74, height: 2.09, sillHeight: nil),
            RoomFitOpening(id: "sample-window", type: "window", wall: "wall-east",
                            offset: 1.61, width: 1.77, height: 1.66, sillHeight: 0.41)
        ]

        // 원본 스캔 좌표 그대로 두면 room width/depth 경계까지 여유가 1~6cm밖에
        // 없는 항목이 있었다(특히 storage는 z방향 여유가 1cm) — 백엔드
        // RoomService.validateFurnitureWithinRoom이 작은 오차에도 "가구가 방을
        // 벗어났습니다"로 업로드를 거부할 수 있어, bed/desk-1/storage를 방 안쪽으로
        // 살짝 밀어 모든 항목이 최소 5cm 이상 여유를 갖게 했다. 백엔드
        // RoomSampleDataInitializer의 같은 샘플과 동일한 좌표로 맞춰뒀다.
        let furniture: [RoomFitFurniture]
        switch kind {
        case .empty:
            furniture = []
        case .furnished:
            furniture = [
                RoomFitFurniture(id: "sample-bed", type: RoomFitFurnitureType.bed.rawValue, label: "침대",
                                  width: 1.0, depth: 1.96, height: 0.55,
                                  position: RoomFitPosition(x: 2.78, z: 1.17), rotation: 0, status: "EXISTING"),
                RoomFitFurniture(id: "sample-desk-1", type: RoomFitFurnitureType.desk.rawValue, label: "책상",
                                  width: 1.3, depth: 0.66, height: 0.73,
                                  position: RoomFitPosition(x: 1.59, z: 0.45), rotation: 0, status: "EXISTING"),
                RoomFitFurniture(id: "sample-desk-2", type: RoomFitFurnitureType.desk.rawValue, label: "책상",
                                  width: 0.84, depth: 0.58, height: 0.38,
                                  position: RoomFitPosition(x: 1.58, z: 1.8), rotation: 90, status: "EXISTING"),
                RoomFitFurniture(id: "sample-chair", type: RoomFitFurnitureType.deskChair.rawValue, label: "의자",
                                  width: 0.56, depth: 0.58, height: 0.73,
                                  position: RoomFitPosition(x: 1.59, z: 0.63), rotation: 180, status: "EXISTING"),
                RoomFitFurniture(id: "sample-storage", type: RoomFitFurnitureType.wardrobe.rawValue, label: "옷장",
                                  width: 1.05, depth: 0.64, height: 1.82,
                                  position: RoomFitPosition(x: 2.8, z: 3.05), rotation: 180, status: "EXISTING")
            ]
        }

        return RoomFitRoomJSON(room: room, walls: walls, openings: openings, furniture: furniture)
    }

    func createManualRoomJSON(widthText: String, depthText: String, heightText: String) {
        do {
            let width = try parseMeasurement(from: widthText, fieldName: "방 너비")
            let depth = try parseMeasurement(from: depthText, fieldName: "방 깊이")
            let height = try parseMeasurement(from: heightText, fieldName: "방 높이")

            capturedRoom = nil
            exportedFileURL = nil
            jsonPreviewText = makeJSONString(
                from: RoomFitRoomJSON(
                    room: RoomFitRoom(width: width, depth: depth, height: height),
                    walls: [],
                    openings: [],
                    furniture: []
                )
            )
            uploadMessage = nil
            resetLastSuccessfulRoom()
            phase = .completed
            statusText = "입력한 방 데이터가 준비되었습니다."
        } catch {
            showError(error)
        }
    }

    /// 업로드에 사용한 요청과 정확히 같은 Client ID로만 Web handoff URL을 만들 수
    /// 있게 성공한 업로드의 roomId/clientId를 들고 있는다. 실패한 시도에서는
    /// 건드리지 않아, 재시도 중에도 마지막으로 성공한 방을 계속 "웹에서 보기" 할
    /// 수 있다.
    @Published private(set) var lastSuccessfulRoomId: Int?
    @Published private(set) var lastSuccessfulClientId: String?
    @Published private(set) var lastUploadHadWarnings = false

    var canReopenWeb: Bool { lastSuccessfulRoomId != nil && lastSuccessfulClientId != nil }

    var webHandoffURL: URL? {
        guard let roomId = lastSuccessfulRoomId, let clientId = lastSuccessfulClientId else { return nil }
        return BackendConfig.webHandoffURL(roomId: roomId, clientId: clientId)
    }

    func uploadJSONToBackend(name: String) {
        // 업로드 중 버튼을 여러 번 눌러도(심사자/사용자 모두) 같은 요청이 중복
        // 실행되지 않도록 막는다 — 새 Room이 두 번 생기는 걸 방지.
        guard !isUploadingToBackend else { return }

        let trimmedName = name.trimmingCharacters(in: .whitespacesAndNewlines)
        let finalName = trimmedName.isEmpty ? "이름 없는 방" : trimmedName
        let thumbnail = lastThumbnail
        let modelSourceURL = exportUSDZIfPossible()
        // 업로드 Header와 Web handoff에 실어 보낼 값은 항상 같은 영구 Client
        // ID다 — 재시도에서도, 실패해도 절대 새로 만들지 않는다.
        let clientId = RoomFitClientIdentity.getOrCreateClientId()

        do {
            let data = try exportJSONData(name: finalName, thumbnail: thumbnail)
            isUploadingToBackend = true
            uploadMessage = nil
            statusText = "스캔한 방을 안전하게 변환하고 있습니다."

            Task { @MainActor in
                do {
                    let response = try await uploadService.uploadRoomJSON(data, clientId: clientId)
                    isUploadingToBackend = false
                    lastSuccessfulRoomId = response.roomId
                    lastSuccessfulClientId = clientId
                    lastUploadHadWarnings = response.hadWarnings
                    // ACCEPTED와 ACCEPTED_WITH_WARNINGS 둘 다 성공 — warning의
                    // 원본 좌표/메시지는 사용자에게 노출하지 않고, 조정이 있었다는
                    // 사실만 짧게 덧붙인다.
                    uploadMessage = response.hadWarnings
                        ? "업로드 완료 · 스캔 결과가 안전하게 조정되었습니다."
                        : "업로드 완료"
                    statusText = "업로드가 완료되었습니다."
                    uploadHistory.add(
                        roomId: response.roomId,
                        name: response.name ?? finalName,
                        thumbnail: thumbnail,
                        modelSourceURL: modelSourceURL,
                        jsonData: data
                    )
                } catch {
                    isUploadingToBackend = false
                    let message = uploadFailureMessage(for: error)
                    uploadMessage = message
                    statusText = message
                    if let modelSourceURL { try? FileManager.default.removeItem(at: modelSourceURL) }
                }
            }
        } catch {
            let message = uploadFailureMessage(for: error)
            uploadMessage = message
            statusText = message
            if let modelSourceURL { try? FileManager.default.removeItem(at: modelSourceURL) }
        }
    }

    /// Web을 여는 것 자체가 실패했을 때(드물지만 기본 브라우저 처리기가 없는 등)
    /// "Room 업로드는 이미 끝났다"는 걸 분명히 하기 위해 별도로 남기는 메시지 —
    /// 업로드 실패와 혼동되지 않도록 uploadFailureMessage와 문구를 다르게 둔다.
    func recordWebOpenFailure() {
        uploadMessage = "업로드 완료 · 웹 열기에 실패했습니다. '웹에서 다시 보기'를 눌러 주세요."
    }

    private func uploadFailureMessage(for error: Error) -> String {
        if let uploadError = error as? RoomUploadError {
            return "업로드 실패: \(uploadError.errorDescription ?? uploadError.localizedDescription)"
        }
        return "업로드 실패: \(error.localizedDescription)"
    }

    /// Exports the finished RoomPlan capture as a USDZ so the uploaded-rooms
    /// list can show an interactive 3D preview later. Returns nil for
    /// mock/manual entries (no CapturedRoom) or if the export itself fails.
    private func exportUSDZIfPossible() -> URL? {
        guard let capturedRoom else { return nil }

        let url = FileManager.default.temporaryDirectory.appendingPathComponent("\(UUID().uuidString).usdz")
        do {
            // `.mesh` uses the raw captured geometry, which carries real scan
            // noise/skew and looks visibly different from the idealized rectangle
            // the web frontend draws from this same room's width/depth — `.parametric`
            // is RoomPlan's own straightened, idealized version and matches that
            // mental model much better. (The "walls look thin" complaint this was
            // meant to fix was actually about our own synthetic gap-fill patches
            // below, which are addressed directly with real thickness now.)
            try capturedRoom.export(to: url, exportOptions: .parametric)
        } catch {
            return nil
        }

        // Best-effort only: patch in flat wall segments over any uncovered stretch
        // of the room's perimeter (a fully missing side, or just part of one — e.g.
        // an entryway deliberately left out of the scan) so the model reads as an
        // enclosed room instead of showing a hole. Any failure here just leaves the
        // untouched RoomPlan export in place.
        if let frame = makeReferenceFrame(from: capturedRoom) {
            closeWallGaps(in: url, capturedRoom: capturedRoom, frame: frame)
        }

        return url
    }

    /// Adds a synthetic wall plane over every uncovered stretch of the room's
    /// perimeter — not just sides with zero walls, but gaps *between* or *around*
    /// walls that were captured. Assumes the USDZ export shares the same world
    /// coordinate space as `capturedRoom`'s own surface transforms (true for
    /// RoomPlan's own `export(to:exportOptions:)`), since patches are positioned
    /// using that frame.
    private func closeWallGaps(in usdzURL: URL, capturedRoom: CapturedRoom, frame: RoomReferenceFrame) {
        let gapEdges: [(start: (x: Double, z: Double), end: (x: Double, z: Double))]
        if let perimeter = orderedPerimeter(from: capturedRoom.walls, frame: frame) {
            gapEdges = perimeter.filter { $0.isGapFill }.map { (start: $0.start, end: $0.end) }
        } else {
            gapEdges = WallSide.allCases.flatMap { side -> [(start: (x: Double, z: Double), end: (x: Double, z: Double))] in
                legacyCoverageGaps(for: side, capturedRoom: capturedRoom, frame: frame).map { gap in
                    let corners = legacyCornerPoints(for: side, start: gap.start, end: gap.end, frame: frame)
                    return (start: corners.a, end: corners.b)
                }
            }
        }
        guard !gapEdges.isEmpty else { return }

        guard let scene = try? SCNScene(url: usdzURL, options: nil) else { return }
        let wallHeight = roomHeight(from: capturedRoom)

        for edge in gapEdges {
            let worldA = worldPoint(fromCornerX: edge.start.x, cornerZ: edge.start.z, frame: frame)
            let worldB = worldPoint(fromCornerX: edge.end.x, cornerZ: edge.end.z, frame: frame)

            let dx = worldB.x - worldA.x
            let dz = worldB.z - worldA.z
            let length = (dx * dx + dz * dz).squareRoot()
            guard length > 0.05 else { continue }

            // A real SCNBox (not a zero-thickness SCNPlane) so the patched
            // section reads as a solid wall like its neighbors instead of a
            // paper-thin cutout.
            let wallThickness = 0.1
            let wallGeometry = SCNBox(
                width: CGFloat(length),
                height: CGFloat(wallHeight),
                length: CGFloat(wallThickness),
                chamferRadius: 0
            )
            let material = SCNMaterial()
            material.diffuse.contents = UIColor(white: 0.85, alpha: 1)
            wallGeometry.materials = Array(repeating: material, count: 6)

            let wallNode = SCNNode(geometry: wallGeometry)
            wallNode.position = SCNVector3(
                Float((worldA.x + worldB.x) / 2),
                Float(frame.originY + wallHeight / 2),
                Float((worldA.z + worldB.z) / 2)
            )
            // SCNBox's local +X ("width" axis) starts aligned with world +X;
            // rotating by atan2(-dz, dx) around Y turns it to face the A→B
            // direction (SceneKit's Y-rotation matrix sends +Z toward +X for
            // positive angles).
            wallNode.eulerAngles = SCNVector3(0, Float(atan2(-dz, dx)), 0)

            scene.rootNode.addChildNode(wallNode)
        }

        try? scene.write(to: usdzURL, options: nil, delegate: nil, progressHandler: nil)
    }

    /// Uncovered stretches along one side of the room's perimeter, in that side's
    /// own [0, sideLength] space — gaps under 15cm are ignored as corner/measurement
    /// noise rather than a real hole. Legacy rectangle-only fallback — see
    /// `orderedPerimeter` for the primary polygon-based path.
    private func legacyCoverageGaps(
        for side: WallSide,
        capturedRoom: CapturedRoom,
        frame: RoomReferenceFrame
    ) -> [(start: Double, end: Double)] {
        let sideLength = (side == .north || side == .south) ? frame.width : frame.depth
        let minGap = 0.15

        let intervals = capturedRoom.walls
            .filter { legacyWallSide(of: $0, frame: frame) == side }
            .map { legacyWallInterval($0, side: side, frame: frame) }
            .sorted { $0.start < $1.start }

        var gaps: [(start: Double, end: Double)] = []
        var cursor: Double = 0
        for interval in intervals {
            let clampedStart = max(0, interval.start)
            if clampedStart - cursor > minGap {
                gaps.append((cursor, clampedStart))
            }
            cursor = max(cursor, min(interval.end, sideLength))
        }
        if sideLength - cursor > minGap {
            gaps.append((cursor, sideLength))
        }
        return gaps
    }

    /// A wall's own span, projected onto its side's axis (x for north/south walls,
    /// z for east/west), in the room's corner-origin space — used to find gaps
    /// between/around individually-captured wall segments on the same side.
    private func legacyWallInterval(_ wall: CapturedRoom.Surface, side: WallSide, frame: RoomReferenceFrame) -> (start: Double, end: Double) {
        let direction = normalizedXZ(wall.transform.columns.0)
        let halfLength = Double(wall.dimensions.x) / 2
        let centerX = Double(wall.transform.columns.3.x)
        let centerZ = Double(wall.transform.columns.3.z)

        let endpointA = cornerCoordinates(
            worldX: centerX + direction.x * halfLength,
            worldZ: centerZ + direction.z * halfLength,
            frame: frame
        )
        let endpointB = cornerCoordinates(
            worldX: centerX - direction.x * halfLength,
            worldZ: centerZ - direction.z * halfLength,
            frame: frame
        )

        let isNorthSouth = (side == .north || side == .south)
        let a = isNorthSouth ? endpointA.x : endpointA.z
        let b = isNorthSouth ? endpointB.x : endpointB.z
        return (min(a, b), max(a, b))
    }

    /// Two points along one side of the room's [0, width] x [0, depth] rectangle,
    /// in that corner-origin space, spanning [start, end] of that side's own axis.
    private func legacyCornerPoints(for side: WallSide, start: Double, end: Double, frame: RoomReferenceFrame) -> (a: (x: Double, z: Double), b: (x: Double, z: Double)) {
        switch side {
        case .north: return ((start, 0), (end, 0))
        case .south: return ((start, frame.depth), (end, frame.depth))
        case .west: return ((0, start), (0, end))
        case .east: return ((frame.width, start), (frame.width, end))
        }
    }

    /// Inverse of `cornerCoordinates`/`localCoordinates`: maps a point in the room's
    /// corner-origin (0...width, 0...depth) space back to world (x, z).
    private func worldPoint(fromCornerX cornerX: Double, cornerZ: Double, frame: RoomReferenceFrame) -> (x: Double, z: Double) {
        let localX = cornerX - frame.width / 2
        let localZ = cornerZ - frame.depth / 2
        let worldX = frame.originX + localX * frame.xAxisX + localZ * frame.zAxisX
        let worldZ = frame.originZ + localX * frame.xAxisZ + localZ * frame.zAxisZ
        return (worldX, worldZ)
    }

    @discardableResult
    func exportJSON() throws -> URL {
        let data = try exportJSONData()
        let directory = try scansDirectory()
        let url = directory.appendingPathComponent(Self.fileName(), conformingTo: .json)
        try data.write(to: url, options: .atomic)

        exportedFileURL = url
        return url
    }

    @discardableResult
    func exportDebugInfo() throws -> URL {
        guard let lastDebugInfo, let data = lastDebugInfo.data(using: .utf8) else {
            throw ExportError.noRoomJSON
        }
        let directory = try scansDirectory()
        let url = directory.appendingPathComponent(Self.debugFileName(), conformingTo: .plainText)
        try data.write(to: url, options: .atomic)
        return url
    }

    func showError(_ error: Error) {
        statusText = "오류: \(error.localizedDescription)"
    }

    /// These "share JSON"/"share debug info" exports are one-shot hand-offs to
    /// the share sheet, not data worth keeping — they used to live in
    /// `Documents/`, permanently, with a fresh timestamped file on every single
    /// tap and zero cleanup, which could accumulate indefinitely. `tmp/` is
    /// purged by the OS on its own, and clearing this folder on every call means
    /// it never holds more than the export currently being shared.
    private func scansDirectory() throws -> URL {
        let scansDirectory = FileManager.default.temporaryDirectory.appendingPathComponent("RoomScans", isDirectory: true)
        try FileManager.default.createDirectory(at: scansDirectory, withIntermediateDirectories: true)

        if let existingFiles = try? FileManager.default.contentsOfDirectory(at: scansDirectory, includingPropertiesForKeys: nil) {
            for file in existingFiles {
                try? FileManager.default.removeItem(at: file)
            }
        }

        return scansDirectory
    }

    private func exportJSONData(name: String? = nil, thumbnail: UIImage? = nil) throws -> Data {
        guard let jsonPreviewText, let baseData = jsonPreviewText.data(using: .utf8) else {
            throw ExportError.noRoomJSON
        }

        guard name != nil || thumbnail != nil else { return baseData }

        // The room name and thumbnail are only known once the user is ready to
        // upload, well after the RoomFitRoomJSON string was generated — so both
        // are spliced in here rather than threaded through every JSON-generation
        // call site.
        guard var object = try? JSONSerialization.jsonObject(with: baseData) as? [String: Any] else {
            return baseData
        }
        if let name {
            object["name"] = name
        }
        // JPEG at 0.6 quality keeps the base64 payload in the tens-of-KB range
        // (this is stored inline in the backend's in-memory room map, not as a
        // separate file/object-storage upload) while still being sharp enough
        // for a small list-card thumbnail.
        if let thumbnail, let jpegData = thumbnail.jpegData(compressionQuality: 0.6) {
            object["thumbnailBase64"] = jpegData.base64EncodedString()
        }
        return (try? JSONSerialization.data(withJSONObject: object, options: [.prettyPrinted, .sortedKeys])) ?? baseData
    }

    private static func fileName() -> String {
        let formatter = DateFormatter()
        formatter.dateFormat = "yyyyMMdd-HHmmss"
        return "RoomScan-\(formatter.string(from: Date())).json"
    }

    private static func debugFileName() -> String {
        let formatter = DateFormatter()
        formatter.dateFormat = "yyyyMMdd-HHmmss"
        return "RoomScan-Debug-\(formatter.string(from: Date())).txt"
    }

    private func parseMeasurement(from text: String, fieldName: String) throws -> Double {
        let normalized = text
            .trimmingCharacters(in: .whitespacesAndNewlines)
            .replacingOccurrences(of: ",", with: ".")

        guard let value = Double(normalized), value > 0 else {
            throw ExportError.invalidMeasurement(fieldName)
        }

        return value
    }

    private func makeJSONString(from roomJSON: RoomFitRoomJSON) -> String? {
        let encoder = JSONEncoder()
        encoder.outputFormatting = [.prettyPrinted, .sortedKeys]

        guard let data = try? encoder.encode(roomJSON) else {
            return nil
        }

        return String(data: data, encoding: .utf8)
    }

    private func makeRoomFitJSON(from capturedRoom: CapturedRoom) -> RoomFitRoomJSON {
        debugLogLines = []
        let frame = makeReferenceFrame(from: capturedRoom)

        let room = RoomFitRoom(
            width: roundedOffset(frame?.width ?? roomWidthFallback(from: capturedRoom)),
            depth: roundedOffset(frame?.depth ?? roomDepthFallback(from: capturedRoom)),
            height: roomHeight(from: capturedRoom)
        )
        let walls = extractWalls(from: capturedRoom, frame: frame)
        let openings = extractOpenings(from: capturedRoom, frame: frame, walls: walls)
        let furniture = extractFurniture(from: capturedRoom, frame: frame, roomHeight: room.height)

        appendRoomSummary(room: room, walls: walls, openings: openings, furniture: furniture)
        lastDebugInfo = debugLogLines.joined(separator: "\n")

        return RoomFitRoomJSON(room: room, walls: walls, openings: openings, furniture: furniture)
    }

    /// Appends a top-level summary (per-side wall coverage, missing sides, item
    /// counts) to `debugLogLines` after everything else has already logged its own
    /// step-by-step trace — makes the shared debug text readable top-to-bottom.
    private func appendRoomSummary(
        room: RoomFitRoom,
        walls: [RoomFitWall],
        openings: [RoomFitOpening],
        furniture: [RoomFitFurniture]
    ) {
        logDebug("---")
        logDebug("[RoomFit] room = width:\(room.width) depth:\(room.depth) height:\(room.height)")

        let gapFillCount = walls.filter { $0.id.hasPrefix("gap-fill-") || $0.id.hasPrefix("legacy-gap-fill-") }.count
        logDebug(gapFillCount == 0
            ? "[RoomFit] perimeter loop closed with no synthetic gap-fill walls"
            : "[RoomFit] perimeter loop closed with \(gapFillCount) synthetic gap-fill wall(s)")
        logDebug("[RoomFit] walls exported: \(walls.count), openings: \(openings.count), furniture: \(furniture.count)")
    }

    // MARK: - Room-local coordinate frame
    //
    // RoomPlan reports every position/rotation in an arbitrary ARKit world
    // coordinate system, not aligned to the room's own axes. Without correcting
    // for the room's own origin/yaw, furniture positions and rotations can't be
    // placed consistently inside the reported width x depth rectangle. Every
    // furniture/opening coordinate below is expressed relative to this frame,
    // with the origin at the room's near-left corner (0...width, 0...depth).

    private struct RoomReferenceFrame {
        let originX: Double
        let originZ: Double
        let originY: Double // world Y of the floor, used as the sill-height reference
        let xAxisX: Double
        let xAxisZ: Double
        let zAxisX: Double
        let zAxisZ: Double
        let width: Double
        let depth: Double
    }

    private enum WallSide: String, CaseIterable {
        case north, south, east, west
    }

    /// One edge of the room's true perimeter polygon, in the same corner-origin
    /// space as furniture/opening coordinates. `isGapFill` marks a synthetic edge
    /// inserted to bridge an uncaptured stretch between two real walls (or back to
    /// the loop's start) — everything else is a directly captured `CapturedRoom`
    /// wall, keeping that wall's own `identifier` as `id`.
    private struct PerimeterEdge {
        let id: String
        let start: (x: Double, z: Double)
        let end: (x: Double, z: Double)
        let isGapFill: Bool
    }

    /// Reduces `walls` to a single ordered, closed loop describing the room's true
    /// footprint — an arbitrary polygon, not just a rectangle's 4 cardinal sides.
    /// Works by greedily chaining each wall's nearest not-yet-used endpoint onto
    /// the current end of the loop (closing back to the start once every wall is
    /// used), inserting a straight synthetic edge wherever the nearest endpoint is
    /// further than `minGap` (a real gap in capture, e.g. an uncaptured doorway
    /// wall) but still within `maxGap` (close enough to plausibly be the same
    /// room's boundary rather than an unrelated far wall).
    ///
    /// This is a greedy nearest-neighbor tour, not an exact polygon solver — for a
    /// rectangular or simple L-shaped room it reduces to exactly the loop a human
    /// would draw, but a heavily fragmented/self-intersecting scan could in
    /// principle pick the wrong neighbor. `maxGap` keeps a bad pick from silently
    /// producing a wildly wrong shape; if the walls never reduce to one closed
    /// loop at all, this returns nil so the caller can fall back to the older
    /// rectangle-only export instead of emitting broken geometry.
    private func orderedPerimeter(
        from walls: [CapturedRoom.Surface],
        frame: RoomReferenceFrame
    ) -> [PerimeterEdge]? {
        guard !walls.isEmpty else { return nil }

        let minGap = 0.15
        let maxGap = 3.0

        struct Segment {
            let id: String
            var start: (x: Double, z: Double)
            var end: (x: Double, z: Double)
        }

        func distance(_ a: (x: Double, z: Double), _ b: (x: Double, z: Double)) -> Double {
            let dx = a.x - b.x, dz = a.z - b.z
            return (dx * dx + dz * dz).squareRoot()
        }

        var remaining: [Segment] = walls.map { wall in
            let direction = normalizedXZ(wall.transform.columns.0)
            let halfLength = Double(wall.dimensions.x) / 2
            let centerX = Double(wall.transform.columns.3.x)
            let centerZ = Double(wall.transform.columns.3.z)
            let start = cornerCoordinates(
                worldX: centerX - direction.x * halfLength,
                worldZ: centerZ - direction.z * halfLength,
                frame: frame
            )
            let end = cornerCoordinates(
                worldX: centerX + direction.x * halfLength,
                worldZ: centerZ + direction.z * halfLength,
                frame: frame
            )
            return Segment(id: wall.identifier.uuidString, start: start, end: end)
        }

        var edges: [PerimeterEdge] = []
        let first = remaining.removeFirst()
        let loopStart = first.start
        edges.append(PerimeterEdge(id: first.id, start: first.start, end: first.end, isGapFill: false))
        var cursor = first.end
        var gapFillIndex = 0

        while !remaining.isEmpty {
            var bestIndex: Int?
            var bestFlipped = false
            var bestDistance = Double.greatestFiniteMagnitude

            for (index, segment) in remaining.enumerated() {
                let toStart = distance(cursor, segment.start)
                if toStart < bestDistance {
                    bestDistance = toStart
                    bestIndex = index
                    bestFlipped = false
                }
                let toEnd = distance(cursor, segment.end)
                if toEnd < bestDistance {
                    bestDistance = toEnd
                    bestIndex = index
                    bestFlipped = true
                }
            }

            guard let index = bestIndex, bestDistance <= maxGap else {
                return nil
            }

            var next = remaining.remove(at: index)
            if bestFlipped {
                swap(&next.start, &next.end)
            }

            if bestDistance > minGap {
                gapFillIndex += 1
                edges.append(PerimeterEdge(
                    id: "gap-fill-\(gapFillIndex)",
                    start: cursor,
                    end: next.start,
                    isGapFill: true
                ))
            }

            edges.append(PerimeterEdge(id: next.id, start: next.start, end: next.end, isGapFill: false))
            cursor = next.end
        }

        let closingGap = distance(cursor, loopStart)
        guard closingGap <= maxGap else { return nil }
        if closingGap > minGap {
            gapFillIndex += 1
            edges.append(PerimeterEdge(
                id: "gap-fill-\(gapFillIndex)",
                start: cursor,
                end: loopStart,
                isGapFill: true
            ))
        }

        return edges
    }

    private func logDebug(_ message: String) {
        print(message)
        debugLogLines.append(message)
    }

    private func makeReferenceFrame(from capturedRoom: CapturedRoom) -> RoomReferenceFrame? {
        if #available(iOS 17.0, *), let floor = capturedRoom.floors.first {
            logDebug("[RoomFit] floor.dimensions = \(floor.dimensions) (x,y,z)")
            if let frame = referenceFrame(fromFloor: floor), frame.depth > 0.3, frame.width > 0.3 {
                logDebug("[RoomFit] using floor-derived frame: width=\(frame.width) depth=\(frame.depth)")
                return frame
            }
            logDebug("[RoomFit] floor-derived frame looked degenerate, falling back to walls")
        } else {
            logDebug("[RoomFit] no floors available (pre-iOS17 or empty), using wall fallback")
        }

        let fallback = referenceFrame(fromWalls: capturedRoom.walls)
        logDebug("[RoomFit] wall count = \(capturedRoom.walls.count)")
        for (index, wall) in capturedRoom.walls.enumerated() {
            let t = wall.transform
            logDebug("[RoomFit] wall[\(index)] length(dimensions.x)=\(wall.dimensions.x) origin=(\(t.columns.3.x), \(t.columns.3.z))")
        }
        if let fallback {
            logDebug("[RoomFit] wall-derived frame: width=\(fallback.width) depth=\(fallback.depth)")
        } else {
            logDebug("[RoomFit] wall-derived frame is nil (no walls at all)")
        }
        return fallback
    }

    /// `Surface.dimensions` always puts the surface's own normal/thickness in `.z` — for a
    /// wall that's the (horizontal) thickness, for a floor it's the (near-zero) vertical
    /// slab thickness. So a floor's *second* horizontal extent lives in `.y`, not `.z`, and
    /// its local Y axis (not Z) is the one that's actually horizontal. Reading `.z`/`columns.2`
    /// here previously collapsed room depth to ~0 on real scans.
    /// If the result still looks degenerate, `makeReferenceFrame` falls back to the
    /// wall-bounding-box method below instead of trusting this blindly.
    private func referenceFrame(fromFloor floor: CapturedRoom.Surface) -> RoomReferenceFrame? {
        let transform = floor.transform
        let xAxis = normalizedXZ(transform.columns.0)
        // Not `transform.columns.1` directly: RoomPlan doesn't guarantee whether a
        // floor's normal (its local Z / thickness axis) points world +Y or -Y, and
        // that sign flips which way column 1 points too — inconsistent from scan to
        // scan, which mirrored the whole room (walls/furniture/openings shifted
        // together, so nothing looked internally broken, just flipped left-right).
        // A fixed 90° rotation of xAxis is deterministic regardless of that sign.
        let zAxis = (x: -xAxis.z, z: xAxis.x)

        return RoomReferenceFrame(
            originX: Double(transform.columns.3.x),
            originZ: Double(transform.columns.3.z),
            originY: Double(transform.columns.3.y),
            xAxisX: xAxis.x, xAxisZ: xAxis.z,
            zAxisX: zAxis.x, zAxisZ: zAxis.z,
            width: Double(abs(floor.dimensions.x)),
            depth: Double(abs(floor.dimensions.y))
        )
    }

    /// Pre-iOS 17 fallback: `floors`/`polygonCorners` aren't available, so the frame
    /// is derived from the wall with the room's bounding box built from each wall's endpoints.
    private func referenceFrame(fromWalls walls: [CapturedRoom.Surface]) -> RoomReferenceFrame? {
        guard let referenceWall = walls.first else { return nil }

        let refTransform = referenceWall.transform
        let xAxis = normalizedXZ(refTransform.columns.0)
        // Same reasoning as the floor-derived frame above: a wall's local Z (its
        // thickness/normal axis) isn't guaranteed to consistently face "into" vs
        // "out of" the room, so deriving zAxis from it can flip handedness from
        // scan to scan. Fix it to xAxis's own perpendicular instead.
        let zAxis = (x: -xAxis.z, z: xAxis.x)
        let originX = Double(refTransform.columns.3.x)
        let originZ = Double(refTransform.columns.3.z)

        var minX = Double.greatestFiniteMagnitude
        var maxX = -Double.greatestFiniteMagnitude
        var minZ = Double.greatestFiniteMagnitude
        var maxZ = -Double.greatestFiniteMagnitude

        for wall in walls {
            let wallTransform = wall.transform
            let direction = normalizedXZ(wallTransform.columns.0)
            let halfLength = Double(wall.dimensions.x) / 2
            let centerX = Double(wallTransform.columns.3.x)
            let centerZ = Double(wallTransform.columns.3.z)

            for sign in [1.0, -1.0] {
                let endpointX = centerX + direction.x * halfLength * sign
                let endpointZ = centerZ + direction.z * halfLength * sign
                let dx = endpointX - originX
                let dz = endpointZ - originZ
                let localX = dx * xAxis.x + dz * xAxis.z
                let localZ = dx * zAxis.x + dz * zAxis.z
                minX = min(minX, localX); maxX = max(maxX, localX)
                minZ = min(minZ, localZ); maxZ = max(maxZ, localZ)
            }
        }

        guard minX.isFinite, maxX.isFinite, minZ.isFinite, maxZ.isFinite else { return nil }

        let centerLocalX = (minX + maxX) / 2
        let centerLocalZ = (minZ + maxZ) / 2
        let floorY = Double(refTransform.columns.3.y) - Double(referenceWall.dimensions.y) / 2

        return RoomReferenceFrame(
            originX: originX + centerLocalX * xAxis.x + centerLocalZ * zAxis.x,
            originZ: originZ + centerLocalX * xAxis.z + centerLocalZ * zAxis.z,
            originY: floorY,
            xAxisX: xAxis.x, xAxisZ: xAxis.z,
            zAxisX: zAxis.x, zAxisZ: zAxis.z,
            width: maxX - minX,
            depth: maxZ - minZ
        )
    }

    private func normalizedXZ(_ column: SIMD4<Float>) -> (x: Double, z: Double) {
        let x = Double(column.x), z = Double(column.z)
        let length = (x * x + z * z).squareRoot()
        guard length > 0 else { return (1, 0) }
        return (x / length, z / length)
    }

    /// Room-local, center-origin coordinates (range roughly -extent/2...+extent/2).
    private func localCoordinates(worldX: Double, worldZ: Double, frame: RoomReferenceFrame) -> (x: Double, z: Double) {
        let dx = worldX - frame.originX
        let dz = worldZ - frame.originZ
        let localX = dx * frame.xAxisX + dz * frame.xAxisZ
        let localZ = dx * frame.zAxisX + dz * frame.zAxisZ
        return (localX, localZ)
    }

    /// Room-local, corner-origin coordinates (range 0...width, 0...depth) — matches the backend's convention.
    private func cornerCoordinates(worldX: Double, worldZ: Double, frame: RoomReferenceFrame) -> (x: Double, z: Double) {
        let local = localCoordinates(worldX: worldX, worldZ: worldZ, frame: frame)
        return (local.x + frame.width / 2, local.z + frame.depth / 2)
    }

    private func localRotationDegrees(from transform: simd_float4x4, frame: RoomReferenceFrame) -> Double {
        let objectYaw = atan2(Double(transform.columns.0.z), Double(transform.columns.0.x))
        let frameYaw = atan2(frame.xAxisZ, frame.xAxisX)
        var degrees = (objectYaw - frameYaw) * 180.0 / .pi
        degrees = degrees.truncatingRemainder(dividingBy: 360)
        if degrees < 0 { degrees += 360 }
        // Rounding a value like 359.997 can land exactly on 360 — fold that back to 0
        // so callers never see a rotation outside [0, 360).
        var rounded = roundedOffset(degrees)
        if rounded >= 360 { rounded -= 360 }
        return rounded
    }

    /// Legacy 4-cardinal-side bucketing — only used by the legacy rectangle-only
    /// fallback path now (see `orderedPerimeter`), kept for when a scan is too
    /// fragmented to reduce to a single closed polygon loop.
    private func legacyWallSide(of wall: CapturedRoom.Surface, frame: RoomReferenceFrame) -> WallSide {
        let direction = normalizedXZ(wall.transform.columns.0)
        let alongX = abs(direction.x * frame.xAxisX + direction.z * frame.xAxisZ)
        let alongZ = abs(direction.x * frame.zAxisX + direction.z * frame.zAxisZ)

        let center = localCoordinates(
            worldX: Double(wall.transform.columns.3.x),
            worldZ: Double(wall.transform.columns.3.z),
            frame: frame
        )

        if alongX >= alongZ {
            return center.z >= 0 ? .south : .north
        } else {
            return center.x >= 0 ? .east : .west
        }
    }

    /// Finds the wall a door/window belongs to. Uses RoomPlan's own parent link on iOS 17+;
    /// falls back to nearest-wall-by-distance since `parentIdentifier` isn't available on iOS 16.
    private func resolveWall(for surface: CapturedRoom.Surface, walls: [CapturedRoom.Surface]) -> CapturedRoom.Surface? {
        if #available(iOS 17.0, *),
           let parentId = surface.parentIdentifier,
           let wall = walls.first(where: { $0.identifier == parentId }) {
            return wall
        }
        return nearestWall(to: surface, in: walls)
    }

    private func nearestWall(to surface: CapturedRoom.Surface, in walls: [CapturedRoom.Surface]) -> CapturedRoom.Surface? {
        let point = (x: Double(surface.transform.columns.3.x), z: Double(surface.transform.columns.3.z))
        return walls.min { distanceToWallLine($0, point: point) < distanceToWallLine($1, point: point) }
    }

    private func distanceToWallLine(_ wall: CapturedRoom.Surface, point: (x: Double, z: Double)) -> Double {
        let direction = normalizedXZ(wall.transform.columns.0)
        let halfLength = Double(wall.dimensions.x) / 2
        let centerX = Double(wall.transform.columns.3.x)
        let centerZ = Double(wall.transform.columns.3.z)

        let toPointX = point.x - centerX
        let toPointZ = point.z - centerZ
        let alongWall = max(-halfLength, min(halfLength, toPointX * direction.x + toPointZ * direction.z))
        let closestX = centerX + direction.x * alongWall
        let closestZ = centerZ + direction.z * alongWall

        let dx = point.x - closestX
        let dz = point.z - closestZ
        return (dx * dx + dz * dz).squareRoot()
    }

    // MARK: - Openings

    /// `walls` must be the same list `extractWalls` produced for this scan — a
    /// door/window attaches to a real wall by that wall's own `id` (not a
    /// cardinal side), so any wall in the room's perimeter (not just one of 4)
    /// can host an opening.
    private func extractOpenings(from capturedRoom: CapturedRoom, frame: RoomReferenceFrame?, walls: [RoomFitWall]) -> [RoomFitOpening] {
        guard let frame else { return [] }

        func wallIdAndOffset(for surface: CapturedRoom.Surface) -> (String, Double)? {
            guard let wall = resolveWall(for: surface, walls: capturedRoom.walls) else { return nil }
            let wallId = wall.identifier.uuidString
            guard let exportedWall = walls.first(where: { $0.id == wallId }) else { return nil }
            let corner = cornerCoordinates(
                worldX: Double(surface.transform.columns.3.x),
                worldZ: Double(surface.transform.columns.3.z),
                frame: frame
            )
            return (wallId, projectOntoWall(x: corner.x, z: corner.z, wall: exportedWall))
        }

        var openings: [RoomFitOpening] = []

        for door in capturedRoom.doors {
            guard let (wallId, offset) = wallIdAndOffset(for: door) else { continue }
            openings.append(RoomFitOpening(
                id: door.identifier.uuidString,
                type: "door",
                wall: wallId,
                offset: offset,
                width: roundedOffset(Double(door.dimensions.x)),
                height: roundedOffset(Double(door.dimensions.y)),
                sillHeight: nil
            ))
        }

        for window in capturedRoom.windows {
            guard let (wallId, offset) = wallIdAndOffset(for: window) else { continue }
            let bottomY = Double(window.transform.columns.3.y) - Double(window.dimensions.y) / 2
            openings.append(RoomFitOpening(
                id: window.identifier.uuidString,
                type: "window",
                wall: wallId,
                offset: offset,
                width: roundedOffset(Double(window.dimensions.x)),
                height: roundedOffset(Double(window.dimensions.y)),
                sillHeight: roundedOffset(max(0, bottomY - frame.originY))
            ))
        }

        return openings
    }

    /// Scalar distance from `wall.start` toward `wall.end` to the given point (for
    /// openings: the *center* of the door/window), clamped to the wall's
    /// own length — the `RoomFitOpening.wall`/`offset` convention, so a door or
    /// window can attach to any wall in the perimeter, not just one of 4 cardinal
    /// sides.
    private func projectOntoWall(x: Double, z: Double, wall: RoomFitWall) -> Double {
        let dx = wall.end.x - wall.start.x
        let dz = wall.end.z - wall.start.z
        let length = (dx * dx + dz * dz).squareRoot()
        guard length > 0 else { return 0 }
        let alongX = x - wall.start.x
        let alongZ = z - wall.start.z
        let projected = (alongX * dx + alongZ * dz) / length
        return roundedOffset(max(0, min(length, projected)))
    }

    // MARK: - Walls

    /// The real captured wall segments (start/end in the same corner-origin space
    /// as furniture/opening coordinates), chained into perimeter order — lets
    /// consumers (e.g. the web frontend) draw the room's true polygon shape
    /// (L-shaped/non-rectangular rooms included) instead of only having a
    /// width x height rectangle to idealize from.
    private func extractWalls(from capturedRoom: CapturedRoom, frame: RoomReferenceFrame?) -> [RoomFitWall] {
        guard let frame else { return [] }

        if let perimeter = orderedPerimeter(from: capturedRoom.walls, frame: frame) {
            let wallLookup = Dictionary(uniqueKeysWithValues: capturedRoom.walls.map { ($0.identifier.uuidString, $0) })
            let fallbackHeight = roundedOffset(roomHeight(from: capturedRoom))
            return perimeter.map { edge in
                let wall = wallLookup[edge.id]
                return RoomFitWall(
                    id: edge.id,
                    start: RoomFitPosition(x: roundedOffset(edge.start.x), z: roundedOffset(edge.start.z)),
                    end: RoomFitPosition(x: roundedOffset(edge.end.x), z: roundedOffset(edge.end.z)),
                    height: wall.map { roundedOffset(Double($0.dimensions.y)) } ?? fallbackHeight,
                    thickness: wall.map { roundedOffset(Double($0.dimensions.z)) } ?? 0.1
                )
            }
        }

        logDebug("[RoomFit] perimeter chaining could not close a simple loop — falling back to legacy rectangle wall export")
        return legacyExtractWalls(from: capturedRoom, frame: frame)
    }

    /// Pre-polygon-support fallback: squares the room off into 4 cardinal sides,
    /// same as the export always used to. Only reached when `orderedPerimeter`
    /// can't reduce the captured walls to one simple closed loop (a badly
    /// fragmented scan) — the common case now goes through the polygon path above.
    private func legacyExtractWalls(from capturedRoom: CapturedRoom, frame: RoomReferenceFrame) -> [RoomFitWall] {
        var walls = capturedRoom.walls.map { wall -> RoomFitWall in
            let direction = normalizedXZ(wall.transform.columns.0)
            let halfLength = Double(wall.dimensions.x) / 2
            let centerX = Double(wall.transform.columns.3.x)
            let centerZ = Double(wall.transform.columns.3.z)

            let startCorner = cornerCoordinates(
                worldX: centerX - direction.x * halfLength,
                worldZ: centerZ - direction.z * halfLength,
                frame: frame
            )
            let endCorner = cornerCoordinates(
                worldX: centerX + direction.x * halfLength,
                worldZ: centerZ + direction.z * halfLength,
                frame: frame
            )

            return RoomFitWall(
                id: wall.identifier.uuidString,
                start: RoomFitPosition(x: roundedOffset(startCorner.x), z: roundedOffset(startCorner.z)),
                end: RoomFitPosition(x: roundedOffset(endCorner.x), z: roundedOffset(endCorner.z)),
                height: roundedOffset(Double(wall.dimensions.y)),
                thickness: roundedOffset(Double(wall.dimensions.z))
            )
        }

        let wallHeight = roomHeight(from: capturedRoom)
        for side in WallSide.allCases {
            let gaps = legacyCoverageGaps(for: side, capturedRoom: capturedRoom, frame: frame)
            for (index, gap) in gaps.enumerated() {
                let (cornerA, cornerB) = legacyCornerPoints(for: side, start: gap.start, end: gap.end, frame: frame)
                walls.append(RoomFitWall(
                    id: "legacy-gap-fill-\(side.rawValue)-\(index)",
                    start: RoomFitPosition(x: roundedOffset(cornerA.x), z: roundedOffset(cornerA.z)),
                    end: RoomFitPosition(x: roundedOffset(cornerB.x), z: roundedOffset(cornerB.z)),
                    height: roundedOffset(wallHeight),
                    thickness: 0.1
                ))
            }
        }

        return walls
    }

    // MARK: - Furniture

    private func extractFurniture(from capturedRoom: CapturedRoom, frame: RoomReferenceFrame?, roomHeight: Double) -> [RoomFitFurniture] {
        guard let frame else { return [] }

        // Clamping must happen against the *rounded* numbers that actually get
        // exported (this same rounding is what `room.width`/`room.depth` use in
        // `makeRoomFitJSON`) — clamping against the raw unrounded frame left a
        // ~5mm gap where footprint/position/room size, each rounded independently
        // afterwards, could still combine to poke outside the reported room rectangle.
        let roomWidth = roundedOffset(frame.width)
        let roomDepth = roundedOffset(frame.depth)

        // 1차: 모든 물체의 방 기준 위치·평면 크기·바닥에서 뜬 높이를 먼저 구한다. 수납장 분류에
        // "위에 싱크대·가스레인지가 있는가"가 필요해서 한 번에 분류할 수 없다.
        struct ScannedObject {
            let object: CapturedRoom.Object
            let height: Double
            let elevation: Double
            let corner: (x: Double, z: Double)
            let rotation: Double
            /// 방 축 기준으로 차지하는 크기. 경계·겹침 계산에만 쓰고 내보내지 않는다.
            let footprint: (width: Double, depth: Double)
        }
        let scanned = capturedRoom.objects.map { object -> ScannedObject in
            let height = Double(abs(object.dimensions.y))
            // 바닥(frame.originY)에서 가구 밑면까지. 떠 있는 물건으로 보낼 때 백엔드가 천장 초과로
            // 거부하지 않게 방 높이 안으로 자른다.
            let rawElevation = Double(object.transform.columns.3.y) - height / 2 - frame.originY
            let rotation = localRotationDegrees(from: object.transform, frame: frame)
            return ScannedObject(
                object: object,
                height: height,
                elevation: min(max(rawElevation, 0), max(roomHeight - height, 0)),
                corner: cornerCoordinates(
                    worldX: Double(object.transform.columns.3.x),
                    worldZ: Double(object.transform.columns.3.z),
                    frame: frame
                ),
                rotation: rotation,
                footprint: worldAlignedFootprint(
                    rawWidth: Double(object.dimensions.x),
                    rawDepth: Double(object.dimensions.z),
                    rotationDegrees: rotation
                )
            )
        }
        let countertopAppliances = scanned.filter {
            [.sink, .stove].contains($0.object.category) && $0.elevation > RoomFitFurnitureType.floatingThreshold
        }
        func overlapsInPlan(_ a: ScannedObject, _ b: ScannedObject) -> Bool {
            abs(a.corner.x - b.corner.x) < (a.footprint.width + b.footprint.width) / 2
                && abs(a.corner.z - b.corner.z) < (a.footprint.depth + b.footprint.depth) / 2
        }
        /// 두 물체 평면 사각형 사이 가장 가까운 거리(겹치면 0).
        func planGap(_ a: ScannedObject, _ b: ScannedObject) -> Double {
            let dx = max(0, abs(a.corner.x - b.corner.x) - (a.footprint.width + b.footprint.width) / 2)
            let dz = max(0, abs(a.corner.z - b.corner.z) - (a.footprint.depth + b.footprint.depth) / 2)
            return (dx * dx + dz * dz).squareRoot()
        }
        // 주방이라는 증거: 조리·세척 설비와, 그 설비가 얹힌 하부장.
        let kitchenAnchors = scanned.filter { item in
            [.sink, .stove, .oven, .dishwasher].contains(item.object.category)
                || (item.object.category == .storage && countertopAppliances.contains { overlapsInPlan($0, item) })
        }

        return scanned.compactMap { item -> RoomFitFurniture? in
            let object = item.object
            let height = item.height
            let elevation = item.elevation
            let footprintDepth = Double(min(abs(object.dimensions.x), abs(object.dimensions.z)))
            guard let type = RoomFitFurnitureType.classify(
                object.category, height: height, footprintDepth: footprintDepth, elevation: elevation,
                footprintWidth: Double(max(abs(object.dimensions.x), abs(object.dimensions.z))),
                underCountertopAppliance: object.category == .storage
                    && countertopAppliances.contains { overlapsInPlan($0, item) },
                nearKitchen: object.category == .storage && item.elevation < RoomFitFurnitureType.floatingThreshold
                    && kitchenAnchors.contains { $0.object.identifier != object.identifier && planGap($0, item) <= 1.2 },
                chairTuckedUnder: object.category == .storage && item.elevation < RoomFitFurnitureType.floatingThreshold
                    && scanned.contains { $0.object.category == .chair && overlapsInPlan($0, item) }
            ) else {
                logDebug("[RoomFit] skipped unsupported RoomPlan category \(object.category)")
                return nil
            }

            let corner = item.corner
            let rotation = item.rotation
            let footprint = item.footprint
            let floating = type.isFloating(elevation: elevation)
            let clampedPosition = clampFootprintCenter(
                x: corner.x, z: corner.z,
                footprintWidth: roundedOffset(footprint.width), footprintDepth: roundedOffset(footprint.depth),
                roomWidth: roomWidth, roomDepth: roomDepth
            )
            if abs(clampedPosition.x - corner.x) > 0.001 || abs(clampedPosition.z - corner.z) > 0.001 {
                logDebug(
                    "[RoomFit] clamped \(type.koreanLabel) (\(object.identifier.uuidString.prefix(8))) "
                        + "position (\(roundedOffset(corner.x)), \(roundedOffset(corner.z))) -> "
                        + "(\(roundedOffset(clampedPosition.x)), \(roundedOffset(clampedPosition.z))) "
                        + "to stay inside room bounds"
                )
            }

            return RoomFitFurniture(
                id: object.identifier.uuidString,
                type: type.rawValue,
                label: type.koreanLabel,
                width: roundedOffset(Double(abs(object.dimensions.x))),
                depth: roundedOffset(Double(abs(object.dimensions.z))),
                height: roundedOffset(height),
                position: RoomFitPosition(x: roundedOffset(clampedPosition.x), z: roundedOffset(clampedPosition.z)),
                rotation: rotation,
                status: "EXISTING",
                mount: floating ? "WALL" : nil,
                elevation: floating ? roundedOffset(elevation) : nil
            )
        }
    }

    /// Keeps an object's full footprint inside the room's own [0, width] x [0, depth]
    /// rectangle, with a small inward margin so it sits just inside a wall rather
    /// than exactly flush with it — flush-with-the-wall (e.g. position + half-width
    /// == room width, bit-for-bit) can still fail a backend that re-derives the
    /// same bound independently and compares with `>=` or hits float noise from the
    /// JSON round-trip.
    private func clampFootprintCenter(
        x: Double, z: Double,
        footprintWidth: Double, footprintDepth: Double,
        roomWidth: Double, roomDepth: Double
    ) -> (x: Double, z: Double) {
        let margin = 0.01
        let halfWidth = footprintWidth / 2
        let halfDepth = footprintDepth / 2

        let clampedX = footprintWidth + margin * 2 >= roomWidth
            ? roomWidth / 2
            : min(max(x, halfWidth + margin), roomWidth - halfWidth - margin)

        let clampedZ = footprintDepth + margin * 2 >= roomDepth
            ? roomDepth / 2
            : min(max(z, halfDepth + margin), roomDepth - halfDepth - margin)

        return (clampedX, clampedZ)
    }

    /// An object's extent along the room's x/z axes, used only for this app's own
    /// boundary/overlap checks. Never export it: the backend and web apply `rotation`
    /// to the exported width/depth themselves, so swapping here as well would rotate
    /// the size twice. `rotationDegrees` is the room-local rotation (already corrected
    /// for the room's own yaw), snapped to the nearest quadrant to decide the swap.
    private func worldAlignedFootprint(
        rawWidth: Double,
        rawDepth: Double,
        rotationDegrees: Double
    ) -> (width: Double, depth: Double) {
        let normalized = rotationDegrees.truncatingRemainder(dividingBy: 180)
        let positiveNormalized = normalized < 0 ? normalized + 180 : normalized
        let isPerpendicular = positiveNormalized > 45 && positiveNormalized < 135

        return isPerpendicular ? (rawDepth, rawWidth) : (rawWidth, rawDepth)
    }

    // MARK: - Room dimensions

    private func roomWidthFallback(from capturedRoom: CapturedRoom) -> Double {
        let wallWidths = capturedRoom.walls.map { sortedDimensions(from: $0.dimensions).last ?? 0 }
        return wallWidths.max() ?? 0
    }

    private func roomDepthFallback(from capturedRoom: CapturedRoom) -> Double {
        let wallWidths = capturedRoom.walls.map { sortedDimensions(from: $0.dimensions).last ?? 0 }
        let distinctWidths = wallWidths.sorted(by: >)
        return distinctWidths.dropFirst().first ?? distinctWidths.first ?? 0
    }

    private func roomHeight(from capturedRoom: CapturedRoom) -> Double {
        let wallHeights = capturedRoom.walls.map {
            let sorted = sortedDimensions(from: $0.dimensions)
            return sorted.count >= 2 ? sorted[1] : (sorted.first ?? 0)
        }
        return roundedOffset(wallHeights.max() ?? 2.4)
    }

    private func sortedDimensions(from dimensions: simd_float3) -> [Double] {
        [Double(abs(dimensions.x)), Double(abs(dimensions.y)), Double(abs(dimensions.z))].sorted()
    }

    private func roundedOffset(_ value: Double) -> Double {
        (value * 100).rounded() / 100
    }
}

extension RoomScanController: RoomCaptureSessionDelegate {
    nonisolated func captureSession(_ session: RoomCaptureSession, didEndWith data: CapturedRoomData, error: Error?) {
        Task { @MainActor [weak self] in
            guard let self else { return }

            if let error {
                self.isScanning = false
                self.phase = .idle
                self.showError(error)
                return
            }

            do {
                self.capturedRoom = try await self.roomBuilder.capturedRoom(from: data)
                self.exportedFileURL = nil
                if let capturedRoom = self.capturedRoom {
                    let roomJSON = self.makeRoomFitJSON(from: capturedRoom)
                    // 스캔을 시작하자마자 멈췄거나 거의 아무것도 인식하지 못한 경우,
                    // 방 크기가 사실상 0에 가까운 CapturedRoom이 나올 수 있다 — 이런
                    // 결과를 그대로 업로드하지 않도록 jsonPreviewText를 만들지 않는다
                    // (makeReferenceFrame이 이미 쓰는 0.3m 기준과 동일하게 맞춤).
                    // capturedRoom 자체는 남겨둬 재시도/디버그 정보 공유는 계속 가능하다.
                    if roomJSON.room.width < 0.3 || roomJSON.room.depth < 0.3 {
                        self.jsonPreviewText = nil
                        self.statusText = "스캔된 방 크기가 너무 작습니다. 방 전체가 보이도록 다시 스캔해 주세요."
                    } else {
                        self.jsonPreviewText = self.makeJSONString(from: roomJSON)
                        self.statusText = "스캔이 완료되었습니다. 업로드할 준비가 되었습니다."
                    }
                } else {
                    self.jsonPreviewText = nil
                    self.statusText = "스캔이 완료되었습니다. 업로드할 준비가 되었습니다."
                }
                self.lastModelURL = self.exportUSDZIfPossible()
                self.isScanning = false
                self.phase = .completed
            } catch {
                self.isScanning = false
                self.phase = .idle
                self.showError(error)
            }
        }
    }
    var needsReattach: Bool {
        captureSession == nil  // weak 참조가 해제됐으면 재연결 필요
    }
}

private enum ExportError: LocalizedError {
    case noRoomJSON
    case invalidMeasurement(String)

    var errorDescription: String? {
        switch self {
        case .noRoomJSON:
            return "사용 가능한 방 데이터가 없습니다."
        case .invalidMeasurement(let fieldName):
            return "\(fieldName)은(는) 0보다 큰 숫자여야 합니다."
        }
    }
}

private struct RoomFitRoomJSON: Codable {
    /// 2 = 가구 width/depth가 회전하지 않은 가구 자체의 크기. 이 값이 없으면 백엔드는
    /// 90°/270° 가구의 크기를 바꿔 보내던 구버전 앱으로 처리한다.
    var schemaVersion = 2
    let room: RoomFitRoom
    let walls: [RoomFitWall]
    let openings: [RoomFitOpening]
    let furniture: [RoomFitFurniture]
}

private struct RoomFitWall: Codable {
    let id: String
    let start: RoomFitPosition
    let end: RoomFitPosition
    let height: Double
    let thickness: Double
}

private struct RoomFitRoom: Codable {
    let width: Double
    let depth: Double
    let height: Double
    let unit: String

    init(width: Double, depth: Double, height: Double, unit: String = "meter") {
        self.width = width
        self.depth = depth
        self.height = height
        self.unit = unit
    }
}

private struct RoomFitPosition: Codable {
    let x: Double
    let z: Double
}

private struct RoomFitOpening: Codable {
    let id: String
    let type: String
    /// The id of the `RoomFitWall` this opening is cut into (not a cardinal
    /// side) — any wall in the room's perimeter can host a door/window.
    let wall: String
    /// Distance in meters from that wall's own `start` toward `end`.
    let offset: Double
    let width: Double
    let height: Double
    let sillHeight: Double?
}

private struct RoomFitFurniture: Codable {
    let id: String
    let type: String
    let label: String
    let width: Double
    let depth: Double
    let height: Double
    let position: RoomFitPosition
    let rotation: Double
    let status: String
    /// "WALL"이면 바닥에서 elevation(m)만큼 떠 있다. nil이면 FLOOR — JSON에서 생략된다.
    var mount: String? = nil
    var elevation: Double? = nil
}
