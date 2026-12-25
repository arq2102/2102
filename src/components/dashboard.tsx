import type { ReactNode } from 'react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { formatNumber, type Movement, type MovementType, type Product } from '@/lib/api'

// Шапка: кнопки передаются как children
export function Header({ children }: { children: ReactNode }) {
  return (
    <header className="flex flex-wrap items-center justify-between gap-2">
      <h1 className="text-2xl font-semibold">Склад электротоваров</h1>
      <div className="flex gap-2">{children}</div>
    </header>
  )
}

function StatCard({ label, children }: { label: string; children: ReactNode }) {
  return (
    <Card>
      <CardHeader>
        <CardDescription>{label}</CardDescription>
        <CardTitle className="text-2xl">{children}</CardTitle>
      </CardHeader>
    </Card>
  )
}

// «Заканчивается» — товары, у которых на складе меньше этого количества
const ENDING_LIMIT = 3

export function StatsCards({ products }: { products: Product[] }) {
  const low = products.filter((p) => p.stock < ENDING_LIMIT).length
  const total = Math.round(products.reduce((sum, p) => sum + p.stock * p.price, 0))
  // Не состояние: вычисляется из остатков при каждой перерисовке
  const quantity = products.reduce((sum, p) => sum + p.stock, 0)

  return (
    <div className="grid gap-3 sm:grid-cols-4">
      <StatCard label="Позиций">{formatNumber(products.length)}</StatCard>
      <StatCard label="Заканчивается">{formatNumber(low)}</StatCard>
      <StatCard label="Стоимость склада, ₸">{formatNumber(total)}</StatCard>
      <StatCard label="Всего на складе">{formatNumber(quantity)}</StatCard>
    </div>
  )
}

// Контролируемый компонент: значения и изменения приходят из App
export function Filters(props: {
  categories: string[]
  search: string
  category: string
  onlyLow: boolean
  onSearchChange: (value: string) => void
  onCategoryChange: (value: string) => void
  onOnlyLowChange: (value: boolean) => void
}) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      <Input
        className="sm:max-w-xs"
        placeholder="Поиск по названию или артикулу"
        value={props.search}
        onChange={(e) => props.onSearchChange(e.target.value)}
      />
      <select
        aria-label="Категория"
        className="h-8 rounded-lg border bg-background px-2 text-sm"
        value={props.category}
        onChange={(e) => props.onCategoryChange(e.target.value)}
      >
        <option value="">Все категории</option>
        {props.categories.map((name) => (
          <option key={name}>{name}</option>
        ))}
      </select>
      <label className="flex items-center gap-1.5 text-sm">
        <input
          type="checkbox"
          checked={props.onlyLow}
          onChange={(e) => props.onOnlyLowChange(e.target.checked)}
        />
        Только заканчивающиеся
      </label>
    </div>
  )
}

type ProductActions = {
  onEdit: (product: Product) => void
  onMovement: (type: MovementType, product: Product) => void
}

// Картинка из редактора, а если её нет — рисунок по артикулу
export function ProductImage(props: {
  product: Pick<Product, 'sku' | 'image' | 'preview'>
  className?: string
}) {
  const { product, className = 'size-14' } = props
  return (
    <img
      src={product.preview ?? `/api/images/${encodeURIComponent(product.image || product.sku)}`}
      alt=""
      className={`shrink-0 rounded-lg object-contain ${className}`}
    />
  )
}

// «Много» — когда на складе минимум в два раза больше минимального остатка
export function StockBadge({ product }: { product: Product }) {
  if (product.stock === 0) {
    return <Badge className="bg-red-600 text-white">отсутствует</Badge>
  }
  if (product.low) {
    return <Badge variant="destructive">мало</Badge>
  }
  if (product.minQty > 0 && product.stock >= product.minQty * 2) {
    return <Badge className="bg-green-100 text-green-700">много</Badge>
  }
  return null
}

function ProductRow({ product, onEdit, onMovement }: ProductActions & { product: Product }) {
  return (
    <div className="flex flex-wrap items-center gap-3 py-3">
      <ProductImage product={product} />
      <button className="min-w-48 flex-1 text-left" title="Изменить товар" onClick={() => onEdit(product)}>
        <div className="font-medium hover:underline">{product.name}</div>
        <div className="text-xs text-muted-foreground">
          {product.sku} · {product.category}
        </div>
      </button>
      <div className="flex items-center gap-2">
        <StockBadge product={product} />
        <span className="min-w-20 text-right font-semibold tabular-nums">
          {formatNumber(product.stock)} {product.unit}
        </span>
      </div>
      <div className="flex gap-1">
        <Button size="sm" className="bg-green-600 text-white hover:bg-green-700" onClick={() => onMovement('in', product)}>
          Приход
        </Button>
        <Button size="sm" className="bg-red-600 text-white hover:bg-red-700" onClick={() => onMovement('out', product)}>
          Расход
        </Button>
        <Button size="sm" className="bg-black text-white hover:bg-neutral-800" onClick={() => onMovement('adjust', product)}>
          Пересчёт
        </Button>
      </div>
    </div>
  )
}

export function StockList({
  products,
  loading,
  ...actions
}: ProductActions & { products: Product[]; loading: boolean }) {
  return (
    <Card>
      <CardContent className="divide-y">
        {products.map((product) => (
          <ProductRow key={product.id} product={product} {...actions} />
        ))}
        {!loading && products.length === 0 && (
          <p className="py-3 text-muted-foreground">Ничего не найдено</p>
        )}
      </CardContent>
    </Card>
  )
}

const typeNames: Record<MovementType, string> = {
  in: 'Приход',
  out: 'Расход',
  adjust: 'Корректировка',
}

const typeColors: Record<MovementType, string> = {
  in: 'text-green-600',
  out: 'text-red-600',
  adjust: '',
}

function HistoryRow({ movement: m }: { movement: Movement }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 py-2">
      <div>
        <div className="font-medium">{m.name}</div>
        <div className="text-xs text-muted-foreground">
          {new Date(m.createdAt).toLocaleString('ru-RU')} · {typeNames[m.type]}
          {m.author && ` · ${m.author}`}
          {m.comment && ` · ${m.comment}`}
        </div>
      </div>
      <span className={`font-semibold tabular-nums ${typeColors[m.type]}`}>
        {m.qty > 0 && '+'}
        {formatNumber(m.qty)} {m.unit}
      </span>
    </div>
  )
}

export function HistoryList({ movements, loading }: { movements: Movement[]; loading: boolean }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>Последние 100 операций</CardTitle>
      </CardHeader>
      <CardContent className="divide-y">
        {movements.map((movement) => (
          <HistoryRow key={movement.id} movement={movement} />
        ))}
        {!loading && movements.length === 0 && (
          <p className="py-2 text-muted-foreground">Операций пока нет</p>
        )}
      </CardContent>
    </Card>
  )
}