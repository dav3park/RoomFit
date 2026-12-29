import {renderToStaticMarkup} from 'react-dom/server';
import {describe,expect,it,vi} from 'vitest';
import RecommendationAlternatives from '../RecommendationAlternatives';
import type {RecommendationAlternative} from '../../recommendation/alternatives';

const desk={id:'remove-desk',kind:'remove',title:'책상 빼기',description:'폭 125cm 책상만 빼고 나머지는 유지해요.',action:'빼고 보기',proposals:[{},{}]} as unknown as RecommendationAlternative;
const render=(alternatives:RecommendationAlternative[],searching:boolean)=>renderToStaticMarkup(<RecommendationAlternatives empty={false} alternatives={alternatives} searching={searching} reasons={['옷장: 자리가 없습니다.']} onChoose={vi.fn()} onStop={vi.fn()} />);
describe('recommendation alternatives',()=>{
  it('names each change and how many designs it gives',()=>{
    const markup=render([desk],true);
    expect(markup).toContain('책상 빼기');expect(markup).toContain('디자인 2개');expect(markup).toContain('빼고 보기');expect(markup).toContain('그만 찾기');expect(markup).toContain('옷장: 자리가 없습니다.');
  });
  it('separates still searching from nothing found',()=>{
    expect(render([],true)).toContain('찾고 있어요');
    const done=render([],false);expect(done).toContain('조건을 바꿔도 되는 배치를 찾지 못했어요');expect(done).not.toContain('그만 찾기');
  });
});
