/** Select only the actual current approved version and the newest later
 * draft/review/rejected revision. Never substitute an old approval for a
 * missing current pointer, or expose a version from another route scope.
 */
type DetailVersion = {id:string;business_id:string;offer_id:string;version_no:number;review_status:string};
export function selectOfferDetailVersions<T extends DetailVersion>(
  rows: readonly T[], businessId: string | null, offerId: string | null, currentVersionId: string | null
): {publishedVersion:T|null;pendingVersion:T|null} {
  if (!businessId || !offerId) return {publishedVersion:null,pendingVersion:null};
  const versions = rows.filter(v=>v.business_id===businessId && v.offer_id===offerId)
    .sort((a,b)=>b.version_no-a.version_no);
  const publishedVersion = versions.find(v=>v.id===currentVersionId && v.review_status==='approved') ?? null;
  // A missing current approved row cannot be replaced with older history.
  const latest = versions[0] ?? null;
  const pendingVersion = latest && ['draft','pending','rejected'].includes(latest.review_status) &&
    latest.id !== currentVersionId && (!publishedVersion || latest.version_no>publishedVersion.version_no) ? latest : null;
  return {publishedVersion,pendingVersion};
}
export function offerRevisionReviewStatus(reviewStatus:string|null, latestDecision:string|null):string {
  return reviewStatus==='rejected' && latestDecision==='needs_info' ? 'needs_changes' : reviewStatus ?? 'unknown';
}
