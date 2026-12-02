import type {SaleCandidate} from './model';
/** Disabled without a verifiable rollout instant. Later messages cannot revive an earlier Yahoo sale. */
export function futureMercariRemoval(c:SaleCandidate,enabledAt:string|undefined):boolean {
 const enabled=Date.parse(enabledAt??'');
 const saleAt=c.channel==='YAHOO'?c.yahooAuthenticatedWonAt:c.receivedAt;
 const authenticated=c.channel==='YAHOO'?c.source==='GMAIL'&&c.senderAuthenticated===true&&c.verifiedSaleFacts===true:c.channel==='BASE'&&c.source==='BASE_API';
 return authenticated&&Number.isFinite(enabled)&&Number.isFinite(Date.parse(saleAt??''))&&Date.parse(saleAt!)>=enabled;
}
