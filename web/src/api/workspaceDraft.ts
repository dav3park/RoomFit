import {isAxiosError} from 'axios';
import {apiClient} from './client';
import type {RoomLayout} from '../types';

export interface WorkspaceDraft {version:number;updatedAt:string|null;layout:RoomLayout|null}
export interface WorkspaceDraftApi {
  read(roomId:number):Promise<WorkspaceDraft>;
  /** Returns the new version. Rejects with WorkspaceConflictError when `baseVersion` is no longer the latest. */
  save(roomId:number,baseVersion:number,layout:RoomLayout):Promise<number>;
}
/** Another device or tab saved this room first. */
export class WorkspaceConflictError extends Error {}

export const workspaceDraftApi:WorkspaceDraftApi={
  async read(roomId){
    return (await apiClient.get<{data:WorkspaceDraft}>(`/api/rooms/${roomId}/workspace`)).data.data;
  },
  async save(roomId,baseVersion,layout){
    try{
      return (await apiClient.put<{data:WorkspaceDraft}>(`/api/rooms/${roomId}/workspace`,{baseVersion,layout})).data.data.version;
    }catch(error){
      if(isAxiosError(error)&&error.response?.status===409)throw new WorkspaceConflictError('다른 곳에서 먼저 저장한 배치가 있습니다.');
      throw error;
    }
  },
};
