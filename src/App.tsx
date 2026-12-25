import { useCallback, useEffect, useRef, useState } from 'react'
import { Assistant } from '@/components/Assistant'
import { Filters, Header, HistoryList, StatsCards } from '@/components/dashboard'
import { MovementForm, ProductForm } from '@/components/forms'
import { ProductRow, type RowMessage } from '@/components/ProductRow'
import { Button } from '@/components/ui/button'
import { useStock } from '@/hooks/useStock'
import { api, formatNumber, type Movement, type MovementType, type Product } from '@/lib/api'

type Dialog =
  | { kind: 'movement'; type: MovementType; product: Product }
  | { kind: 'product'; product: Product | null }
  | null

// Ключ, под которым выбранная категория лежит в localStorage
const CATEGORY_KEY = 'category'

export default function App() {
  const [products, setProducts] = useState<Product[]>([])
  const [movements, setMovements] = useState<Movement[]>([])
  // Остатки и подписи хранятся здесь, а не в ProductRow:
  // строка исчезает при фильтре и поиске, и её состояние пропадало бы вместе с ней
  const { stocks, productsVersion, pictures, addPicture, refreshStock, changeStock } = useStock()
  const [messages, setMessages] = useState<Record<number, RowMessage>>({})
  const [saving, setSaving] = useState(false)
  const [tab, setTab] = useState<'stock' | 'history'>('stock')
  const [search, setSearch] = useState('')
  // При старте берём сохранённую категорию, а если её нет — «Все категории»
  const [category, setCategory] = useState(() => localStorage.getItem(CATEGORY_KEY) ?? '')
  const [onlyLow, setOnlyLow] = useState(false)
  const [dialog, setDialog] = useState<Dialog>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  const lastLoad = useRef(0)
  const load = useCallback(async () => {
    const current = ++lastLoad.current
    try {
      const [nextProducts, nextMovements] = await Promise.all([
        api<Product[]>('/products'),
        api<Movement[]>('/movements'),
        refreshStock(),
      ])
      // Пока ждали ответ, началась новая загрузка: этот список уже устарел
      if (current !== lastLoad.current) return
      setProducts(nextProducts)
      setMovements(nextMovements)
      setError('')
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setLoading(false)
    }
  }, [refreshStock])

  // Загружаем список при открытии и каждый раз, когда товары изменили в редакторе,
  // даже если это сделали на другом устройстве
  useEffect(() => {
    void load()
  }, [load, productsVersion])

  // Сохраняем выбранную категорию, когда она меняется
  useEffect(() => {
    localStorage.setItem(CATEGORY_KEY, category)
  }, [category])

  // Товары с текущим остатком из stocks: от него зависят «Заканчивается» и фильтр
  const liveProducts = products.map((p) => {
    const stock = stocks[p.id] ?? p.stock
    return { ...p, stock, low: stock < p.minQty, preview: pictures[p.image] }
  })

  // Всего на складе: сумма остатков всех товаров
  const quantity = liveProducts.reduce((sum, p) => sum + p.stock, 0)

  // Заголовок вкладки браузера обновляется, только когда меняется quantity
  useEffect(() => {
    document.title = `Всего товаров: ${formatNumber(quantity)}`
  }, [quantity])

  const showMessage = (id: number, text: string, isError = false) =>
    setMessages((prev) => ({ ...prev, [id]: { text, isError } }))

  async function productSaved(id: number, image: string, picture: string | null) {
    // Новая запись видна в KV не сразу, поэтому показываем картинку из редактора
    if (picture) addPicture(image, picture)
    await load()
    showMessage(id, 'Сохранено')
  }

  // Остаток меняет база, а страница показывает то, что она вернула
  async function saveChange(product: Product, delta: number) {
    const show = (text: string, isError = false) => showMessage(product.id, text, isError)

    setSaving(true)
    try {
      await changeStock(product.id, delta)
      show(`${delta > 0 ? 'Добавили' : 'Списали'} ${formatNumber(Math.abs(delta))}`)
    } catch (e) {
      show(e instanceof Error ? e.message : String(e), true)
    } finally {
      setSaving(false)
    }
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

      <Assistant />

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
                message={messages[product.id]}
                saving={saving}
                onChange={(delta) => void saveChange(product, delta)}
                onEdit={() => setDialog({ kind: 'product', product })}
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
        <ProductForm
          product={dialog.product}
          categories={categories}
          onClose={close}
          onSaved={(id, image, picture) => void productSaved(id, image, picture)}
          onDeleted={() => void load()}
        />
      )}
    </main>
  )
}