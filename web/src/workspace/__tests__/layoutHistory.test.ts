import {describe,expect,it} from 'vitest';
import {GROUP_WINDOW_MS,MAX_HISTORY,emptyHistory,historyShortcut,recordChange,redoChange,undoChange} from '../layoutHistory';

describe('layout history',()=>{
  it('walks back and forward through every change',()=>{
    let history=recordChange(recordChange(emptyHistory<string>(),'a'),'b');
    const first=undoChange(history,'c')!;expect(first.value).toBe('b');
    const second=undoChange(first.history,first.value)!;expect(second.value).toBe('a');
    expect(undoChange(second.history,second.value)).toBeNull();
    const forward=redoChange(second.history,second.value)!;expect(forward.value).toBe('b');
    history=redoChange(forward.history,forward.value)!.history;
    expect(history.past).toEqual(['a','b']);expect(redoChange(history,'c')).toBeNull();
  });
  it('drops the redo steps once something new is changed',()=>{
    const undone=undoChange(recordChange(emptyHistory<string>(),'a'),'b')!;
    expect(recordChange(undone.history,'a').future).toEqual([]);
  });
  it('joins quick repeats of the same edit but not other items or slow repeats',()=>{
    const start=recordChange(emptyHistory<string>(),'a','move:bed',1000);
    expect(recordChange(start,'b','move:bed',1000+GROUP_WINDOW_MS).past).toEqual(['a']);
    expect(recordChange(start,'b','move:desk',1100).past).toEqual(['a','b']);
    expect(recordChange(start,'b','move:bed',1001+GROUP_WINDOW_MS).past).toEqual(['a','b']);
    expect(recordChange(recordChange(emptyHistory<string>(),'a'),'b').past).toEqual(['a','b']);
  });
  it('keeps a new edit separate after an undo',()=>{
    const undone=undoChange(recordChange(recordChange(emptyHistory<string>(),'a',null,1),'b','move:bed',2),'c')!;
    expect(recordChange(undone.history,'b','move:bed',3).past).toEqual(['a','b']);
  });
  it('limits how many steps are kept',()=>{
    let history=emptyHistory<number>();
    for(let i=0;i<MAX_HISTORY+5;i++) history=recordChange(history,i);
    expect(history.past).toHaveLength(MAX_HISTORY);expect(history.past[0]).toBe(5);
  });
  it('reads the shortcuts by key position',()=>{
    const key={code:'KeyZ',metaKey:true,ctrlKey:false,shiftKey:false,altKey:false};
    expect(historyShortcut(key)).toBe('undo');expect(historyShortcut({...key,shiftKey:true})).toBe('redo');
    expect(historyShortcut({...key,code:'KeyY',metaKey:false,ctrlKey:true})).toBe('redo');
    expect(historyShortcut({...key,metaKey:false})).toBeNull();expect(historyShortcut({...key,altKey:true})).toBeNull();
  });
});
