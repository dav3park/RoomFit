import {useEffect,useRef,type KeyboardEvent} from 'react';
import type {ValidationReport} from './validationReport';

/** Asks before leaving the workspace with problems that must be fixed; it never blocks the user. */
export default function ConfirmIssuesDialog({report,onFix,onShow,onContinue}:{
  report:ValidationReport;onFix():void;onShow(furnitureId:string):void;onContinue():void;
}){
  const dialog=useRef<HTMLElement>(null),fixButton=useRef<HTMLButtonElement>(null);
  useEffect(()=>{fixButton.current?.focus();},[]);
  const problems=report.items.filter(item=>item.severity==='ERROR');
  function keyDown(event:KeyboardEvent<HTMLElement>){
    if(event.key==='Escape'){event.preventDefault();event.stopPropagation();onFix();return;}
    if(event.key!=='Tab')return;
    const buttons=[...(dialog.current?.querySelectorAll<HTMLElement>('button')??[])];
    const first=buttons[0],last=buttons[buttons.length-1];
    if(event.shiftKey&&document.activeElement===first){event.preventDefault();last.focus();}
    else if(!event.shiftKey&&document.activeElement===last){event.preventDefault();first.focus();}
  }
  return <div className="workspace-confirm-backdrop">
    <section ref={dialog} role="dialog" aria-modal="true" aria-labelledby="confirm-issues-title" aria-describedby="confirm-issues-description" className="workspace-confirm-dialog" onKeyDown={keyDown}>
      <h2 id="confirm-issues-title">확인할 문제가 {problems.length}개 있어요</h2>
      <p id="confirm-issues-description" className="workspace-confirm-description">그대로 진행해도 되고, 나중에 다시 고칠 수도 있어요.</p>
      <ul className="workspace-confirm-items">{problems.map(item=><li key={item.key}>
        <div><strong>{item.furniture.map(furniture=>furniture.label).join(' · ')}</strong>{item.messages.map(message=><p key={message}>{message}</p>)}</div>
        {!!item.furniture.length&&<button type="button" className="workspace-outline" aria-label={`${item.furniture[0].label} 위치 보기`} onClick={()=>onShow(item.furniture[0].id)}>보기</button>}
      </li>)}</ul>
      {!!report.warnings&&<p className="workspace-help">사용 공간이 좁은 곳도 {report.warnings}개 있어요. 검증 · 결과 메뉴에서 볼 수 있어요.</p>}
      <div className="workspace-confirm-actions">
        <button type="button" className="workspace-confirm-secondary" onClick={onContinue}>그대로 진행</button>
        <button ref={fixButton} type="button" className="workspace-confirm-primary" onClick={onFix}>고치러 가기</button>
      </div>
    </section>
  </div>;
}
