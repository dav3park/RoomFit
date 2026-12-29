import { placementPolicy } from '../config/furniturePlacementPolicy';
import { windowInstallationCandidates } from '../geometry/furnitureInstallation';
import { rolePlacementCandidates,rolePlacementScore } from './rolePlacement';
import type { ConsultationAudit } from './consultationAudit';
import { isCanonicalFurnitureType } from '../config/canonicalFurnitureType';
import catalog from '../data/furniture/catalog.json';
import type { Furniture, RoomLayout } from '../types';
import { PREFERRED_COLOR_TONE_OPTIONS, type PreferredColorToneId } from '../config/preferredColorTone';
import { withAppliedPreferredColorTone, withAppliedColorScheme } from '../config/appliedColorTone';
import { isLoftDeskFurniture, getFurnitureSelectionBlockReason } from '../config/furnitureSelectionPolicy';
import { MAX_ACTIVE_FURNITURE } from '../config/furnitureAdditionPolicy';
import { FURNITURE_SELECTION_ITEMS } from '../config/furnitureSelectionCatalog';
import { calculateRotatedFootprint, resolveFurnitureLocalFootprint } from '../components/room/furnitureBoundary';
import { designScore, designFeatures, functionalPlacement, layoutDistance, nearestWall, relatedPoses, wallPoses, worldPosition, floorCentroid, localPosition } from './designGuidelines';
import { demoFloorContains } from '../pages/demoPlacement';
import { createPlacementCheck, furnitureType, prepareFurniture, validateRecommendationLayout, validateCirculation, createCirculationGrid, existingCirculationReasons, type CirculationGrid, type LayoutValidation, type PreparedFurniture } from './layoutValidation';

import { recommendationRandom, sampleWeighted } from './sampling';
import { rankAutomaticColorSchemes } from '../config/automaticColorSchemes';
import { isFixtureFurniture } from '../config/fixtureType';

export type RecommendationPalette = PreferredColorToneId | 'auto';
export type RecommendationMode = 'preserve' | 'rearrange' | 'new';
export type RecommendationPurpose = '휴식' | '업무 / 공부' | '취미 / 여가' | '수납';
export type RecommendationStyle = 'minimal' | 'natural' | 'modern' | 'classic' | 'midcentury';
export interface RecommendationOptions {
  purpose: RecommendationPurpose;
  style: RecommendationStyle;
  palette: RecommendationPalette;
  mode: RecommendationMode;
  keepTypes: boolean;
  keepSizes: boolean;
  seed?: number;
  /** Products the user has just been shown. Others are preferred, and a style with few products borrows from its neighbours. */
  recentProductIds?: readonly string[];
  constraints?: { counts: Record<string, number>; excludedTypes: string[]; keepIds: string[]; strictStyle: boolean };
}
export interface RecommendationProposal {
  id: string;
  title: string;
  room: RoomLayout;
  score: number;
  features: string[];
  validation: LayoutValidation;
  matchedStyle: number;
  changedFurniture: number;
  movedFurniture: number;
  consultationAudit?: ConsultationAudit;
}
export interface RecommendationResult { proposals: RecommendationProposal[]; messages: string[]; seed?: number;
  /** Why there is nothing to show, when changing a condition could help. Invalid input leaves it unset. */
  noFit?: 'empty' | 'crowded' }
type Product = (typeof catalog.products)[number];
interface Slot { id: string; type: string; original?: Furniture; required: boolean }
interface PartialLayout { items: PreparedFurniture[]; score: number; tagScore: number; warnings: string[] }
const lifestyle = {'휴식':'REST','업무 / 공부':'WORK_STUDY','취미 / 여가':'HOBBY_LEISURE','수납':'STORAGE'} as const;
/** Styles whose products suit each other, closest first. The catalog mostly tags classic with natural and midcentury with modern. */
const similarStyles:Record<RecommendationStyle,readonly RecommendationStyle[]>={
  classic:['natural','midcentury'],midcentury:['modern','natural'],natural:['minimal','classic'],minimal:['natural','modern'],modern:['minimal','midcentury'],
};
const SIMILAR_STYLE_NOTE='선택한 스타일과 비슷한';
const styleNames:Record<RecommendationStyle,string>={minimal:'미니멀',natural:'내추럴',modern:'모던',classic:'클래식',midcentury:'미드센추리'};
// Tuned together: enough to replace most of what was just shown, while an unseen product of the chosen style still wins
// over one from a similar style.
const RECENT_PENALTY=2;
const similarScore=(product:Product,style:RecommendationStyle)=>product.styleTags.includes(similarStyles[style][0])?1:.5;
const strategies = [
  {title:'이동 공간 중심',tag:3},
  {title:'생활 영역 분리',tag:4},
  {title:'균형 있는 구성',tag:3},
];
const supportType:Record<string,string>={monitor:'desk',tv:'media_console'};
const placementOrder=['bed','sofa_bed','sofa','desk','wardrobe','bookshelf'];
const priority=(type:string)=> {const index=placementOrder.indexOf(type);return index<0?20:index;};

function category(type:string): Furniture['category'] {
  return ['bed','sofa_bed'].includes(type)?'bed':['desk','multi_table','side_table'].includes(type)?'desk':
    ['sofa','desk_chair'].includes(type)?'chair':type==='rug'?'rug':type==='mood_lamp'?'lighting':'cabinet';
}
function productFurniture(product:Product,id:string):Furniture {
  return {id,name:product.label,category:category(product.furnitureType),sourceType:product.furnitureType,
    productId:product.productId,variantId:product.variantId,styleTags:[...product.styleTags],dimensions:{...product.dimensions},
    position:{x:0,z:0},rotationY:0,color:'#c7b299',material:'wood',status:'recommended',removable:true};
}
function tagScore(product:Product,options:RecommendationOptions) {
  const preferredMaterial=(options.palette==='auto'&&['natural','classic','midcentury'].includes(options.style))||['brown','beige'].includes(options.palette)?/wood|oak|walnut|rattan/i:
    ['black','gray'].includes(options.palette)?/metal|black|gray/i:/fabric|white|paint/i;
  return (product.styleTags.includes(options.style)?3:0)+(product.lifestyleTags.includes(lifestyle[options.purpose])?2:0)
    +(product.materials.some(material=>preferredMaterial.test(material))?.5:0);
}
function sameSize(product:Product,item:Furniture) {
  return (['width','depth','height'] as const).every(axis=>Math.abs(product.dimensions[axis]-item.dimensions[axis])<.001);
}
function candidates(slot:Slot,options:RecommendationOptions,attempt:number,random:()=>number,compact=false,tight=false) {
  if(options.mode==='rearrange'&&slot.original) return [{item:structuredClone(slot.original),score:0,warning:''}];
  const products=catalog.products.filter(product=>product.furnitureType===slot.type
    && (!options.keepSizes||!slot.original||sameSize(product,slot.original))
    && !(product.variantId==='bed-loft-desk'&&options.constraints?.excludedTypes.includes('desk')));
  const matchingStyle=products.filter(product=>product.styleTags.includes(options.style));
  const recent=new Set(options.recentProductIds);
  const similar=(product:Product)=>!product.styleTags.includes(options.style)?similarStyles[options.style].find(style=>product.styleTags.includes(style)):undefined;
  if(recent.size&&!options.constraints?.strictStyle&&matchingStyle.length&&matchingStyle.every(product=>recent.has(product.productId)))
    matchingStyle.push(...products.filter(similar));
  // Without products to avoid this is the plain tag score, so a first recommendation keeps to the chosen style.
  const rate=(product:Product)=>tagScore(product,options)-(recent.has(product.productId)?RECENT_PENALTY:0)
    +(recent.size&&similar(product)?similarScore(product,options.style):0);
  const eligible=options.constraints?.strictStyle?matchingStyle:compact?products:matchingStyle.length?matchingStyle:products;
  // Sample before truncation so catalog growth does not strand lower-ranked products.
  // Retain compact fallbacks from the same style pool for constrained rooms.
  // Crowded rooms: try the chosen style first, then whatever is smallest.
  const smallest=(pool:readonly Product[],count:number)=>pool.slice().sort((a,b)=>a.dimensions.width*a.dimensions.depth-b.dimensions.width*b.dimensions.depth).slice(0,count);
  const selected=tight?(attempt%2?smallest(eligible,3):[...smallest(matchingStyle,2),...smallest(eligible,1)]):compact?eligible.slice().sort((a,b)=>a.dimensions.width*a.dimensions.depth-b.dimensions.width*b.dimensions.depth||rate(b)-rate(a)).slice(0,6):[...sampleWeighted(eligible,4,product=>Math.max(.2,1+rate(product)),random),
    ...eligible.slice().sort((a,b)=>a.dimensions.width*a.dimensions.depth-b.dimensions.width*b.dimensions.depth).slice(0,2)];
  const modes=new Set<string>();
  if(!tight) for(const product of eligible.slice().sort((a,b)=>rate(b)-rate(a))) {
    const mode=placementPolicy(productFurniture(product,'candidate')).installation;
    if(!modes.has(mode)){modes.add(mode);selected.push(product);}
  }
  const unique=[...new Map(selected.map(product=>[product.productId,product])).values()].slice(0,8);
  if(unique.length>1&&options.mode==='preserve') { const shift=attempt%unique.length; unique.push(...unique.splice(0,shift)); }
  const result=unique.map(product=>({item:productFurniture(product,slot.id),score:rate(product),warning:product.styleTags.includes(options.style)?'':recent.size&&similar(product)?`${product.label}: ${SIMILAR_STYLE_NOTE} ${styleNames[similar(product)!]} 상품입니다.`:`${product.label}: 선택한 스타일과 완전히 일치하지 않습니다.`}));
  if(slot.original&&(!options.constraints?.strictStyle||slot.original.styleTags?.includes(options.style))) result.push({item:structuredClone(slot.original),score:(slot.original.styleTags?.includes(options.style)?3:0),warning:options.mode==='preserve'?`${slot.original.name}: 위치·크기 조건에 맞는 대체 상품 대신 기존 가구를 유지했습니다.`:!products.length?`${slot.original.name}: 같은 크기의 대체 상품이 없어 기존 가구를 유지합니다.`:''});
  return result;
}
function baseSlots(room:RoomLayout,options:RecommendationOptions,random:()=>number):Slot[] {
  const active=room.furniture.filter(item=>item.status!=='deleted');
  if(options.mode!=='new'||options.keepTypes) return active.filter(item=>!isLocked(item,options)).map(item=>({id:item.id,type:furnitureType(item),original:item,required:true}));
  const sleeping=active.some(item=>['bed','sofa_bed'].includes(furnitureType(item)))||/원룸|studio/i.test(room.name+' '+(room.description??''));
  const types=options.purpose==='업무 / 공부'?['desk','desk_chair']:options.purpose==='취미 / 여가'?['sofa','multi_table']:
    options.purpose==='수납'?['wardrobe','drawer_chest']:[sleeping?'bed':'sofa','wardrobe'];
  if(sleeping&&!types.includes('bed')) types.unshift('bed');
  const optionalTypes=options.purpose==='업무 / 공부'?['bookshelf','wardrobe','drawer_chest','mood_lamp','plant']:
    options.purpose==='취미 / 여가'?['bookshelf','plant','mood_lamp','rug','side_table']:
    options.purpose==='수납'?['bookshelf','hanger','partition_shelf','full_length_mirror']:['nightstand','plant','mood_lamp','rug','bookshelf'];
  const lockedTypes=active.filter(item=>isLocked(item,options)).map(furnitureType);
  const area=room.walls.length>=3?Math.abs(room.walls.reduce((sum,w)=>sum+w.start.x*w.end.z-w.end.x*w.start.z,0))/2:room.width*room.depth;
  const layered=options.style!=='minimal';
  const living=options.purpose==='휴식'||options.purpose==='취미 / 여가';
  const contextual=layered?[
    ...(living&&sleeping&&area>=20?['sofa',...(options.constraints?.counts.multi_table?[]:['side_table'])]:[]),
    ...(room.windows.length?['curtain_blind']:[]),
    ...(sleeping&&area>=20?['partition_shelf']:[]),
  ]:[];
  const target=layered?(area<16?7:area<24?9:11):types.length+2;
  const available=[...new Set([...contextual,...optionalTypes,...(layered?['rug','plant','mood_lamp','nightstand','bookshelf','full_length_mirror']:[])])]
    .filter(type=>!types.includes(type)&&!lockedTypes.includes(type)&&catalog.products.some(product=>product.furnitureType===type&&product.styleTags.includes(options.style)));
  const priorityTypes=contextual.filter(type=>available.includes(type));
  // 고정설비(싱크대 등)는 방의 일부라 추천 가구 수 계산에 넣지 않는다.
  const count=Math.max(0,target-types.length-active.filter(item=>isLocked(item,options)&&!isFixtureFurniture(item)).length);
  const optional=[...priorityTypes.slice(0,count),...sampleWeighted(available.filter(type=>!priorityTypes.includes(type)),Math.max(0,count-priorityTypes.length),
    type=>1+Number(catalog.products.some(product=>product.furnitureType===type&&product.lifestyleTags.includes(lifestyle[options.purpose]))),random)];
  return [...types.map(type=>({type,required:true})),...optional.map(type=>({type,required:false}))]
    .filter(slot=>!lockedTypes.includes(slot.type)).map((slot,index)=>({...slot,id:`recommend-${room.id}-${index}-${slot.type}`}));
}
export function isLocked(item:Furniture,options:RecommendationOptions) {
  return isFixtureFurniture(item)||!!item.recommendationLocked||!!options.constraints?.keepIds.includes(item.id);
}
function makeSlots(room:RoomLayout,options:RecommendationOptions,random:()=>number):Slot[] {
  let slots=baseSlots(room,options,random);
  const constraints=options.constraints;if(!constraints)return slots;
  slots=slots.filter(slot=>!constraints.excludedTypes.includes(slot.type)&&constraints.counts[slot.type]===undefined);
  for(const [type,count] of Object.entries(constraints.counts)) {
    const preserved=room.furniture.filter(item=>item.status!=='deleted'&&isLocked(item,options)&&furnitureType(item)===type).length;
    for(let index=preserved;index<count;index++)slots.push({id:`consultation-${room.id}-${type}-${index}`,type,required:true});
  }
  // Surface-supported products need a real supporting furniture slot as well.
  for(const slot of [...slots]) {
    const support=supportType[slot.type];
    if(support&&!slots.some(item=>item.type===support)&&!room.furniture.some(item=>item.status!=='deleted'&&isLocked(item,options)&&furnitureType(item)===support))
      slots.push({id:`consultation-${room.id}-${support}`,type:support,required:true});
  }
  return slots;
}
function validConstraints(room:RoomLayout,options:RecommendationOptions) {
  const constraints=options.constraints;if(!constraints)return true;
  if(options.mode!=='new'||options.keepTypes||options.keepSizes||!constraints.counts||typeof constraints.counts!=='object'
    ||!Array.isArray(constraints.excludedTypes)||!Array.isArray(constraints.keepIds)||typeof constraints.strictStyle!=='boolean')return false;
  const active=room.furniture.filter(item=>item.status!=='deleted');
  if(constraints.keepIds.some(id=>!active.some(item=>item.id===id))||constraints.excludedTypes.some(type=>!isCanonicalFurnitureType(type)))return false;
  for(const [type,count]of Object.entries(constraints.counts)) {
    if(!isCanonicalFurnitureType(type)||!Number.isInteger(count)||count<1||count>MAX_ACTIVE_FURNITURE||constraints.excludedTypes.includes(type))return false;
    if(active.filter(item=>isLocked(item,options)&&furnitureType(item)===type).length>count)return false;
  }
  return !active.some(item=>isLocked(item,options)&&((isLoftDeskFurniture(item)&&constraints.excludedTypes.includes('desk'))||constraints.excludedTypes.includes(furnitureType(item))
    ||constraints.strictStyle&&!isFixtureFurniture(item)&&!item.styleTags?.includes(options.style)));
}
function satisfiesConstraints(room:RoomLayout,options:RecommendationOptions) {
  const constraints=options.constraints;if(!constraints)return true;
  return !room.furniture.some(item=>constraints.excludedTypes.includes(furnitureType(item))||(isLoftDeskFurniture(item)&&constraints.excludedTypes.includes('desk')))
    &&Object.entries(constraints.counts).every(([type,count])=>room.furniture.filter(item=>furnitureType(item)===type).length===count)
    &&(!constraints.strictStyle||room.furniture.every(item=>isFixtureFurniture(item)||item.styleTags?.includes(options.style)));
}
function positionScore(item:Furniture,placed:readonly PreparedFurniture[],room:RoomLayout,attempt:number) {
  const type=furnitureType(item),center=floorCentroid(room),local=resolveFurnitureLocalFootprint(item);
  const back=worldPosition(item,0,local.minZ),wall=nearestWall(room,back);
  let score=rolePlacementScore(room,item,placed.map(entry=>entry.item))-(wall?.distance??0)*(['bed','sofa_bed'].includes(type)?14:6);
  if(['bed','sofa_bed','sofa'].includes(type)&&wall) score+=wall.wall.id===room.walls[attempt%room.walls.length]?.id?18:0;
  const front=worldPosition(item,0,local.maxZ+.5);
  if(!demoFloorContains(room,front)) score-=20;
  let mass=item.dimensions.width*item.dimensions.depth;
  let x=(item.position.x-center.x)*mass,z=(item.position.z-center.z)*mass;
  for(const other of placed) if(!['rug','curtain_blind','monitor','tv'].includes(other.type)) {
    const weight=other.item.dimensions.width*other.item.dimensions.depth;
    mass+=weight;x+=(other.item.position.x-center.x)*weight;z+=(other.item.position.z-center.z)*weight;
  }
  score-=Math.max(0,Math.hypot(x/mass,z/mass)-.5)*5;
  if(type==='desk'&&room.windows.length) {
    const window=room.windows.slice().sort((a,b)=>Math.hypot(a.position.x-item.position.x,a.position.z-item.position.z)-Math.hypot(b.position.x-item.position.x,b.position.z-item.position.z))[0];
    const p=localPosition(item,window.position),distance=Math.hypot(p.x,p.z);
    score+=Math.abs(p.x)/(distance||1)*8-Math.abs(distance-1.5)*2;
    for(const bed of placed.filter(entry=>['bed','sofa_bed'].includes(entry.type))) score+=Math.min(3,Math.hypot(bed.item.position.x-item.position.x,bed.item.position.z-item.position.z))*2;
  }
  const related=relatedPoses(item,placed.map(entry=>entry.item));
  if(related.length) score-=Math.min(...related.map(pose=>Math.hypot(pose.position.x-item.position.x,pose.position.z-item.position.z)))*8;
  if(['bed','sofa_bed'].includes(type)) for(const door of room.doors) score-=Math.max(0,2-Math.hypot(door.position.x-item.position.x,door.position.z-item.position.z))*4;
  return score;
}
function poses(item:Furniture,placed:readonly PreparedFurniture[],room:RoomLayout,attempt:number) {
  const policy=placementPolicy(item);
  if(policy.installation==='WINDOW')return windowInstallationCandidates(room,item);
  const roles=rolePlacementCandidates(room,item,placed.map(entry=>entry.item));
  if(policy.installation==='SUPPORT')return roles;
  const supporters=placed.filter(entry=>entry.type===supportType[item.sourceType??'']);
  if(supporters.length) return supporters.map(entry=>({...item,position:{...entry.item.position},rotationY:entry.item.rotationY}));
  const result:Furniture[]=[...roles,...relatedPoses(item,placed.map(entry=>entry.item)),...wallPoses(item,room)];
  if(furnitureType(item)==='desk_chair'&&placed.some(entry=>entry.type==='desk')) return result.filter(pose=>functionalPlacement(pose,placed.map(entry=>entry.item)));
  for(let r=0;r<4;r++) {
    const rotationY=(r+attempt%4)%4*Math.PI/2;
    const footprint=calculateRotatedFootprint(item.dimensions,-rotationY,resolveFurnitureLocalFootprint(item));
    const minX=-room.width/2+.12-footprint.minX,maxX=room.width/2-.12-footprint.maxX;
    const minZ=-room.depth/2+.12-footprint.minZ,maxZ=room.depth/2-.12-footprint.maxZ;
    if(minX>maxX||minZ>maxZ) continue;
    const xs=[minX,maxX,...Array.from({length:Math.min(8,Math.ceil((maxX-minX)/.6))},(_,i)=>minX+(i+1)*(maxX-minX)/(Math.min(8,Math.ceil((maxX-minX)/.6))+1))];
    const zs=[minZ,maxZ,...Array.from({length:Math.min(8,Math.ceil((maxZ-minZ)/.6))},(_,i)=>minZ+(i+1)*(maxZ-minZ)/(Math.min(8,Math.ceil((maxZ-minZ)/.6))+1))];
    for(const x of xs) for(const z of zs) {
      if(x!==minX&&x!==maxX&&z!==minZ&&z!==maxZ&&Math.abs(x)>room.width/3&&Math.abs(z)>room.depth/3) continue;
      result.push({...item,position:{x,z},rotationY});
    }
  }
  return result;
}
function distinctLayouts(pool:readonly RecommendationProposal[]) {
  const kept:RecommendationProposal[]=[];
  for(const proposal of pool.slice().sort((a,b)=>b.score-a.score)) if(kept.every(other=>layoutDistance(other.room,proposal.room)>=.16)) kept.push(proposal);
  return kept.length;
}
function signature(room:RoomLayout) {
  return room.furniture.map(item=>`${item.id}:${item.productId}:${item.position.x.toFixed(2)},${item.position.z.toFixed(2)}:${item.rotationY.toFixed(2)}`).sort().join('|');
}
function solve(room:RoomLayout,slots:Slot[],locked:Furniture[],options:RecommendationOptions,attempt:number,strategy:number,grid:CirculationGrid,existing:ReadonlySet<string>,random:()=>number,failures:Set<string>,compact=false,tight=false):PartialLayout[] {
  const check=createPlacementCheck(room);
  // Crowded rooms rank by the floor left for the next item; every second attempt puts that ahead of style.
  const rank=(tags:number,design:number,openArea:number)=>!tight?tags+design:attempt%2?design*.3+openArea*30:tags+design+openArea*12;
  let beam:PartialLayout[]=[{items:locked.map(prepareFurniture),score:0,tagScore:0,warnings:[]}];
  const ordered=slots.slice().sort((a,b)=>Number(b.type==='curtain_blind')-Number(a.type==='curtain_blind')
    ||Number(a.type in supportType)-Number(b.type in supportType)
    || Number(a.type==='desk_chair')-Number(b.type==='desk_chair')||Number(b.required)-Number(a.required)
    || Number(['mood_lamp','plant','partition_shelf','rug','nightstand','side_table'].includes(a.type))-Number(['mood_lamp','plant','partition_shelf','rug','nightstand','side_table'].includes(b.type))
    || priority(a.type)-priority(b.type));
  // In a crowded room the seat in front of the desk is gone by the time everything else is placed.
  const lastDesk=tight?ordered.findLastIndex(slot=>slot.type==='desk'):-1;
  if(lastDesk>=0) {
    const chairs=ordered.filter(slot=>slot.type==='desk_chair');
    ordered.splice(lastDesk+1,0,...chairs);
    for(let index=ordered.length-1;index>lastDesk+chairs.length;index--) if(ordered[index].type==='desk_chair') ordered.splice(index,1);
  }
  for(const slot of ordered) {
    const label=FURNITURE_SELECTION_ITEMS.find(item=>item.canonicalType===slot.type)?.name??slot.type;
    const expanded:PartialLayout[]=[];
    const productCandidates=candidates(slot,options,attempt,random,compact,tight);
    for(const partial of beam) {
      let examined=0;
      for(const candidate of productCandidates) {
        if(candidate.item.dimensions.height>(room.height??3)) continue;
        if(getFurnitureSelectionBlockReason(candidate.item.variantId==='bed-loft-desk'?'bed-loft-desk':slot.type,[],{...room,furniture:partial.items.map(entry=>entry.item)})) continue;
        const choices=options.mode==='preserve'&&slot.original?[{...candidate.item,position:{...slot.original.position},rotationY:slot.original.rotationY}]:poses(candidate.item,partial.items,room,attempt);
        const scored=choices.map(item=>({item,score:positionScore(item,partial.items,room,attempt)})).sort((a,b)=>b.score-a.score);
        let accepted=0;const poseGroups=new Set<string>();
        for(const {item} of scored) {
          if(!slot.required&&++examined>64)break;
          if(options.keepSizes&&slot.original&&!(['width','depth','height'] as const).every(axis=>Math.abs(item.dimensions[axis]-slot.original!.dimensions[axis])<.001))continue;
          const entry=prepareFurniture(item);
          if(!check(entry,partial.items)||!functionalPlacement(item,partial.items.map(entry=>entry.item))) continue;
          const poseGroup=`${nearestWall(room,item.position)?.wall.id}:${Math.round(item.rotationY/(Math.PI/2))}:${Math.floor(item.position.x/1.2)},${Math.floor(item.position.z/1.2)}`;
          if(options.mode!=='preserve'&&poseGroups.has(poseGroup)) continue;
          const installation=placementPolicy(item).installation;
          let openArea=0;
          if(!['WINDOW','SUPPORT','FLOOR_OVERLAY'].includes(installation)) {
            const circulation=validateCirculation({...room,furniture:[...partial.items.map(other=>other.item),item]},grid);
            if(circulation.reasons.some(reason=>!existing.has(reason))) continue;
            openArea=circulation.freeArea;
          }
          const items=[...partial.items,entry],tagScore=partial.tagScore+candidate.score*strategies[strategy].tag;
          poseGroups.add(poseGroup);
          expanded.push({items,tagScore,score:rank(tagScore,designScore(items.map(entry=>entry.item),room,strategy),openArea)+random()*2,warnings:[...partial.warnings,...(candidate.warning?[candidate.warning]:[])]});
          if(++accepted>=(slot.required?4:1)) break;
        }
        // Extras follow the anchor layouts; do not multiply the beam for every decorative product.
        if(!slot.required&&(accepted||examined>64))break;
      }
      if(!slot.required) expanded.push({...partial,score:partial.score-8,warnings:[...partial.warnings,`${label}: 공간·통로 확보를 위해 추가하지 않았습니다.`]});
    }
    const unique=new Map<string,PartialLayout>();
    for(const partial of expanded.sort((a,b)=>b.score-a.score)) {
      const key=partial.items.map(entry=>`${entry.item.productId}:${entry.item.position.x.toFixed(2)},${entry.item.position.z.toFixed(2)}:${entry.item.rotationY}`).join('|');
      if(tight) {
        // Product swaps in the same spot leave the same room for what follows; keep different arrangements instead.
        const spot=partial.items.map(entry=>`${Math.round(entry.item.position.x/.4)},${Math.round(entry.item.position.z/.4)}:${Math.round(entry.item.rotationY/(Math.PI/2))}`).join('|');
        if(!unique.has(spot)) unique.set(spot,partial);
      } else if(!unique.has(key)) unique.set(key,partial);
      if(unique.size>=(tight?20:8)) break;
    }
    beam=[...unique.values()];
    if(!beam.length) {
      failures.add(`${label}: 다른 가구와의 간격·설치 조건·통로를 함께 만족하는 위치를 찾지 못했습니다.`);
      break;
    }
  }
  return beam;
}
export function generateRecommendations(input:RoomLayout,requested:RecommendationOptions):RecommendationResult {
  const room=structuredClone(input);
  const seed=requested.seed??0,random=recommendationRandom(seed);
  const options={...requested,keepTypes:requested.mode!=='new'||requested.keepTypes,keepSizes:requested.mode==='rearrange'||requested.keepSizes};
  if(!Number.isInteger(seed)||seed<0||seed>0xffffffff||(options.palette!=='auto'&&!PREFERRED_COLOR_TONE_OPTIONS.some(tone=>tone.id===options.palette))||!Object.keys(lifestyle).includes(options.purpose)||!['minimal','natural','modern','classic','midcentury'].includes(options.style)
    || !['preserve','rearrange','new'].includes(options.mode)||!Number.isFinite(room.width)||!Number.isFinite(room.depth)||room.width<=0||room.depth<=0
    || room.width>50||room.depth>50) return {proposals:[],messages:['방 치수 또는 추천 조건을 확인해 주세요. 최대 50 m 공간까지 지원합니다.']};
  const active=room.furniture.filter(item=>item.status!=='deleted');
  if(active.some(item=>![item.position.x,item.position.z,item.rotationY,...Object.values(item.dimensions)].every(Number.isFinite))) return {proposals:[],messages:['가구 위치와 크기를 확인해 주세요.']};
  if(active.length>MAX_ACTIVE_FURNITURE) return {proposals:[],messages:[`가구는 최대 ${MAX_ACTIVE_FURNITURE}개까지 추천할 수 있습니다.`]};
  if(!validConstraints(room,options))return {proposals:[],messages:['요청한 가구 종류·개수와 유지·제외·스타일 조건이 서로 충돌하거나 허용 범위를 벗어났습니다. 조건을 확인해 주세요.']};
  let grid=createCirculationGrid(room);
  const locked=active.filter(item=>isLocked(item,options));
  let existing=existingCirculationReasons(room,grid);
  const slots=makeSlots(room,options,random);
  const windowCount=slots.filter(slot=>slot.required&&slot.type==='curtain_blind').length+locked.filter(item=>furnitureType(item)==='curtain_blind').length;
  if(windowCount>room.windows.length)return {proposals:[],messages:[`창문 ${room.windows.length}개에 요청한 커튼·블라인드 ${windowCount}개를 모두 설치할 수 없습니다. 창문마다 한 개씩 설치할 수 있으므로 개수 또는 창문 정보를 확인해 주세요.`]};
  if(slots.filter(slot=>slot.required).length+locked.filter(item=>!isFixtureFurniture(item)).length>MAX_ACTIVE_FURNITURE||slots.some(slot=>options.constraints?.excludedTypes.includes(slot.type)))return {proposals:[],messages:['필요한 가구 개수가 한도를 넘거나 가구의 받침 역할을 하는 가구가 제외되어 있습니다. 조건을 확인해 주세요.']};
  // Built-in kitchens alone are not furniture to keep.
  if(!slots.length&&locked.every(isFixtureFurniture)) return {proposals:[],messages:['유지할 가구가 없습니다. ‘기존 가구 종류·개수 유지’를 끄면 새로 추천받을 수 있습니다.'],noFit:'empty'};
  const proposals:RecommendationProposal[]=[],pool:RecommendationProposal[]=[],failures=new Set<string>();
  let compactRecovery=false;
  for(let pass=0;pass<3;pass++) {
    const compact=pass>0;
    const tight=compact&&options.keepTypes;
    // Keeping types and counts: search crowded rooms again with small products instead of dropping furniture.
    if(compact&&(options.mode!=='new'||(tight?distinctLayouts(pool)>=2:pool.length)))break;
    if(tight&&pass===2)break;
    if(pass===2){
      if(grid.step<=.05)break;
      // Retry narrow but valid passages at finer resolution without reducing their 60 cm width.
      grid=createCirculationGrid(room,.05);
      existing=existingCirculationReasons(room,grid);
    }
    const requestedTypes=Object.keys(options.constraints?.counts??{});
    const trialSlots=compact&&!tight?slots.map(slot=>({...slot,
      required:requestedTypes.includes(slot.type)||requestedTypes.some(type=>supportType[type]===slot.type)})):slots;
    for(let strategy=0;strategy<strategies.length;strategy++) {
      const valid:RecommendationProposal[]=[],seen=new Set<string>();
      for(let attempt=0;attempt<(options.mode==='preserve'?1:2);attempt++) {
        const solved=solve(room,trialSlots,locked,options,strategy*2+attempt,strategy,grid,existing,random,failures,compact,tight);
        for(const partial of solved) {
          const next=withAppliedPreferredColorTone({...room,furniture:partial.items.map(entry=>entry.item)},options.palette);
          const key=signature(next);if(seen.has(key)) continue;seen.add(key);
          if((compact&&!next.furniture.some(item=>!isFixtureFurniture(item)))||next.furniture.length>MAX_ACTIVE_FURNITURE||!satisfiesConstraints(next,options)) continue;
          const validation=validateRecommendationLayout(next,grid,existing);
          if(!validation.valid) {validation.reasons.forEach(reason=>failures.add(reason));continue;}
          validation.warnings=[...new Set([...validation.warnings,...partial.warnings])];
          const matchedStyle=next.furniture.filter(item=>item.styleTags?.includes(options.style)).length;
          const changedFurniture=next.furniture.filter(item=>room.furniture.find(old=>old.id===item.id)?.productId!==item.productId).length;
          const movedFurniture=next.furniture.filter(item=>{const old=room.furniture.find(old=>old.id===item.id);return old&&(Math.hypot(old.position.x-item.position.x,old.position.z-item.position.z)>.01||Math.abs(old.rotationY-item.rotationY)>.01);}).length;
          valid.push({id:`proposal-${strategy}-${attempt}-${valid.length}`,title:strategies[strategy].title,room:next,
            score:Math.round(partial.tagScore/strategies[strategy].tag*3+designScore(next.furniture,room,2)+validation.freeArea*2),features:[`${next.furniture.length}개 가구`,options.mode==='rearrange'?`${movedFurniture}개 이동 · 기존 모델·크기 유지`:options.mode==='preserve'?`${changedFurniture}개 상품 교체 · 위치·방향 유지`:`${movedFurniture}개 이동 · ${changedFurniture}개 교체/추가`,...designFeatures(next)],validation,matchedStyle,changedFurniture,movedFurniture});
        }
      }
      pool.push(...valid);
      // The crowded-room search is slow, so stop as soon as there are enough different layouts to show.
      if(tight&&distinctLayouts(pool)>=3)break;
    }
    if(compact&&!tight&&pool.length)compactRecovery=true;
  }
  // Quality first, then penalize similarity (MMR-inspired); no forced third option.
  const ranked=pool.sort((a,b)=>b.score-a.score);
  while(proposals.length<3) {
    const choices=ranked.filter(proposal=>proposals.every(old=>options.mode==='preserve'?signature(old.room)!==signature(proposal.room):layoutDistance(old.room,proposal.room)>=.16));
    const diversity=(proposal:RecommendationProposal)=>proposals.length&&options.mode!=='preserve'?Math.min(...proposals.map(old=>layoutDistance(old.room,proposal.room))):0;
    if(!choices.length) break;
    const bestScore=Math.max(...choices.map(proposal=>proposal.score));
    const nearBest=choices.filter(proposal=>proposal.score>=bestScore-8);
    const chosen=sampleWeighted(nearBest,1,proposal=>Math.exp((proposal.score-bestScore)/3)*(1+diversity(proposal)),random)[0];ranked.splice(ranked.indexOf(chosen),1);
    proposals.push({...chosen,title:options.mode==='preserve'?`취향에 맞춘 상품 구성 ${proposals.length+1}`:`배치 ${proposals.length+1} · ${chosen.title}`});
  }
  if(options.palette==='auto'&&proposals.length) {
    const rankedSchemes=rankAutomaticColorSchemes(room,options.style,options.purpose)
      .filter(scheme=>(scheme.styles as readonly string[]).includes(options.style));
    const schemes=sampleWeighted(rankedSchemes,3,scheme=>1+Number((scheme.purposes as readonly string[]).includes(options.purpose))*2
      +(rankedSchemes.length-rankedSchemes.indexOf(scheme))/rankedSchemes.length,random);
    // Fixed-pose mode can legitimately compare colour-only alternatives;
    // moving modes still require different spatial structures.
    if(options.mode==='preserve') while(proposals.length<3) proposals.push({...proposals[0],id:`colour-${proposals.length}`});
    proposals.forEach((proposal,index)=>{
      const scheme=schemes[index];
      proposal.room=withAppliedColorScheme(proposal.room,scheme.id);
      proposal.features=[...proposal.features,`색 조합: ${scheme.label}`];
      if(options.mode==='preserve') proposal.title=`색 조합 ${index+1} · ${scheme.label}`;
    });
  }
  const recovery=options.constraints?'‘조건 다시 수정’에서 가구 개수나 포함할 조건을 조정해 주세요.':options.keepTypes?'종류·개수 유지 또는 크기 유지 조건과 가구 자물쇠 고정을 확인해 주세요.':'가구 자물쇠 고정을 확인하거나 다른 스타일로 다시 시도해 주세요.';
  const messages=proposals.length===0?[`현재 방 크기와 선택한 조건으로 배치를 찾지 못했습니다. ${recovery}`,...[...failures].slice(0,3)]:
    proposals.length<3?[`현재 조건에서 서로 다른 추천안 ${proposals.length}개를 찾았습니다. 조건을 임의로 해제하지 않았습니다.`]:[];
  // Avoiding what was shown is a preference: never answer "nothing fits" because of it.
  if(!proposals.length&&options.recentProductIds?.length)return generateRecommendations(input,{...requested,recentProductIds:undefined});
  if(options.recentProductIds?.length&&proposals.some(proposal=>proposal.validation.warnings.some(warning=>warning.includes(SIMILAR_STYLE_NOTE))))
    messages.unshift(`새로 보여드릴 ${styleNames[options.style]} 상품이 없는 가구는 비슷한 스타일에서 골랐습니다. 어떤 상품인지는 주의사항에서 확인할 수 있습니다.`);
  if(compactRecovery)messages.unshift('공간에 맞춰 자동 기본 구성의 종류·개수 기준을 풀고 작은 가구로 추천했습니다. 선택한 스타일과 다른 상품은 주의사항에서 확인할 수 있습니다.');
  return {proposals,messages,seed,...(proposals.length?{}:{noFit:'crowded' as const})};
}
