import { useCallback, useEffect, useState } from 'react'
import { Filters, Header, HistoryList, StatsCards } from '@/components/dashboard'
import { MovementForm, ProductForm } from '@/components/forms'
import { ProductRow } from '@/components/ProductRow'
import { Button } from '@/components/ui/button'
import { api, formatNumber, type Movement, type MovementType, type Product } from '@/lib/api'

// Остаток и подпись строки хранятся здесь, а не в ProductRow:
// строка исчезает при фильтре и поиске, и её состояние пропадало бы вместе с ней
type RowState = { stock: number; message: string }

type Dialog =
  | { kind: 'movement'; type: MovementType; product: Product }
  | { kind: 'product'; product: Product | null }
  | null

// Ключ, под которым остатки лежат в localStorage
const STORAGE_KEY = 'stocks'
// Ключ для выбранной категории
const CATEGORY_KEY = 'category'

// Сохранённые остатки: { id товара: остаток }.
// Испорченные записи пропускаем: для этих товаров возьмётся остаток из базы
function readStocks(): Record<number, number> {
  try {
    const data: unknown = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '{}')
    return Object.fromEntries(
      Object.entries(data ?? {}).filter(([, stock]) => Number.isFinite(stock) && stock >= 0),
    )
  } catch {
    return {}
  }
}

export default function App() {
  const [products, setProducts] = useState<Product[]>([])
  const [movements, setMovements] = useState<Movement[]>([])
  const [rows, setRows] = useState<Record<number, RowState>>({})
  const [tab, setTab] = useState<'stock' | 'history'>('stock')
  const [search, setSearch] = useState('')
  // При старте берём сохранённую категорию, а если её нет — «Все категории»
  const [category, setCategory] = useState(() => localStorage.getItem(CATEGORY_KEY) ?? '')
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
      // Остаток берём из localStorage, а если там пусто — начальный (p.stock из базы)
      const saved = readStocks()
      setRows(
        Object.fromEntries(
          nextProducts.map((p) => [p.id, { stock: saved[p.id] ?? p.stock, message: '' }]),
        ),
      )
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

  // Сохраняем остатки, когда они меняются
  useEffect(() => {
    // Пока товары не загружены, rows пуст: не затираем сохранённое
    if (Object.keys(rows).length === 0) return
    const stocks = Object.fromEntries(Object.entries(rows).map(([id, row]) => [id, row.stock]))
    localStorage.setItem(STORAGE_KEY, JSON.stringify(stocks))
    console.log('сохраняю остатки')
  }, [rows])

  // Сохраняем выбранную категорию, когда она меняется
  useEffect(() => {
    localStorage.setItem(CATEGORY_KEY, category)
  }, [category])

  // Товары с текущим остатком из rows: от него зависят «Заканчивается» и фильтр
  const liveProducts = products.map((p) => {
    const stock = rows[p.id]?.stock ?? p.stock
    return { ...p, stock, low: stock < p.minQty }
  })

  // Всего на складе: сумма остатков всех товаров
  const quantity = liveProducts.reduce((sum, p) => sum + p.stock, 0)

  // Заголовок вкладки браузера обновляется, только когда меняется quantity
  useEffect(() => {
    document.title = `Всего товаров: ${formatNumber(quantity)}`
  }, [quantity])

  function changeStock(product: Product, delta: number) {
    const current = rows[product.id]?.stock ?? product.stock
    // Остаток не может быть меньше нуля
    const next = Math.max(0, current + delta)
    const changed = formatNumber(Math.abs(next - current))
    const message = delta > 0 ? `Добавили ${changed}` : `Списали ${changed}`
    setRows((prev) => ({ ...prev, [product.id]: { stock: next, message } }))
    console.log(product.name, next)
  }

  const categories = [...new Set(products.map((p) => p.category))]
  // Сохранённой категории может уже не быть — тогда показываем все товары
  const activeCategory = categories.includes(category) ? category : ''
  const query = search.trim().toLowerCase()
  const visible = liveProducts.filter(
    (p) =>
      (!activeCategory || p.category === activeCategory) &&
      (!onlyLow || p.low) &&
      `${p.name} ${p.sku}`.toLowerCase().includes(query),
  )
  const close = () => setDialog(null)

  return (
    <main className="mx-auto flex max-w-5xl flex-col gap-4 p-4">
      <Header>
        <Button onClick={() => setDialog({ kind: 'product', product: null })}>+ Новый товар</Button>
        <Button variant="outline" onClick={() => location.assign('/logout')}>
          Выйти
        </Button>
      </Header>

      <StatsCards products={liveProducts} />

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
          <Filters
            categories={categories}
            search={search}
            category={activeCategory}
            onlyLow={onlyLow}
            onSearchChange={setSearch}
            onCategoryChange={setCategory}
            onOnlyLowChange={setOnlyLow}
          />
          <div className="divide-y">
            {visible.map((product) => (
              <ProductRow
                key={product.id}
                product={product}
                message={rows[product.id]?.message ?? ''}
                onChange={(delta) => changeStock(product, delta)}
              />
            ))}
          </div>
        </>
      )}

      {tab === 'history' && <HistoryList movements={movements} loading={loading} />}

      {dialog?.kind === 'movement' && (
        <MovementForm product={dialog.product} type={dialog.type} onClose={close} onSaved={load} />
      )}
      {dialog?.kind === 'product' && (
        <ProductForm product={dialog.product} categories={categories} onClose={close} onSaved={load} />
      )}
    </main>
  )
}