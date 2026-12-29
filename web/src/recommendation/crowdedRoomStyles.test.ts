import {expect,it,vi} from 'vitest';
import current from './currentUpload.fixture.json';
import {apiClient} from '../api/client';
import {getRecentUploadedRooms} from '../api/rooms';
import {generateRecommendations} from './engine';
import {furnitureType,validateRecommendationLayout} from './layoutValidation';

// The most crowded scan: six pieces of furniture plus a kitchen in 4.8 x 3.5 m. These two styles have the bulkiest products.
it.each(['modern','midcentury'] as const)('keeps every item in the most crowded scan for %s',async style=>{
  const request=vi.spyOn(apiClient,'get').mockResolvedValue({data:{success:true,data:[current]}});
  const room=(await getRecentUploadedRooms())[0].layout;request.mockRestore();
  const result=generateRecommendations(room,{purpose:'휴식',style,palette:'auto',mode:'new',keepTypes:true,keepSizes:false,seed:7});
  expect(result.proposals.length,JSON.stringify(result.messages)).toBeGreaterThan(0);
  for(const {room:next} of result.proposals) {
    expect(next.furniture.map(furnitureType).sort()).toEqual(room.furniture.map(furnitureType).sort());
    expect(validateRecommendationLayout(next).valid).toBe(true);
  }
});
