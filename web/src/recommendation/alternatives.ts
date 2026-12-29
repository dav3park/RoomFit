import type {Furniture,RoomLayout} from '../types';
import {generateRecommendations,isLocked,type RecommendationOptions,type RecommendationProposal} from './engine';
import {furnitureType} from './layoutValidation';

export interface RecommendationAlternative {
  id: string;
  kind: 'sizes' | 'types' | 'remove';
  title: string;
  description: string;
  action: string;
  proposals: RecommendationProposal[];
}
const MAX_REMOVALS=2;
const footprint=(item:Furniture)=>item.dimensions.width*item.dimensions.depth;

/** Only a room that keeps its own furniture can be loosened; consultation requests have their own editor. */
export function canSearchAlternatives(options:RecommendationOptions) {
  return options.mode==='new'&&options.keepTypes&&!options.constraints;
}
/**
 * Finds what the user could change when nothing fits. Every option is solved before it is offered,
 * and none is applied: the user picks one and then previews it like any other proposal.
 */
export function* findAlternatives(room:RoomLayout,options:RecommendationOptions,withinMs=40_000):Generator<RecommendationAlternative> {
  if(!canSearchAlternatives(options)) return;
  const deadline=Date.now()+withinMs;
  const solve=(input:RoomLayout,changes:Partial<RecommendationOptions>)=>generateRecommendations(input,{...options,...changes}).proposals;
  if(options.keepSizes) {
    const proposals=solve(room,{keepSizes:false});
    if(proposals.length) yield {id:'sizes',kind:'sizes',title:'가구 크기 바꾸기',description:'종류와 개수는 그대로 두고 크기가 맞는 상품으로 바꿔요.',action:'바꿔서 보기',proposals};
  }
  const loosened=solve(room,{keepTypes:false,keepSizes:false});
  if(loosened.length) yield {id:'types',kind:'types',title:'가구 종류와 개수도 바꾸기',description:'이 방에 맞는 가구 구성을 새로 골라요.',action:'허용하고 보기',proposals:loosened};
  const active=room.furniture.filter(item=>item.status!=='deleted');
  // People rarely want to give up the bed, so it is tried last.
  const isBed=(item:Furniture)=>['bed','sofa_bed'].includes(furnitureType(item));
  const removable=active.filter(item=>!isLocked(item,options)).sort((a,b)=>Number(isBed(a))-Number(isBed(b))||footprint(b)-footprint(a));
  if(removable.length<2) return;
  let found=0;
  for(const item of removable) {
    if(found>=MAX_REMOVALS||Date.now()>deadline) return;
    const proposals=solve({...room,furniture:room.furniture.filter(other=>other.id!==item.id)},{});
    if(!proposals.length) continue;
    found++;
    yield {id:`remove-${item.id}`,kind:'remove',title:`${item.name} 빼기`,description:`폭 ${Math.round(item.dimensions.width*100)}cm ${item.name}만 빼고 나머지는 유지해요.`,action:'빼고 보기',
      proposals:proposals.map(proposal=>({...proposal,features:[`${item.name} 제외`,...proposal.features]}))};
  }
}
