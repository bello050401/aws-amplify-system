import type {ReactNode} from 'react';
import {ManagementChooser,type ManagementSection} from './ManagementChooser';

/** Navigation sits beside the sole content scroll, so it remains reachable at any depth. */
export function ManagementShell({admin,active,children}:{admin:boolean;active:ManagementSection;children:ReactNode}){
 return <div className="flex min-h-0 flex-1 flex-col md:flex-row" data-management-shell>
  <aside className="shrink-0 border-b border-slate-200 bg-slate-50 px-2 py-2 md:w-48 md:border-b-0 md:border-r md:px-3 md:py-6">
   <p className="mb-4 hidden px-3 text-xs font-bold tracking-wider text-slate-500 md:block">経営分析</p>
   <ManagementChooser admin={admin} active={active} variant="navigation"/>
  </aside>
  <main className="min-h-0 min-w-0 flex-1 overflow-y-auto p-4 md:p-8" aria-label="経営分析の内容">{children}</main>
 </div>;
}
