import { useState } from 'react';
import Button from '../components/ui/Button';
import { getLayoutAppliedPreferredColorTone } from '../config/appliedColorTone';
import type { RoomLayout } from '../types';
import WorkspaceEditor from '../workspace/WorkspaceEditor';
import { useWorkspaceEditor } from '../workspace/workspaceEditorContext';
import { SAMPLE_ROOMS, readDemoDraft, saveDemoDraft } from '../workspace/sampleRooms';

const messages = {
  start: '샘플 방에서 자유롭게 배치를 편집해 보세요.',
  changed: '배치를 변경했습니다. 현재 상태는 이 브라우저에 자동 저장됩니다.',
  added: '지정한 위치에 가구를 한 번 추가했습니다. 로컬 데모 배치입니다.',
};

/** The workspace with sample rooms, for a look without a server. Layouts stay in this browser. */
export default function WorkspaceDemo() {
  const [initialRoom] = useState(() => readDemoDraft() ?? SAMPLE_ROOMS[0]);
  const [source, setSource] = useState('로컬 샘플');
  /** Any change makes a new layout, which is no longer the confirmed one. */
  const [confirmed, setConfirmed] = useState<RoomLayout | null>(null);
  const [roomChoice, setRoomChoice] = useState(initialRoom.id);

  return <WorkspaceEditor initialRoom={initialRoom} initialTone={getLayoutAppliedPreferredColorTone(initialRoom)} source={source}
    badge="UI 데모" banner="로컬 샘플 배치입니다. AI 디자인 상담에서 분석을 요청할 때만 사진·설명을 전송하며, 배치는 서버에 저장하지 않습니다."
    messages={messages} onSave={saveDemoDraft}
    headerActions={<ConfirmExample onConfirm={setConfirmed} />}
    roomPanel={<SampleRooms choice={roomChoice} onChoose={setRoomChoice} onOpen={setSource} />}
    resultsPanel={<SaveExample confirmed={confirmed} />} />;
}

function ConfirmExample({onConfirm}: {onConfirm: (room: RoomLayout) => void}) {
  const editor = useWorkspaceEditor();
  return <Button disabled={editor.previewing || editor.report.errors > 0} onClick={() => {
    onConfirm(editor.room);
    editor.notify('확정 화면 예시입니다. 실제 배치는 저장·확정되지 않았습니다.');
  }}>데모 확정</Button>;
}

function SampleRooms({choice, onChoose, onOpen}: {choice: string; onChoose: (id: string) => void; onOpen: (source: string) => void}) {
  const editor = useWorkspaceEditor();
  function openSample(source: string) {
    editor.open(SAMPLE_ROOMS.find(item => item.id === choice) ?? SAMPLE_ROOMS[0]);
    onOpen(source);
    editor.notify('선택한 로컬 샘플을 불러왔습니다. 이전 데모 편집은 초기화되었습니다.');
  }
  return <>
    <label className="workspace-field">샘플 방<select value={choice} onChange={event => onChoose(event.target.value)}>{SAMPLE_ROOMS.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
    <p className="workspace-help">불러오면 현재 데모 편집이 초기화됩니다.</p>
    <Button onClick={() => openSample('로컬 샘플')} className="w-full">선택한 샘플 불러오기</Button>
    <details className="workspace-section"><summary>스캔한 방 불러오기</summary>
      <p className="workspace-help">실제 서비스는 RoomPlan 업로드와 앱 페어링을 지원합니다. 여기서는 선택한 샘플로 불러오기 흐름만 확인합니다.</p>
      <button className="workspace-outline" onClick={() => openSample('불러오기 예시 · 실제 업로드 없음')}>샘플로 불러오기 체험</button>
      <p className="workspace-help">파일 전송 및 앱 연결은 실행하지 않습니다.</p>
    </details>
  </>;
}

function SaveExample({confirmed}: {confirmed: RoomLayout | null}) {
  const { room, saveError } = useWorkspaceEditor();
  const products = room.furniture.filter(item => item.productId);
  return <section className="workspace-inspector-section">
    <h2>저장 · 최종 확정</h2>
    <p className="workspace-save-state">{confirmed === room ? '데모 확정 화면 예시' : saveError ? '자동 저장 실패' : '현재 배치 자동 저장'}</p>
    <p className="workspace-help">가구 변경은 이 브라우저에 자동 저장됩니다. 실제 서버 저장·확정은 실행하지 않습니다.</p>
    <details><summary>쇼핑 리스트 ({products.length})</summary>
      {products.map(item => <p className="workspace-help" key={item.id}>{item.name}</p>)}
      {!products.length && <p className="workspace-help">추가한 카탈로그 상품이 없습니다.</p>}
    </details>
  </section>;
}
