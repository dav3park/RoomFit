import { resolveFurnitureInstallations,supportFor,windowFurnitureInsideRoom,localPoint } from '../geometry/furnitureInstallation';
import { placementPolicy } from '../config/furniturePlacementPolicy';
import { isFixtureFurniture, isImmovableFixture, normalizeFixtureType } from '../config/fixtureType';
import type { Furniture, Opening, RoomLayout, Vector2D } from '../types';
import { calculateRotatedFootprint, isFurnitureInsideRoom, resolveFurnitureLocalFootprint } from '../components/room/furnitureBoundary';
import { normalizeCanonicalFurnitureType } from '../config/canonicalFurnitureType';
import { clearanceZonesWorld } from '../geometry/clearance';
import { obbOverlap, worldCorners } from '../geometry/obb';
import { windowCenterY } from '../components/room/openingLayout';
import { demoDoorSwing, demoFloorContains, demoOverlapHighlights, demoPlacementReason, demoZoneIsOpening, crossesRoomWall } from '../pages/demoPlacement';

export const MIN_PASSAGE_WIDTH = .6;
export interface PreparedFurniture { item: Furniture; body: Vector2D[]; openings: Vector2D[][]; type: string }
export interface LayoutValidation { valid: boolean; reasons: string[]; warnings: string[]; freeArea: number; reachableCount: number }

export function furnitureType(item: Furniture): string {
  const canonical = normalizeCanonicalFurnitureType(item.sourceType ?? item.category);
  if (canonical) return canonical;
  const fixture=normalizeFixtureType(item.sourceType);
  if(fixture)return fixture;
  if (item.category === 'cabinet') return /서랍/.test(item.name) ? 'drawer_chest' : /책장|선반/.test(item.name) ? 'bookshelf' : 'wardrobe';
  return item.category;
}
export function prepareFurniture(item: Furniture): PreparedFurniture {
  const type = furnitureType(item);
  const geometry = {...item, sourceType: type, rotationY: -item.rotationY};
  return {item, type, body: worldCorners(item.position, calculateRotatedFootprint(item.dimensions, -item.rotationY, resolveFurnitureLocalFootprint(item))),
    openings: clearanceZonesWorld(geometry).filter(zone => demoZoneIsOpening(geometry, zone.side)).map(zone => zone.corners)};
}
function supported(a: PreparedFurniture, b: PreparedFurniture) {
  if ((a.type === 'monitor' && b.type === 'desk') || (a.type === 'tv' && b.type === 'media_console')) {
    return distanceToBody(a.item.position, b.item) < 1e-6;
  }
  if (a.type === 'desk_chair' && b.type === 'desk') {
    const dx=a.item.position.x-b.item.position.x, dz=a.item.position.z-b.item.position.z;
    const cosine=Math.cos(b.item.rotationY), sine=Math.sin(b.item.rotationY);
    const local=resolveFurnitureLocalFootprint(b.item);
    return Math.abs(dx*cosine-dz*sine)<b.item.dimensions.width/2+.1
      && dx*sine+dz*cosine>=local.maxZ-a.item.dimensions.depth/2-.01;
  }
  return false;
}
export function createPlacementCheck(room: RoomLayout, installationScope?: readonly Furniture[]) {
  const swings=room.doors.map(door=>demoDoorSwing(room,door)).filter(points=>points.length>2);
  return (entry: PreparedFurniture, placed: readonly PreparedFurniture[]): boolean => {
    const item=entry.item,fixed=isFixtureFurniture(item);
    const installations=resolveFurnitureInstallations(room,installationScope??[...placed.map(other=>other.item),item]);
    if(!fixed&&!installations.get(item.id)?.valid)return false;
    if (Object.values(item.dimensions).some(value=>!Number.isFinite(value)||value<=0) || (!fixed&&item.dimensions.height>(room.height ?? 3))) return false;
    // Scanned built-ins and appliances are room context and stay where they were found, even if the scan has them
    // overlapping or slightly outside. New furniture still respects their bodies and usable paths.
    if(!fixed){
      if(entry.type==='curtain_blind'){
        if(!windowFurnitureInsideRoom(room,item))return false;
      }else if (demoPlacementReason(room,item)||!isFurnitureInsideRoom(room,item.dimensions,item.position,-item.rotationY,resolveFurnitureLocalFootprint(item))) return false;
      if (blockedWindows(room, entry, installationScope?installationScope.filter(other=>other.id!==item.id).map(prepareFurniture):placed).length) return false;
      if (entry.type!=='rug' && swings.some(swing=>obbOverlap(swing,entry.body))) return false;
      if (placementPolicy(item).installation!=='WALL'&&entry.openings.some(zone=>zone.some(point=>!demoFloorContains(room,point))
        ||crossesRoomWall(room,zone)||swings.some(swing=>obbOverlap(swing,zone)))) return false;
    }
    for(const other of placed) {
      if(fixed&&isFixtureFurniture(other.item))continue;
      if(entry.type==='rug'||other.type==='rug') continue;
      const a=installations.get(item.id)!,b=installations.get(other.item.id)!;
      if(a.minY>=b.maxY-1e-6||b.minY>=a.maxY-1e-6)continue;
      const exempt=supported(entry,other)||supported(other,entry)||supportFor(item,[other.item])?.id===other.item.id||supportFor(other.item,[item])?.id===item.id;
      if(!exempt&&obbOverlap(entry.body,other.body)) return false;
      if(!isImmovableFixture(item)&&entry.openings.some(zone=>obbOverlap(zone,other.body))||!isImmovableFixture(other.item)&&other.openings.some(zone=>obbOverlap(zone,entry.body))) return false;
    }
    return true;
  };
}

/** Conservative envelope near the pane, not a fabricated casement swing. */
export function blockedWindows(room: RoomLayout, entry: PreparedFurniture, placed?: readonly PreparedFurniture[]): Opening[] {
  if (['curtain_blind','rug'].includes(entry.type)) return [];
  // The legacy bed renderer's headboard extends above its scan height.
  const height=entry.type==='bed'&&!entry.item.variantId&&entry.item.theme!=='gray'
    ? entry.item.dimensions.height*(entry.item.theme==='wood'?1.55:1.5) : entry.item.dimensions.height;
  let bottom=resolveFurnitureInstallations(room,[...((placed?.map(p=>p.item)??room.furniture).filter(item=>item.id!==entry.item.id)),entry.item]).get(entry.item.id)?.minY??entry.item.mountHeight??0;
  if(['monitor','tv'].includes(entry.type)) {
    const supports=placed??room.furniture.filter(item=>item.id!==entry.item.id).map(prepareFurniture);
    for(const other of supports) if(supported(entry,other)) bottom=Math.max(bottom,other.item.dimensions.height);
  }
  return room.windows.filter(window=>{
    const sill=windowCenterY(window.dimensions.height,room.height??2.4,window.sillHeight)-window.dimensions.height/2;
    if (bottom+height<=sill+.05||bottom>=sill+window.dimensions.height) return false;
    const {along,inward}=doorFrame(room,window),half=window.dimensions.width/2+.06;
    const point=(x:number,z:number)=>({x:window.position.x+along.x*x+inward.x*z,z:window.position.z+along.z*x+inward.z*z});
    return obbOverlap(entry.body,[point(-half,0),point(half,0),point(half,.6),point(-half,.6)]);
  });
}

export function doorFrame(room: RoomLayout, door: Opening) {
  const wall=room.walls.find(wall=>wall.id===door.wallId) ?? room.walls.reduce<RoomLayout['walls'][number]|undefined>((best,wall)=>{
    const distance=(segment: RoomLayout['walls'][number])=>pointSegmentDistance(door.position,segment.start,segment.end);
    return !best||distance(wall)<distance(best)?wall:best;
  },undefined);
  let dx=wall ? wall.end.x-wall.start.x : Math.cos(door.rotationY);
  let dz=wall ? wall.end.z-wall.start.z : -Math.sin(door.rotationY);
  const length=Math.hypot(dx,dz)||1; dx/=length; dz/=length;
  let inward={x:-dz,z:dx};
  if(!demoFloorContains(room,{x:door.position.x+inward.x*.4,z:door.position.z+inward.z*.4})) inward={x:-inward.x,z:-inward.z};
  return {along:{x:dx,z:dz},inward};
}
function pointSegmentDistance(p: Vector2D,a: Vector2D,b: Vector2D) {
  const dx=b.x-a.x,dz=b.z-a.z;
  const t=Math.max(0,Math.min(1,((p.x-a.x)*dx+(p.z-a.z)*dz)/(dx*dx+dz*dz||1)));
  return Math.hypot(p.x-a.x-t*dx,p.z-a.z-t*dz);
}
function segmentDistance(a:Vector2D,b:Vector2D,c:Vector2D,d:Vector2D) {
  const cross=(p:Vector2D,q:Vector2D,r:Vector2D)=>(q.x-p.x)*(r.z-p.z)-(q.z-p.z)*(r.x-p.x);
  if(cross(a,b,c)*cross(a,b,d)<0&&cross(c,d,a)*cross(c,d,b)<0)return 0;
  return Math.min(pointSegmentDistance(a,c,d),pointSegmentDistance(b,c,d),pointSegmentDistance(c,a,b),pointSegmentDistance(d,a,b));
}
function distanceToBody(point: Vector2D,item: Furniture) {
  const dx=point.x-item.position.x,dz=point.z-item.position.z,c=Math.cos(item.rotationY),s=Math.sin(item.rotationY);
  const x=dx*c-dz*s,z=dx*s+dz*c,local=resolveFurnitureLocalFootprint(item);
  return Math.hypot(Math.max(local.minX-x,0,x-local.maxX),Math.max(local.minZ-z,0,z-local.maxZ));
}
/** Same test as distanceToBody(point,item)<radius, with the per-furniture work done once for a whole grid. */
function createBodyProximityCheck(item: Furniture,radius: number) {
  const {x:originX,z:originZ}=item.position,c=Math.cos(item.rotationY),s=Math.sin(item.rotationY);
  const {minX,maxX,minZ,maxZ}=resolveFurnitureLocalFootprint(item);
  return (point: Vector2D) => {
    const dx=point.x-originX,dz=point.z-originZ;
    const x=dx*c-dz*s,gapX=x<minX?minX-x:x>maxX?x-maxX:0;
    if(gapX>=radius)return false;
    const z=dx*s+dz*c,gapZ=z<minZ?minZ-z:z>maxZ?z-maxZ:0;
    if(gapZ>=radius)return false;
    return Math.hypot(gapX,gapZ)<radius;
  };
}
function accessPoints(entry: PreparedFurniture, offset: number): Vector2D[] {
  const local=resolveFurnitureLocalFootprint(entry.item),c=Math.cos(entry.item.rotationY),s=Math.sin(entry.item.rotationY);
  const transform=(x:number,z:number)=>({x:entry.item.position.x+x*c+z*s,z:entry.item.position.z-x*s+z*c});
  const points=[-.3,0,.3].map(fraction=>transform((local.minX+local.maxX)/2+fraction*(local.maxX-local.minX),local.maxZ+offset));
  if(['bed','sofa_bed','desk_chair'].includes(entry.type)) {
    for(const side of [local.minX-offset,local.maxX+offset]) points.push(transform(side,(local.minZ+local.maxZ)/2));
    if(entry.type==='desk_chair') points.push(transform((local.minX+local.maxX)/2,local.minZ-offset));
  }
  return points;
}

export interface CirculationGrid {
  step: number; radius: number; cols: number; rows: number;
  points: Vector2D[]; floor: Uint8Array;
}
interface DoorCells { direct: number[]; swept: number[]; start: Vector2D | null }
interface GridCache { floorIds: number[]; blocked: WeakMap<Furniture,number[]>; doors: WeakMap<Opening,DoorCells> }
/** Work that depends only on the grid and one item or door. The recommendation search checks the same ones thousands of times. */
const gridCaches=new WeakMap<CirculationGrid,GridCache>();
function gridCache(grid: CirculationGrid): GridCache {
  let cache=gridCaches.get(grid);
  if(!cache) {
    const floorIds:number[]=[];
    for(let id=0;id<grid.floor.length;id++) if(grid.floor[id]) floorIds.push(id);
    gridCaches.set(grid,cache={floorIds,blocked:new WeakMap(),doors:new WeakMap()});
  }
  return cache;
}
/** Floor cells a person cannot stand on because of this item. */
function blockedCells(room: RoomLayout,grid: CirculationGrid,cache: GridCache,entry: PreparedFurniture): number[] {
  let cells=cache.blocked.get(entry.item);
  if(cells) return cells;
  cells=[];
  const {step,radius,cols,rows,points,floor}=grid,isNear=createBodyProximityCheck(entry.item,radius);
  const xs=entry.body.map(p=>p.x),zs=entry.body.map(p=>p.z);
  // One extra cell on every side keeps rounding from dropping a boundary cell.
  const minCol=Math.max(0,Math.floor((Math.min(...xs)-radius+room.width/2)/step)-1),maxCol=Math.min(cols-1,Math.floor((Math.max(...xs)+radius+room.width/2)/step)+1);
  const minRow=Math.max(0,Math.floor((Math.min(...zs)-radius+room.depth/2)/step)-1),maxRow=Math.min(rows-1,Math.floor((Math.max(...zs)+radius+room.depth/2)/step)+1);
  for(let row=minRow;row<=maxRow;row++) for(let col=minCol;col<=maxCol;col++) {
    const id=row*cols+col;
    if(floor[id]&&isNear(points[id])) cells.push(id);
  }
  cache.blocked.set(entry.item,cells);
  return cells;
}
/** Floor cells that can serve as the inside of a doorway, nearest first. */
function doorCells(room: RoomLayout,grid: CirculationGrid,cache: GridCache,door: Opening): DoorCells {
  let cells=cache.doors.get(door);
  if(cells) return cells;
  const {along,inward}=doorFrame(room,door),personRadius=MIN_PASSAGE_WIDTH/2,direct:[number,number][]=[],swept:[number,number][]=[];
  const start={x:door.position.x+inward.x*personRadius,z:door.position.z+inward.z*personRadius},startInside=demoFloorContains(room,start);
  const directLateral=Math.max(grid.step/2,door.dimensions.width/2-personRadius);
  for(const id of cache.floorIds) {
    const p=grid.points[id],dx=p.x-door.position.x,dz=p.z-door.position.z;
    const depth=dx*inward.x+dz*inward.z,lateral=Math.abs(dx*along.x+dz*along.z);
    if(depth<personRadius||depth>.8) continue;
    if(lateral<=directLateral) direct.push([depth+lateral,id]);
    // A scanned doorway can fall between grid columns. Connect its exact centre
    // to the grid with a swept 60 cm corridor instead of widening the doorway.
    if(startInside&&lateral<=door.dimensions.width/2&&!room.walls.some(wall=>segmentDistance(start,p,wall.start,wall.end)<personRadius-1e-6)) swept.push([depth+lateral,id]);
  }
  const nearest=(list:[number,number][])=>list.sort((a,b)=>a[0]-b[0]||a[1]-b[1]).map(([,id])=>id);
  cells={direct:nearest(direct),swept:nearest(swept),start:startInside?start:null};
  cache.doors.set(door,cells);
  return cells;
}
/** Reuse wall/floor erosion across all proposals for the same room. */
export function createCirculationGrid(room: RoomLayout, requestedStep?:number): CirculationGrid {
  // The grid is conservative by up to one cell on each side of a passage. Next to a scanned kitchen that margin decides
  // whether anything fits, so use the finest grid there instead of letting a few centimetres in the scan pick it.
  // The person radius remains 30 cm; fixed appliances are never moved to create a path.
  if(requestedStep===undefined&&room.furniture.some(item=>item.status!=='deleted'&&isFixtureFurniture(item))) return createCirculationGrid(room,.025);
  const step=requestedStep===undefined?Math.max(.15,room.width/100,room.depth/100):Math.max(requestedStep,room.width/200,room.depth/200);
  const radius=MIN_PASSAGE_WIDTH/2+step/Math.SQRT2;
  const cols=Math.ceil(room.width/step),rows=Math.ceil(room.depth/step),floor=new Uint8Array(cols*rows);
  const directions=Array.from({length:8},(_,i)=>({x:Math.cos(i*Math.PI/4)*radius,z:Math.sin(i*Math.PI/4)*radius}));
  const points=Array.from({length:floor.length},(_,id)=>({x:-room.width/2+(id%cols+.5)*step,z:-room.depth/2+(Math.floor(id/cols)+.5)*step}));
  for(let id=0;id<floor.length;id++) {
    const p=points[id];
    if(demoFloorContains(room,p)&&directions.every(d=>demoFloorContains(room,{x:p.x+d.x,z:p.z+d.z}))
      &&room.walls.every(wall=>pointSegmentDistance(p,wall.start,wall.end)>=radius)) floor[id]=1;
  }
  return {step,radius,cols,rows,points,floor};
}
/** Conservative person-radius grid, flood-filled from the entrance. */
export function validateCirculation(room: RoomLayout, grid?: CirculationGrid): LayoutValidation {
  const warnings: string[]=[],reasons: string[]=[];
  if(!Number.isFinite(room.width)||!Number.isFinite(room.depth)||room.width<=0||room.depth<=0) return {valid:false,reasons:['방 치수가 올바르지 않습니다.'],warnings,freeArea:0,reachableCount:0};
  if(!grid){
    const initial=createCirculationGrid(room),result=validateCirculation(room,initial);
    return result.valid||initial.step<=.05?result:validateCirculation(room,createCirculationGrid(room,.05));
  }
  const {step,radius,cols,rows,points,floor}=grid;
  const entries=room.furniture.filter(item=>item.status!=='deleted').map(prepareFurniture);
  const physical=entries.filter(entry=>placementPolicy(entry.item).installation!=='SUPPORT'&&!(placementPolicy(entry.item).installation==='WALL'&&(placementPolicy(entry.item).mountBottom??0)>=1.9)&&entry.type!=='rug'&&entry.type!=='curtain_blind'&&!entries.some(other=>supported(entry,other)&&['monitor','tv'].includes(entry.type)));
  const cache=gridCache(grid);
  const free=floor.slice(), visited=new Uint8Array(free.length);
  let freeCount=cache.floorIds.length;
  for(const entry of physical) for(const id of blockedCells(room,grid,cache,entry)) if(free[id]) {free[id]=0;freeCount--;}
  const flood=(start:number,marks:Uint8Array)=>{
    const queue=[start];marks[start]=1;
    for(let head=0;head<queue.length;head++) {
      const id=queue[head],x=id%cols;
      if(x>0&&free[id-1]&&!marks[id-1]) {marks[id-1]=1;queue.push(id-1);}
      if(x<cols-1&&free[id+1]&&!marks[id+1]) {marks[id+1]=1;queue.push(id+1);}
      if(id>=cols&&free[id-cols]&&!marks[id-cols]) {marks[id-cols]=1;queue.push(id-cols);}
      if(id+cols<free.length&&free[id+cols]&&!marks[id+cols]) {marks[id+cols]=1;queue.push(id+cols);}
    }
    return queue;
  };
  const doorStarts=room.doors.map(door=>{
    if(door.dimensions.width<MIN_PASSAGE_WIDTH) return -1;
    const {direct,swept,start}=doorCells(room,grid,cache,door);
    const nearest=direct.find(id=>free[id]);
    if(nearest!==undefined) return nearest;
    if(!start) return -1;
    const personRadius=MIN_PASSAGE_WIDTH/2;
    if(physical.some(entry=>distanceToBody(start,entry.item)<personRadius-1e-6)) return -1;
    return swept.find(id=>free[id]&&!physical.some(entry=>
      entry.body.some((corner,i)=>segmentDistance(start,points[id],corner,entry.body[(i+1)%entry.body.length])<personRadius-1e-6)))??-1;
  });
  if(doorStarts.length) {
    if(doorStarts.some(id=>id<0)) reasons.push('출입문 앞에 60 cm 통로를 확보하지 못했습니다.');
    if(doorStarts[0]>=0) flood(doorStarts[0],visited);
    if(doorStarts.some(id=>id>=0&&!visited[id])) reasons.push('출입문 사이의 이동 통로가 연결되지 않습니다.');
  } else {
    warnings.push('문 정보가 없어 출입문 연결·개폐는 확인하지 못했습니다.');
    const seen=new Uint8Array(free.length);let largest:number[]=[];
    for(let id=0;id<free.length;id++) if(free[id]&&!seen[id]) {const component=flood(id,seen);if(component.length>largest.length) largest=component;}
    largest.forEach(id=>visited[id]=1);
  }
  const reachable=(p:Vector2D)=>{
    const x=Math.floor((p.x+room.width/2)/step),z=Math.floor((p.z+room.depth/2)/step);
    return x>=0&&x<cols&&z>=0&&z<rows&&visited[z*cols+x]===1;
  };
  let reachableCount=0;
  for(const entry of physical) {
    if(entry.type==='upper_cabinet'&&placementPolicy(entry.item).installation==='WALL')continue;
    let frontExtension=0;
    if(['sink','stove'].includes(entry.type)) {
      // Built-in bowls/hobs are used from the counter front, not from inside its deeper footprint.
      const front=resolveFurnitureLocalFootprint(entry.item).maxZ;
      for(const counter of physical.filter(other=>other.type==='base_cabinet'&&Math.cos(other.item.rotationY-entry.item.rotationY)>.99&&entry.body.every(p=>distanceToBody(p,other.item)<=.03))) {
        frontExtension=Math.max(frontExtension,...counter.body.map(p=>localPoint(entry.item,p).z-front));
      }
    }
    let targets=accessPoints(entry,radius+step+frontExtension);
    if(entry.type==='desk') {
      const chairs=physical.filter(other=>other.type==='desk_chair'&&supported(other,entry));
      targets=targets.concat(chairs.flatMap(chair=>accessPoints(chair,radius+step)));
    }
    if(targets.some(reachable)) reachableCount++;
    else reasons.push(`${entry.item.name}: 사용 위치까지 통로가 연결되지 않습니다.`);
  }
  if(!freeCount) reasons.push('60 cm 통로를 확보할 수 있는 공간이 없습니다.');
  return {valid:reasons.length===0,reasons,warnings,freeArea:freeCount*step*step,reachableCount};
}
/** Walkway problems the scanned fixtures and appliances already cause on their own. A recommendation cannot solve them. */
export function existingCirculationReasons(room: RoomLayout, grid?: CirculationGrid): ReadonlySet<string> {
  const fixtures=room.furniture.filter(item=>item.status!=='deleted'&&isFixtureFurniture(item));
  return new Set(fixtures.length?validateCirculation({...room,furniture:fixtures},grid).reasons:[]);
}
export function validateRecommendationLayout(room: RoomLayout, grid?: CirculationGrid, existing=existingCirculationReasons(room,grid)): LayoutValidation {
  const check=createPlacementCheck(room,room.furniture),placed:PreparedFurniture[]=[],reasons:string[]=[];
  const installations=resolveFurnitureInstallations(room,room.furniture);
  for(const item of room.furniture.filter(item=>item.status!=='deleted')) {
    const installation=installations.get(item.id);if(!installation?.valid&&!isFixtureFurniture(item))reasons.push(`${item.name}: ${installation?.reason??'설치 조건을 확인해 주세요.'}`);
    const entry=prepareFurniture(item);
    if(!isFixtureFurniture(item))for (const window of blockedWindows(room,entry)) reasons.push(`${item.name}: ${window.label} 앞의 채광 공간을 가립니다.`);
    if(!check(entry,placed)) reasons.push(`${item.name}: 본체 충돌·경계·문 또는 수납 개폐 공간을 확인해 주세요.`);
    placed.push(entry);
  }
  const highlights=demoOverlapHighlights(room);
  const fixtureIds=new Set(room.furniture.filter(isFixtureFurniture).map(item=>item.id));
  if(highlights.findings.some(finding=>finding.type==='DOOR_CLEARANCE'&&!fixtureIds.has(finding.furnitureId))) reasons.push('문이 열리는 공간을 가구가 막고 있습니다.');
  const circulation=validateCirculation(room,grid);
  const already=circulation.reasons.filter(reason=>existing.has(reason)),added=circulation.reasons.filter(reason=>!existing.has(reason));
  const warnings=[...circulation.warnings,...already.map(reason=>`원래 설비·가전 배치 때문에 남는 문제 · ${reason}`)];
  if(room.windows.some(window=>window.sillHeight==null)) warnings.push('창턱 높이가 없는 창은 화면의 추정 높이를 사용했습니다. 창문 개폐 방식은 미확인입니다.');
  if(room.doors.some(door=>demoDoorSwing(room,door).length<3)) warnings.push('문과 벽의 연결 정보가 부족해 일부 문 개폐 영역을 확인하지 못했습니다.');
  if([...highlights.status.values()].includes('warning')) warnings.push('일부 권장 접근 공간은 주의가 필요합니다.');
  return {...circulation,valid:reasons.length===0&&added.length===0,reasons:[...reasons,...added],warnings};
}
