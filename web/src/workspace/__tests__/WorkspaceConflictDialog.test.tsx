import {renderToStaticMarkup} from 'react-dom/server';
import {expect,it,vi} from 'vitest';
import {addProduct, copyRoom, CATALOG_PRODUCTS} from '../furnitureEditing';
import {SAMPLE_ROOMS} from '../sampleRooms';
import WorkspaceConflictDialog from '../WorkspaceConflictDialog';

it('shows both copies with what tells them apart, and warns that one is lost',()=>{
  const server=copyRoom(SAMPLE_ROOMS[0]),local=addProduct(server,CATALOG_PRODUCTS[0]);
  local.furniture[0]={...local.furniture[0],status:'deleted'};local.furniture=[...local.furniture,{...local.furniture[1],id:'extra'}];
  const count=server.furniture.length;
  const markup=renderToStaticMarkup(<WorkspaceConflictDialog onChoose={vi.fn()} conflict={{local,server:{version:2,updatedAt:'2026-12-29T01:00:00Z',layout:server}}} />);
  expect(markup).toContain('고르지 않은 배치는 사라집니다');
  expect(markup).toContain(`가구 ${count+1}개 · 아직 저장되지 않음`);expect(markup).toContain(`가구 ${count}개 · 12월 29일`);
  expect(markup.match(/<button/g)).toHaveLength(2);expect(markup).not.toContain('닫기');
});
