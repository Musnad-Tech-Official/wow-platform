import { randomUUID } from 'expo-crypto';
import React, { createContext, useContext, useState, useMemo, useCallback, type PropsWithChildren } from 'react';
import { router, useGlobalSearchParams } from 'expo-router';
import { DataState } from '@wow/ui';
import { MerchantScaffold } from '../../navigation/MerchantScaffold';
import {
  useCreateOffer,
  useSaveOfferDraft,
  useSubmitOffer,
  useOfferVersions,
  useOfferVersionDetails,
  useOfferEvidenceDraft,
  useSaveOfferEvidenceDraft,
  useBusiness,
  useBusinessOffers,
  type OfferDraftItem,
  type OfferEvidenceDocument,
  type OfferVersionDetails,
  type OfferDraftPayload,
  type OfferKind,
  type OfferMedia,
} from '@wow/api';
import { useActiveBusiness } from '../../business/context/ActiveBusinessContext';
import type { SelectedEvidenceFile } from '../../business/components/EvidencePicker';
import { offerDateTimestamp } from '../offer-local-date';
import { defaultOfferItem, newOfferItem, offerItemError, mayRemoveLastOfferItem, validOfferDecimal } from '../offer-item-fields';
import { createEditorOperationGate, createDraftIdentity, createOfferSubmissionTracker } from '../editor-operation-gate';

export interface OfferDraftState {
  // Step 1: Definition
  offerKind: OfferKind;
  title: string;
  description: string;
  categoryId: string | null;

  // Step 2: Pricing, Benefits & Terms
  finalPrice: string;
  originalPrice: string;
  currency: string;
  benefitType: 'discount' | 'bundle' | 'gift';
  terms: string;
  mandatoryFees: string;
  isClearance: boolean;

  // Step 3: Branches, Dates & Availability
  selectedBranchIds: string[];
  startsAt: string;
  endsAt: string;
  merchantAvailable: boolean;
  quantityOrTimeNotice: string;

  // Step 4: Private Evidence
  evidenceFile: SelectedEvidenceFile | null;
  additionalEvidenceDocuments: OfferEvidenceDocument[];
}

export interface OfferEditorContextValue {
  // Identification
  businessId: string | null;
  offerId: string | null;
  versionId: string | null;
  media: OfferMedia[];
  retainedItemCount: number;
  structuredItems: OfferDraftItem[] | null;
  beginStructuredItems: () => void;
  updateStructuredItem: (index: number, patch: Partial<OfferDraftItem>) => void;
  addStructuredItem: () => void;
  removeLastStructuredItem: () => void;
  canRemoveLastStructuredItem: boolean;
  prepareOfferMediaUpload:()=>Promise<{businessId:string;versionId:string}|null>;
  isNewOffer: boolean;
  isSyntheticPreview: boolean;

  // State & Setters
  draft: OfferDraftState;
  updateDraft: (patch: Partial<OfferDraftState>) => void;

  // Validation
  errors: Record<string, string>;
  validateStep: (step: 1 | 2 | 3 | 4 | 5) => boolean;
  canProceed: (step: 1 | 2 | 3 | 4) => boolean;
  isEvidenceRequired: boolean;

  // Actions
  isDirty: boolean;
  isSaving: boolean;
  isSubmitting: boolean;
  isUploadingEvidence: boolean;
  beginEvidenceUpload: () => boolean;
  endEvidenceUpload: () => void;
  actionFeedback: string | null;
  clearFeedback: () => void;
  saveDraft: () => Promise<string | null>;
  submitOfferForReview: () => Promise<string | null>;

  // Business Switch Safeguard
  businessConflict: boolean;
  resolveBusinessConflict: (action: 'switch_and_reset' | 'keep_draft') => void;
  draftBusinessName: string;
}

const OfferEditorContext = createContext<OfferEditorContextValue | null>(null);

/** Form fields contain yyyy-mm-dd or previously saved ISO values.
 * Date-only user input must never acquire a time suffix while being edited.
 */
export function isValidOfferDateValue(value: string): boolean {
  const date = value.slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return false;
  if (value.length !== 10 && (!/^\d{4}-\d{2}-\d{2}T/.test(value) || !Number.isFinite(Date.parse(value)))) return false;
  const timestamp = Date.parse(date + 'T00:00:00.000Z');
  return Number.isFinite(timestamp) && new Date(timestamp).toISOString().slice(0, 10) === date;
}

export { offerDateTimestamp, formatOfferLocalDate } from '../offer-local-date';

const DEFAULT_DRAFT_STATE: OfferDraftState = {
  offerKind: 'product',
  title: '',
  description: '',
  categoryId: null,
  finalPrice: '',
  originalPrice: '',
  currency: 'YER',
  benefitType: 'discount',
  terms: '',
  mandatoryFees: '',
  isClearance: false,
  selectedBranchIds: [],
  startsAt: '',
  endsAt: '',
  merchantAvailable: true,
  quantityOrTimeNotice: '',
  evidenceFile: null,
  additionalEvidenceDocuments: [],
};

export const PREVIEW_OFFER_FIXTURE: OfferDraftState = {
  offerKind: 'product',
  title: 'سماعات لاسلكية مع ضمان المحل',
  description: 'سماعات بلوتوث عالية الجودة مع عزل الضوضاء وضمان استبدال مباشر لمدة 6 أشهر لدى فروعنا المعتمدة.',
  categoryId: 'cat-electronics-uuid',
  finalPrice: '14500',
  originalPrice: '18000',
  currency: 'YER',
  benefitType: 'discount',
  terms: 'الكميات محدودة، يشمل الضمان العيوب المصنعية فقط ولا يشمل سوء الاستخدام. العرض سارٍ لدى الفروع المشاركة.',
  mandatoryFees: '',
  isClearance: false,
  selectedBranchIds: ['branch-tahrir-uuid'],
  startsAt: '2026-11-15T00:00:00.000Z',
  endsAt: '2026-12-15T23:59:59.000Z',
  merchantAvailable: true,
  quantityOrTimeNotice: 'العرض متاح حتى نفاد الكمية المخصصة (50 قطعة)',
  additionalEvidenceDocuments: [],
  evidenceFile: {
    name: 'فاتورة_شراء_المورد_وضمان_الوكيل.pdf',
    size: 245000,
    mimeType: 'application/pdf',
    storageKey: 'business-verifications/dev-synthetic-business-uuid/dev_synthetic_merchant_user/offer-evidence-preview.pdf',
    isUploaded: true,
  },
};

// Preserve existing structured items; only regenerate the form's own simple default item.
export function retainedOfferItems(details: OfferVersionDetails): OfferDraftItem[] | null {
  const items = details.items;
  const first = items[0];
  const v = details.version;
  const simple = items.length === 1 && first.name === (v.title?.trim() || 'بند العرض الأساسي') &&
    first.description === (v.description?.trim().slice(0, 2000) || null) &&
    first.item_type === (v.offer_kind === 'service' ? 'service' : 'product') &&
    !first.brand && !first.model && Number(first.quantity) === 1 && first.unit === 'piece' &&
    String(first.reference_value) === String(v.original_price) && first.attributes.length === 0;
  if (!items.length || simple) return null;
  return items.map(item => ({
    item_type: item.item_type,
    name: item.name,
    description: item.description,
    brand: item.brand,
    model: item.model,
    quantity: item.quantity,
    unit: item.unit,
    reference_value: item.reference_value,
    attributes: item.attributes.map(attribute => ({ name: attribute.name, value: attribute.value })),
  }));
}

export function buildEditorEvidenceDocuments(
  file: SelectedEvidenceFile | null,
  originalPrimary: OfferEvidenceDocument | null,
  additional: OfferEvidenceDocument[],
): OfferEvidenceDocument[] {
  const selected = file?.isUploaded && file.storageKey ? [{
    storageKey: file.storageKey,
    name: file.name,
    size: file.size,
    mimeType: file.mimeType,
    isPrimaryRequirement: file.storageKey === originalPrimary?.storageKey
      ? originalPrimary.isPrimaryRequirement ?? false
      : true,
  }] : [];
  return [...selected, ...additional];
}

export function OfferEditorProvider({
  children,
  initialOfferId,
}: PropsWithChildren<{ initialOfferId?: string | null }>) {
  const searchParams = useGlobalSearchParams<{
    offerId?: string;
    businessId?: string;
    preview?: string;
  }>();

  const isSyntheticPreview =
    __DEV__ &&
    (searchParams.preview === '1' ||
      (typeof window !== 'undefined' && Boolean(window.location?.search?.includes('preview=1'))));

  const { activeBusinessId, activeBusiness, setActiveBusinessId } = useActiveBusiness();

  // Route-specified or context businessId
  const effectiveBusinessId = searchParams.businessId || activeBusinessId || null;

  // The draft is bound to a specific business
  const [draftBusinessId, setDraftBusinessId] = useState<string | null>(effectiveBusinessId);
  const [currentOfferId, setCurrentOfferId] = useState<string | null>(
    initialOfferId ?? searchParams.offerId ?? null
  );

  // Persist the confirmed ID synchronously, even before a React render or a partial save failure.
  const [identity] = useState(() => createDraftIdentity(currentOfferId));
  const [submissionTracker] = useState(createOfferSubmissionTracker);
  const [submissionRecovery, setSubmissionRecovery] = useState<'none' | 'uncertain' | 'confirmed' | 'verified'>('none');
  const [initialHydration, setInitialHydration] = useState(!isSyntheticPreview && Boolean(currentOfferId));
  const [retainedItems, setRetainedItems] = useState<OfferDraftItem[] | null>(null);
  const [originalPrimary, setOriginalPrimary] = useState<OfferEvidenceDocument | null>(null);
  const [savedVersionId,setSavedVersionId]=useState<string|null>(null);
  const [operationGate] = useState(createEditorOperationGate);
  const [operation,setOperation] = useState<'save'|'submit'|'upload'|null>(null);
  const beginOperation = useCallback((kind:'save'|'submit'|'upload') => {
    if (submissionTracker.current() || !operationGate.begin(kind)) return false;
    setOperation(kind); return true;
  }, [operationGate, submissionTracker]);
  const finishOperation = useCallback((kind:'save'|'submit'|'upload') => {
    if (operationGate.finish(kind)) setOperation(null);
  }, [operationGate]);
  const beginEvidenceUpload = useCallback(() => beginOperation('upload'),[beginOperation]);
  const endEvidenceUpload = useCallback(() => finishOperation('upload'),[finishOperation]);

  // Bind once when the active business loads. A guarded same-component render
  // update is intentional: no effect that races with the user's first edit.
  if (!draftBusinessId && effectiveBusinessId) {
    setDraftBusinessId(effectiveBusinessId);
  }

  const [draft, setDraft] = useState<OfferDraftState>(() => {
    if (isSyntheticPreview) return PREVIEW_OFFER_FIXTURE;
    return DEFAULT_DRAFT_STATE;
  });

  const [isDirty, setIsDirty] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [actionFeedback, setActionFeedback] = useState<string | null>(null);

  // Queries & Mutations
  const { data: businessDetail } = useBusiness(draftBusinessId);
  const versionsQuery = useOfferVersions(currentOfferId);
  const refetchVersions = versionsQuery.refetch;
  const versions = versionsQuery.data ?? [];
  const draftVersion = versions.find((v) => v.review_status === 'draft') ?? versions[0] ?? null;
  const effectiveVersionId=savedVersionId??draftVersion?.id??null;
  const versionQuery = useOfferVersionDetails(effectiveVersionId);
  const versionDetails = versionQuery.data;
  const evidenceQuery = useOfferEvidenceDraft(currentOfferId);
  const evidenceDocs = evidenceQuery.data ?? [];
  const emptyVersionOfferQuery = useBusinessOffers(
    initialHydration && versionsQuery.isSuccess && !draftVersion ? draftBusinessId : null,
  );
  const matchingVersion = Boolean(versionDetails?.version &&
    versionDetails.version.id === effectiveVersionId &&
    versionDetails.version.offer_id === currentOfferId &&
    versionDetails.version.business_id === draftBusinessId);
  const initialScopeReady = Boolean(draftBusinessId && (
    draftVersion
      ? versionQuery.isSuccess && !versionQuery.isFetching && matchingVersion
      : emptyVersionOfferQuery.isSuccess && !emptyVersionOfferQuery.isFetching &&
        emptyVersionOfferQuery.data?.some(offer => offer.id === currentOfferId && offer.business_id === draftBusinessId)
  ));
  const initialLoadReady = versionsQuery.isSuccess && !versionsQuery.isFetching &&
    evidenceQuery.isSuccess && !evidenceQuery.isFetching && initialScopeReady;
  const initialLoadError = versionsQuery.isError || evidenceQuery.isError ||
    Boolean(draftVersion && (versionQuery.isError || (versionQuery.isSuccess && !versionQuery.isFetching && draftBusinessId && !matchingVersion))) ||
    Boolean(!draftVersion && versionsQuery.isSuccess && (emptyVersionOfferQuery.isError ||
      (emptyVersionOfferQuery.isSuccess && !emptyVersionOfferQuery.isFetching && !initialScopeReady)));

  const createOfferMutation = useCreateOffer();
  const saveDraftMutation = useSaveOfferDraft();
  const submitOfferMutation = useSubmitOffer();
  const saveEvidenceMutation = useSaveOfferEvidenceDraft();

  // Synchronize draft from server when version details load without cascading effects
  const [syncedVersionId, setSyncedVersionId] = useState<string | null>(null);
  if (!isSyntheticPreview && !isDirty && operation === null && !submissionTracker.current() && (!initialHydration || initialLoadReady) &&
      matchingVersion && versionDetails?.version && versionDetails.version.id !== syncedVersionId) {
    setSyncedVersionId(versionDetails.version.id);
    setRetainedItems(retainedOfferItems(versionDetails));
    const v = versionDetails.version;
    setDraft((prev) => ({
      ...prev,
      title: v.title ?? prev.title,
      description: v.description ?? prev.description,
      offerKind: (v.offer_kind as OfferKind) ?? prev.offerKind,
      categoryId: v.category_id ?? prev.categoryId,
      isClearance: v.offer_kind === 'clearance' || (v.is_clearance ?? prev.isClearance),
      merchantAvailable: v.merchant_available_requested ?? prev.merchantAvailable,
      finalPrice: v.final_price !== null && v.final_price !== undefined ? String(v.final_price) : prev.finalPrice,
      originalPrice: v.original_price !== null && v.original_price !== undefined ? String(v.original_price) : prev.originalPrice,
      currency: v.currency ?? prev.currency,
      // Restore the exact supported benefit choice saved by this editor.
      benefitType: v.benefit_details === 'discount' || v.benefit_details === 'bundle' || v.benefit_details === 'gift'
        ? v.benefit_details
        : prev.benefitType,
      terms: v.terms ?? prev.terms,
      mandatoryFees: v.mandatory_fees ?? prev.mandatoryFees,
      startsAt: v.starts_at ?? prev.startsAt,
      endsAt: v.ends_at ?? prev.endsAt,
      quantityOrTimeNotice: v.stock_or_condition_notice ?? prev.quantityOrTimeNotice,
      selectedBranchIds: versionDetails.branches.map((b) => b.branch_id),
    }));
  }

  // Synchronize evidence when loaded
  const [syncedEvidenceOfferId, setSyncedEvidenceOfferId] = useState<string | null>(null);
  if (!isSyntheticPreview && currentOfferId && currentOfferId !== syncedEvidenceOfferId &&
      evidenceQuery.isSuccess && !isDirty && operation === null && !submissionTracker.current() && (!initialHydration || initialLoadReady)) {
    setSyncedEvidenceOfferId(currentOfferId);
    const first = evidenceDocs.find(doc => doc.isPrimaryRequirement) ?? evidenceDocs[0] ?? null;
    setOriginalPrimary(first);
    setDraft((prev) => ({
      ...prev,
      evidenceFile: first ? {
        name: first.name, size: first.size, mimeType: first.mimeType,
        storageKey: first.storageKey, isUploaded: true,
      } : null,
      additionalEvidenceDocuments: evidenceDocs.filter(doc => doc.storageKey !== first?.storageKey),
    }));
  }
  // Do not mount editable screens until the exact existing draft and its evidence are loaded.
  if (initialHydration && initialLoadReady) setInitialHydration(false);

  // Business Switch Conflict Detection:
  // If user switches activeBusinessId via header to another business while editing this draft,
  // we warn rather than silently migrating this draft to the new business!
  const businessConflict = Boolean(
    activeBusinessId &&
    draftBusinessId &&
    activeBusinessId !== draftBusinessId
  );

  const resolveBusinessConflict = useCallback(
    (action: 'switch_and_reset' | 'keep_draft') => {
      if (operationGate.current() !== null || submissionTracker.current()) return;
      if (action === 'switch_and_reset') {
        // Discard old draft, bind to newly selected business
        setDraftBusinessId(activeBusinessId);
        identity.reset();
        submissionTracker.reset();
        setSubmissionRecovery('none');
        setSavedVersionId(null);
        setCurrentOfferId(null);
        setInitialHydration(false);
        setSyncedVersionId(null);
        setSyncedEvidenceOfferId(null);
        setRetainedItems(null);
        setOriginalPrimary(null);
        setDraft(DEFAULT_DRAFT_STATE);
        setIsDirty(false);
        setErrors({});
        setActionFeedback('تم بدء مسودة جديدة للنشاط التجاري المختار.');
      } else {
        // Revert active business selector back to the draft's business
        setActiveBusinessId(draftBusinessId);
      }
    },
    [activeBusinessId, draftBusinessId, setActiveBusinessId, operationGate, identity, submissionTracker]
  );

  const updateDraft = useCallback((patch: Partial<OfferDraftState>) => {
    if (initialHydration || operationGate.current() === 'save' || operationGate.current() === 'submit' || submissionTracker.current()) return;
    setDraft((prev) => {
      const next = { ...prev, ...patch };
      if (next.offerKind === 'clearance') next.isClearance = true;
      return next;
    });
    setIsDirty(true);
    // Clear field errors on change
    setErrors((prevErrors) => {
      const next = { ...prevErrors };
      for (const k of Object.keys(patch)) {
        delete next[k];
      }
      return next;
    });
  }, [operationGate, initialHydration, submissionTracker]);

  const canRemoveLastStructuredItem = mayRemoveLastOfferItem(retainedItems?.length ?? 0, currentOfferId,
    matchingVersion && versionQuery.isSuccess && !versionQuery.isFetching,
    versionDetails?.items ?? [], versionDetails?.media ?? []);

  const beginStructuredItems = useCallback(() => {
    if (initialHydration || operationGate.current() !== null || businessConflict || submissionTracker.current()) return;
    setRetainedItems(prev => prev ?? [defaultOfferItem(draft.offerKind, draft.title, draft.description, draft.originalPrice)]);
    setIsDirty(true);
    setErrors(prev => ({ ...prev, items: '' }));
  }, [draft, initialHydration, operationGate, businessConflict, submissionTracker]);
  const updateStructuredItem = useCallback((index: number, patch: Partial<OfferDraftItem>) => {
    if (initialHydration || operationGate.current() !== null || businessConflict || submissionTracker.current()) return;
    setRetainedItems(prev => prev?.map((item,i) => i === index ? { ...item, ...patch } : item) ?? null);
    setIsDirty(true);
    setErrors(prev => ({ ...prev, items: '' }));
  }, [initialHydration, operationGate, businessConflict, submissionTracker]);
  const addStructuredItem = useCallback(() => {
    if (initialHydration || operationGate.current() !== null || businessConflict || submissionTracker.current()) return;
    setRetainedItems(prev => {
      const items = prev ?? [defaultOfferItem(draft.offerKind, draft.title, draft.description, draft.originalPrice)];
      return items.length < 50 ? [...items, newOfferItem(draft.offerKind)] : items;
    });
    setIsDirty(true);
    setErrors(prev => ({ ...prev, items: '' }));
  }, [draft, initialHydration, operationGate, businessConflict, submissionTracker]);
  const removeLastStructuredItem = useCallback(() => {
    if (initialHydration || operationGate.current() !== null || businessConflict || submissionTracker.current()) return;
    // Re-evaluate using the latest state: two same-render presses must not remove
    // an earlier positional slot with media after the first removal.
    setRetainedItems(prev => prev && mayRemoveLastOfferItem(prev.length, currentOfferId,
      matchingVersion && versionQuery.isSuccess && !versionQuery.isFetching,
      versionDetails?.items ?? [], versionDetails?.media ?? []) ? prev.slice(0, -1) : prev);
    setIsDirty(true);
    setErrors(prev => ({ ...prev, items: '' }));
  }, [initialHydration, operationGate, businessConflict, currentOfferId, matchingVersion, versionQuery.isSuccess, versionQuery.isFetching, versionDetails, submissionTracker]);

  // Conditional Evidence Requirement Rule:
  // If reference price is provided (discount claim) or clearance is indicated, proof is strictly required.
  const isEvidenceRequired = useMemo(() => {
    return Boolean(draft.originalPrice.trim()) || draft.isClearance || draft.offerKind === 'clearance';
  }, [draft.originalPrice, draft.isClearance, draft.offerKind]);

  // Validation function for each step
  const validateStep = useCallback(
    (step: 1 | 2 | 3 | 4 | 5): boolean => {
      const errs: Record<string, string> = {};

      if (step === 1 || step === 5) {
        if (!draft.title.trim()) {
          errs.title = 'يرجى كتابة عنوان العرض.';
        } else if (draft.title.trim().length < 4) {
          errs.title = 'عنوان العرض قصير جداً (4 أحرف على الأقل).';
        } else if (draft.title.trim().length > 150) {
          errs.title = 'عنوان العرض طويل جداً (150 حرف كحد أقصى).';
        }

        if (!draft.description.trim()) {
          errs.description = 'يرجى كتابة وصف يوضح ما يحصل عليه العميل.';
        } else if (draft.description.trim().length < 10) {
          errs.description = 'الوصف قصير جداً (10 أحرف على الأقل).';
        } else if (draft.description.trim().length > 4000) {
          errs.description = 'الوصف يتجاوز الحد الأقصى المسموح (4000 حرف).';
        }

        if (!draft.offerKind) {
          errs.offerKind = 'يرجى اختيار نوع العرض.';
        }

        if (!draft.categoryId) {
          errs.categoryId = 'يرجى اختيار فئة العرض المطابقة لنشاطك التجاري.';
        }
        const itemError = offerItemError(retainedItems);
        if (itemError) errs.items = itemError;
      }

      if (step === 2 || step === 5) {
        const finalNum = Number(draft.finalPrice);
        if (!draft.finalPrice.trim() || !validOfferDecimal(draft.finalPrice, 2)) {
          errs.finalPrice = 'يرجى إدخال السعر النهائي الفعلي.';
        } else if (finalNum <= 0) {
          errs.finalPrice = 'يجب أن يكون السعر النهائي أكبر من صفر.';
        }

        if (draft.originalPrice.trim()) {
          const origNum = Number(draft.originalPrice);
          if (!validOfferDecimal(draft.originalPrice, 2)) {
            errs.originalPrice = 'يرجى إدخال سعر مرجعي صالح أو تركه فارغاً.';
          } else if (origNum < finalNum) {
            errs.originalPrice = 'السعر المرجعي يجب أن يكون أكبر من أو مساوياً للسعر النهائي لتجنب الخصومات الوهمية.';
          }
        }

        if (!draft.terms.trim()) {
          errs.terms = 'يرجى توضيح الشروط والقيود والاستثناءات المهمة.';
        } else if (draft.terms.trim().length > 4000) {
          errs.terms = 'الشروط تتجاوز الحد الأقصى المسموح (4000 حرف).';
        }

        if (draft.mandatoryFees.trim() && draft.mandatoryFees.trim().length > 1200) {
          errs.mandatoryFees = 'الرسوم الإضافية تتجاوز الحد الأقصى المسموح (1200 حرف).';
        }
      }

      if (step === 3 || step === 5) {
        if (!draft.selectedBranchIds || draft.selectedBranchIds.length === 0) {
          errs.branches = 'يجب تحديد فرع مشارك معتمد واحد على الأقل.';
        }

        if (!draft.startsAt) {
          errs.startsAt = 'يرجى تحديد تاريخ بداية سريان العرض.';
        } else if (!isValidOfferDateValue(draft.startsAt)) {
          errs.startsAt = 'تاريخ البداية غير صالح. استخدم YYYY-MM-DD.';
        }

        if (!draft.endsAt) {
          errs.endsAt = 'يرجى تحديد تاريخ نهاية سريان العرض.';
        } else if (!isValidOfferDateValue(draft.endsAt)) {
          errs.endsAt = 'تاريخ النهاية غير صالح. استخدم YYYY-MM-DD.';
        } else if (isValidOfferDateValue(draft.startsAt)) {
          const start = Date.parse(offerDateTimestamp(draft.startsAt, false)!);
          const end = Date.parse(offerDateTimestamp(draft.endsAt, true)!);
          if (end <= start) {
            errs.endsAt = 'تاريخ نهاية العرض يجب أن يكون بعد تاريخ البداية.';
          }
        }
      }

      if (step === 4 || step === 5) {
        if (isEvidenceRequired) {
          if (!draft.evidenceFile || !draft.evidenceFile.isUploaded) {
            errs.evidence = 'يتطلب وجود سعر مرجعي أو تصفية إرفاق مستند إثبات معتمد.';
          }
        }
      }

      setErrors(errs);
      return Object.keys(errs).length === 0;
    },
    [draft, isEvidenceRequired, retainedItems]
  );

  const canProceed = useCallback(
    (step: 1 | 2 | 3 | 4): boolean => {
      if (step === 1) {
        return Boolean(draft.title.trim() && draft.description.trim() && draft.offerKind && draft.categoryId && !offerItemError(retainedItems));
      }
      if (step === 2) {
        const finalNum = Number(draft.finalPrice);
        const validFinal = validOfferDecimal(draft.finalPrice, 2, true);
        const validOrig = !draft.originalPrice.trim() || (validOfferDecimal(draft.originalPrice, 2) && Number(draft.originalPrice) >= finalNum);
        return validFinal && validOrig && Boolean(draft.terms.trim());
      }
      if (step === 3) {
        return Boolean(
          draft.selectedBranchIds.length > 0 &&
          isValidOfferDateValue(draft.startsAt) &&
          isValidOfferDateValue(draft.endsAt) &&
          Date.parse(offerDateTimestamp(draft.endsAt, true)!) >
            Date.parse(offerDateTimestamp(draft.startsAt, false)!)
        );
      }
      if (step === 4) {
        if (!isEvidenceRequired) return true;
        return Boolean(draft.evidenceFile && draft.evidenceFile.isUploaded);
      }
      return true;
    },
    [draft, isEvidenceRequired, retainedItems]
  );

  // Save Draft Action
  const persistDraft = useCallback(async (): Promise<string | null> => {
    if (submissionTracker.current()) return null;
    const itemError = offerItemError(retainedItems);
    if (itemError || !validOfferDecimal(draft.finalPrice, 2) || !validOfferDecimal(draft.originalPrice, 2)) {
      setActionFeedback(itemError || 'تحقق من السعر: استخدم رقمًا صالحًا بمنزلتين عشريتين كحد أقصى.');
      return null;
    }
    if (isSyntheticPreview) {
      setIsDirty(false);
      setActionFeedback('تم حفظ المسودة بنجاح (معاينة تجريبية).');
      return currentOfferId || 'dev-synthetic-offer-preview';
    }

    if (initialHydration) {
      setActionFeedback('يجب تحميل المسودة ومستنداتها المحفوظة قبل إجراء أي تعديل.');
      return null;
    }
    if (!draftBusinessId || businessConflict) {
      setActionFeedback('يرجى تأكيد النشاط التجاري المرتبط بهذه المسودة أولاً.');
      return null;
    }
    // Empty dates are allowed in draft. Partially typed or impossible dates
    // must be rejected rather than silently lost when serializing to Postgres.
    if ((draft.startsAt && !isValidOfferDateValue(draft.startsAt)) ||
        (draft.endsAt && !isValidOfferDateValue(draft.endsAt))) {
      setActionFeedback('تحقق من صحة تواريخ العرض قبل حفظ المسودة (YYYY-MM-DD).');
      return null;
    }

    if (draft.evidenceFile && !draft.evidenceFile.isUploaded) {
      setActionFeedback('تعذّر تأكيد المستند. أعد رفعه أو أزله صراحةً قبل الحفظ.');
      return null;
    }
    try {
      let targetOfferId = identity.offerId();

      // 1. Create offer if this is a fresh draft
      if (!targetOfferId) {
        const requestId = identity.requestId(randomUUID);
        targetOfferId = await createOfferMutation.mutateAsync({ businessId: draftBusinessId, requestId });
        identity.confirmOffer(targetOfferId);
        setCurrentOfferId(targetOfferId);
      }

      // 2. Prepare payload
      const finalPriceNum = draft.finalPrice.trim() || null;
      const origPriceNum = draft.originalPrice.trim() || null;

      const payload: OfferDraftPayload = {
        title: draft.title.trim() || null,
        description: draft.description.trim() || null,
        offer_kind: draft.offerKind,
        category_id: draft.categoryId || null,
        is_clearance: draft.offerKind === 'clearance' || draft.isClearance,
        merchant_available_requested: draft.merchantAvailable,
        final_price: finalPriceNum,
        original_price: origPriceNum,
        currency: draft.currency || 'YER',
        terms: draft.terms.trim() || null,
        mandatory_fees: draft.mandatoryFees.trim() || null,
        benefit_details: draft.benefitType,
        stock_or_condition_notice: draft.quantityOrTimeNotice.trim() || null,
        starts_at: offerDateTimestamp(draft.startsAt, false),
        ends_at: offerDateTimestamp(draft.endsAt, true),
        items: retainedItems ?? [defaultOfferItem(draft.offerKind, draft.title, draft.description, draft.originalPrice)],
        branches: draft.selectedBranchIds.length > 0 ? draft.selectedBranchIds : [],
      };

      // 3. Persist even incomplete drafts. The database accepts zero branches
      // for drafts; submission still requires at least one approved branch.
      const savedVersion=await saveDraftMutation.mutateAsync({ offerId: targetOfferId, payload });
      identity.confirmVersion(savedVersion);
      setSavedVersionId(savedVersion);

      // 4. Persist both attachments and explicit removal. Never report a
      // successful draft save when private evidence persistence fails.
      await saveEvidenceMutation.mutateAsync({
        offerId: targetOfferId,
        documents: buildEditorEvidenceDocuments(draft.evidenceFile, originalPrimary, draft.additionalEvidenceDocuments),
      });

      setIsDirty(false);
      setActionFeedback('تم حفظ المسودة بنجاح.');
      return targetOfferId;
    } catch (err: any) {
      setActionFeedback(err?.message || 'تعذر حفظ المسودة.');
      return null;
    }
  }, [
    isSyntheticPreview,
    draftBusinessId,
    currentOfferId,
    draft,
    createOfferMutation,
    saveDraftMutation,
    saveEvidenceMutation,
    businessConflict,
    identity,
    initialHydration,
    retainedItems,
    originalPrimary,
    submissionTracker,
  ]);

  const prepareOfferMediaUpload=useCallback(async()=>{
    if(isSyntheticPreview||!draftBusinessId||businessConflict||!beginOperation('upload'))return null;
    try{
      const saved=await persistDraft();
      const versionId = identity.versionId();
      if(saved&&versionId)return {businessId:draftBusinessId,versionId};
    }catch{/* persistDraft already reports failure */}
    finishOperation('upload');
    return null;
  },[isSyntheticPreview,draftBusinessId,businessConflict,beginOperation,finishOperation,persistDraft,identity]);

  const saveDraft = useCallback(async (): Promise<string | null> => {
    if (!beginOperation('save')) return null;
    try { return await persistDraft(); }
    finally { finishOperation('save'); }
  }, [beginOperation,finishOperation,persistDraft]);

  // Submit Offer Action. An acknowledged or ambiguous version is never
  // implicitly saved again, even from a stale event handler.
  const submitOfferForReview = useCallback(async (): Promise<string | null> => {
    if (!beginOperation('submit')) return null;
    try {
      if (!validateStep(5)) {
        setActionFeedback('يرجى تصحيح الأخطاء الواردة في الأقسام قبل الإرسال.');
        return null;
      }
      if (businessConflict) {
        setActionFeedback('يرجى تأكيد النشاط التجاري المرتبط بهذه المسودة أولاً.');
        return null;
      }
      if (isSyntheticPreview) {
        const previewId = currentOfferId || 'dev-synthetic-offer-preview';
        if (!submissionTracker.begin({ businessId: draftBusinessId || 'dev-synthetic-business', offerId: previewId, versionId: 'dev-synthetic-version' })) return null;
        submissionTracker.confirm('dev-synthetic-version');
        setSubmissionRecovery('confirmed');
        setIsDirty(false);
        setActionFeedback('تم إرسال العرض للمراجعة بنجاح (معاينة تجريبية).');
        return previewId;
      }

      const savedOfferId = await persistDraft();
      const savedVersionId = identity.versionId();
      if (!savedOfferId || !savedVersionId || !draftBusinessId ||
          !submissionTracker.begin({ businessId: draftBusinessId, offerId: savedOfferId, versionId: savedVersionId })) {
        setActionFeedback('تعذر تأكيد النسخة المحفوظة قبل الإرسال.');
        return null;
      }

      try {
        const submittedVersion = await submitOfferMutation.mutateAsync(savedOfferId);
        if (!submissionTracker.confirm(submittedVersion)) throw new Error('Submission version mismatch');
        setSubmissionRecovery('confirmed');
        setIsDirty(false);
        setActionFeedback('تم إرسال العرض للمراجعة بنجاح.');
        return savedOfferId;
      } catch {
        // A rejected/lost response is not proof that the server did not commit.
        // Do not save or submit again. Require an exact fresh server projection.
        setSubmissionRecovery('uncertain');
        setActionFeedback('حُفظت المسودة، لكن لم يتأكد إرسال نسختها. تحقق من حالة النسخة قبل أي محاولة جديدة.');
        return null;
      }
    } finally { finishOperation('submit'); }
  }, [validateStep, businessConflict, isSyntheticPreview, currentOfferId, draftBusinessId, persistDraft, identity, submissionTracker, submitOfferMutation, beginOperation, finishOperation]);

  const openSubmissionDetails = useCallback(() => {
    const attempt = submissionTracker.current();
    if (!attempt) return;
    router.replace({
      pathname: '/offers/details',
      params: {
        offerId: attempt.offerId,
        ...(isSyntheticPreview ? { preview: '1', submitted: '1' } : { businessId: attempt.businessId }),
      },
    });
  }, [submissionTracker, isSyntheticPreview]);

  const verifySubmission = useCallback(async () => {
    const attempt = submissionTracker.current();
    if (!attempt || currentOfferId !== attempt.offerId || draftBusinessId !== attempt.businessId ||
        !operationGate.begin('submit')) return;
    setOperation('submit');
    try {
      const result = await refetchVersions();
      const status = result.isError || !result.data ? 'unknown' : submissionTracker.reconcile(result.data);
      if (status === 'unknown') {
        setActionFeedback('تعذر تأكيد حالة النسخة المحددة. لم يُرسل أو يُحفظ أي طلب جديد.');
        return;
      }
      setSubmissionRecovery('verified');
      setActionFeedback(status === 'draft'
        ? 'النسخة ما زالت مسودة. افتح تفاصيل العرض ثم حرر المسودة إذا أردت إرسالها من جديد.'
        : 'تم التحقق من إرسال النسخة. افتح تفاصيل العرض لمعرفة حالة المراجعة الحالية.');
    } catch {
      setActionFeedback('تعذر قراءة حالة النسخة من الخادم. لم يُرسل أي طلب جديد.');
    } finally { finishOperation('submit'); }
  }, [submissionTracker, currentOfferId, draftBusinessId, operationGate, refetchVersions, finishOperation]);

  const value = useMemo<OfferEditorContextValue>(
    () => ({
      businessId: draftBusinessId,
      offerId: currentOfferId,
      versionId:effectiveVersionId,
      media:versionDetails?.version.id===effectiveVersionId?versionDetails.media:[],
      retainedItemCount: retainedItems?.length ?? 0,
      structuredItems: retainedItems,
      beginStructuredItems,
      updateStructuredItem,
      addStructuredItem,
      removeLastStructuredItem,
      canRemoveLastStructuredItem,
      prepareOfferMediaUpload,
      isNewOffer: !currentOfferId,
      isSyntheticPreview,
      draft,
      updateDraft,
      errors,
      validateStep,
      canProceed,
      isEvidenceRequired,
      isDirty,
      isSaving: operation !== null || createOfferMutation.isPending || saveDraftMutation.isPending || saveEvidenceMutation.isPending,
      isSubmitting: operation === 'submit' || submitOfferMutation.isPending,
      isUploadingEvidence: operation === 'upload',
      beginEvidenceUpload,
      endEvidenceUpload,
      actionFeedback,
      clearFeedback: () => setActionFeedback(null),
      saveDraft,
      submitOfferForReview,
      businessConflict,
      resolveBusinessConflict,
      draftBusinessName: businessDetail?.name || activeBusiness?.name || 'النشاط التجاري الحالي',
    }),
    [
      draftBusinessId,
      currentOfferId,
      effectiveVersionId,
      versionDetails,
      retainedItems,
      beginStructuredItems,
      updateStructuredItem,
      addStructuredItem,
      removeLastStructuredItem,
      canRemoveLastStructuredItem,
      prepareOfferMediaUpload,
      isSyntheticPreview,
      draft,
      updateDraft,
      errors,
      validateStep,
      canProceed,
      isEvidenceRequired,
      isDirty,
      operation,
      beginEvidenceUpload,
      endEvidenceUpload,
      createOfferMutation.isPending,
      saveDraftMutation.isPending,
      saveEvidenceMutation.isPending,
      submitOfferMutation.isPending,
      actionFeedback,
      saveDraft,
      submitOfferForReview,
      businessConflict,
      resolveBusinessConflict,
      businessDetail?.name,
      activeBusiness?.name,
    ]
  );

  return <OfferEditorContext.Provider value={value}>
    {submissionRecovery !== 'none' ? (
      <MerchantScaffold currentTab="offers" title="حالة إرسال العرض" showBusinessSelector={false}>
        <DataState
          kind={operation === 'submit' ? 'loading' : submissionRecovery === 'uncertain' ? 'error' : 'empty'}
          title={operation === 'submit' ? 'جارٍ التحقق من النسخة...' : submissionRecovery === 'uncertain' ? 'لم يتأكد إرسال النسخة' : 'تم تحديد حالة الإرسال'}
          description={actionFeedback || 'افتح تفاصيل العرض للاطلاع على حالته الحالية.'}
          actionLabel={submissionRecovery === 'uncertain' ? 'التحقق من حالة الإرسال' : 'فتح تفاصيل العرض'}
          onAction={submissionRecovery === 'uncertain' ? () => { void verifySubmission(); } : openSubmissionDetails}
        />
      </MerchantScaffold>
    ) : initialHydration ? (
      <MerchantScaffold currentTab="offers" title="تحرير العرض" showBusinessSelector={false}>
        <DataState
          kind={initialLoadError ? 'error' : 'loading'}
          title={initialLoadError ? 'تعذّر تحميل المسودة المحفوظة' : 'جارٍ تحميل المسودة المحفوظة...'}
          description={initialLoadError ? 'لم يتم تأكيد بيانات العرض أو مستنداته. لم تُجرَ أي تعديلات.' : 'نستعيد بيانات العرض والمستندات قبل السماح بالتعديل.'}
          actionLabel="إعادة المحاولة"
          onAction={() => {
            if (currentOfferId) { void versionsQuery.refetch(); void evidenceQuery.refetch(); }
            if (effectiveVersionId) void versionQuery.refetch();
            if (draftBusinessId && !draftVersion && versionsQuery.isSuccess) void emptyVersionOfferQuery.refetch();
          }}
        />
      </MerchantScaffold>
    ) : children}
  </OfferEditorContext.Provider>;
}

export function useOfferEditor(): OfferEditorContextValue {
  const ctx = useContext(OfferEditorContext);
  if (!ctx) {
    throw new Error('useOfferEditor must be used within an OfferEditorProvider.');
  }
  return ctx;
}
