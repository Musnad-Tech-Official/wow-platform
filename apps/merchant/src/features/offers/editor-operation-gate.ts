export type EditorOperation='save'|'submit'|'upload';
/** A synchronous gate shared across all editor routes; no queued writes from stale renders. */
export function createEditorOperationGate(){
 let active:EditorOperation|null=null;
 return {
  begin(kind:EditorOperation):boolean{if(active!==null)return false;active=kind;return true;},
  finish(kind:EditorOperation):boolean{if(active!==kind)return false;active=null;return true;},
  current:()=>active,
 };
}

/** Per-editor identity, accessed only by gated event handlers. Keep retry IDs
 * until a confirmed response or an explicit business reset. UI state remains
 * in React; this closure coordinates in-flight operations synchronously. */
export function createDraftIdentity(initialOfferId: string | null) {
 let offer = initialOfferId;
 let version: string | null = null;
 let request: string | null = null;
 return {
  offerId: () => offer,
  versionId: () => version,
  requestId(generate: () => string): string { return request ??= generate(); },
  confirmOffer(id: string) { offer = id; },
  confirmVersion(id: string) { version = id; },
  reset() { offer = null; version = null; request = null; },
 };
}


/** A saved version must never be implicitly replaced after a possibly committed
 * submit. Keep the exact attempt for a read-only reconciliation or navigation.
 * The server remains the authority for authorization and review status.
 */
export interface OfferSubmissionAttempt {
  businessId: string;
  offerId: string;
  versionId: string;
}
type SubmissionProjection = {
  id: string;
  business_id: string;
  offer_id: string;
  review_status: string;
  submitted_at: string | null;
};
export function createOfferSubmissionTracker() {
  let attempt: OfferSubmissionAttempt | null = null;
  let confirmed = false;
  return {
    current: () => attempt,
    isConfirmed: () => confirmed,
    begin(next: OfferSubmissionAttempt): boolean {
      if (attempt || !next.businessId || !next.offerId || !next.versionId) return false;
      attempt = { ...next };
      return true;
    },
    confirm(versionId: string): boolean {
      if (!attempt || versionId !== attempt.versionId) return false;
      confirmed = true;
      return true;
    },
    // No new writes on recovery. A confirmed draft is reopened explicitly;
    // a reviewed/submitted version is viewed in its actual server status.
    reconcile(rows: readonly SubmissionProjection[]): 'draft' | 'submitted' | 'unknown' {
      if (!attempt || !Array.isArray(rows)) return 'unknown';
      const scoped = rows.filter(row => row.id === attempt?.versionId &&
        row.business_id === attempt?.businessId && row.offer_id === attempt?.offerId);
      if (scoped.length !== 1 || rows.some(row => row.business_id !== attempt?.businessId || row.offer_id !== attempt?.offerId)) return 'unknown';
      const row = scoped[0];
      if (['pending', 'approved', 'rejected'].includes(row.review_status) && row.submitted_at) {
        confirmed = true;
        return 'submitted';
      }
      if (!confirmed && row.review_status === 'draft' && row.submitted_at === null &&
          !rows.some(other => other.review_status === 'pending') &&
          rows.filter(other => other.review_status === 'draft').length === 1) return 'draft';
      return 'unknown';
    },
    reset() { attempt = null; confirmed = false; },
  };
}
