import type { Product } from '@client'
import { CATALOG, MAX_BAGS, MAX_GRAMS, MAX_PRICE_FEN, FEN_PER_YUAN } from '@staff/config'
import { makeSpec, specTitle, type SpecDraft } from '@staff/catalog'
import { zh } from '@staff/zh'

interface Props {
  draft: SpecDraft
  change: (value: SpecDraft) => void
  existing: boolean
}

export function SpecificationFields({draft,change,existing}: Props) {
  return <div className="spec-fields">
    <label>{zh.specName}
      <input required maxLength={CATALOG.nameLimit} value={draft.name} placeholder={zh.specNameHint}
        onChange={e=>change({...draft,name:e.target.value})}/>
    </label>
    <div className="spec-numbers">
      <label>{zh.skuPrice}
        <input type="number" required min={CATALOG.fractionStep} max={MAX_PRICE_FEN/FEN_PER_YUAN}
          step={CATALOG.fractionStep} value={draft.price} onChange={e=>change({...draft,price:e.target.value})}/>
      </label>
      <label>{zh.specStock}
        <input type="number" min={0} max={MAX_BAGS} value={draft.stock}
          onChange={e=>change({...draft,stock:e.target.value})}/>
      </label>
    </div>
    <p>{zh.specStockHint}</p>
    <details>
      <summary>{zh.specOptions}</summary>
      <label>{zh.skuCode}
        <input value={draft.code} readOnly={existing} placeholder={zh.skuOptional} pattern="[a-zA-Z0-9][a-zA-Z0-9_.\-]*"
          maxLength={CATALOG.nameLimit} onChange={e=>change({...draft,code:e.target.value})}/>
      </label>
      <label>{zh.weightGrams}
        <input type="number" min={0} max={MAX_GRAMS} value={draft.grams} onChange={e=>change({...draft,grams:e.target.value})}/>
      </label>
      {draft.stock!=='' && <label>{zh.threshold}
        <input type="number" min={0} max={MAX_BAGS} value={draft.threshold} onChange={e=>change({...draft,threshold:e.target.value})}/>
      </label>}
    </details>
  </div>
}

export function validatedSpec(draft:SpecDraft, generated:string, products:Product[], siblings:Product[], previous?:Product) {
  const spec=makeSpec(draft,generated,previous)
  if (!spec) return zh.invalidSpec
  const used=products.some(sku=>sku.id!==previous?.id &&
    [sku.id,sku.specCode].some(id=>id?.toLowerCase()===spec.code.toLowerCase()))
  if (used) return zh.skuExists
  if (siblings.some(item=>item.id!==previous?.id && specTitle(item).toLowerCase()===spec.specName?.toLowerCase()))
    return zh.specExists
  return spec
}
