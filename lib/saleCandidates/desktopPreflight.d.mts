export const MANUAL_EXCLUDED_ORDERS: ReadonlySet<string>;
export function desktopPreflight(input:{jobs:import('./desktopJobModel').DesktopJob[];candidates:import('./model').SaleCandidate[];automaticJobs:unknown[];now?:number}):{status:string;ready:{id:string;kind:string;mode:string;window?:number}[];excludedCount:number};
