import {describe,expect,it} from 'vitest';
import {copyRoom} from '../workspace/furnitureEditing';
import {SAMPLE_ROOMS} from '../workspace/sampleRooms';
import {generateRecommendations,type RecommendationOptions,type RecommendationStyle} from './engine';
import {recentProductIds,rememberShown} from './recentProducts';
import {validateRecommendationLayout} from './layoutValidation';

const room=copyRoom(SAMPLE_ROOMS[0]);
const options=(style:RecommendationStyle,extra:Partial<RecommendationOptions>={}):RecommendationOptions=>({purpose:'휴식',style,palette:'auto',mode:'new',keepTypes:false,keepSizes:false,...extra});
const products=(proposal:{room:typeof room})=>proposal.room.furniture.map(item=>item.productId!);
/** How much of each first proposal was already on screen in the run before it. */
function repeated(style:RecommendationStyle,avoid:boolean,runs=3) {
  let shown:ReturnType<typeof rememberShown>|null=null,total=0,matched=0;
  for(let run=0;run<runs;run++) {
    const asked=options(style);
    const {proposals,messages}=generateRecommendations(room,{...asked,seed:300+run*17,recentProductIds:avoid?recentProductIds(shown,room,asked):undefined});
    expect(proposals.length).toBeGreaterThan(0);
    for(const proposal of proposals)expect(validateRecommendationLayout(proposal.room).valid).toBe(true);
    const ids=products(proposals[0]);
    if(shown){total+=ids.filter(id=>shown!.productIds.includes(id)).length/ids.length;matched+=proposals[0].matchedStyle/ids.length;
      const borrowed=proposals.some(proposal=>proposal.validation.warnings.some(warning=>warning.includes('비슷한')));
      expect(messages.some(message=>message.includes('비슷한 스타일'))).toBe(borrowed);}
    shown=rememberShown(room,asked,proposals);
  }
  return {repeated:total/(runs-1),matched:matched/(runs-1)};
}
describe('asking for another recommendation',()=>{
  it.each(['classic','midcentury'] as const)('stops showing the same %s products again',style=>{
    expect(repeated(style,false).repeated).toBeGreaterThan(.7);
    const next=repeated(style,true);
    expect(next.repeated).toBeLessThan(.5);
    expect(next.matched).toBeGreaterThan(.45);
  });
  it('uses unseen products of the chosen style before those of a similar one',()=>{
    expect(repeated('modern',true).matched).toBeGreaterThan(.8);
  });
  it('leaves a first recommendation as it was',()=>{
    const first=generateRecommendations(room,options('classic',{seed:7}));
    expect(generateRecommendations(room,options('classic',{seed:7,recentProductIds:[]}))).toEqual(first);
    expect(first.messages.join()).not.toContain('비슷한');
  });
  it('never leaves the chosen style when only that style was asked for',()=>{
    const strict=options('classic',{seed:5,constraints:{counts:{bed:1,desk:1},excludedTypes:[],keepIds:[],strictStyle:true}});
    const first=generateRecommendations(room,strict).proposals;
    expect(first.length).toBeGreaterThan(0);
    const second=generateRecommendations(room,{...strict,recentProductIds:first.flatMap(products)}).proposals;
    expect(second.length).toBeGreaterThan(0);
    for(const proposal of second)for(const item of proposal.room.furniture)expect(item.styleTags).toContain('classic');
  });
  it('only avoids products while the room and conditions stay the same',()=>{
    const asked=options('classic'),shown=rememberShown(room,asked,generateRecommendations(room,{...asked,seed:3}).proposals);
    expect(shown.productIds.length).toBeGreaterThan(0);
    expect(recentProductIds(shown,room,{...asked})).toEqual(shown.productIds);
    expect(recentProductIds(shown,room,options('modern'))).toBeUndefined();
    expect(recentProductIds(shown,{...room,id:'another-room'},asked)).toBeUndefined();
    expect(recentProductIds(null,room,asked)).toBeUndefined();
  });
});
