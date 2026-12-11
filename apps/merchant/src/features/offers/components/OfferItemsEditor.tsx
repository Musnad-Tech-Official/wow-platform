import React from 'react';
import { View, TextInput } from 'react-native';
import { AppButton, AppText } from '@wow/ui';
import { useWowColors } from '@wow/theme';
import { useOfferEditor } from '../context/OfferEditorContext';
import { normalizeOfferDecimalInput, offerItemError } from '../offer-item-fields';

export function OfferItemsEditor() {
  const colors = useWowColors();
  const { structuredItems, beginStructuredItems, updateStructuredItem, addStructuredItem,
    removeLastStructuredItem, canRemoveLastStructuredItem, isSaving, businessConflict } = useOfferEditor();
  const disabled = isSaving || businessConflict;
  const error = offerItemError(structuredItems);
  const field = (label: string, value: string, change: (value: string) => void, maxLength: number, decimal = false) => (
    <View className="gap-1">
      <AppText variant="label" className="text-right">{label}</AppText>
      <TextInput accessibilityLabel={label} value={value} onChangeText={text=>change(decimal ? normalizeOfferDecimalInput(text) : text)} editable={!disabled}
        maxLength={maxLength} keyboardType={decimal ? 'decimal-pad' : 'default'}
        textAlign="right" className="min-h-[48px] rounded-xl border border-border px-3 py-2 font-tajawal-medium text-foreground"
        style={{ color: colors.foreground }} />
    </View>
  );
  return <View className="gap-3 rounded-2xl border border-border p-4">
    <AppText variant="heading" className="text-right">بنود العرض</AppText>
    {structuredItems === null ? <>
      <AppText variant="caption" muted className="text-right">يُنشأ بند أساسي من عنوان العرض ووصفه. يمكنك تحديد المنتجات والخدمات والكميات والخصائص بالتفصيل.</AppText>
      <AppButton title="تحرير بنود العرض" variant="outline" disabled={disabled} onPress={beginStructuredItems} />
    </> : <>
      <AppText variant="caption" muted className="text-right">عدد البنود: {structuredItems.length} / 50. تُحفظ البنود بترتيبها لحماية ارتباط الصور بها.</AppText>
      {structuredItems.map((item,index) => {
        const prefix = 'البند ' + (index + 1) + ': ';
        const change = (patch: Partial<typeof item>) => updateStructuredItem(index, patch);
        const attributes = item.attributes ?? [];
        return <View key={index} className="gap-3 rounded-xl border border-border p-3">
          <AppText variant="label" className="text-right">البند {index + 1}</AppText>
          <View className="flex-row gap-2">
            <View className="flex-1"><AppButton title={prefix+'منتج'} variant={item.item_type==='product'?'primary':'outline'} disabled={disabled} onPress={()=>change({item_type:'product'})}/></View>
            <View className="flex-1"><AppButton title={prefix+'خدمة'} variant={item.item_type==='service'?'primary':'outline'} disabled={disabled} onPress={()=>change({item_type:'service'})}/></View>
          </View>
          {field(prefix+'الاسم',item.name,value=>change({name:value}),160)}
          <View className="flex-row gap-2">
            <View className="flex-1">{field(prefix+'الكمية',String(item.quantity??1),value=>change({quantity:value}),16,true)}</View>
            <View className="flex-1">{field(prefix+'الوحدة',item.unit??'piece',value=>change({unit:value}),50)}</View>
          </View>
          {field(prefix+'الوصف',item.description??'',value=>change({description:value}),2000)}
          {field(prefix+'العلامة التجارية',item.brand??'',value=>change({brand:value}),120)}
          {field(prefix+'الطراز',item.model??'',value=>change({model:value}),120)}
          {field(prefix+'القيمة المرجعية (اختيارية)',String(item.reference_value??''),value=>change({reference_value:value||null}),16,true)}
          {attributes.map((attr,j)=><View key={j} className="gap-2 rounded-xl border border-border p-2">
            {field(prefix+'اسم الخاصية '+(j+1),attr.name,value=>change({attributes:attributes.map((a,k)=>k===j?{...a,name:value}:a)}),80)}
            {field(prefix+'قيمة الخاصية '+(j+1),attr.value,value=>change({attributes:attributes.map((a,k)=>k===j?{...a,value}:a)}),240)}
            <AppButton title={'إزالة الخاصية '+(j+1)} variant="outline" disabled={disabled} onPress={()=>change({attributes:attributes.filter((_,k)=>k!==j)})}/>
          </View>)}
          <AppButton title={prefix+'إضافة خاصية'} variant="outline" disabled={disabled||attributes.length>=20} onPress={()=>change({attributes:[...attributes,{name:'',value:''}]})}/>
        </View>;
      })}
      {error ? <AppText variant="caption" tone="danger" className="text-right">{error}</AppText> : null}
      <AppButton title="إضافة بند" variant="outline" disabled={disabled||structuredItems.length>=50} onPress={addStructuredItem}/>
      {structuredItems.length>1 ? <AppButton title="إزالة البند الأخير" variant="outline" disabled={disabled||!canRemoveLastStructuredItem} onPress={removeLastStructuredItem}/> : null}
      {structuredItems.length>1&&!canRemoveLastStructuredItem ? <AppText variant="caption" muted className="text-right">لا يمكن إزالة بند مرتبط بصورة أو لم يكتمل التحقق من بياناته. لا يتغير ترتيب البنود الأخرى.</AppText> : null}
    </>}
  </View>;
}
