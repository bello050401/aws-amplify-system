import type {WholesaleSaveResult} from './wholesale';

export type WholesaleResumeRow={key:string;inventoryId:string;name:string;displayId:string;quantity:number;updatedAt:string;channels:{channel:string;state:'確認済み'|'結果照合待ち'|'停止前の確認済み'|'準備待ち'}[]};
export type WholesaleResumeList={items:WholesaleResumeRow[];hasMore:boolean};
export type WholesaleResumeResult={result:WholesaleSaveResult['results'][number]};
