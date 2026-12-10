import { useCallback, useEffect, useState } from 'react'
import { MovementForm, ProductForm } from '@/components/forms'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { api, formatNumber, type Movement, type MovementType, type Product } from '@/lib/api'

type Dialog =
  | { kind: 'movement'; type: MovementType; product: Product }
  | { kind: 'product'; product: Product | null }
  | null

const typeNames: Record<MovementType, string> = {
  in: 'Приход',
  out: 'Расход',
  adjust: 'Корректировка',
}

export default function App() {
  const [products, setProducts] = useState<Product[]>([])
  const [movements, setMovements] = useState<Movement[]>([])
  const [tab, setTab] = useState<'stock' | 'history'>('stock')
  const [search, setSearch] = useState('')
  const [category, setCategory] = useState('')
  const [onlyLow, setOnlyLow] = useState(false)
  const [dialog, setDialog] = useState<Dialog>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  const load = useCallback(async () => {
    try {
      const [nextProducts, nextMovements] = await Promise.all([
        api<Product[]>('/products'),
        api<Movement[]>('/movements'),
      ])
      setProducts(nextProducts)
      setMovements(nextMovements)
      setError('')
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  const categories = [...new Set(products.map((p) => p.category))]
  const query = search.trim().toLowerCase()
  const visible = products.filter(
    (p) =>
      (!category || p.category === category) &&
      (!onlyLow || p.low) &&
      `${p.name} ${p.sku}`.toLowerCase().includes(query),
  )
  const stats = [
    { label: 'Позиций', value: products.length },
    { label: 'Заканчивается', value: products.filter((p) => p.low).length },
    {
      label: 'Стоимость склада, ₸',
      value: Math.round(products.reduce((sum, p) => sum + p.stock * p.price, 0)),
    },
  ]
  const close = () => setDialog(null)

  return (
    <main className="mx-auto flex max-w-5xl flex-col gap-4 p-4">
      <header className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-2xl font-semibold">Склад электротоваров</h1>
        <Button onClick={() => setDialog({ kind: 'product', product: null })}>
          + Новый товар
        </Button>
      </header>

      <div className="grid gap-3 sm:grid-cols-3">
        {stats.map((stat) => (
          <Card key={stat.label}>
            <CardHeader>
              <CardDescription>{stat.label}</CardDescription>
              <CardTitle className="text-2xl">{formatNumber(stat.value)}</CardTitle>
            </CardHeader>
          </Card>
        ))}
      </div>

      <div className="flex gap-2">
        <Button variant={tab === 'stock' ? 'default' : 'outline'} onClick={() => setTab('stock')}>
          Остатки
        </Button>
        <Button variant={tab === 'history' ? 'default' : 'outline'} onClick={() => setTab('history')}>
          История
        </Button>
      </div>

      {error && <p className="text-sm text-destructive">{error}</p>}
      {loading && <p className="text-sm text-muted-foreground">Загрузка…</p>}

      {tab === 'stock' && (
        <>
          <div className="flex flex-wrap items-center gap-2">
            <Input
              className="sm:max-w-xs"
              placeholder="Поиск по названию или артикулу"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
            <select
              aria-label="Категория"
              className="h-8 rounded-lg border bg-background px-2 text-sm"
              value={category}
              onChange={(e) => setCategory(e.target.value)}
            >
              <option value="">Все категории</option>
              {categories.map((name) => (
                <option key={name}>{name}</option>
              ))}
            </select>
            <label className="flex items-center gap-1.5 text-sm">
              <input type="checkbox" checked={onlyLow} onChange={(e) => setOnlyLow(e.target.checked)} />
              Только заканчивающиеся
            </label>
          </div>

          <Card>
            <CardContent className="divide-y">
              {visible.map((product) => (
                <div key={product.id} className="flex flex-wrap items-center gap-3 py-3">
                  <button
                    className="min-w-48 flex-1 text-left"
                    title="Изменить товар"
                    onClick={() => setDialog({ kind: 'product', product })}
                  >
                    <div className="font-medium hover:underline">{product.name}</div>
                    <div className="text-xs text-muted-foreground">
                      {product.sku} · {product.category}
                    </div>
                  </button>
                  <div className="flex items-center gap-2">
                    {product.low && <Badge variant="destructive">мало</Badge>}
                    <span className="min-w-20 text-right font-semibold tabular-nums">
                      {formatNumber(product.stock)} {product.unit}
                    </span>
                  </div>
                  <div className="flex gap-1">
                    <Button size="sm" onClick={() => setDialog({ kind: 'movement', type: 'in', product })}>
                      Приход
                    </Button>
                    <Button size="sm" variant="secondary" onClick={() => setDialog({ kind: 'movement', type: 'out', product })}>
                      Расход
                    </Button>
                    <Button size="sm" variant="ghost" onClick={() => setDialog({ kind: 'movement', type: 'adjust', product })}>
                      Пересчёт
                    </Button>
                  </div>
                </div>
              ))}
              {!loading && visible.length === 0 && (
                <p className="py-3 text-muted-foreground">Ничего не найдено</p>
              )}
            </CardContent>
          </Card>
        </>
      )}

      {tab === 'history' && (
        <Card>
          <CardHeader>
            <CardTitle>Последние 100 операций</CardTitle>
          </CardHeader>
          <CardContent className="divide-y">
            {movements.map((m) => (
              <div key={m.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                <div>
                  <div className="font-medium">{m.name}</div>
                  <div className="text-xs text-muted-foreground">
                    {new Date(m.createdAt).toLocaleString('ru-RU')} · {typeNames[m.type]}
                    {m.author && ` · ${m.author}`}
                    {m.comment && ` · ${m.comment}`}
                  </div>
                </div>
                <span className="font-semibold tabular-nums">
                  {m.qty > 0 && '+'}
                  {formatNumber(m.qty)} {m.unit}
                </span>
              </div>
            ))}
            {!loading && movements.length === 0 && (
              <p className="py-2 text-muted-foreground">Операций пока нет</p>
            )}
          </CardContent>
        </Card>
      )}

      {dialog?.kind === 'movement' && (
        <MovementForm product={dialog.product} type={dialog.type} onClose={close} onSaved={load} />
      )}
      {dialog?.kind === 'product' && (
        <ProductForm product={dialog.product} categories={categories} onClose={close} onSaved={load} />
      )}
    </main>
  )
}