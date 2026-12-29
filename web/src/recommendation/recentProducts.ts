import type {RoomLayout} from '../types';
import type {RecommendationOptions,RecommendationProposal} from './engine';

export interface ShownRecommendations { roomId: string; options: RecommendationOptions; productIds: string[] }

/** What the next recommendation should avoid repeating. */
export function rememberShown(room:RoomLayout,options:RecommendationOptions,proposals:readonly RecommendationProposal[]):ShownRecommendations {
  const kept=new Set(room.furniture.filter(item=>item.recommendationLocked||options.constraints?.keepIds.includes(item.id)).map(item=>item.id));
  const productIds=proposals.flatMap(proposal=>proposal.room.furniture.filter(item=>!kept.has(item.id)).flatMap(item=>item.productId??[]));
  return {roomId:String(room.id),options,productIds:[...new Set(productIds)]};
}
/** Asking again with the same conditions means "show me something else"; new conditions start from the best match again. */
export function recentProductIds(shown:ShownRecommendations|null,room:RoomLayout,options:RecommendationOptions):string[]|undefined {
  return shown?.roomId===String(room.id)&&JSON.stringify(shown.options)===JSON.stringify(options)?shown.productIds:undefined;
}
