import {isAxiosError} from 'axios';
import {WorkspaceConflictError,workspaceDraftApi,type WorkspaceDraft,type WorkspaceDraftApi} from '../api/workspaceDraft';
import type {RoomLayout} from '../types';

/**
 * Keeps a room's workspace draft on the server, with the browser copy as a backup.
 *
 * Every edit goes to the browser first, then to the server shortly after. The server only accepts an edit based on its
 * latest version, so two devices can never silently overwrite each other: the user picks one (`conflict`).
 */
/** `offline`: only in this browser. `unsaved`: nowhere, the browser storage is full too. */
export type WorkspaceSaveState='saved'|'saving'|'offline'|'unsaved'|'conflict';
export interface WorkspaceConflict {local:RoomLayout;server:WorkspaceDraft&{layout:RoomLayout}}

type SyncStorage=Pick<Storage,'getItem'|'setItem'>;
interface Options {
  storage?:SyncStorage;api?:WorkspaceDraftApi;
  onState?(state:WorkspaceSaveState):void;
  onConflict?(conflict:WorkspaceConflict):void;
}
/** `version`: the server version this browser's draft was made from. `dirty`: it has edits the server does not have. */
interface SyncRecord {version:number;dirty:boolean}

const SAVE_DELAY_MS=800;
const RETRY_DELAY_MS=10_000;
const draftKey=(id:string)=>`roomfit:workspaceDraft:${id}`;
const syncKey=(id:string)=>`roomfit:workspaceSync:${id}`;

export function readBrowserDraft(id:string,storage:Pick<Storage,'getItem'>=localStorage):RoomLayout|null {
  const draft=readJson(storage.getItem(draftKey(id))) as RoomLayout|null;
  return isDraftOf(id,draft)?draft:null;
}
function isDraftOf(id:string,draft:RoomLayout|null):draft is RoomLayout {
  return draft?.id===id&&Array.isArray(draft.furniture)&&Array.isArray(draft.walls);
}
function readJson(raw:string|null):unknown {
  try{return raw?JSON.parse(raw):null;}catch{return null;}
}
/** Drafts made before server saving existed have no record; they may hold work the server has never seen. */
function readRecord(id:string,storage:SyncStorage):SyncRecord {
  const record=readJson(storage.getItem(syncKey(id))) as SyncRecord|null;
  return record&&Number.isInteger(record.version)&&typeof record.dirty==='boolean'?record:{version:0,dirty:true};
}
/** The server returns a layout exactly as it was sent, so the texts are equal after a round trip. */
const sameLayout=(a:RoomLayout,b:RoomLayout)=>JSON.stringify(a)===JSON.stringify(b);
/** A refused request (the room is gone, say) fails the same way again; the next edit still tries once. */
const worthRetrying=(error:unknown)=>!isAxiosError(error)||!error.response||error.response.status>=500||error.response.status===429;

export class WorkspaceSync {
  private readonly storage:SyncStorage;
  private readonly api:WorkspaceDraftApi;
  private readonly options:Options;
  private readonly id:string;
  private readonly roomId:number;
  /** In memory on purpose: another tab writes the same browser storage, and its version must not become ours. */
  private version=0;
  /** What the server has at `version`, once known. */
  private synced:RoomLayout|null=null;
  private pending:RoomLayout|null=null;
  /** Sent without an answer, so the server may or may not have it. */
  private unanswered:RoomLayout|null=null;
  private running:Promise<boolean>|null=null;
  private timer:ReturnType<typeof setTimeout>|undefined;
  private conflict:WorkspaceConflict|null=null;
  private closed=false;
  private inBrowser=true;

  constructor(id:string,roomId:number,options:Options={}){
    this.id=id;this.roomId=roomId;this.options=options;
    this.storage=options.storage??localStorage;this.api=options.api??workspaceDraftApi;
  }

  /** The draft to open, or null when this room was never edited. Throws only when there is nothing safe to show. */
  async open():Promise<RoomLayout|null> {
    const local=readBrowserDraft(this.id,this.storage),record=readRecord(this.id,this.storage);
    this.version=local?record.version:0;
    let draft:WorkspaceDraft;
    try{draft=await this.api.read(this.roomId);}
    catch(error){
      // Without a browser copy, opening the original room would hide edits that do exist on the server.
      if(!local)throw error;
      if(record.dirty)this.pending=local;
      this.failed(error);
      return local;
    }
    const server=isDraftOf(this.id,draft.layout)?{...draft,layout:draft.layout}:null;
    if(!local)return server?this.adopt(server):null;
    if(!server){this.version=draft.version;this.pending=local;this.schedule(0);return local;}
    if(!record.dirty||sameLayout(local,server.layout))return this.adopt(server);
    if(record.version===server.version){this.pending=local;this.schedule(0);return local;}
    this.reportConflict({local,server});
    return local;
  }

  /** Continues from what `open` left in this browser, for a page that already has the layout. */
  resume():void {this.version=readRecord(this.id,this.storage).version;}

  /** Saves in this browser now and on the server shortly after. */
  save(layout:RoomLayout):void {
    // Leaving without an edit must not make a new version: it would conflict with a device that is editing.
    if(!this.pending&&this.synced&&sameLayout(layout,this.synced))return;
    this.store(layout);
    if(this.conflict){this.conflict={...this.conflict,local:layout};return;}
    this.report('saving');this.schedule(SAVE_DELAY_MS);
  }

  /** Saves right away, even without an edit, and resolves to whether the server took it. */
  async saveNow(layout:RoomLayout):Promise<WorkspaceSaveState> {
    this.store(layout);
    if(await this.flush())return 'saved';
    return this.conflict?'conflict':this.inBrowser?'offline':'unsaved';
  }

  /** Sends what is waiting right away. Resolves to whether the server now has everything. */
  async flush():Promise<boolean> {
    clearTimeout(this.timer);
    while(this.pending&&!this.conflict){
      this.running??=this.send(this.pending).finally(()=>{this.running=null;});
      if(!await this.running)return false;
    }
    return !this.pending;
  }

  /** Ends a conflict with the copy the user picked and returns it. */
  resolve(choice:'local'|'server'):RoomLayout|null {
    const conflict=this.conflict;
    if(!conflict)return null;
    this.conflict=null;
    if(choice==='server')return this.adopt(conflict.server);
    this.version=conflict.server.version;
    this.save(conflict.local);
    return conflict.local;
  }

  /** Stops timers. Unsent edits stay in the browser and are sent when the room is opened again. */
  close():void {this.closed=true;clearTimeout(this.timer);}

  private adopt(server:WorkspaceDraft&{layout:RoomLayout}):RoomLayout {
    this.version=server.version;this.synced=server.layout;this.pending=null;
    // The server has it, so a full browser storage is no reason to refuse to open the room.
    try{this.storage.setItem(draftKey(this.id),JSON.stringify(server.layout));this.record();}catch{/* keep the old pair */}
    this.report('saved');
    return server.layout;
  }

  private store(layout:RoomLayout):void {
    this.pending=layout;
    try{this.storage.setItem(draftKey(this.id),JSON.stringify(layout));this.inBrowser=true;}catch{this.inBrowser=false;}
    this.record();
  }

  /** Resolves to whether to go on: `layout` was saved, or can be sent again on top of the right version. */
  private async send(layout:RoomLayout):Promise<boolean> {
    this.report('saving');
    try{this.sent(layout,await this.api.save(this.roomId,this.version,layout));return true;}
    catch(error){
      if(error instanceof WorkspaceConflictError&&await this.settleConflict(layout))return true;
      if(this.conflict)return false;
      if(!(error instanceof WorkspaceConflictError))this.unanswered=layout;
      this.failed(error);
      return false;
    }
  }

  /** True when there was no real conflict: an earlier save of ours had arrived but its answer was lost. */
  private async settleConflict(layout:RoomLayout):Promise<boolean> {
    let draft:WorkspaceDraft;
    try{draft=await this.api.read(this.roomId);}catch{return false;}
    if(!isDraftOf(this.id,draft.layout))return false;
    if(sameLayout(draft.layout,layout)){this.sent(layout,draft.version);return true;}
    if(this.unanswered&&sameLayout(draft.layout,this.unanswered)){this.version=draft.version;this.unanswered=null;return true;}
    this.reportConflict({local:this.pending??layout,server:{...draft,layout:draft.layout}});
    return false;
  }

  private sent(layout:RoomLayout,version:number):void {
    this.version=version;this.synced=layout;this.unanswered=null;
    if(this.pending===layout)this.pending=null;
    this.record();
    this.report(this.pending?'saving':'saved');
  }

  private record():void {
    const record:SyncRecord={version:this.version,dirty:!!this.pending};
    // Losing this only costs a needless question later, so it must not stop an edit from being saved.
    try{this.storage.setItem(syncKey(this.id),JSON.stringify(record));}catch{/* storage full */}
  }

  private failed(error:unknown):void {
    this.report(this.inBrowser?'offline':'unsaved');
    if(worthRetrying(error))this.schedule(RETRY_DELAY_MS);
  }

  private schedule(delay:number):void {
    clearTimeout(this.timer);
    if(this.closed)return;
    this.timer=setTimeout(()=>{void this.flush();},delay);
  }
  private report(state:WorkspaceSaveState):void {if(!this.closed)this.options.onState?.(state);}
  private reportConflict(conflict:WorkspaceConflict):void {
    this.conflict=conflict;this.pending=conflict.local;
    this.report('conflict');if(!this.closed)this.options.onConflict?.(conflict);
  }
}
