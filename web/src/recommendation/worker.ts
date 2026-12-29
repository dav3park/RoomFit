import { generateRecommendations, type RecommendationOptions, type RecommendationResult } from './engine';
import { canSearchAlternatives, findAlternatives, type RecommendationAlternative } from './alternatives';
import type { RoomLayout } from '../types';

export interface RecommendationWorkerMessage {
  result?: RecommendationResult;
  /** The worker keeps running after a result with no proposals and sends what would make the room work. */
  searchingAlternatives?: boolean;
  alternative?: RecommendationAlternative;
  alternativesDone?: boolean;
  error?: string;
}
const post=(message:RecommendationWorkerMessage)=>self.postMessage(message);
self.onmessage = (event: MessageEvent<{room: RoomLayout; options: RecommendationOptions}>) => {
  const {room,options}=event.data;
  let result: RecommendationResult;
  try { result=generateRecommendations(room,options); }
  catch { post({error:'추천 계산에 실패했습니다. 현재 배치는 유지됩니다. 다시 시도해 주세요.'}); return; }
  const searchingAlternatives=!!result.noFit&&canSearchAlternatives(options);
  post({result,searchingAlternatives});
  if(!searchingAlternatives) return;
  try { for(const alternative of findAlternatives(room,options)) post({alternative}); }
  catch { /* The main result is already shown; alternatives are optional. */ }
  post({alternativesDone:true});
};
