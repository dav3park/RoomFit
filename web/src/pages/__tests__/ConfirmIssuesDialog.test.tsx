import {renderToStaticMarkup} from 'react-dom/server';
import {describe,it,expect,vi} from 'vitest';
import ConfirmIssuesDialog from '../ConfirmIssuesDialog';
import type {DemoValidationReport} from '../demoValidation';

const report:DemoValidationReport={errors:1,warnings:2,items:[
  {key:'pair',kind:'collision',severity:'ERROR',furniture:[{id:'a',label:'침대'},{id:'b',label:'책장'}],messages:['두 가구의 본체가 겹칩니다.']},
  {key:'w1',kind:'access',severity:'WARNING',furniture:[{id:'c',label:'협탁'}],messages:['협탁 전면 접근 공간이 가려져 있습니다.']},
  {key:'w2',kind:'access',severity:'WARNING',furniture:[{id:'d',label:'의자'}],messages:['의자 전면 접근 공간이 가려져 있습니다.']},
]};
const render=(value=report)=>renderToStaticMarkup(<ConfirmIssuesDialog report={value} onFix={vi.fn()} onShow={vi.fn()} onContinue={vi.fn()} />);

describe('confirm issues dialog',()=>{
  it('lists the problems to fix and only counts the warnings',()=>{
    const markup=render();
    expect(markup).toContain('role="dialog"');expect(markup).toContain('aria-modal="true"');
    expect(markup).toContain('확인할 문제가 1개 있어요');expect(markup).toContain('침대 · 책장');expect(markup).toContain('두 가구의 본체가 겹칩니다.');
    expect(markup).toContain('좁은 곳도 2개');expect(markup).not.toContain('협탁 전면');
  });
  it('warns without blocking: both going back and continuing are offered',()=>{
    const markup=render();
    expect(markup).toContain('그대로 진행');expect(markup).toContain('고치러 가기');expect(markup).not.toContain('disabled');
  });
  it('leaves out the warning line when there are none',()=>{
    expect(render({...report,warnings:0,items:report.items.slice(0,1)})).not.toContain('좁은 곳도');
  });
});
