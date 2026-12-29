import {useEffect,useRef,type KeyboardEvent} from 'react';
import type {WorkspaceConflict} from '../config/workspaceSync';
import RecommendationThumbnail from '../recommendation/RecommendationThumbnail';
import type {RoomLayout} from '../types';

const visible=(room:RoomLayout)=>({...room,furniture:room.furniture.filter(item=>item.status!=='deleted')});
const savedAt=(value:string|null)=>value?new Date(value).toLocaleString('ko-KR',{month:'long',day:'numeric',hour:'numeric',minute:'2-digit'}):'';

/** Another device saved this room first. The user must pick a copy, so there is no way to dismiss it. */
export default function WorkspaceConflictDialog({conflict,onChoose}:{conflict:WorkspaceConflict;onChoose(choice:'local'|'server'):void}){
  const dialog=useRef<HTMLElement>(null);
  // Not a button: Enter must not throw a copy away before the user has read this.
  useEffect(()=>{dialog.current?.focus();},[]);
  function keyDown(event:KeyboardEvent<HTMLElement>){
    event.stopPropagation();
    if(event.key!=='Tab')return;
    const [first,last]=dialog.current?.querySelectorAll('button')??[];
    if(event.shiftKey&&document.activeElement!==last){event.preventDefault();last?.focus();}
    else if(!event.shiftKey&&document.activeElement===last){event.preventDefault();first?.focus();}
  }
  const local=visible(conflict.local),server=visible(conflict.server.layout),time=savedAt(conflict.server.updatedAt);
  return <div className="workspace-confirm-backdrop">
    <section ref={dialog} tabIndex={-1} role="dialog" aria-modal="true" aria-labelledby="workspace-conflict-title" aria-describedby="workspace-conflict-description" className="workspace-confirm-dialog" onKeyDown={keyDown}>
      <h2 id="workspace-conflict-title">다른 곳에서 먼저 저장한 배치가 있어요</h2>
      <p id="workspace-conflict-description" className="workspace-confirm-description">계속 편집할 배치를 골라 주세요. 고르지 않은 배치는 사라집니다.</p>
      <div className="workspace-conflict-choices">
        <button type="button" onClick={()=>onChoose('local')}>
          <RecommendationThumbnail room={local} /><strong>이 화면의 배치</strong><span>가구 {local.furniture.length}개 · 아직 저장되지 않음</span>
        </button>
        <button type="button" onClick={()=>onChoose('server')}>
          <RecommendationThumbnail room={server} /><strong>먼저 저장된 배치</strong><span>가구 {server.furniture.length}개{time&&` · ${time} 저장`}</span>
        </button>
      </div>
    </section>
  </div>;
}
