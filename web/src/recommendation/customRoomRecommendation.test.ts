import {describe,expect,it} from 'vitest';
import {createCustomRoom} from '../config/customRoom';
import type {OpeningForm} from '../config/wallOpenings';
import {obbOverlap} from '../geometry/obb';
import {demoDoorSwing} from '../pages/demoPlacement';
import {generateRecommendations} from './engine';
import {blockedWindows,prepareFurniture,validateRecommendationLayout} from './layoutValidation';

const door:OpeningForm={id:'door-1',type:'door',wall:'south',start:'0.2',width:'0.8'};
const window:OpeningForm={id:'window-1',type:'window',wall:'north',start:'',width:'1.4'};
const rooms:[string,string,string,OpeningForm[]][]=[
  ['a small studio','3','4.5',[door,window]],
  ['a door on the long wall and a balcony window','3.6','5',[{...door,wall:'west',start:'3.8'},{...window,fullHeight:true}]],
  ['an entrance and a bathroom door','4','5',[door,{...door,id:'door-2',wall:'east',start:'3.5',width:'0.7'},window]],
];
describe('recommendations for a hand-made room',()=>{
  it.each(rooms)('keeps the doors and windows of %s clear',(_name,width,depth,openings)=>{
    const made=createCustomRoom({name:'방',width,depth,openings});
    if(!made.success)throw new Error(JSON.stringify(made.errors));
    const {proposals}=generateRecommendations(made.room.layout,{purpose:'휴식',style:'modern',palette:'auto',mode:'new',keepTypes:false,keepSizes:false,seed:41});
    expect(proposals.length).toBeGreaterThan(0);
    for(const {room} of proposals){
      expect(validateRecommendationLayout(room).valid).toBe(true);
      const placed=room.furniture.map(prepareFurniture);
      expect(placed.length).toBeGreaterThan(0);
      for(const entry of placed){
        if(entry.type!=='rug')for(const item of room.doors)expect(obbOverlap(demoDoorSwing(room,item),entry.body),entry.item.name).toBe(false);
        if(entry.type!=='curtain_blind')expect(blockedWindows(room,entry,placed),entry.item.name).toEqual([]);
      }
    }
  });
});
