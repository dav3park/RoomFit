import { PREFERRED_COLOR_TONE_OPTIONS } from '../../config/preferredColorTone';
import type { CompiledConsultation } from '../../recommendation/consultation';
import { useEffect, useId, useRef } from 'react';
import { FiArrowRight, FiHelpCircle, FiImage, FiX } from 'react-icons/fi';
import Button from '../ui/Button';
import { DESIGN_DESCRIPTION_LIMIT, DESIGN_IMAGE_ACCEPT } from '../../config/designConsultationImages';
import type { useDesignConsultationDraft } from './useDesignConsultationDraft';

export default function DesignConsultationPanel({ draft, onGenerate, onCancel, preparing, generating, busy, report, preparationError }: {
  draft: ReturnType<typeof useDesignConsultationDraft>;
  onGenerate: () => void; onCancel: () => void; preparing: boolean; generating: boolean; busy: boolean;
  report: CompiledConsultation | null; preparationError: string;
}) {
  const inputId = useId();
  const fileInput = useRef<HTMLInputElement>(null);
  const attachButton = useRef<HTMLButtonElement>(null);
  const descriptionInput = useRef<HTMLTextAreaElement>(null);
  const reviewHeading = useRef<HTMLHeadingElement>(null);
  const conditionInputs = useRef<(HTMLTextAreaElement | null)[]>([]);
  useEffect(() => {
    if (!draft.analysis) return;
    reviewHeading.current?.focus({ preventScroll: true });
    const content = reviewHeading.current?.closest('.workspace-panel-content');
    if (content) content.scrollTop = 0;
  }, [draft.analysis]);

  const styleLabels = {minimal:'미니멀',natural:'내추럴',modern:'모던',classic:'클래식',midcentury:'미드센추리'};
  const sourceLabels = { USER_TEXT: '직접 말씀한 조건', REFERENCE_IMAGE: '사진에서 읽은 취향', INFERENCE: 'AI의 추정', USER_EDIT: '직접 수정' };
  const step = draft.confirmed && !report?.blockers.length ? 2 : draft.analysis ? 1 : 0;
  const initialTargets = draft.analysis?.preparation?.conditions.filter(condition => condition.unresolved.length).map(condition => condition.id);
  const questionTargets = initialTargets?.length ? initialTargets : draft.selections.map((_, index) => String(index));
  const questionsResolved = questionTargets.length > 0 && questionTargets.every(id => {
    const item = draft.selections[Number(id)];
    if (!item?.included) return true;
    const prepared = draft.preparation?.conditions.find(condition => condition.id === id);
    return item.preparedDescription === item.description && prepared && !prepared.unresolved.length;
  });
  const questions = !report?.blockers.length && (questionsResolved || report && !report.omitted.length) ? [] : draft.analysis?.questions ?? [];
  const unresolvedId = draft.preparation?.conditions.find(condition => condition.unresolved.length && draft.selections[Number(condition.id)]?.included)?.id;
  function editBrief() {
    draft.edit(); requestAnimationFrame(() => descriptionInput.current?.focus());
  }
  function clarify() {
    if (unresolvedId === undefined) { editBrief(); return; }
    draft.resumeReview(); requestAnimationFrame(() => conditionInputs.current[Number(unresolvedId)]?.focus());
  }
  const canConfirm = draft.selections.some(item => item.included) && draft.selections.filter(item => item.included).every(item => item.description.trim());
  return <section className="design-consultation" aria-label="취향 전달" aria-busy={draft.pending} tabIndex={0} onPaste={event => {
    const files = Array.from(event.clipboardData.items).filter(item => item.kind === 'file').flatMap(item => {
      const file = item.getAsFile(); return file ? [file] : [];
    });
    if (files.length && !draft.analysis) { event.preventDefault(); void draft.addImages(files); }
  }}>
    <ol className="design-consultation-steps" aria-label="디자인 상담 진행 순서">
      {['취향 전달', '조건 확인', '추천·비교'].map((label, index) => <li key={label} aria-current={step === index ? 'step' : undefined}>
        <span>{label}</span>{index < 2 && <FiArrowRight aria-hidden="true" />}
      </li>)}
    </ol>
    <p className="workspace-help">마음에 드는 사진이나 생활 이야기를 들려주세요. 사진과 설명 중 하나만 입력해도 됩니다.</p>
    {!draft.analysis && <>
      <label className="workspace-field" htmlFor={`${inputId}-description`}>어떤 방에서 지내고 싶으세요?
        <textarea id={`${inputId}-description`} ref={descriptionInput} disabled={draft.pending} value={draft.description} maxLength={DESIGN_DESCRIPTION_LIMIT}
          aria-describedby={`${inputId}-description-help`} onChange={event => draft.setDescription(event.target.value)}
          placeholder="예: 재택근무 공간이 필요합니다. 따뜻한 분위기로 꾸미고 지금 침대는 유지하고 싶습니다." />
      </label>
      <p id={`${inputId}-description-help`} className="workspace-help design-consultation-count">생활 방식, 좋아하는 분위기, 유지할 가구를 자유롭게 적어주세요. {draft.description.length.toLocaleString()} / 2,000</p>
      <h3 id={`${inputId}-photos`}>참고 사진 <span className="workspace-badge">선택</span></h3>
      <input ref={fileInput} type="file" accept={DESIGN_IMAGE_ACCEPT} multiple hidden aria-label="참고 사진 파일 선택"
        onChange={event => { void draft.addImages(Array.from(event.target.files ?? [])); event.target.value = ''; }} />
      <button ref={attachButton} type="button" className="design-consultation-upload" aria-label={draft.processing ? '사진 읽는 중' : '사진 파일 첨부'} aria-describedby={`${inputId}-image-help`}
        disabled={draft.processing || draft.pending} onClick={() => fileInput.current?.click()}>
        <FiImage aria-hidden="true" /><strong>{draft.processing ? '사진 읽는 중…' : '사진 파일 첨부'}</strong>
        <span>또는 이 창에서 사진을 붙여넣으세요</span>
      </button>
      <p id={`${inputId}-image-help`} className="workspace-help">JPG·PNG·WebP · 최대 3장 · 장당 5 MB<br />복사한 사진은 이 창을 클릭하고 Ctrl+V 또는 ⌘V로 붙여넣을 수 있습니다.</p>
    </>}
    {draft.analysis && <>
      <h3 ref={reviewHeading} tabIndex={-1}>AI가 이해한 조건</h3>
      <p className="workspace-help">{draft.analysis.summary}</p>
      <p className="workspace-help">잘못 이해한 내용은 수정하거나 선택을 해제해 주세요. 사진에서 읽은 취향과 AI의 추정도 직접 확인해 주세요.</p>
      {!!questions.length && <section className="design-consultation-questions" aria-labelledby={`${inputId}-questions`}>
        <h3 id={`${inputId}-questions`}><FiHelpCircle aria-hidden="true" />조건을 더 구체화해 주세요</h3>
        <p>아래 내용을 보완하면 더 정확하게 추천할 수 있습니다.</p>
        <ul>{questions.map((question, index) => <li key={index}>{question}</li>)}</ul>
        <button type="button" className="workspace-outline" onClick={clarify}>{unresolvedId !== undefined ? '해당 조건 수정' : '설명 보완하기'}</button>
      </section>}
      <ul className="design-consultation-conditions" aria-label="해석된 조건">
        {draft.selections.map((item, index) => <li key={index}>
          <div className="design-consultation-condition-options">
            <label className="design-consultation-include"><input type="checkbox" checked={item.included} disabled={draft.confirmed}
              onChange={event => draft.includeCondition(index, event.target.checked)} />조건 {index + 1} 포함</label>
            <label className="design-consultation-include"><input type="checkbox" checked={item.priority === 'REQUIRED'} disabled={draft.confirmed}
              aria-label={`조건 ${index + 1}은 꼭 지키기`} onChange={event => draft.changePriority(index, event.target.checked ? 'REQUIRED' : 'PREFERRED')} />꼭 지키기</label>
          </div>
          <p className="workspace-help">{sourceLabels[item.source]}{item.imageIndex ? ` · 사진 ${item.imageIndex}` : ''}</p>
          <label className="workspace-field">조건 {index + 1} 내용<textarea ref={element => { conditionInputs.current[index] = element; }} value={item.description} maxLength={300} disabled={draft.confirmed}
            aria-invalid={item.included && !item.description.trim()} onChange={event => draft.changeCondition(index, event.target.value)} /></label>
          {item.evidence && <p className="workspace-help">근거: {item.evidence}</p>}
        </li>)}
      </ul>
    </>}
    {!!draft.images.length && <ul className="design-consultation-images" aria-label="첨부한 참고 사진">
      {draft.images.map((image, index) => <li key={image.id}>
        <img src={image.url} alt={`참고 사진 ${index + 1}: ${image.file.name}`} />
        <div><strong>{image.file.name}</strong><span>{(image.file.size / 1024 / 1024).toFixed(1)} MB</span></div>
        {!draft.analysis && <button type="button" className="workspace-icon-button" disabled={draft.processing || draft.pending}
          aria-label={`참고 사진 ${index + 1} 삭제`} onClick={() => { draft.removeImage(image.id); attachButton.current?.focus(); }}><FiX aria-hidden="true" /></button>}
      </li>)}
    </ul>}
    <div role="status" aria-live="polite" aria-atomic="true">
      {draft.processing && <p className="workspace-help">첨부한 사진을 확인하고 있습니다.</p>}
      {draft.pending && <p className="workspace-help">사진과 설명에서 취향·필수 조건을 분석하고 있습니다. 현재 배치는 바뀌지 않습니다.</p>}
      {draft.confirmed && <p className="workspace-help">조건 확인이 완료됐습니다. 배치 가능 여부는 추천 생성 시 확인합니다. 적용하기 전까지 현재 배치는 바뀌지 않습니다.</p>}
    </div>
    {preparationError && <p className="workspace-save-error" role="alert">{preparationError}</p>}
    {report && <div className="workspace-section">
      {report.options && <p className="workspace-help">추천 기준: {report.options.purpose} · {styleLabels[report.options.style]} · {PREFERRED_COLOR_TONE_OPTIONS.find(item=>item.id===report.options?.palette)?.label??'자동 색 조합'}</p>}
      {!!report.blockers.length && <div role="alert"><h3>추천 전에 확인해 주세요</h3><ul className="workspace-issues">{report.blockers.map((text,index)=><li key={index}>{text}</li>)}</ul><p className="workspace-help">‘조건 다시 수정’에서 내용을 구체화하거나 선택을 해제해 주세요.</p></div>}
      {!!report.omitted.length && <><h3>이번 추천에서 반영하지 않은 요청</h3><ul className="workspace-issues">{report.omitted.map((text,index)=><li key={index}>{text}</li>)}</ul></>}
    </div>}
    {draft.error && <p className="workspace-save-error" role="alert">{draft.error}</p>}
    <div className="design-consultation-actions">
      {draft.analysis ? <>
        {!draft.confirmed && <Button className="w-full" disabled={!canConfirm} onClick={draft.confirm}>조건 확인 완료</Button>}
        {draft.confirmed && <Button className="w-full" disabled={preparing||generating||busy} onClick={onGenerate}>{preparing?'요청을 정리하는 중…':generating?'배치 계산 중…':'이 조건으로 추천 생성'}</Button>}
        {(preparing||generating) && <button type="button" className="workspace-outline" onClick={onCancel}>추천 생성 취소</button>}
        {draft.confirmed && <button type="button" className="workspace-outline" onClick={draft.resumeReview}>조건 다시 수정</button>}
        <button type="button" className="workspace-outline" onClick={editBrief}>사진·설명 수정</button>
      </> : <>
        <Button className="w-full" disabled={draft.processing || draft.pending || (!draft.description.trim() && !draft.images.length)} onClick={() => void draft.analyze()}>
          {draft.pending ? '취향 분석 중…' : draft.error ? '취향 다시 분석' : '취향 분석하기'}
        </Button>
        {draft.pending && <button type="button" className="workspace-outline" onClick={draft.cancel}>분석 취소</button>}
      </>}
    </div>
    <p className="workspace-help design-consultation-note">취향 분석 시 사진·설명·현재 가구 목록을 OpenAI에 전달합니다. 확인한 조건은 그대로 추천에 사용하며, 내용을 수정하면 수정한 조건·가구 목록만 다시 전달합니다. RoomFit에 별도 저장하지 않으며, 새로고침하거나 작업실을 나가면 입력과 확인한 조건이 사라집니다. 현재 배치는 바뀌지 않습니다.</p>
  </section>;
}
