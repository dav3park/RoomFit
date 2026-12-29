import type {RecommendationAlternative} from '../recommendation/alternatives';

/** Shown when nothing fits: what the user could change, each already checked to work. */
export default function RecommendationAlternatives({empty,alternatives,searching,reasons,onChoose,onStop}:{
  empty:boolean;alternatives:readonly RecommendationAlternative[];searching:boolean;reasons:readonly string[];onChoose(alternative:RecommendationAlternative):void;onStop():void;
}){
  return <div className="recommendation-alternatives">
    <h4>{empty?'유지할 가구가 없는 방이에요':'가구가 다 들어가는 배치를 찾지 못했어요'}</h4>
    <p className="workspace-help" role="status">{alternatives.length?'아래처럼 바꾸면 가능해요. 고르기 전까지 현재 배치는 그대로예요.':searching?'무엇을 바꾸면 되는지 찾고 있어요…':'조건을 바꿔도 되는 배치를 찾지 못했어요. 가구 자물쇠를 풀거나 다른 스타일로 다시 시도해 주세요.'}</p>
    {!!alternatives.length&&<ul>{alternatives.map(alternative=><li key={alternative.id}>
      <div><strong>{alternative.title}</strong><p>{alternative.description}</p><p>디자인 {alternative.proposals.length}개를 볼 수 있어요.</p></div>
      <button type="button" className="workspace-outline" aria-label={`${alternative.title}: ${alternative.action}`} onClick={()=>onChoose(alternative)}>{alternative.action}</button>
    </li>)}</ul>}
    {searching&&<div className="recommendation-alternatives-search">{!!alternatives.length&&<span className="workspace-help">다른 방법도 찾고 있어요…</span>}<button type="button" className="workspace-outline" onClick={onStop}>그만 찾기</button></div>}
    {!!reasons.length&&<details><summary>들어가지 않은 이유</summary><ul className="workspace-issues">{reasons.map(reason=><li key={reason}>{reason}</li>)}</ul></details>}
  </div>;
}
