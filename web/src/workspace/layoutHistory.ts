/** Undo and redo over immutable snapshots. It lives in memory only: a reload starts with an empty history. */
export interface LayoutHistory<T> { past: readonly T[]; future: readonly T[]; group: string | null; at: number }
export const MAX_HISTORY=50;
/** Repeated small steps, such as holding an arrow key, become one undo step. */
export const GROUP_WINDOW_MS=800;

export function emptyHistory<T>(): LayoutHistory<T> { return {past:[],future:[],group:null,at:0}; }

export function recordChange<T>(history: LayoutHistory<T>,previous: T,group: string | null=null,now=Date.now()): LayoutHistory<T> {
  const sameGroup=group!==null&&group===history.group&&now-history.at<=GROUP_WINDOW_MS&&history.past.length>0;
  return {past:sameGroup?history.past:[...history.past,previous].slice(-MAX_HISTORY),future:[],group,at:now};
}
export function undoChange<T>(history: LayoutHistory<T>,current: T): {history: LayoutHistory<T>; value: T} | null {
  if(!history.past.length) return null;
  return {value:history.past[history.past.length-1],history:{past:history.past.slice(0,-1),future:[current,...history.future],group:null,at:0}};
}
export function redoChange<T>(history: LayoutHistory<T>,current: T): {history: LayoutHistory<T>; value: T} | null {
  if(!history.future.length) return null;
  return {value:history.future[0],history:{past:[...history.past,current],future:history.future.slice(1),group:null,at:0}};
}
/** Cmd/Ctrl+Z, Shift+Cmd/Ctrl+Z and Ctrl+Y. The physical key is used so it also works with a Korean keyboard. */
export function historyShortcut(event: Pick<KeyboardEvent,'code'|'metaKey'|'ctrlKey'|'shiftKey'|'altKey'>): 'undo' | 'redo' | null {
  if(!(event.metaKey||event.ctrlKey)||event.altKey) return null;
  if(event.code==='KeyZ') return event.shiftKey?'redo':'undo';
  return event.code==='KeyY'&&event.ctrlKey&&!event.shiftKey?'redo':null;
}
