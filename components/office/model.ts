export type AgentId='dev'|'analysis'|'listing';
export interface OfficeAgent{id:AgentId;name:string;avatar:string;manager:string;knowledge:string;manual?:string}
export type TaskStatus='queued'|'running'|'waiting_input'|'waiting_approval'|'waiting_dependency'|'completed'|'failed'|'cancelled';
export interface OfficeTask{id:string;agent:AgentId;text:string;actor:string;at:string;updatedAt:string;status:TaskStatus;progress:string;manualSnapshot?:string;result?:string;error?:string;parentId?:string;inventoryId?:string;events:{at:string;text:string}[]}
export interface OfficeData{version:number;role:string;owner:string|boolean;agents:OfficeAgent[];messages:{id:string;text:string;actor:string;at:string}[];tasks:OfficeTask[];paused:boolean;dailyCalls?:number;usedToday?:number;modelEnabled?:boolean}
export const statusLabel:Record<TaskStatus,string>={queued:'受付済み',running:'作業中',waiting_input:'確認待ち',waiting_approval:'承認待ち',waiting_dependency:'引き継ぎ待ち',completed:'完了',failed:'要確認',cancelled:'停止済み'};
export function representativeTask(tasks:OfficeTask[],agent:AgentId){return tasks.filter(task=>task.agent===agent).sort((a,b)=>{const priority={waiting_input:0,waiting_approval:1,waiting_dependency:2,running:3,queued:4,failed:4,completed:5,cancelled:6};return priority[a.status]-priority[b.status]||b.at.localeCompare(a.at);})[0];}
