import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import WorkspaceDemo from './WorkspaceDemo';
import { loadManagedFurnitureLayout } from '../config/layoutEditingWorkflow';
import { WorkspaceSync, type WorkspaceConflict, type WorkspaceSaveState } from '../config/workspaceSync';
import WorkspaceConflictDialog from './WorkspaceConflictDialog';
import type { RoomLayout } from '../types';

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
  if (!room) return <main className="workspace-demo"><header className="demo-header"><a href="/" className="demo-logo">ROOMFIT</a></header><div className="p-8" role={error ? 'alert' : 'status'}>{error || '선택한 공간을 불러오는 중…'}{error && <button className="demo-outline" onClick={() => { setError(''); setRetry(value => value + 1); }}>다시 시도</button>}</div></main>;
  return <><WorkspaceDemo key={`${room.id}:${opened}`} service={{
    initialRoom: room,
    saveState,
    onSave: save,
    onNext: async next => {
      save(next);
      navigate('/layout-confirm', {state: {workspaceRoom: next}});
    },
    onChooseRoom: async next => { save(next); navigate('/rooms'); },
  }} />{conflict && <WorkspaceConflictDialog conflict={conflict} onChoose={resolveConflict} />}</>;
}
