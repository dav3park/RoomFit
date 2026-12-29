import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate } from 'react-router-dom';
import OpeningsDialog from '../components/rooms/OpeningsDialog';
import Button from '../components/ui/Button';
import { resolveRoomLayoutPreferredColorTone } from '../config/appliedColorTone';
import { MAX_ACTIVE_FURNITURE } from '../config/furnitureAdditionPolicy';
import { getFurnitureSelectionBlockReason } from '../config/furnitureSelectionPolicy';
import { loadManagedFurnitureLayout } from '../config/layoutEditingWorkflow';
import { WorkspaceSync, type WorkspaceConflict, type WorkspaceSaveState } from '../config/workspaceSync';
import ConfirmIssuesDialog from '../workspace/ConfirmIssuesDialog';
import { buildValidationReport } from '../workspace/validationReport';
import WorkspaceConflictDialog from '../workspace/WorkspaceConflictDialog';
import WorkspaceEditor from '../workspace/WorkspaceEditor';
import { useWorkspaceEditor } from '../workspace/workspaceEditorContext';
import type { FurnitureProduct } from '../workspace/furnitureEditing';
import type { RoomLayout } from '../types';

const saveLabels: Record<WorkspaceSaveState, string> = {
  saved: '저장됨', saving: '저장 중…', offline: '이 브라우저에만 저장됨', unsaved: '저장하지 못함', conflict: '저장할 배치 선택 필요',
};
const saveHelp: Record<WorkspaceSaveState, string> = {
  saved: '가구를 변경할 때마다 자동으로 저장됩니다.',
  saving: '가구를 변경할 때마다 자동으로 저장됩니다.',
  offline: '서버에 저장하지 못했습니다. 편집 내용은 이 브라우저에 있고, 연결되면 다시 저장합니다.',
  unsaved: '서버와 브라우저에 모두 저장하지 못했습니다. 저장될 때까지 이 창을 닫지 마세요.',
  conflict: '다른 곳에서 먼저 저장한 배치가 있습니다.',
};
const messages = {
  start: '가구를 끌어 배치하거나 선택해 공간을 편집하세요.',
  changed: '배치를 변경했습니다.',
  added: '지정한 위치에 가구를 추가했습니다.',
};

function additionBlockReason(room: RoomLayout, product: FurnitureProduct): string | null {
  return getFurnitureSelectionBlockReason(product.variantId === 'bed-loft-desk' ? product.variantId : product.furnitureType, [], room)
    ?? (room.furniture.filter(item => item.status !== 'deleted').length >= MAX_ACTIVE_FURNITURE ? `가구는 최대 ${MAX_ACTIVE_FURNITURE}개까지 배치할 수 있습니다.` : null);
}

/** Opens the room that was selected on the rooms page and keeps every change of it on the server. */
export default function Workspace() {
  const navigate = useNavigate();
  const [room, setRoom] = useState<RoomLayout | null>(null);
  const [saveState, setSaveState] = useState<WorkspaceSaveState>('saved');
  const [conflict, setConflict] = useState<WorkspaceConflict | null>(null);
  /** Remounts the editor when another copy replaces the one on screen. */
  const [opened, setOpened] = useState(0);
  const syncRef = useRef<WorkspaceSync | null>(null);
  const [error, setError] = useState('');
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    let cancelled = false;
    let sync: WorkspaceSync | null = null;
    const load = async () => {
      const raw = localStorage.getItem('roomfit:selectedRoomLayout');
      const backendId = Number(localStorage.getItem('roomfit:backendRoomId'));
      const selected = raw ? JSON.parse(raw) as RoomLayout : null;
      if (!selected || selected.id !== localStorage.getItem('roomfit:selectedRoomId')
        || !Array.isArray(selected.furniture) || !Array.isArray(selected.walls)
        || !Number.isInteger(backendId) || backendId <= 0) {
        if (!cancelled) navigate('/rooms', {replace: true});
        return;
      }
      sync = new WorkspaceSync(selected.id, backendId, {onState: setSaveState, onConflict: setConflict});
      syncRef.current = sync;
      const restored = await sync.open() ?? await loadManagedFurnitureLayout(selected, backendId);
      if (!cancelled) setRoom(restored ?? selected);
    };
    void load().catch(() => {
      if (!cancelled) setError('선택한 방을 불러오지 못했습니다. 다시 시도해 주세요.');
    });
    const flush = () => { void sync?.flush(); };
    const flushWhenHidden = () => { if (document.visibilityState === 'hidden') flush(); };
    window.addEventListener('online', flush);
    document.addEventListener('visibilitychange', flushWhenHidden);
    return () => {
      cancelled = true;
      window.removeEventListener('online', flush);
      document.removeEventListener('visibilitychange', flushWhenHidden);
      flush(); sync?.close();
    };
  }, [navigate, retry]);

  function save(next: RoomLayout) {
    if (localStorage.getItem('roomfit:selectedRoomId') !== next.id) throw new Error('선택한 방이 변경되었습니다. 방을 다시 선택해 주세요.');
    syncRef.current?.save(next);
    // Only a fallback: the draft above is what opens next time.
    try { localStorage.setItem('roomfit:selectedRoomLayout', JSON.stringify(next)); } catch { /* storage full */ }
  }
  function resolveConflict(choice: 'local' | 'server') {
    const next = syncRef.current?.resolve(choice);
    setConflict(null);
    if (next && choice === 'server') { setRoom(next); setOpened(value => value + 1); }
  }
  if (!room) return <main className="workspace"><header className="workspace-header"><a href="/" className="workspace-logo">ROOMFIT</a></header><div className="p-8" role={error ? 'alert' : 'status'}>{error || '선택한 공간을 불러오는 중…'}{error && <button className="workspace-outline" onClick={() => { setError(''); setRetry(value => value + 1); }}>다시 시도</button>}</div></main>;
  return <><SelectedRoomEditor key={`${room.id}:${opened}`} room={room} saveState={saveState} onSave={save}
    onNext={async next => {
      save(next);
      navigate('/layout-confirm', {state: {workspaceRoom: next}});
    }}
    onChooseRoom={async next => { save(next); navigate('/rooms'); }} />
    {conflict && <WorkspaceConflictDialog conflict={conflict} onChoose={resolveConflict} />}</>;
}

type Leave = (room: RoomLayout) => Promise<void>;

function SelectedRoomEditor({room, saveState, onSave, onNext, onChooseRoom}: {
  room: RoomLayout;
  saveState: WorkspaceSaveState;
  onSave: (room: RoomLayout) => void;
  onNext: Leave;
  onChooseRoom: Leave;
}) {
  const [initialTone] = useState(() => resolveRoomLayoutPreferredColorTone(room));
  const [confirmingIssues, setConfirmingIssues] = useState(false);
  return <WorkspaceEditor initialRoom={room} initialTone={initialTone} source="선택한 공간" messages={messages}
    saveWarning={saveState === 'offline' || saveState === 'unsaved' ? saveHelp[saveState] : undefined}
    onSave={onSave} additionBlockReason={additionBlockReason}
    headerActions={<StepButtons saveState={saveState} onNext={onNext} onChooseRoom={onChooseRoom} onIssues={() => setConfirmingIssues(true)} />}
    roomPanel={<SelectedRoom onChooseRoom={onChooseRoom} />}
    resultsPanel={<SaveStatus saveState={saveState} />}
    dialogs={confirmingIssues && <LeaveWithIssues onClose={() => setConfirmingIssues(false)} onNext={onNext} />} />;
}

function StepButtons({saveState, onNext, onChooseRoom, onIssues}: {saveState: WorkspaceSaveState; onNext: Leave; onChooseRoom: Leave; onIssues: () => void}) {
  const editor = useWorkspaceEditor();
  function goNext() {
    editor.cancelPlacement();
    if (editor.report.errors) onIssues();
    else void editor.leave(onNext);
  }
  return <>
    <span className="workspace-save-status" data-state={saveState} role="status">{saveLabels[saveState]}</span>
    <button className="workspace-outline" disabled={editor.busy} onClick={() => void editor.leave(onChooseRoom)}>이전 단계</button>
    <Button disabled={editor.busy || editor.recommending || editor.previewing} onClick={goNext}>다음 단계</Button>
  </>;
}

function LeaveWithIssues({onClose, onNext}: {onClose: () => void; onNext: Leave}) {
  const editor = useWorkspaceEditor();
  return <ConfirmIssuesDialog report={editor.report}
    onFix={() => { onClose(); editor.openTool('results', true); }}
    onShow={id => { onClose(); editor.showFurniture(id); }}
    onContinue={() => { onClose(); void editor.leave(onNext); }} />;
}

function SelectedRoom({onChooseRoom}: {onChooseRoom: Leave}) {
  const editor = useWorkspaceEditor(), { room } = editor;
  const [editingOpenings, setEditingOpenings] = useState(false);
  const openingsButton = useRef<HTMLButtonElement>(null);
  function closeOpenings() { setEditingOpenings(false); requestAnimationFrame(() => openingsButton.current?.focus()); }
  function saveOpenings(next: RoomLayout) {
    const moreProblems = buildValidationReport(next).errors > editor.report.errors;
    editor.change(next); closeOpenings();
    if (editor.compact) editor.hidePanel(); // It covers the room that just changed.
    editor.notify(moreProblems ? '문·창문을 바꿨습니다. 바뀐 자리와 맞지 않는 가구가 있어요. 검증 · 결과 메뉴에서 확인해 주세요.' : '문·창문을 바꿨습니다.');
  }
  return <>
    <h3>{room.name}</h3><button className="workspace-outline" disabled={editor.busy} onClick={() => void editor.leave(onChooseRoom)}>다른 공간 선택</button>
    <section className="workspace-section">
      <h3>문 · 창문</h3>
      <p className="workspace-help">문 {room.doors.length}개 · 창문 {room.windows.length}개. 실제 방과 다르면 옮기거나 더하고 지울 수 있어요.</p>
      <button ref={openingsButton} type="button" className="workspace-outline"
        disabled={editor.busy || editor.recommending || editor.previewing || editor.placing || !room.walls.length}
        onClick={() => setEditingOpenings(true)}>문·창문 수정</button>
    </section>
    {/* Outside the editor, whose styles would reach into the dialog. */}
    {editingOpenings && createPortal(<OpeningsDialog room={room} onClose={closeOpenings} onSave={saveOpenings} />, document.body)}
  </>;
}

function SaveStatus({saveState}: {saveState: WorkspaceSaveState}) {
  const editor = useWorkspaceEditor();
  return <section className="workspace-inspector-section">
    <h2>자동 저장</h2>
    <p className="workspace-save-state">{editor.saveError ? '자동 저장 실패' : saveLabels[saveState]}</p>
    <p className="workspace-help">{saveHelp[saveState]} 상단 다음 단계에서 최종 배치를 확인할 수 있습니다.</p>
    <button className="workspace-outline" onClick={() => { editor.openTool('furniture'); editor.notify('가구 탐색 메뉴에서 배치를 계속 편집할 수 있습니다.'); }}>가구 편집으로 돌아가기</button>
  </section>;
}
