import type { OfferDraftItem, OfferKind } from '@wow/api';

/** Translate numeral glyphs, never delete a sign, exponent or other invalid input. */
export function normalizeOfferDecimalInput(value: string): string {
  return value.replace(/[٠-٩۰-۹]/g, digit => String(digit.charCodeAt(0) - (digit >= '۰' ? 0x06f0 : 0x0660))).replace(/٫/g, '.');
}

/** Match the actual PostgreSQL numeric(14,2) and numeric(12,3) domains.
 * Avoid NaN/Infinity becoming null in JSON or implicit server rounding.
 */
export function validOfferDecimal(value: string | number | null | undefined, scale: 2 | 3, positive = false): boolean {
  const raw = String(value ?? '').trim();
  if (!raw) return !positive;
  if (!/^\d+(?:\.\d+)?$/.test(raw)) return false;
  const [whole, fraction = ''] = raw.split('.');
  const integerDigits = whole.replace(/^0+/, '').length;
  return integerDigits <= (scale === 2 ? 12 : 9) && fraction.length <= scale &&
    Number.isFinite(Number(raw)) && (!positive || Number(raw) > 0);
}

export function defaultOfferItem(kind: OfferKind, title: string, description: string, originalPrice: string): OfferDraftItem {
  return {
    item_type: kind === 'service' ? 'service' : 'product',
    name: title.trim() || 'بند العرض الأساسي',
    // The complete text stays in offer_versions.description (4000 limit).
    // The redundant auto-generated item has a separate 2000-character limit.
    description: description.trim().slice(0, 2000) || null,
    quantity: 1,
    unit: 'piece',
    reference_value: originalPrice.trim() || null,
  };
}

export function newOfferItem(kind: OfferKind): OfferDraftItem {
  return { item_type: kind === 'service' ? 'service' : 'product', name: '', quantity: '1', unit: 'piece', attributes: [] };
}

export function offerItemError(items: OfferDraftItem[] | null): string | null {
  if (items === null) return null;
  if (items.length < 1 || items.length > 50) return 'يجب أن يحتوي العرض على بند واحد إلى 50 بندًا.';
  for (const [i,item] of items.entries()) {
    const prefix = 'البند ' + (i + 1) + ': ';
    if (!['product','service'].includes(item.item_type) || item.name.trim().length < 2 || item.name.trim().length > 160)
      return prefix + 'حدد النوع وأدخل اسمًا بين حرفين و160 حرفًا.';
    if (!validOfferDecimal(item.quantity ?? 1, 3, true)) return prefix + 'أدخل كمية موجبة لا تتجاوز ثلاث منازل عشرية.';
    if (!(item.unit ?? 'piece').trim() || (item.unit ?? 'piece').trim().length > 50) return prefix + 'أدخل وحدة صحيحة.';
    if (!validOfferDecimal(item.reference_value, 2)) return prefix + 'أدخل قيمة مرجعية صالحة أو اتركها فارغة.';
    if ((item.description ?? '').length > 2000 || (item.brand ?? '').length > 120 || (item.model ?? '').length > 120)
      return prefix + 'أحد الحقول يتجاوز الحد المسموح.';
    const attrs = item.attributes ?? [];
    if (attrs.length > 20 || attrs.some(a => !a.name.trim() || a.name.trim().length > 80 || !a.value.trim() || a.value.trim().length > 240))
      return prefix + 'تحقق من أسماء الخصائص وقيمها (20 خاصية كحد أقصى).';
  }
  return null;
}

/** Server updates by positional sort_order, so never reorder or remove
 * a middle slot. Only remove the tail when its media associations are known.
 */
export function mayRemoveLastOfferItem(count: number, offerId: string | null, exactVersion: boolean,
  persisted: { id: string; sort_order: number }[], media: { offer_item_id: string | null }[]): boolean {
  if (count <= 1) return false;
  if (!offerId) return true;
  if (!exactVersion || persisted.some((item,index) => item.sort_order !== index)) return false;
  const last = persisted[count - 1];
  return !last || !media.some(m => m.offer_item_id === last.id);
}
