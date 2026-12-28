import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { PictureField } from '@/components/PictureField'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { api, formatNumber, toNumber, type Credit, type MovementType, type Product } from '@/lib/api'

// Окно с формой: сохраняет, показывает ошибку сервера и закрывается
function FormDialog(props: {
  title: string
  onClose: () => void
  validate?: () => boolean // false — в полях есть ошибки, сохранять нельзя
  busy?: boolean // ИИ готовит картинку, сохранять рано
  onSubmit: () => Promise<unknown>
  onDelete?: () => Promise<unknown> // есть только у редактора товара
  deleteWarning?: string
  children: ReactNode
}) {
  const ref = useRef<HTMLDialogElement>(null)
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    if (!ref.current?.open) ref.current?.showModal()
  }, [])

  async function run(action: () => Promise<unknown>) {
    setSaving(true)
    setError('')
    try {
      await action()
      props.onClose()
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
      setSaving(false)
    }
  }

  function submit(event: FormEvent) {
    event.preventDefault()
    if (props.validate && !props.validate()) {
      // Переходим к первому полю с ошибкой: в длинной форме его может быть не видно
      requestAnimationFrame(() =>
        ref.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus(),
      )
      return
    }
    void run(props.onSubmit)
  }

  return (
    <dialog
      ref={ref}
      onClose={props.onClose}
      className="m-auto w-[min(26rem,calc(100%-2rem))] rounded-xl border bg-background p-5 text-foreground backdrop:bg-black/50"
    >
      <form noValidate={props.validate !== undefined} onSubmit={submit} className="flex flex-col gap-3">
        <h2 className="text-lg font-semibold">{props.title}</h2>
        {props.children}
        {error && <p className="text-sm text-destructive">{error}</p>}
        <div className="flex justify-end gap-2">
          {props.onDelete && (
            <Button
              type="button"
              variant="destructive"
              className="mr-auto"
              disabled={saving}
              onClick={() => {
                if (confirm(props.deleteWarning)) void run(props.onDelete!)
              }}
            >
              Удалить
            </Button>
          )}
          <Button type="button" variant="outline" onClick={props.onClose}>
            Отмена
          </Button>
          <Button type="submit" disabled={saving || props.busy}>
            {saving ? 'Сохраняю…' : 'Сохранить'}
          </Button>
        </div>
      </form>
    </dialog>
  )
}

function Field(props: { label: string; error?: string; children: ReactNode }) {
  return (
    <label className="flex flex-col gap-1 text-sm font-medium">
      {props.label}
      {props.children}
      {props.error && <span className="text-xs font-normal text-destructive">{props.error}</span>}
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

type ProductFields = Record<
  | 'sku' | 'name' | 'description' | 'category' | 'color'
  | 'unit' | 'stock' | 'minQty' | 'price',
  string
>
type FieldErrors = Partial<ProductFields>

function quantityError(value: string, unit: string) {
  const qty = toNumber(value)
  if (Number.isNaN(qty)) return 'Введите число, например 10'
  if (qty < 0) return 'Не может быть меньше нуля'
  if (qty > 1_000_000) return 'Не больше 1 000 000'
  if (unit === 'шт' && !Number.isInteger(qty)) return 'Для штук нужно целое число'
  if (!/^\d+([.,]\d{1,2})?$/.test(value.trim())) return 'Не больше двух знаков после запятой'
}

// Подсказки для полей с ошибками. Сервер проверяет то же самое ещё раз
function validateProduct(form: ProductFields): FieldErrors {
  const errors: FieldErrors = {}
  const price = toNumber(form.price)

  if (!form.name.trim()) errors.name = 'Введите название товара'
  if (!form.sku.trim()) errors.sku = 'Введите артикул, например AVT-16'
  if (!form.category.trim()) errors.category = 'Выберите категорию или впишите новую'
  if (form.description.trim().length > 1000) errors.description = 'Не больше 1000 символов'
  for (const key of ['name', 'sku', 'category', 'color'] as const) {
    if (form[key].trim().length > 200) errors[key] = 'Не больше 200 символов'
  }

  errors.stock = quantityError(form.stock, form.unit)
  errors.minQty = quantityError(form.minQty, form.unit)

  if (Number.isNaN(price)) errors.price = 'Введите число, например 1500'
  else if (price < 0) errors.price = 'Цена не может быть отрицательной'
  else if (!Number.isSafeInteger(price)) errors.price = 'Нужно целое число тенге'

  return errors
}

export function ProductForm(props: {
  product: Product | null // null — новый товар
  categories: string[]
  onClose: () => void
  // image и picture — ключ новой картинки и она сама, если её меняли
  onSaved: (id: number, image: string, picture: string | null) => void
  onDeleted: () => void
}) {
  const { product } = props
  const [form, setForm] = useState<ProductFields>({
    sku: product?.sku ?? '',
    name: product?.name ?? '',
    description: product?.description ?? '',
    category: product?.category ?? '',
    color: product?.color ?? '',
    unit: product?.unit ?? 'шт',
    stock: String(product?.stock ?? 0),
    minQty: String(product?.minQty ?? 0),
    price: String(product?.price ?? 0),
  })
  const [picture, setPicture] = useState<string | null>(null)
  const [credit, setCredit] = useState<Credit | null>(null) // откуда новая картинка
  const [busy, setBusy] = useState(false)
  const [startStock] = useState(form.stock)
  // Подсказки появляются после первой попытки сохранить и исчезают, когда поле исправлено
  const [tried, setTried] = useState(false)
  const errors = tried ? validateProduct(form) : {}
  const field = (key: keyof ProductFields) => ({
    value: form[key],
    'aria-invalid': errors[key] !== undefined,
    onChange: (e: { target: { value: string } }) =>
      setForm({ ...form, [key]: e.target.value }),
  })

  return (
    <FormDialog
      title={product ? 'Изменить товар' : 'Новый товар'}
      onClose={props.onClose}
      busy={busy}
      validate={() => {
        setTried(true)
        return Object.values(validateProduct(form)).every((error) => error === undefined)
      }}
      onSubmit={async () => {
        const body = {
          ...form,
          // Остаток отправляем, только если его исправили
          stock: product && form.stock === startStock ? undefined : toNumber(form.stock),
          minQty: toNumber(form.minQty),
          price: toNumber(form.price),
          picture,
          ...credit,
        }
        if (product) {
          const { image } = await api<{ image: string }>(`/products/${product.id}`, 'PUT', body)
          props.onSaved(product.id, image, picture)
        } else {
          const { id, image } = await api<{ id: number; image: string }>('/products', 'POST', body)
          props.onSaved(id, image, picture)
        }
      }}
      onDelete={
        product
          ? async () => {
              await api(`/products/${product.id}`, 'DELETE')
              props.onDeleted()
            }
          : undefined
      }
      deleteWarning={
        product
          ? `Удалить «${product.name}»? На складе сейчас ${formatNumber(product.stock)} ${product.unit}. ` +
            'Остаток и история операций тоже удалятся, вернуть их нельзя.'
          : undefined
      }
    >
      <PictureField
        product={product}
        info={form}
        value={picture}
        credit={credit}
        busy={busy}
        onChange={(nextPicture, nextCredit) => {
          setPicture(nextPicture)
          setCredit(nextCredit)
        }}
        onBusyChange={setBusy}
      />
      <Field label="Название" error={errors.name}>
        <Input autoFocus {...field('name')} />
      </Field>
      <Field label="Описание" error={errors.description}>
        <textarea
          rows={2}
          placeholder="Необязательно"
          className="rounded-lg border bg-background px-2.5 py-1 font-normal aria-invalid:border-destructive"
          {...field('description')}
        />
      </Field>
      <Field label="Артикул" error={errors.sku}>
        <Input {...field('sku')} />
      </Field>
      <Field label="Категория" error={errors.category}>
        <Input list="categories" {...field('category')} />
        <datalist id="categories">
          {props.categories.map((category) => (
            <option key={category} value={category} />
          ))}
        </datalist>
      </Field>
      <div className="grid grid-cols-2 items-start gap-3">
        <Field label="Цвет" error={errors.color}>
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
        <Field label={product ? 'Остаток' : 'Начальный остаток'} error={errors.stock}>
          <Input inputMode="decimal" {...field('stock')} />
        </Field>
        <Field label="Минимальный остаток" error={errors.minQty}>
          <Input inputMode="decimal" {...field('minQty')} />
        </Field>
        <Field label="Цена закупки, ₸" error={errors.price}>
          <Input inputMode="numeric" {...field('price')} />
        </Field>
      </div>
    </FormDialog>
  )
}