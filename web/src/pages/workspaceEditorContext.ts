import { createContext, useContext } from 'react';
import type { RoomLayout } from '../types';
import type { DemoValidationReport } from './demoValidation';

export type ToolId = 'room' | 'furniture' | 'ai' | 'consultation' | 'results';

/** What the parts that a page adds to the editor can see and do. */
export interface WorkspaceEditorHandle {
  room: RoomLayout;
  /** Problems of the layout on screen, which is a recommendation while one is previewed. */
  report: DemoValidationReport;
  /** A step to another page is running. */
  busy: boolean;
  /** A recommendation is being made. */
  recommending: boolean;
  previewing: boolean;
  placing: boolean;
  compact: boolean;
  saveError: string;
  notify: (message: string) => void;
  change: (room: RoomLayout) => void;
  /** Starts over with another room: nothing before it can be undone. */
  open: (room: RoomLayout) => void;
  openTool: (tool: ToolId, focus?: boolean) => void;
  hidePanel: () => void;
  showFurniture: (id: string) => void;
  cancelPlacement: () => void;
  /** Hands over the latest layout. The editor waits until the page is done, and shows what went wrong. */
  leave: (action: (room: RoomLayout) => Promise<void>) => Promise<void>;
}

export const WorkspaceEditorContext = createContext<WorkspaceEditorHandle | null>(null);

export function useWorkspaceEditor(): WorkspaceEditorHandle {
  const editor = useContext(WorkspaceEditorContext);
  if (!editor) throw new Error('useWorkspaceEditor needs a WorkspaceEditor around it.');
  return editor;
}
