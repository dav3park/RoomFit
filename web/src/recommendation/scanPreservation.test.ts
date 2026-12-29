import {expect,it,vi} from 'vitest';
import crowded from './currentUpload.fixture.json';
import withFixtures from './uploadedRoomWithFixtures.fixture.json';
import {apiClient} from '../api/client';
import {getRecentUploadedRooms,toRoomUploadRequest} from '../api/rooms';
import {measuredWallDrawings,wallOutwardNormals} from '../components/room/occludingWalls';
import {isFixtureFurniture} from '../config/fixtureType';
import {computeLocalValidationIssues} from '../geometry/liveValidation';
import type {Furniture,RoomLayout} from '../types';
import {generateRecommendations,type RecommendationOptions} from './engine';
import {createPlacementCheck,furnitureType,prepareFurniture,validateRecommendationLayout} from './layoutValidation';

type Raw={room:{width:number;depth:number};furniture:{id:string;type:string;position:{x:number;z:number}}[];
  importWarnings:{code:string;furnitureType:string|null;originalPosition:{x:number;z:number}|null;normalizedPosition:{x:number;z:number}|null}[]};
/** These fixtures were stored by the server that still moved furniture. Its warnings hold where each item was scanned. */
function asScanned(stored:unknown):Raw {
  const raw=structuredClone(stored) as Raw;
  for(const warning of raw.importWarnings) if(warning.originalPosition&&warning.normalizedPosition) {
    const to=warning.normalizedPosition;
    raw.furniture.find(item=>item.type===warning.furnitureType&&item.position.x===to.x&&item.position.z===to.z)!.position=warning.originalPosition;
  }
  return raw;
}
async function load(raw:Raw):Promise<RoomLayout> {
  const request=vi.spyOn(apiClient,'get').mockResolvedValue({data:{success:true,data:[raw]}});
  try{return (await getRecentUploadedRooms())[0].layout;}finally{request.mockRestore();}
}
const scans={withFixtures:asScanned(withFixtures),crowded:asScanned(crowded)};
const names=['withFixtures','crowded'] as const;
const options:RecommendationOptions={purpose:'휴식',style:'natural',palette:'auto',mode:'new',keepTypes:true,keepSizes:false,seed:92};

it.each(names)('shows every item of %s exactly where it was scanned, with nothing marked as wrong',async name=>{
  const raw=scans[name],room=await load(raw);
  expect(room.furniture).toHaveLength(raw.furniture.length);
  for(const item of raw.furniture) {
    const shown=room.furniture.find(other=>other.id===item.id)!;
    expect(shown.position.x+room.width/2).toBeCloseTo(item.position.x,9);
    expect(shown.position.z+room.depth/2).toBeCloseTo(item.position.z,9);
  }
  expect(computeLocalValidationIssues(room.furniture,room,'render').filter(issue=>issue.severity==='ERROR')).toEqual([]);
});

it.each(names)('still recommends for %s when nothing was moved',async name=>{
  const room=await load(scans[name]),result=generateRecommendations(room,options);
  expect(result.proposals.length,JSON.stringify(result.messages)).toBeGreaterThanOrEqual(2);
  for(const {room:next} of result.proposals) {
    expect(next.furniture.map(furnitureType).sort()).toEqual(room.furniture.map(furnitureType).sort());
    for(const item of room.furniture.filter(isFixtureFurniture)) expect(next.furniture.find(other=>other.id===item.id)).toEqual(item);
  }
},30_000);

it('recommends around appliances that the scan has overlapping and outside the room, without touching them',async()=>{
  const raw=structuredClone(scans.withFixtures),fridge=raw.furniture.find(item=>item.type==='refrigerator')!;
  fridge.position.z+=.06;
  raw.furniture.push({...structuredClone(fridge),id:'washer',type:'washer_dryer',position:{x:fridge.position.x+.3,z:fridge.position.z}});
  const room=await load(raw);
  const marked=computeLocalValidationIssues(room.furniture,room,'render').filter(issue=>issue.severity==='ERROR').map(issue=>issue.type);
  expect(marked).toContain('BODY_COLLISION');expect(marked).toContain('OUT_OF_BOUNDS');

  const appliances={...room,furniture:room.furniture.filter(isFixtureFurniture)};
  expect(validateRecommendationLayout(appliances).valid).toBe(true);
  const result=generateRecommendations(room,{...options,keepTypes:false});
  expect(result.proposals.length,JSON.stringify(result.messages)).toBeGreaterThan(0);
  for(const {room:next} of result.proposals) for(const item of appliances.furniture) expect(next.furniture.find(other=>other.id===item.id)).toEqual(item);

  const refrigerator=appliances.furniture.find(item=>item.id===fridge.id)!;
  const chair:Furniture={...room.furniture.find(item=>item.sourceType==='desk_chair')!,position:{...refrigerator.position}};
  expect(createPlacementCheck(room)(prepareFurniture(chair),appliances.furniture.map(prepareFurniture))).toBe(false);
},30_000);

it('treats a scanned wall line as the inner face and draws its thickness outside the room',async()=>{
  const room=await load(scans.withFixtures);
  expect(room.walls.every(wall=>wall.lineIsInnerFace)).toBe(true);
  expect(toRoomUploadRequest(room).walls.every(wall=>wall.thickness===0)).toBe(true);

  const facings=wallOutwardNormals(room),drawings=measuredWallDrawings(room,facings);
  for(const wall of room.walls) {
    const {outward}=facings.find(item=>item.id===wall.id)!,{shift}=drawings.get(wall.id)!;
    expect(shift.x*outward.x+shift.z*outward.z).toBeCloseTo(wall.thickness!/2,9);
  }
  // L자 방: 바깥 모서리 5개는 양쪽 벽을 늘려 메우고, 안으로 꺾인 모서리 1개는 그대로 둔다.
  const extended=[...drawings.values()].flatMap(item=>[item.extendStart,item.extendEnd]);
  expect(extended.filter(length=>length>0)).toHaveLength(10);expect(extended.filter(length=>length===0)).toHaveLength(2);
});

it('leaves walls with a real thickness as centre lines',async()=>{
  const raw=structuredClone(scans.withFixtures) as Raw&{walls:{thickness:number}[]};
  raw.walls.forEach(wall=>{wall.thickness=.1;});
  const room=await load(raw);
  expect(room.walls.some(wall=>wall.lineIsInnerFace)).toBe(false);
  expect(measuredWallDrawings(room,wallOutwardNormals(room)).size).toBe(0);
  expect(toRoomUploadRequest(room).walls.every(wall=>wall.thickness===.1)).toBe(true);
});
