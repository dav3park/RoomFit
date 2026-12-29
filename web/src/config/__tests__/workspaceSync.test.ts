import {AxiosError,AxiosHeaders} from 'axios';
import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest';
import {WorkspaceConflictError,type WorkspaceDraftApi} from '../../api/workspaceDraft';
import type {RoomLayout} from '../../types';
import {WorkspaceSync,readBrowserDraft,type WorkspaceConflict,type WorkspaceSaveState} from '../workspaceSync';

const ID='api-room-7';
const layout=(name:string)=>({id:ID,name,width:4,depth:3,walls:[],doors:[],windows:[],furniture:[]}) as RoomLayout;

/** Behaves like the real server: one draft, and only an edit of the latest version is accepted. */
class Server implements WorkspaceDraftApi {
  version=0;layout:RoomLayout|null=null;online=true;loseAnswer=false;saves:string[]=[];
  gate:Promise<void>|null=null;
  async read(){this.check();return {version:this.version,updatedAt:this.version?'2026-12-29T01:00:00Z':null,layout:structuredClone(this.layout)};}
  async save(_room:number,base:number,next:RoomLayout){
    this.check();await this.gate;
    if(base!==this.version)throw new WorkspaceConflictError();
    this.version++;this.layout=JSON.parse(JSON.stringify(next));this.saves.push(next.name);
    if(this.loseAnswer){this.loseAnswer=false;throw new Error('connection lost');}
    return this.version;
  }
  private check(){if(!this.online)throw new Error('offline');}
}
function browser(initial:Record<string,string>={}){
  const values=new Map(Object.entries(initial));
  return {full:false,getItem:(key:string)=>values.get(key)??null,setItem(key:string,value:string){if(this.full)throw new Error('quota');values.set(key,value);}};
}
function device(server:Server,storage=browser()){
  const states:WorkspaceSaveState[]=[],conflicts:WorkspaceConflict[]=[];
  const start=()=>new WorkspaceSync(ID,7,{storage,api:server,onState:state=>states.push(state),onConflict:conflict=>conflicts.push(conflict)});
  return {storage,states,conflicts,start,sync:start(),draft:()=>readBrowserDraft(ID,storage)?.name};
}

describe('workspace sync',()=>{
  beforeEach(()=>{vi.useFakeTimers();});
  afterEach(()=>{vi.useRealTimers();});

  it('opens on another device what this one saved',async()=>{
    const server=new Server(),pc=device(server),phone=device(server);
    expect(await pc.sync.open()).toBeNull();
    pc.sync.save(layout('PC'));
    expect(pc.draft()).toBe('PC');expect(server.layout).toBeNull();
    await vi.runAllTimersAsync();
    expect(pc.states.at(-1)).toBe('saved');
    expect((await phone.sync.open())?.name).toBe('PC');
  });

  it('sends a burst of edits once, and edits made while sending afterwards',async()=>{
    const server=new Server(),{sync,states}=device(server);await sync.open();
    for(const name of ['1','2','3'])sync.save(layout(name));
    let open=()=>{};server.gate=new Promise(resolve=>{open=resolve;});
    const flushed=sync.flush();
    sync.save(layout('4'));const second=sync.flush();
    open();
    expect(await flushed).toBe(true);expect(await second).toBe(true);
    expect(server.saves).toEqual(['3','4']);expect(states.at(-1)).toBe('saved');
  });

  it('does not make a version when nothing was edited',async()=>{
    const server=new Server();server.version=3;server.layout=layout('A');
    const {sync}=device(server);
    const opened=await sync.open();
    sync.save(structuredClone(opened!));
    expect(await sync.flush()).toBe(true);expect(server.version).toBe(3);
  });

  it('keeps edits in the browser while offline and sends them by itself later',async()=>{
    const server=new Server(),{sync,states,draft}=device(server);await sync.open();
    server.online=false;sync.save(layout('A'));
    await vi.advanceTimersByTimeAsync(1_000);
    expect(states.at(-1)).toBe('offline');expect(draft()).toBe('A');
    server.online=true;await vi.advanceTimersByTimeAsync(10_000);
    expect(states.at(-1)).toBe('saved');expect(server.layout?.name).toBe('A');
  });

  it('sends edits left unsent when the browser was closed',async()=>{
    const server=new Server(),pc=device(server);await pc.sync.open();
    server.online=false;pc.sync.save(layout('A'));await pc.sync.flush();pc.sync.close();
    await vi.runAllTimersAsync();expect(server.version).toBe(0);
    server.online=true;
    expect((await pc.start().open())?.name).toBe('A');
    await vi.runAllTimersAsync();expect(server.layout?.name).toBe('A');
  });

  it('uploads a draft made before server saving existed',async()=>{
    const server=new Server(),{sync}=device(server,browser({[`roomfit:workspaceDraft:${ID}`]:JSON.stringify(layout('old'))}));
    expect((await sync.open())?.name).toBe('old');
    await vi.runAllTimersAsync();expect(server.layout?.name).toBe('old');
  });

  it('takes the newer server draft when this browser has nothing unsent',async()=>{
    const server=new Server(),pc=device(server),phone=device(server);
    await pc.sync.open();pc.sync.save(layout('PC'));await pc.sync.flush();pc.sync.close();
    await phone.sync.open();phone.sync.save(layout('phone'));await phone.sync.flush();
    expect((await pc.start().open())?.name).toBe('phone');expect(pc.conflicts).toEqual([]);expect(pc.draft()).toBe('phone');
  });

  describe('when both devices edited',()=>{
    async function bothEdited(){
      const server=new Server(),pc=device(server),phone=device(server);
      await pc.sync.open();await phone.sync.open();
      phone.sync.save(layout('phone'));await phone.sync.flush();
      pc.sync.save(layout('PC'));expect(await pc.sync.flush()).toBe(false);
      return {server,pc};
    }
    it('overwrites neither and asks',async()=>{
      const {server,pc}=await bothEdited();
      await vi.runAllTimersAsync();
      expect(server.layout?.name).toBe('phone');expect(pc.draft()).toBe('PC');expect(pc.states.at(-1)).toBe('conflict');
      expect(pc.conflicts).toHaveLength(1);
      expect([pc.conflicts[0].local.name,pc.conflicts[0].server.layout.name]).toEqual(['PC','phone']);
    });
    it('asks again after a reload instead of choosing silently',async()=>{
      const {server,pc}=await bothEdited();pc.sync.close();
      expect((await pc.start().open())?.name).toBe('PC');expect(pc.conflicts).toHaveLength(2);
      await vi.runAllTimersAsync();expect(server.layout?.name).toBe('phone');
    });
    it('continues with this copy when picked',async()=>{
      const {server,pc}=await bothEdited();
      expect(pc.sync.resolve('local')?.name).toBe('PC');
      await vi.runAllTimersAsync();expect(server.layout?.name).toBe('PC');expect(pc.states.at(-1)).toBe('saved');
    });
    it('continues with the server copy when picked',async()=>{
      const {server,pc}=await bothEdited();
      expect(pc.sync.resolve('server')?.name).toBe('phone');expect(pc.draft()).toBe('phone');
      pc.sync.save(layout('next'));await vi.runAllTimersAsync();expect(server.layout?.name).toBe('next');
    });
  });

  it('is not in conflict with its own save whose answer was lost',async()=>{
    const server=new Server(),{sync,conflicts,states}=device(server);await sync.open();
    server.loseAnswer=true;sync.save(layout('A'));expect(await sync.flush()).toBe(false);
    expect(await sync.flush()).toBe(true);
    server.loseAnswer=true;sync.save(layout('B'));await sync.flush();
    sync.save(layout('C'));expect(await sync.flush()).toBe(true);
    expect(server.layout?.name).toBe('C');expect(conflicts).toEqual([]);expect(states.at(-1)).toBe('saved');
  });

  it('does not open the original room when the server draft cannot be read',async()=>{
    const server=new Server();server.online=false;
    await expect(device(server).sync.open()).rejects.toThrow('offline');
  });

  it('still saves on the server when the browser storage is full, and says when neither works',async()=>{
    const server=new Server(),{sync,storage,states}=device(server);await sync.open();
    storage.full=true;sync.save(layout('A'));expect(await sync.flush()).toBe(true);expect(states.at(-1)).toBe('saved');
    server.online=false;sync.save(layout('B'));await sync.flush();expect(states.at(-1)).toBe('unsaved');
  });

  it('does not repeat a request the server refused',async()=>{
    const server=new Server(),{sync,states}=device(server);await sync.open();
    const save=vi.spyOn(server,'save').mockRejectedValue(new AxiosError('gone','ERR',undefined,undefined,
      {status:404,statusText:'',headers:{},config:{headers:new AxiosHeaders()},data:null}));
    sync.save(layout('A'));await vi.advanceTimersByTimeAsync(60_000);
    expect(save).toHaveBeenCalledTimes(1);expect(states.at(-1)).toBe('offline');
  });

  describe('confirming on the next page',()=>{
    it('saves on top of what the workspace saved, even while that save is still on its way',async()=>{
      const server=new Server(),pc=device(server);await pc.sync.open();
      let open=()=>{};server.gate=new Promise(resolve=>{open=resolve;});
      pc.sync.save(layout('A'));const leaving=pc.sync.flush();pc.sync.close();
      const confirm=pc.start();confirm.resume();const result=confirm.saveNow(layout('A'));
      open();await leaving;
      expect(await result).toBe('saved');expect(server.layout?.name).toBe('A');expect(pc.conflicts).toEqual([]);
    });
    it('reports a conflict instead of overwriting another device',async()=>{
      const server=new Server(),pc=device(server),phone=device(server);
      await pc.sync.open();pc.sync.save(layout('PC'));await pc.sync.flush();pc.sync.close();
      await phone.sync.open();phone.sync.save(layout('phone'));await phone.sync.flush();
      const confirm=pc.start();confirm.resume();
      expect(await confirm.saveNow(layout('PC'))).toBe('conflict');expect(server.layout?.name).toBe('phone');
    });
  });
});
