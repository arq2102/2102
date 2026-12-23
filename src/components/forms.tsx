import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { api, formatNumber, toNumber, type MovementType, type Product } from '@/lib/api'

// Окно с формой: сохраняет, показывает ошибку сервера и закрывается
function FormDialog(props: {
  title: string
  onClose: () => void
  onSubmit: () => Promise<unknown>
  children: ReactNode
}) {
  const ref = useRef<HTMLDialogElement>(null)
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    if (!ref.current?.open) ref.current?.showModal()
  }, [])

  async function submit(event: FormEvent) {
    event.preventDefault()
    setSaving(true)
    setError('')
    try {
      await props.onSubmit()
      props.onClose()
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
      setSaving(false)
    }
  }

  return (
    <dialog
      ref={ref}
      onClose={props.onClose}
      className="m-auto w-[min(26rem,calc(100%-2rem))] rounded-xl border bg-background p-5 text-foreground backdrop:bg-black/50"
    >
      <form onSubmit={submit} className="flex flex-col gap-3">
        <h2 className="text-lg font-semibold">{props.title}</h2>
        {props.children}
        {error && <p className="text-sm text-destructive">{error}</p>}
        <div className="flex justify-end gap-2">
          <Button type="button" variant="outline" onClick={props.onClose}>
            Отмена
          </Button>
          <Button type="submit" disabled={saving}>
            {saving ? 'Сохраняю…' : 'Сохранить'}
          </Button>
        </div>
      </form>
    </dialog>
  )
}

function Field(props: { label: string; children: ReactNode }) {
  return (
    <label className="flex flex-col gap-1 text-sm font-medium">
      {props.label}
      {props.children}
    </label>
  )
}

// Подсказки для поля «Цвет»: можно вписать и любой другой
const COLORS = [
  'белый', 'чёрный', 'серый', 'бежевый', 'красный', 'оранжевый',
  'жёлтый', 'зелёный', 'синий', 'коричневый', 'прозрачный',
]

const titles: Record<MovementType, string> = {
  in: 'Приход',
  out: 'Расход',
  adjust: 'Корректировка',
}

export function MovementForm(props: {
  product: Product
  type: MovementType
  onClose: () => void
  onSaved: () => void
}) {
  const { product, type } = props
  const [qty, setQty] = useState('')
  const [comment, setComment] = useState('')

  return (
    <FormDialog
      title={`${titles[type]}: ${product.name}`}
      onClose={props.onClose}
      onSubmit={async () => {
        await api('/movements', 'POST', {
          productId: product.id,
          type,
          qty: toNumber(qty),
          comment,
        })
        props.onSaved()
      }}
    >
      <p className="text-sm text-muted-foreground">
        Сейчас на складе: {formatNumber(product.stock)} {product.unit}
      </p>
      <Field
        label={
          type === 'adjust'
            ? `Фактический остаток, ${product.unit}`
            : `Количество, ${product.unit}`
        }
      >
        <Input
          autoFocus
          required
          inputMode="decimal"
          value={qty}
          onChange={(e) => setQty(e.target.value)}
        />
      </Field>
      <Field label="Комментарий">
        <Input value={comment} onChange={(e) => setComment(e.target.value)} />
      </Field>
    </FormDialog>
  )
}

export function ProductForm(props: {
  product: Product | null // null — новый товар
  categories: string[]
  onClose: () => void
  onSaved: (newId?: number) => void // newId — номер только что созданного товара
}) {
  const { product } = props
  const [form, setForm] = useState({
    sku: product?.sku ?? '',
    name: product?.name ?? '',
    category: product?.category ?? '',
    color: product?.color ?? '',
    unit: product?.unit ?? 'шт',
    stock: '0',
    minQty: String(product?.minQty ?? 0),
    price: String(product?.price ?? 0),
  })
  const field = (key: keyof typeof form) => ({
    value: form[key],
    onChange: (e: { target: { value: string } }) =>
      setForm({ ...form, [key]: e.target.value }),
  })

  return (
    <FormDialog
      title={product ? 'Изменить товар' : 'Новый товар'}
      onClose={props.onClose}
      onSubmit={async () => {
        const body = {
          ...form,
          stock: toNumber(form.stock),
          minQty: toNumber(form.minQty),
          price: toNumber(form.price),
        }
        if (product) {
          await api(`/products/${product.id}`, 'PUT', body)
          props.onSaved()
        } else {
          const { id } = await api<{ id: number }>('/products', 'POST', body)
          props.onSaved(id)
        }
      }}
    >
      <Field label="Название">
        <Input autoFocus required {...field('name')} />
      </Field>
      <Field label="Артикул">
        <Input required {...field('sku')} />
      </Field>
      <Field label="Категория">
        <Input required list="categories" {...field('category')} />
        <datalist id="categories">
          {props.categories.map((category) => (
            <option key={category} value={category} />
          ))}
        </datalist>
      </Field>
      <Field label="Цвет">
        <Input list="colors" placeholder="Необязательно" {...field('color')} />
        <datalist id="colors">
          {COLORS.map((color) => (
            <option key={color} value={color} />
          ))}
        </datalist>
      </Field>
      <Field label="Единица">
        <select
          className="h-8 rounded-lg border bg-background px-2 disabled:opacity-50"
          disabled={product !== null}
          {...field('unit')}
        >
          <option value="шт">шт</option>
          <option value="м">м</option>
        </select>
      </Field>
      {!product && (
        <Field label="Начальный остаток">
          <Input required inputMode="decimal" {...field('stock')} />
        </Field>
      )}
      <Field label="Минимальный остаток">
        <Input required inputMode="decimal" {...field('minQty')} />
      </Field>
      <Field label="Цена закупки, ₸">
        <Input required inputMode="numeric" {...field('price')} />
      </Field>
    </FormDialog>
  )
}