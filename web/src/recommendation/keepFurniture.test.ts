import {describe,expect,it,vi} from 'vitest';
import studio from './uploadedRoom.fixture.json';
import withFixtures from './uploadedRoomWithFixtures.fixture.json';
import current from './currentUpload.fixture.json';
import {apiClient} from '../api/client';
import {getRecentUploadedRooms} from '../api/rooms';
import {isFixtureFurniture} from '../config/fixtureType';
import {buildDemoValidationReport} from '../pages/demoValidation';
import type {RoomLayout} from '../types';
import {findAlternatives} from './alternatives';
import {generateRecommendations,type RecommendationOptions} from './engine';
import {furnitureType,validateRecommendationLayout} from './layoutValidation';

async function upload(raw:unknown) {
  const request=vi.spyOn(apiClient,'get').mockResolvedValue({data:{success:true,data:[raw]}});
  try{return (await getRecentUploadedRooms())[0].layout;}finally{request.mockRestore();}
}
const rooms={studio:async()=>studio as unknown as RoomLayout,withFixtures:()=>upload(withFixtures),current:()=>upload(current)};
// The same choices the recommendation menu starts with.
const options:RecommendationOptions={purpose:'휴식',style:'natural',palette:'auto',mode:'new',keepTypes:true,keepSizes:false,seed:92};
const types=(room:RoomLayout)=>room.furniture.map(furnitureType).sort();

describe('scanned rooms that keep their furniture',()=>{
  it.each([['studio',2],['withFixtures',2],['current',1]] as const)('recommends for %s without dropping any type or count',async(name,atLeast)=>{
    const room=await rooms[name](),before=structuredClone(room),result=generateRecommendations(room,options);
    expect(result.proposals.length,JSON.stringify(result.messages)).toBeGreaterThanOrEqual(atLeast);
    for(const {room:next} of result.proposals) {
      expect(types(next)).toEqual(types(room));
      expect(validateRecommendationLayout(next).valid).toBe(true);
      expect(buildDemoValidationReport(next).errors).toBe(0);
      for(const item of room.furniture.filter(isFixtureFurniture)) expect(next.furniture.find(other=>other.id===item.id)).toEqual(item);
    }
    expect(room).toEqual(before);
  });
});
describe('alternatives when nothing fits',()=>{
  const strict={...options,keepSizes:true};
  it('offers only changes that were solved, and says which furniture is left out',async()=>{
    const room=await rooms.studio(),before=structuredClone(room);
    expect(generateRecommendations(room,strict).proposals).toHaveLength(0);
    const found=[...findAlternatives(room,strict)];
    expect(found.map(item=>item.kind)).toEqual(['sizes','types','remove','remove']);
    for(const alternative of found) {
      expect(alternative.proposals.length).toBeGreaterThan(0);
      for(const proposal of alternative.proposals) expect(validateRecommendationLayout(proposal.room).valid).toBe(true);
    }
    for(const alternative of found.filter(item=>item.kind==='remove')) {
      const removed=room.furniture.find(item=>alternative.id===`remove-${item.id}`)!;
      expect(alternative.title).toBe(`${removed.name} 빼기`);
      for(const proposal of alternative.proposals) expect(types(proposal.room)).toEqual(types({...room,furniture:room.furniture.filter(item=>item!==removed)}));
    }
    expect(room).toEqual(before);
  });
  it('offers a new furnishing for a room that only has a built-in kitchen',async()=>{
    const scanned=await rooms.withFixtures(),room={...scanned,furniture:scanned.furniture.filter(isFixtureFurniture)};
    expect(generateRecommendations(room,options)).toMatchObject({proposals:[],noFit:'empty'});
    expect([...findAlternatives(room,options)].map(item=>item.kind)).toEqual(['types']);
  });
  it('never suggests removing locked furniture and stays out of consultation requests',async()=>{
    const room=await rooms.studio(),locked={...room,furniture:room.furniture.map(item=>({...item,recommendationLocked:true}))};
    expect([...findAlternatives(locked,strict)].filter(item=>item.kind==='remove')).toEqual([]);
    expect([...findAlternatives(room,{...options,keepTypes:false,constraints:{counts:{bed:9},excludedTypes:[],keepIds:[],strictStyle:false}})]).toEqual([]);
  });
});
