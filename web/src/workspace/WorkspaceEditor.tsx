import { getActiveRequestClientId } from '../config/clientScope';
import { auditConsultationProposal } from '../recommendation/consultationAudit';
import { compileConsultation, type CompiledConsultation } from '../recommendation/consultation';
import { consultationErrorMessage, consultationFurniture, resolveConsultationPreparation } from '../api/designConsultation';
import { getAutomaticColorScheme } from '../config/automaticColorSchemes';
import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { FiCornerUpLeft, FiCornerUpRight, FiList, FiBox, FiCheck, FiHome, FiRotateCw, FiTrash2, FiSliders, FiLock, FiUnlock, FiX, FiMessageSquare, FiAlertCircle } from 'react-icons/fi';
import type { IconType } from 'react-icons';
import Button from '../components/ui/Button';
import FurnitureCard from './FurnitureCard';
import SceneTools from './SceneTools';
import { placementReason, placementIssues, overlapHighlights } from './placementRules';
import RoomViewer from '../components/room/RoomViewer';
import { moveFurnitureInsideRoom, rotateFurnitureInsideRoom } from '../components/room/furnitureBoundary';
import { FURNITURE_SELECTION_ITEMS, FURNITURE_SELECTION_CATEGORIES } from '../config/furnitureSelectionCatalog';
import { PREFERRED_COLOR_TONE_OPTIONS, type PreferredColorToneId } from '../config/preferredColorTone';
import {buildValidationReport} from './validationReport';
import ValidationPanel from './ValidationPanel';
import {emptyHistory,historyShortcut,recordChange,redoChange,undoChange,type LayoutHistory} from './layoutHistory';
import RecommendationAlternatives from './RecommendationAlternatives';
import type {RecommendationAlternative} from '../recommendation/alternatives';
import type {RecommendationWorkerMessage} from '../recommendation/worker';
import {usesTouch} from '../config/touchInput';
import {useMediaQuery} from '../hooks/useMediaQuery';
import {recentProductIds,rememberShown,type ShownRecommendations} from '../recommendation/recentProducts';
import type { Furniture, RoomLayout, Vector2D } from '../types';
import { addProduct, resizeFurniture, furnitureDimensionRangeMm, copyRoom, CATALOG_PRODUCTS, type FurnitureProduct } from './furnitureEditing';
import minimal from '../assets/styles/minimal.webp';
import natural from '../assets/styles/natural.webp';
import modern from '../assets/styles/modern.webp';
import classic from '../assets/styles/classic.webp';
import midcentury from '../assets/styles/midcentury.webp';
import './workspace.css';
import type { RecommendationPalette, RecommendationPurpose, RecommendationStyle, RecommendationResult, RecommendationOptions } from '../recommendation/engine';
import RecommendationThumbnail from '../recommendation/RecommendationThumbnail';
import { getLayoutAppliedColorScheme, getLayoutAppliedPreferredColorTone } from '../config/appliedColorTone';
import DesignConsultationPanel from '../components/editor/DesignConsultationPanel';
import { WorkspaceEditorContext, type ToolId, type WorkspaceEditorHandle } from './workspaceEditorContext';
import { useDesignConsultationDraft } from '../components/editor/useDesignConsultationDraft';
import { isFixtureFurniture, isImmovableFixture } from "../config/fixtureType";

const tools: { id: ToolId; label: string; icon: IconType }[] = [{ id: 'room', label: '방 · 스캔 보정', icon: FiHome }, { id: 'furniture', label: '가구 탐색', icon: FiBox }, { id: 'ai', label: '추천', icon: FiSliders }, { id: 'consultation', label: 'AI 디자인 상담', icon: FiMessageSquare }, { id: 'results', label: '검증 · 결과', icon: FiList }];
const styles = [{ id: 'minimal', title: '미니멀', image: minimal }, { id: 'natural', title: '내추럴', image: natural }, { id: 'modern', title: '모던', image: modern }, { id: 'classic', title: '클래식', image: classic }, { id: 'midcentury', title: '미드센추리', image: midcentury }] as const;
const purposes = ['휴식', '업무 / 공부', '취미 / 여가', '수납'] as const;
const axes = [{ id: 'width', label: '가로' }, { id: 'depth', label: '세로' }] as const;

interface WorkspaceEditorProps {
  initialRoom: RoomLayout;
  initialTone: PreferredColorToneId | null;
  /** Where the room comes from, shown above the 3D view. */
  source: string;
  badge?: string;
  banner?: string;
  saveWarning?: string;
  messages: { start: string; changed: string; added: string };
  /** Called after every change. Throws when the layout could not be kept. */
  onSave: (room: RoomLayout) => void;
  /** Why a product cannot be added to the room, if there is a reason. */
  additionBlockReason?: (room: RoomLayout, product: FurnitureProduct) => string | null;
  // These read the editor with useWorkspaceEditor.
  headerActions: ReactNode;
  roomPanel: ReactNode;
  resultsPanel: ReactNode;
  dialogs?: ReactNode;
}

interface LayoutSnapshot { room: RoomLayout; palette: PreferredColorToneId | null }

/** The editor that the workspace and its demo share. What differs between them comes in through the props. */
export default function WorkspaceEditor({initialRoom, initialTone, source, badge, banner, saveWarning, messages, onSave, additionBlockReason, headerActions, roomPanel, resultsPanel, dialogs}: WorkspaceEditorProps) {
  const [room, setRoom] = useState(() => copyRoom(initialRoom));
  const [baseline, setBaseline] = useState(() => copyRoom(initialRoom));
  const [tool, setTool] = useState<ToolId>('room');
  const [panelOpen, setPanelOpen] = useState(true);
  const [busy, setBusy] = useState(false);
  const operationRef = useRef(false);
  const [category, setCategory] = useState('침대');
  const [search, setSearch] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [interior, setInterior] = useState(true);
  const [cameraKey, setCameraKey] = useState(0);
  const [purpose, setPurpose] = useState<RecommendationPurpose>('휴식');
  const [palette, setPalette] = useState<RecommendationPalette>(() => getLayoutAppliedColorScheme(initialRoom) ? 'auto' : initialTone ?? 'auto');
  const [style, setStyle] = useState<RecommendationStyle>('natural');
  const [keepTypes, setKeepTypes] = useState(true);
  const [keepSizes, setKeepSizes] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [recommendations, setRecommendations] = useState<RecommendationResult | null>(null);
  const [alternatives, setAlternatives] = useState<RecommendationAlternative[] | null>(null);
  const [searchingAlternatives, setSearchingAlternatives] = useState(false);
  const [chosenAlternative, setChosenAlternative] = useState<RecommendationAlternative | null>(null);
  const workerRef = useRef<Worker | null>(null);
  const shownRecommendations = useRef<ShownRecommendations | null>(null);
  const preparationRef = useRef<AbortController | null>(null);
  const recommendationSource = useRef<'manual' | 'consultation'>('manual');
  const [preparing, setPreparing] = useState(false);
  const [consultationReport, setConsultationReport] = useState<CompiledConsultation | null>(null);
  const [consultationError, setConsultationError] = useState('');
  const recommendationResults = useRef<HTMLElement>(null);
  useEffect(() => { if(recommendations) recommendationResults.current?.focus(); }, [recommendations]);
  useEffect(() => () => {workerRef.current?.terminate();preparationRef.current?.abort();}, []);
  const [candidate, setCandidate] = useState<RoomLayout | null>(null);
  const [appliedPalette, setAppliedPaletteState] = useState(initialTone);
  const [notice, setNotice] = useState(messages.start);
  const [saveError, setSaveError] = useState('');
  // The 3D toolbar renders in a separate root; rapid edits must use the latest layout.
  const latestRoom = useRef(room);
  const moving = useRef(false);
  const latestPalette = useRef(appliedPalette);
  const [history, setHistory] = useState<LayoutHistory<LayoutSnapshot>>(emptyHistory);
  const dragStart = useRef<LayoutSnapshot | null>(null);
  const consultationDraft = useDesignConsultationDraft(() => latestRoom.current, invalidateConsultationRecommendations);
  const stage = useRef<HTMLElement>(null);
  // On a phone a toolbar next to the furniture would cover the furniture, so it sits at the bottom of the screen.
  const compact = useMediaQuery('(max-width: 760px)');
  const panelToggle = useRef<HTMLButtonElement>(null);
  const [draggingProduct, setDraggingProduct] = useState(false);
  const [pending, setPending] = useState<Furniture | null>(null);
  const dragRejection = useRef<string | null>(null);
  const pendingRef = useRef<Furniture | null>(null);
  const [showAllClearance, setShowAllClearance] = useState(false);
  function setAppliedPalette(next: PreferredColorToneId | null) { latestPalette.current = next; setAppliedPaletteState(next); }
  function cancelPlacement() { pendingRef.current = null; setPending(null); setDraggingProduct(false); }
  useEffect(() => {
    const escape = (event: KeyboardEvent) => { if (event.key === 'Escape') { cancelPlacement(); setSelectedId(null); setNotice('가구 선택과 배치 미리보기를 해제했습니다.'); } };
    window.addEventListener('keydown', escape);
    return () => window.removeEventListener('keydown', escape);
  }, []);
  const displayedRoom = candidate ?? room;
  const selected = room.furniture.find(item => item.id === selectedId);
  const spaceRules = overlapHighlights(displayedRoom);
  const validationReport = buildValidationReport(displayedRoom,spaceRules);
  const hasValidationIssues = validationReport.items.length > 0;
  const products = CATALOG_PRODUCTS.filter(product => {
    const meta = FURNITURE_SELECTION_ITEMS.find(item => item.canonicalType === product.furnitureType);
    return (category === '전체' || meta?.category === category) && product.label.includes(search.trim());
  });

  function persistRoom(next: RoomLayout) {
    try {
      onSave(next);
      setSaveError('');
    } catch {
      setSaveError('자동 저장하지 못했습니다. 현재 편집은 유지됩니다. 브라우저 저장 공간을 확인한 뒤 다시 변경하거나 다음 단계에서 재시도해 주세요.');
    }
  }
  function changeRoom(next: RoomLayout, group: string | null = null) {
    // A drag records one step when it ends, not one per pointer move.
    if (!moving.current) { const previous = {room:latestRoom.current,palette:latestPalette.current}; setHistory(value => recordChange(value, previous, group)); }
    showRoom(next);
    setNotice(messages.changed);
  }
  function showRoom(next: RoomLayout) {
    consultationDraft.invalidateAnalysis();
    invalidateRecommendations();
    latestRoom.current = next;
    setRoom(next); setCandidate(null);
    if (!moving.current) persistRoom(next);
  }
  function beginMove() { moving.current = true; dragStart.current = {room:latestRoom.current,palette:latestPalette.current}; }
  function endMove() {
    moving.current = false;
    const start = dragStart.current; dragStart.current = null;
    if (start && start.room !== latestRoom.current) setHistory(value => recordChange(value, start));
    persistRoom(latestRoom.current);
  }
  const historyLocked = busy || !!candidate || !!pending;
  function stepHistory(direction: 'undo' | 'redo') {
    if (historyLocked || moving.current) return;
    const step = (direction === 'undo' ? undoChange : redoChange)(history, {room:latestRoom.current,palette:latestPalette.current});
    if (!step) return;
    setHistory(step.history); showRoom(step.value.room); setAppliedPalette(step.value.palette);
    if (!step.value.room.furniture.some(item => item.id === selectedId)) setSelectedId(null);
    setNotice(direction === 'undo' ? '마지막 변경을 취소했습니다.' : '취소한 변경을 다시 실행했습니다.');
  }
  useEffect(() => {
    const shortcut = (event: KeyboardEvent) => {
      const direction = historyShortcut(event), target = event.target;
      if (!direction || document.querySelector('[aria-modal=true]') || (target instanceof HTMLElement && target.closest('input:not([type=checkbox]):not([type=range]), textarea, select, [contenteditable=true]'))) return;
      event.preventDefault(); stepHistory(direction);
    };
    window.addEventListener('keydown', shortcut);
    return () => window.removeEventListener('keydown', shortcut);
  });
  function transformSelected(update: (item: Furniture) => Furniture) {
    if (!selected || candidate) return;
    const current = latestRoom.current;
    changeRoom({ ...current, furniture: current.furniture.map(item => item.id === selected.id ? { ...update(item), status: 'user_modified' } : item) });
  }
  function move(id: string, position: Vector2D) {
    const current = latestRoom.current;
    if (candidate || current.furniture.some(item => item.id === id && isImmovableFixture(item))) return;
    changeRoom({ ...current, furniture: current.furniture.map(item => item.id === id ? { ...moveFurnitureInsideRoom(current, item, position), status: 'user_modified' } : item) }, `move:${id}`);
  }
  function rotate(id: string) {
    const current = latestRoom.current;
    if (candidate || current.furniture.some(item => item.id === id && isImmovableFixture(item))) return;
    changeRoom({ ...current, furniture: current.furniture.map(item => item.id === id ? { ...rotateFurnitureInsideRoom(current, item, item.rotationY + Math.PI / 2), status: 'user_modified' } : item) });
  }
  function place(product: FurnitureProduct, drag = false) {
    if (candidate || busy) return;
    const block = additionBlockReason?.(room, product);
    if (block) { setNotice(block); return; }
    dragRejection.current = null;
    const item = addProduct(room, product).furniture.at(-1)!;
    pendingRef.current = item; setPending(item); setSelectedId(null);
    if (!drag && window.innerWidth <= 760) { setPanelOpen(false); stage.current?.scrollIntoView({block: 'start'}); }
    setNotice(usesTouch() ? '배치 미리보기입니다. 가구를 끌거나 바닥을 눌러 위치를 정한 뒤 추가하세요.' : '배치 미리보기입니다. 바닥을 눌러 위치를 지정한 뒤 추가하세요. 이미지를 바닥으로 끌어 놓아도 됩니다.');
  }
  function pointPlacement(position: Vector2D) {
    if (!pendingRef.current) return;
    const next = { ...pendingRef.current, position };
    pendingRef.current = next; setPending(next);
    if (draggingProduct) setNotice(placementReason(room, next) ?? (placementIssues(room,next).some(issue=>issue.type==='BODY_COLLISION') ? '가구가 겹치지만 놓으면 추가됩니다. 빨간 표시를 확인하세요.' : '배치 가능한 위치입니다. 놓으면 가구를 한 번 추가합니다.'));
  }
  function commitPlacement(position?: Vector2D) {
    const current = pendingRef.current;
    if (!current || candidate) return;
    const item = position ? { ...current, position } : current;
    const reason = placementReason(room, item);
    if (reason) { dragRejection.current = reason; pointPlacement(item.position); setNotice(`배치할 수 없습니다: ${reason}`); return; }
    cancelPlacement(); changeRoom({ ...latestRoom.current, furniture: [...latestRoom.current.furniture, item] }); setSelectedId(item.id); setPanelOpen(false);
    setNotice(placementIssues(room,item).some(issue=>issue.type==='BODY_COLLISION') ? '가구를 추가했습니다. 다른 가구와 겹친 부분은 빨간색으로 표시됩니다.' : messages.added);
  }
  function openRoom(next: RoomLayout) {
    cancelPlacement();
    consultationDraft.reset();
    setBaseline(copyRoom(next)); changeRoom(copyRoom(next)); setHistory(emptyHistory()); setSelectedId(null); setAppliedPalette(null);
  }
  function closePanel() { setPanelOpen(false); panelToggle.current?.focus(); }
  function stopGeneration() { preparationRef.current?.abort(); preparationRef.current = null; setPreparing(false); workerRef.current?.terminate(); workerRef.current = null; setGenerating(false); setSearchingAlternatives(false); }
  function clearAlternatives() { setAlternatives(null); setChosenAlternative(null); }
  function invalidateRecommendations() { stopGeneration(); setRecommendations(null); clearAlternatives(); setCandidate(null); }
  function updateInput(action: () => void) { invalidateRecommendations(); action(); }
  function invalidateConsultationRecommendations() {
    setConsultationReport(null);setConsultationError('');
    if(recommendationSource.current==='consultation')invalidateRecommendations();
  }
  function generate() {
    recommendationSource.current='manual';setConsultationReport(null);setConsultationError('');
    runGeneration({purpose,style,palette,mode:'new',keepTypes,keepSizes});
  }
  async function generateConsultation() {
    if(!consultationDraft.confirmed||busy||preparationRef.current||generating)return;
    invalidateRecommendations();recommendationSource.current='consultation';setConsultationReport(null);setConsultationError('');
    const abort=new AbortController(),base=latestRoom.current,clientId=getActiveRequestClientId();
    preparationRef.current=abort;setPreparing(true);
    const current=()=>preparationRef.current===abort&&!abort.signal.aborted&&latestRoom.current===base&&getActiveRequestClientId()===clientId;
    try {
      const prepared=await resolveConsultationPreparation(consultationDraft.selections,consultationDraft.preparation,consultationFurniture(base),abort.signal);
      if(!current())return;
      const compiled=compileConsultation(consultationDraft.selections,prepared,base);
      consultationDraft.rememberPreparation(prepared);
      setConsultationReport(compiled);
      preparationRef.current=null;setPreparing(false);
      if(compiled.options)runGeneration(compiled.options);
    } catch(error) {if(current())setConsultationError(consultationErrorMessage(error));}
    finally {if(preparationRef.current===abort){preparationRef.current=null;setPreparing(false);}}
  }
  function runGeneration(options:RecommendationOptions) {
    stopGeneration(); cancelPlacement(); setCandidate(null); setRecommendations(null); clearAlternatives(); setSelectedId(null); setGenerating(true);
    setNotice('상품 태그를 비교하고, 문·수납 개폐와 60 cm 이동 통로를 확인하고 있습니다.');
    const original=copyRoom(latestRoom.current);
    try {
      const worker = new Worker(new URL('../recommendation/worker.ts', import.meta.url), {type:'module'});
      workerRef.current = worker;
      worker.onmessage = (event:MessageEvent<RecommendationWorkerMessage>) => {
        if(workerRef.current !== worker) return;
        const {alternative}=event.data;
        if(alternative) { setAlternatives(found=>[...(found??[]),alternative]); return; }
        if(event.data.searchingAlternatives) { setGenerating(false); setSearchingAlternatives(true); setAlternatives([]); }
        else stopGeneration();
        if(event.data.alternativesDone) { setNotice('무엇을 바꾸면 되는지 모두 확인했습니다. 추천 메뉴에서 결과를 볼 수 있습니다. 현재 배치는 유지됩니다.'); return; }
        if(event.data.result) {
          const result=event.data.result;
          if(options.constraints){
            const audited=result.proposals.map(proposal=>({...proposal,consultationAudit:auditConsultationProposal(proposal.room,options,original)}));
            result.proposals=audited.filter(proposal=>proposal.consultationAudit.valid);
            result.messages=[...result.messages,...new Set(audited.filter(proposal=>!proposal.consultationAudit.valid).flatMap(proposal=>proposal.consultationAudit.issues))];
          }
          if(result.proposals.length) shownRecommendations.current=rememberShown(original,options,result.proposals);
          setRecommendations(result);
          setCandidate(result.proposals[0]?.room ?? null);
          setNotice(result.proposals.length ? `추천안 ${result.proposals.length}개를 찾았습니다. 적용 전까지 현재 배치는 유지됩니다.` : event.data.searchingAlternatives ? result.noFit==='empty' ? '유지할 가구가 없어 새 가구 구성을 찾고 있습니다.' : '가구가 다 들어가는 배치를 찾지 못했습니다. 무엇을 바꾸면 되는지 찾고 있습니다. 현재 배치는 유지됩니다.' : '조건을 만족하는 추천안을 찾지 못했습니다. 현재 배치를 유지합니다.');
        } else setNotice(event.data.error ?? '추천을 생성하지 못했습니다. 현재 배치는 유지됩니다.');
      };
      worker.onerror = () => { if(workerRef.current === worker) {stopGeneration(); setNotice('추천 생성에 실패했습니다. 현재 배치는 유지됩니다. 다시 시도해 주세요.');} };
      worker.postMessage({room:original,options:{...options,recentProductIds:recentProductIds(shownRecommendations.current,original,options),seed:crypto.getRandomValues(new Uint32Array(1))[0]}});
    } catch {stopGeneration(); setNotice('추천 계산을 시작하지 못했습니다. 현재 배치는 유지됩니다. 다시 시도해 주세요.');}
  }
  function showOthers() {
    if(shownRecommendations.current) runGeneration(shownRecommendations.current.options);
  }
  function chooseAlternative(alternative: RecommendationAlternative) {
    stopGeneration();
    setChosenAlternative(alternative);
    setCandidate(alternative.proposals[0].room);
    setNotice(`${alternative.title}: 디자인 ${alternative.proposals.length}개를 볼 수 있습니다. 적용 전까지 현재 배치는 유지됩니다.`);
    recommendationResults.current?.focus();
  }
  async function leave(action: (room: RoomLayout) => Promise<void>) {
    if (operationRef.current) return;
    operationRef.current = true; setBusy(true); cancelPlacement();
    try {
      await action(copyRoom(latestRoom.current));
    } catch (error) {
      setNotice(error instanceof Error ? error.message : '저장하지 못했습니다. 현재 편집 내용을 유지합니다. 다시 시도해 주세요.');
    } finally { operationRef.current = false; setBusy(false); }
  }
  function openTool(next: ToolId, focus = false) {
    setTool(next); setPanelOpen(true);
    if (focus) requestAnimationFrame(() => panelToggle.current?.focus());
  }
  function showFurniture(id: string) {
    setSelectedId(id);
    if(window.innerWidth<=760)setPanelOpen(false);
    stage.current?.querySelector<HTMLElement>('.workspace-viewer')?.focus({preventScroll:true});
  }

  const editing = pending ?? selected;
  const editingRules = pending ? overlapHighlights({...room,furniture:[...room.furniture,pending]}) : spaceRules;
  const originalDimensions = editing && (editing.resizeBaseDimensions ?? CATALOG_PRODUCTS.find(product => product.productId === editing.productId)?.dimensions ?? baseline.furniture.find(item => item.id === editing.id)?.dimensions ?? editing.dimensions);
  function resizeEditing(axis: 'width' | 'depth', value: number, absolute = false) {
    if (!editing || !originalDimensions) return;
    const current = pendingRef.current ?? latestRoom.current.furniture.find(item => item.id === editing.id);
    if (!current) return;
    const delta = absolute ? value - current.dimensions[axis] : value;
    const next = resizeFurniture(latestRoom.current, current, originalDimensions, axis, delta);
    if (pendingRef.current) { pendingRef.current = next; setPending(next); }
    else transformSelected(() => next);
  }
  const editToolbar = editing && <div className={`workspace-floating-toolbar ${compact ? 'workspace-toolbar-docked' : ''}`} role="group" aria-label={pending ? '가구 배치 미리보기' : '선택 가구 편집'} onPointerDown={event => event.stopPropagation()} onClick={event => event.stopPropagation()}>
    <div className="workspace-toolbar-title"><strong>{editing.name}{pending ? ' · 미리보기' : ''}</strong><button className="workspace-icon-button" aria-label={pending ? '배치 취소' : '가구 선택 해제'} onClick={() => { cancelPlacement(); setSelectedId(null); }}><FiX /></button></div>
    {!pending && isImmovableFixture(editing) ? <p className="workspace-toolbar-note" role="status">고정설비라 이동·삭제할 수 없습니다.</p> : <div className="workspace-toolbar-actions">
      <button className="workspace-outline" aria-label="90° 회전" title="90° 회전" onClick={() => { if (pending) { const next={...pending,rotationY:pending.rotationY+Math.PI/2}; pendingRef.current=next; setPending(next); } else rotate(editing.id); }}><FiRotateCw /></button>
      <button className="workspace-outline" aria-label={pending ? '배치 취소' : '가구 삭제'} title={pending ? '배치 취소' : '가구 삭제'} onClick={() => { if (pending) cancelPlacement(); else { changeRoom({...latestRoom.current,furniture:latestRoom.current.furniture.filter(item=>item.id!==editing.id)}); setSelectedId(null); } }}><FiTrash2 /></button>
      {!pending && !isFixtureFurniture(editing) && <button className="workspace-outline" aria-label="추천에서 가구 고정" aria-pressed={!!editing.recommendationLocked} title="추천에서 상품·위치·크기 고정" onClick={()=>transformSelected(item=>({...item,recommendationLocked:!item.recommendationLocked}))}>{editing.recommendationLocked ? <FiLock /> : <FiUnlock />}</button>}
      <div className="workspace-toolbar-sizes">{axes.map(axis => <DimensionControl key={`${editing.id}-${axis.id}`} label={`가구 ${axis.label}`} displayLabel={axis.label} base={originalDimensions![axis.id]} value={editing.dimensions[axis.id]} onChange={delta => resizeEditing(axis.id,delta)} onSet={value => resizeEditing(axis.id,value,true)} />)}</div>
      {pending && <button className="workspace-outline" disabled={!!placementReason(room,pending)} onClick={() => commitPlacement()}>이 위치에 추가</button>}
    </div>}
    <p className="workspace-toolbar-note" role="status" title={editingRules.reasons.get(editing.id)?.join(' · ')}>{
      (pending && placementReason(room,pending)) ||
      (editingRules.status.get(editing.id) === 'blocked' ? '충돌·개폐 공간 침범' : editingRules.status.get(editing.id) === 'warning' ? '권장 접근 공간 주의' : '여유 공간 확보')
    }{pending && !placementReason(room,pending) ? ' · 추가 가능' : ''}</p>

  </div>;

  const editor: WorkspaceEditorHandle = {
    room, report: validationReport, busy, recommending: generating || preparing, previewing: !!candidate, placing: !!pending, compact, saveError,
    notify: setNotice, change: changeRoom, open: openRoom, openTool, hidePanel: () => setPanelOpen(false), showFurniture, cancelPlacement, leave,
  };

  return <WorkspaceEditorContext value={editor}><main className={`workspace ${banner ? '' : 'workspace-full-height'}`} aria-busy={busy || generating || preparing} data-saving={busy}>
    <header className="workspace-header">
      <Link to="/" className="workspace-logo">ROOMFIT</Link>
      <span className="workspace-name">배치 작업실 {badge && <span className="workspace-badge">{badge}</span>}</span>
      <div className="workspace-header-actions">{headerActions}</div>
    </header>
    {banner && <div className="workspace-banner">{banner}</div>}
    <div className={`workspace-body ${panelOpen ? '' : 'workspace-panel-collapsed'} ${selected && !candidate ? 'workspace-has-selection' : ''}`}>
      <section className="workspace-tools" aria-label="작업 도구">
        <div className="workspace-tool-buttons">{tools.map(({ id, label, icon: Icon }) => <button key={id} ref={tool === id ? panelToggle : undefined} title={label} aria-label={label} aria-describedby={id==='results'&&hasValidationIssues?'workspace-validation-status':undefined} aria-pressed={tool === id && panelOpen} aria-controls="workspace-tool-panel" onClick={() => { setPanelOpen(tool !== id || !panelOpen); setTool(id); }}><Icon aria-hidden="true" /><span>{label}</span>{id==='results'&&hasValidationIssues&&<FiAlertCircle className="workspace-validation-alert" aria-hidden="true" />}</button>)}</div>
        <p id="workspace-validation-status" className="sr-only" role="status">{hasValidationIssues?'표시 중인 배치에 확인할 문제가 있습니다.':'표시 중인 배치에 확인할 문제가 없습니다.'}</p>

      </section>
      {panelOpen && <aside id="workspace-tool-panel" className="workspace-tool-panel" aria-label={tools.find(item => item.id === tool)!.label}>
        <div className="workspace-panel-heading"><h2>{tools.find(item => item.id === tool)!.label}</h2><button aria-label="작업 패널 닫기" className="workspace-icon-button" onClick={closePanel}><FiX /></button></div>
        <div className="workspace-panel-content">
          {tool === 'room' && <>
            {roomPanel}
            <section className="workspace-section"><h3>가구 스캔 보정</h3><p className="workspace-help">가구를 선택하면 작은 도구막대에서 가로·세로를 보정할 수 있어요.</p>{room.furniture.map(item => <button key={item.id} className="workspace-list-row" aria-pressed={selectedId === item.id} disabled={!!candidate} onClick={() => { setSelectedId(item.id); setPanelOpen(false); }}>{item.name}<span>{Math.round(item.dimensions.width * 1000)} mm</span></button>)}</section>
          </>}
          {tool === 'room' && <>          <details className="workspace-furniture-list"><summary>배치된 가구 ({room.furniture.length})</summary>{room.furniture.map(item => <button key={item.id} disabled={!!candidate} aria-pressed={selectedId === item.id} className="workspace-list-row" onClick={() => { setSelectedId(item.id); setPanelOpen(false); }}>{item.name}{selectedId === item.id && <FiCheck />}</button>)}{!room.furniture.length && <p className="workspace-help">가구 탐색에서 상품을 추가해 주세요.</p>}</details></>}
          {tool === 'furniture' && <>
            <p className="workspace-help">{usesTouch() ? '상품을 누르면 방에 미리보기가 나타나요. 끌어서 위치를 정한 뒤 추가하세요.' : '이미지나 상품명을 바닥으로 끌어 배치하세요. 클릭하면 위치를 지정합니다. 회전 아이콘으로 미리보기를 돌려볼 수 있습니다.'}</p>
            <label className="workspace-field">가구 검색<input value={search} onChange={event => setSearch(event.target.value)} placeholder="상품 이름으로 찾기" /></label>
            <label className="workspace-field">종류<select value={category} onChange={event => setCategory(event.target.value)}>{FURNITURE_SELECTION_CATEGORIES.map(item => <option key={item}>{item}</option>)}</select></label>
            <div className="workspace-catalog">{products.map(product => <FurnitureCard key={product.productId} product={product} disabled={!!candidate} onAdd={() => place(product)} onDragStart={() => { setDraggingProduct(true); place(product, true); }} onDragEnd={() => { if (pendingRef.current) setNotice(dragRejection.current ? `배치할 수 없습니다: ${dragRejection.current}` : '드래그 배치를 취소했습니다. 가구는 추가되지 않았습니다.'); cancelPlacement(); }} />)}</div>
            {!products.length && <p className="workspace-help">일치하는 상품이 없습니다. 검색어를 바꿔 주세요.</p>}
          </>}
          {tool === 'consultation' && <DesignConsultationPanel draft={consultationDraft} onGenerate={()=>void generateConsultation()} preparing={preparing} generating={generating&&!!consultationReport} busy={busy}
            report={consultationReport} preparationError={consultationError} onCancel={()=>{stopGeneration();setNotice('추천 생성을 취소했습니다. 현재 배치는 유지됩니다.');}} />}
          {tool === 'results' && <>
            <ValidationPanel report={validationReport} preview={!!candidate} selectedId={selectedId} onSelect={candidate?undefined:showFurniture} />
            {resultsPanel}
          </>}
          {tool === 'ai' && <>
            <p className="workspace-help">취향과 유지할 조건을 골라 최대 3개의 배치를 비교하세요. 적용하기 전에는 현재 배치를 바꾸지 않습니다.</p>
            <section className="workspace-section" aria-labelledby="recommendation-conditions-title">
              <h3 id="recommendation-conditions-title">유지할 조건</h3>
              <div className="recommendation-conditions">
                <label className="recommendation-condition">
                  <input type="checkbox" checked={keepTypes} aria-labelledby="keep-types-title" aria-describedby="keep-types-description"
                    onChange={event=>updateInput(()=>{setKeepTypes(event.target.checked);if(!event.target.checked)setKeepSizes(false);})} />
                  <span><strong id="keep-types-title">기존 가구 종류·개수 유지</strong><span id="keep-types-description">현재 가구의 종류와 개수를 유지해 추천해요.</span></span>
                </label>
                <label className="recommendation-condition">
                  <input type="checkbox" checked={keepSizes} disabled={!keepTypes} aria-labelledby="keep-sizes-title" aria-describedby="keep-sizes-description"
                    onChange={event=>updateInput(()=>setKeepSizes(event.target.checked))} />
                  <span><strong id="keep-sizes-title">기존 가구 크기 유지</strong><span id="keep-sizes-description">{keepTypes?'가로·세로·높이를 현재 크기로 유지해요.':'종류·개수 유지를 먼저 선택해 주세요.'}</span></span>
                </label>
              </div>
              <p className="workspace-help">선택한 조건을 지키며 상품과 배치를 새로 추천해요.</p>
              <p className="workspace-help">가구 도구막대의 자물쇠로 상품·위치·크기를 고정할 수 있어요. 선택한 색감은 고정 가구에도 적용됩니다.</p>
            </section>
            <section className="workspace-section"><h3>라이프스타일</h3><div className="workspace-choice-grid">{purposes.map(item => <button key={item} className="workspace-choice" aria-pressed={purpose === item} onClick={() => updateInput(() => setPurpose(item))}>{item}</button>)}</div></section>
            <section className="workspace-section"><h3>선호하는 색감</h3><div className="workspace-palette"><button aria-label="선택 안 함 · 자동 색 조합" aria-pressed={palette==='auto'} onClick={()=>updateInput(()=>setPalette('auto'))}><span className="workspace-palette-auto">자동</span>선택 안 함</button>{PREFERRED_COLOR_TONE_OPTIONS.map(item => <button key={item.id} aria-label={item.label} aria-pressed={palette === item.id} onClick={() => updateInput(() => setPalette(item.id))}><span style={{ background: item.colors.length > 1 ? `linear-gradient(135deg, ${item.colors[0]} 50%, ${item.colors[1]} 50%)` : item.colors[0] }} />{item.label}</button>)}</div><p className="workspace-help">{palette==='auto'?'스타일·라이프스타일·바닥색에 맞는 색 조합을 추천안마다 제안합니다.':'선택한 색감을 가구의 재질과 부위에 나눠 적용합니다.'}</p></section>
            <section className="workspace-section"><h3>인테리어 스타일</h3><p className="workspace-help">이미지 선택이 추천 스타일 선택으로 연결됩니다.</p><div className="workspace-style-grid">{styles.map(item => <button key={item.id} aria-label={item.title} aria-pressed={style === item.id} onClick={() => updateInput(() => setStyle(item.id))}><img src={item.image} alt={item.title} /><span>{item.title}</span>{style === item.id && <FiCheck aria-hidden="true" />}</button>)}</div></section>
            <div className="recommendation-actions">
              <Button onClick={generate} disabled={generating || busy} className="w-full">{generating ? '배치 계산 중…' : '추천 생성'}</Button>
              {generating && <button className="workspace-outline" onClick={()=>{stopGeneration();setNotice('추천 생성을 취소했습니다. 현재 배치는 유지됩니다.');}}>계산 취소</button>}
            </div>
            <p className="workspace-help">창문 가림·문과 수납 개폐·60 cm 통로를 확인하고, 가구 묶음·채광·균형을 비교합니다. 창턱 높이가 없으면 화면의 추정 높이를 사용하며 실제 개폐 방식은 다를 수 있습니다.</p>

          </>}
            {(tool==='ai'||tool==='consultation') && recommendations && <section ref={recommendationResults} tabIndex={-1} className="workspace-section" aria-label="추천안 비교">
              <h3>추천안 비교</h3>
              {!!recommendations.proposals.length&&consultationReport&&<details><summary>추천 기준으로 사용한 요청</summary><ul className="workspace-issues">{consultationReport.reflected.map((text,index)=><li key={index}>{text}</li>)}</ul></details>}
              {alternatives&&!chosenAlternative&&<RecommendationAlternatives empty={recommendations.noFit==='empty'} alternatives={alternatives} searching={searchingAlternatives} reasons={recommendations.messages.slice(1)} onChoose={chooseAlternative} onStop={stopGeneration} />}
              {chosenAlternative&&<div className="recommendation-chosen"><p className="workspace-help" role="status"><strong>{chosenAlternative.title}</strong> · 디자인 {chosenAlternative.proposals.length}개</p><button type="button" className="workspace-outline" onClick={()=>{setChosenAlternative(null);setCandidate(null);setNotice('현재 편집 배치로 돌아왔습니다. 다른 방법을 고를 수 있습니다.');}}>다른 방법 보기</button></div>}
              {!alternatives&&recommendations.messages.map(message=><p className="workspace-help" key={message} role="status">{message}</p>)}
              {(chosenAlternative??recommendations).proposals.map((proposal,index)=><div key={proposal.id} className="recommendation-proposal">
                <button className="recommendation-preview" aria-pressed={candidate===proposal.room} onClick={()=>setCandidate(proposal.room)}>
                  <RecommendationThumbnail room={proposal.room} /><RecommendationColourSwatches schemeId={proposal.room.appliedColorSchemeId} /><strong>{index+1}. {proposal.title}</strong>
                  {proposal.features.map(feature=><span key={feature}>{feature}</span>)}<span>사용 위치까지 통로 연결 확인</span>
                </button>
                {proposal.consultationAudit&&<details><summary>가구 구성·조건 확인</summary>
                  <ul className="workspace-issues">{proposal.consultationAudit.inventory.map(item=><li key={`${item.type}:${item.name}`}>{item.label} · {item.name} {item.count}개</li>)}</ul>
                  <ul className="workspace-issues">{proposal.consultationAudit.checks.map((check,i)=><li key={i}>{check.label}: 요청 {check.expected}개 · 결과 {check.actual}개 · 확인 완료</li>)}</ul>
                </details>}
                {!!proposal.validation.warnings.length && <details><summary>주의사항 {proposal.validation.warnings.length}개</summary><ul className="workspace-issues">{proposal.validation.warnings.map(warning=><li key={warning}>{warning}</li>)}</ul></details>}
              </div>)}
              {!alternatives&&!!recommendations.proposals.length&&<div className="recommendation-actions"><button type="button" className="workspace-outline" disabled={generating||busy} onClick={showOthers}>다른 추천 보기</button></div>}
              {candidate && <><p className="workspace-help">미리보기 중입니다. 적용하면 현재 배치가 자동 저장됩니다.</p><div className="recommendation-actions"><Button className="w-full" onClick={()=>{
                if(consultationReport?.options){
                  const audit=auditConsultationProposal(candidate,consultationReport.options,latestRoom.current);
                  if(!audit.valid){setCandidate(null);setRecommendations(null);setConsultationError(`조건 확인에 실패해 적용하지 않았어요. ${audit.issues.join(' ')}`);return;}
                }
                const next=copyRoom(candidate);changeRoom(next);setAppliedPalette(getLayoutAppliedPreferredColorTone(next));setSelectedId(null);setNotice('선택한 추천안을 적용하고 자동 저장했습니다. 이어서 직접 편집할 수 있습니다.');}}>이 추천안 적용</Button><button className="workspace-outline" onClick={()=>{setCandidate(null);setNotice('현재 편집 배치로 돌아왔습니다. 추천안을 다시 눌러 비교할 수 있습니다.');}}>현재 배치로 돌아가기</button></div></>}
            </section>}

        </div>
      </aside>}
      <section ref={stage} className="workspace-stage" aria-label="3D 배치 작업 영역">
        <div className="workspace-stage-heading"><div><h1>{room.name}</h1><p>{room.width.toFixed(1)} m × {room.depth.toFixed(1)} m · 가구 {displayedRoom.furniture.length}개</p></div><div className="workspace-stage-actions"><label className="workspace-interior"><input type="checkbox" checked={interior} onChange={event => setInterior(event.target.checked)} />벽 투명하게</label>
          <button type="button" className="workspace-history-button" aria-label="실행 취소" title="실행 취소 (⌘/Ctrl+Z)" disabled={historyLocked || !history.past.length} onClick={() => stepHistory('undo')}><FiCornerUpLeft aria-hidden="true" /></button>
          <button type="button" className="workspace-history-button" aria-label="다시 실행" title="다시 실행 (⌘/Ctrl+Shift+Z)" disabled={historyLocked || !history.future.length} onClick={() => stepHistory('redo')}><FiCornerUpRight aria-hidden="true" /></button></div></div>
        <div className="workspace-stage-state"><span>{candidate ? '추천 미리보기 · 미적용' : '직접 편집'}</span><span>{source}</span></div>
        <div className="workspace-viewer" tabIndex={0} aria-label="가구 직접 이동: 선택 후 방향키 또는 드래그" onKeyDown={event => {
          const direction=({ArrowLeft:{x:-.1,z:0},ArrowRight:{x:.1,z:0},ArrowUp:{x:0,z:-.1},ArrowDown:{x:0,z:.1}} as Record<string,Vector2D>)[event.key];
          if (busy || !direction || !editing || event.target!==event.currentTarget) return;
          event.preventDefault(); const position={x:editing.position.x+direction.x,z:editing.position.z+direction.z}; if(pending) pointPlacement(position);else move(editing.id,position);
        }}><RoomViewer key={`${room.id}-${cameraKey}`} room={displayedRoom} furniture={displayedRoom.furniture} selectedFurnitureId={candidate ? null : selectedId} onSelectFurniture={id => { if (!candidate && !pending) { setSelectedId(id); if (id) setPanelOpen(false); } }} onMoveFurniture={move} onBeginMoveFurniture={beginMove} onEndMoveFurniture={endMove} onRotateFurniture={rotate} fadeOccludingWalls={interior} alignCameraToEntrance showEditingHelpers={!candidate && !pending} selectOnClick directDrag preferredColorTone={candidate ? getLayoutAppliedPreferredColorTone(candidate) : appliedPalette}><SceneTools room={displayedRoom} pending={pending} selectedId={selectedId} all={showAllClearance} toolbar={compact || candidate || draggingProduct ? undefined : editToolbar} onPoint={pointPlacement} onDrop={commitPlacement} /></RoomViewer></div>
        {compact && !candidate && !panelOpen && editToolbar}
        <div className="workspace-clearance-controls"><label><input type="checkbox" checked={showAllClearance} onChange={event => setShowAllClearance(event.target.checked)} />가구 사용 여유 공간 전체 표시</label><span><i className="workspace-blue" />여유 확보 <i className="workspace-orange" />접근 주의 <i className="workspace-red" />충돌·개폐 침범</span></div>
        <p className="workspace-clearance-note">파랑: 침범 없음 · 주황: 권장 접근 공간 침범 · 빨강: 본체 충돌·경계 이탈 또는 개폐 공간 침범. 옷장은 가로의 ½, 서랍장은 기존 전면 여유 값으로 근사합니다. 문은 문 폭을 반지름으로 안쪽 90° 열림을 가정합니다. 상품별 개폐 방식·경첩·서랍 인출량은 미확인입니다.</p>

        <div className="workspace-viewer-footer"><span>{candidate ? '추천 메뉴에서 미리보기를 적용하거나 현재 배치로 돌아갈 수 있습니다.' : usesTouch() ? '가구를 한 번 누른 뒤 끌면 이동 · 화면을 밀면 회전 · 두 손가락으로 확대' : '가구를 드래그해 이동 · 배경을 드래그해 둘러보기'}</span><button className="workspace-outline" onClick={() => setCameraKey(key => key + 1)}>중앙 보기</button></div>
        {saveWarning && <p className="workspace-save-error">{saveWarning}</p>}
        {saveError && <p className="workspace-save-error" role="alert">{saveError}</p>}
        <p className="workspace-notice" role="status" aria-live="polite">{notice}</p>
      </section>
    </div>
    {dialogs}
  </main></WorkspaceEditorContext>;
}

function DimensionControl({ label, displayLabel = label, value, base, disabled = false, onChange, onSet }: { label: string; displayLabel?: string; value: number; base: number; disabled?: boolean; onChange: (delta: number) => void; onSet: (value: number) => void }) {
  const [draft, setDraft] = useState<string | null>(null);
  const [error, setError] = useState('');
  const input = useRef<HTMLInputElement>(null);
  const errorId = useId();
  const { min, max } = furnitureDimensionRangeMm(base);
  const mm = Math.round(value * 1000);
  function commit() {
    if (draft === null) return;
    const next = Number(draft);
    if (!/^\d+$/.test(draft.trim()) || !Number.isSafeInteger(next) || next < min || next > max) {
      setError(`${min}~${max} mm의 정수를 입력하세요. 기존 크기를 유지합니다.`);
      setDraft(null);
      return;
    }
    setDraft(null); setError('');
    onSet(next / 1000);
  }
  return <div className="workspace-dimension"><span>{displayLabel}</span>
    <button aria-label={`${label} 줄이기`} disabled={disabled || mm <= min} onClick={() => { setError(''); onChange(-.05); }}>−</button>
    <span className="workspace-dimension-value"><input ref={input} aria-label={label} aria-invalid={!!error} aria-describedby={error ? errorId : undefined} inputMode="numeric" value={draft ?? mm} disabled={disabled} onFocus={event => { setDraft(String(mm)); event.target.select(); }} onChange={event => { setDraft(event.target.value); setError(''); }} onBlur={commit} onKeyDown={event => {
      event.stopPropagation();
      if (event.key === 'Enter') { event.preventDefault(); input.current?.blur(); }
      if (event.key === 'Escape') { event.preventDefault(); setDraft(null); setError(''); }
    }} /><span>mm</span></span>
    <button aria-label={`${label} 늘리기`} disabled={disabled || mm >= max} onClick={() => { setError(''); onChange(.05); }}>+</button>
    {error && <span id={errorId} className="workspace-dimension-error" role="alert">{error}</span>}
  </div>;
}

function RecommendationColourSwatches({schemeId}:{schemeId:unknown}) {
  const scheme=getAutomaticColorScheme(schemeId);
  if(!scheme) return null;
  const colors=[scheme.palette.primary[0],scheme.palette.secondary[0],scheme.palette.accent[0],scheme.palette.wood[0]];
  return <span className="recommendation-colour-swatches" aria-label={`추천 색 조합: ${scheme.label}`}>{colors.map(color=><i key={color} style={{background:color}} />)}</span>;
}
