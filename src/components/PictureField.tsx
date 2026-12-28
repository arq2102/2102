import { useRef, useState } from 'react'
import { ProductImage } from '@/components/dashboard'
import { PictureCredit } from '@/components/PictureCredit'
import { Button } from '@/components/ui/button'
import { api, type Credit, type Product } from '@/lib/api'

type Kind = 'own' | 'drawn' | 'found'
// Картинка до и после улучшения. saved — её значение для формы, null — та, что уже стоит у товара
// credit — откуда исходная картинка
type Pair = { before: string; saved: string | null; after: string; credit: Credit | null }
// Что сказала модель, которая посмотрела на картинки: все попытки и номер лучшей.
// model пустая — картинку не рисовали, а только проверили.
// picture null — модель не нарисовала, score null — проверить не получилось
type Attempt = { model: string; picture: string | null; score: number | null; comment: string }
type Check = { good: boolean; best: number; attempts: Attempt[] }
// Картинки из Wikimedia Commons. best — номер самой подходящей, -1 — ни одна не подошла
type FoundPicture = {
  picture: string
  title: string
  page: string
  author: string
  license: string
  score: number | null
  comment: string
}
type Found = { query: string; best: number; pictures: FoundPicture[] }
type Prepared = { picture: string; check: Check }

// Лицензии CC BY требуют отметить, что картинку изменили
const EDITED = ', изменено ИИ'
const edited = (credit: Credit | null) =>
  credit?.imageSource && !credit.imageLicense.endsWith(EDITED)
    ? { ...credit, imageLicense: credit.imageLicense + EDITED }
    : credit

// Рисует фото на canvas и возвращает JPEG в виде data:-строки
function toJpeg(photo: ImageBitmap, width: number, height: number, scale: number) {
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(width)
  canvas.height = Math.round(height)
  const context = canvas.getContext('2d')!
  context.fillStyle = 'white'
  context.fillRect(0, 0, canvas.width, canvas.height)
  const w = photo.width * scale
  const h = photo.height * scale
  context.drawImage(photo, (canvas.width - w) / 2, (canvas.height - h) / 2, w, h)
  return canvas.toDataURL('image/jpeg', 0.9)
}

// Фото с телефона весит мегабайты, поэтому уменьшаем его прямо в браузере
async function readPhoto(file: File) {
  const photo = await createImageBitmap(file).catch(() => {
    throw new Error('Не удалось открыть файл. Подойдёт фото JPG, PNG или WebP')
  })
  const longest = Math.max(photo.width, photo.height)
  const scale = Math.min(1, 1024 / longest)
  return toJpeg(photo, photo.width * scale, photo.height * scale, scale)
}

// Картинка, которая сейчас показана в редакторе, в виде JPEG. Рисунки SVG модель не понимает
async function shownPicture(src: string, size: number) {
  const image = new Image()
  image.src = src
  await image.decode().catch(() => {
    throw new Error('Не удалось открыть картинку')
  })
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = size
  const context = canvas.getContext('2d')!
  context.fillStyle = 'white'
  context.fillRect(0, 0, size, size)
  // Картинка помещается в квадрат целиком. У SVG без размеров берём квадрат
  const width = image.naturalWidth || size
  const height = image.naturalHeight || size
  const scale = size / Math.max(width, height)
  const [w, h] = [width * scale, height * scale]
  context.drawImage(image, (size - w) / 2, (size - h) / 2, w, h)
  return canvas.toDataURL('image/jpeg', 0.9)
}

// Выбор картинки. Результат живёт только на странице, пока не нажали «Сохранить»
export function PictureField(props: {
  product: Product | null
  info: { name: string; description: string; category: string; color: string }
  value: string | null // новая картинка или null — оставить прежнюю
  credit: Credit | null // откуда новая картинка, null — не из интернета
  busy: boolean
  onChange: (picture: string | null, credit: Credit | null) => void
  onBusyChange: (busy: boolean) => void
}) {
  const { product, info, value, credit, busy, onChange, onBusyChange } = props
  const fileInput = useRef<HTMLInputElement>(null)
  const shown = useRef<HTMLDivElement>(null)
  const [kind, setKind] = useState<Kind | null>(null)
  const [check, setCheck] = useState<Check | null>(null)
  const [found, setFound] = useState<Found | null>(null)
  const [pair, setPair] = useState<Pair | null>(null)
  const [error, setError] = useState('')
  // Подпись той картинки, которая сейчас показана
  const shownCredit = value || !product ? credit : {
    imageAuthor: product.imageAuthor,
    imageLicense: product.imageLicense,
    imageSource: product.imageSource,
  }

  async function run(nextKind: Kind, getPicture: () => Promise<{ picture: string; check?: Check }>) {
    onBusyChange(true)
    setError('')
    try {
      const next = await getPicture()
      onChange(next.picture, null)
      setCheck(next.check ?? null)
      setFound(null)
      setPair(null)
      setKind(nextKind)
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      onBusyChange(false)
    }
  }

  const upload = (file: File) =>
    run('own', async () => ({ picture: await readPhoto(file) }))

  // Улучшает картинку, которая сейчас показана. Повторное улучшение снова берёт исходную
  async function improve() {
    const src = shown.current?.querySelector('img')?.src
    if (!src) return
    const original = pair ?? { before: src, saved: value, credit: shownCredit }
    onBusyChange(true)
    setError('')
    try {
      const photo = await shownPicture(original.before, 512)
      const next = await api<Prepared>('/images/improve', 'POST', { photo })
      setPair({ ...original, after: next.picture })
      setCheck(next.check)
      // Если товар изменился, оставляем исходную. Человек может выбрать иначе
      if (next.check.good) onChange(next.picture, edited(original.credit))
      else onChange(original.saved, original.credit)
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      onBusyChange(false)
    }
  }

  function hasName() {
    if (info.name.trim()) return true
    setError('Сначала введите название товара')
    return false
  }

  // Картинку не меняет, только показывает оценку
  async function review() {
    const src = shown.current?.querySelector('img')?.src
    if (!src || !hasName()) return
    onBusyChange(true)
    setError('')
    setCheck(null)
    setPair(null)
    try {
      const photo = await shownPicture(src, 768)
      setCheck(await api<Check>('/images/check', 'POST', { ...info, photo }))
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      onBusyChange(false)
    }
  }

  function choose(item: FoundPicture) {
    onChange(item.picture, {
      imageAuthor: item.author,
      imageLicense: item.license,
      imageSource: item.page,
    })
    setCheck(null)
    setPair(null)
    setKind('found')
  }

  // Подходящую картинку выбираем сразу, но человек может взять другую
  async function search() {
    if (!hasName()) return
    onBusyChange(true)
    setError('')
    setCheck(null)
    setFound(null)
    setPair(null)
    try {
      const next = await api<Found>('/images/search', 'POST', info)
      setFound(next)
      if (next.best >= 0) choose(next.pictures[next.best])
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      onBusyChange(false)
    }
  }

  function draw() {
    if (!hasName()) return
    void run('drawn', () => api<Prepared>('/images/draw', 'POST', info))
  }

  function reset() {
    onChange(null, null)
    setKind(null)
    setCheck(null)
    setFound(null)
    setPair(null)
    setError('')
  }

  return (
    <div className="flex flex-col gap-3">
      <div className="flex gap-3">
        <div ref={shown} className="flex w-32 shrink-0 flex-col gap-1">
          {value || product ? (
            <ProductImage
              product={{ sku: '', image: '', ...product, preview: value ?? product?.preview }}
              className={`size-32 ${busy ? 'opacity-40' : ''}`}
            />
          ) : (
            <div className="flex size-32 items-center justify-center rounded-lg border border-dashed text-xs text-muted-foreground">
              Нет картинки
            </div>
          )}
          <p className="text-xs text-muted-foreground" role="status">
            {busy ? 'Готовлю и проверяю, до минуты…' : value ? 'Ещё не сохранена' : ''}
          </p>
          <PictureCredit credit={shownCredit} />
        </div>

        <div className="flex min-w-0 flex-1 flex-col items-start gap-1.5">
          <input
            ref={fileInput}
            type="file"
            accept="image/jpeg,image/png,image/webp"
            aria-label="Файл с фото товара"
            className="hidden"
            onChange={(e) => {
              const file = e.target.files?.[0]
              e.target.value = '' // чтобы можно было выбрать тот же файл ещё раз
              if (file) void upload(file)
            }}
          />
          <Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => fileInput.current?.click()}>
            {kind === 'own' ? 'Загрузить другое фото' : 'Загрузить своё фото'}
          </Button>
          <Button type="button" size="sm" variant="outline" disabled={busy} onClick={draw}>
            {kind === 'drawn' ? 'Создать ещё раз' : 'Создать по описанию'}
          </Button>
          <Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => void search()}>
            {found ? 'Найти ещё раз' : 'Найти в интернете'}
          </Button>
          {(value || product) && (
            <Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => void review()}>
              Проверить картинку
            </Button>
          )}
          {(value || product) && (
            <Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => void improve()}>
              {pair ? 'Улучшить ещё раз' : 'Улучшить картинку'}
            </Button>
          )}
          {value && (
            <Button type="button" size="sm" variant="ghost" disabled={busy} onClick={reset}>
              {product ? 'Вернуть прежнюю' : 'Убрать картинку'}
            </Button>
          )}
          {error && <p className="text-xs text-destructive">{error}</p>}
        </div>
      </div>
      {pair && !busy && (
        <BeforeAfter pair={pair} selected={value} onSelect={onChange} />
      )}
      {check && !busy && <CheckResult check={check} improved={pair !== null} />}
      {found && !busy && (
        <FoundPictures found={found} selected={value} onSelect={choose} onDraw={draw} />
      )}
    </div>
  )
}

function BeforeAfter(props: {
  pair: Pair
  selected: string | null
  onSelect: (picture: string | null, credit: Credit | null) => void
}) {
  const { pair, selected, onSelect } = props
  const sides = [
    { label: 'До', src: pair.before, value: pair.saved, credit: pair.credit },
    { label: 'После', src: pair.after, value: pair.after, credit: edited(pair.credit) },
  ]
  return (
    <section aria-label="До и после" className="flex flex-col gap-2 rounded-lg border p-3 text-xs">
      <h3 className="text-sm font-medium">До и после: выберите, какую сохранить</h3>
      <div className="grid grid-cols-2 gap-2">
        {sides.map((side) => {
          const chosen = side.value === selected
          return (
            <button
              key={side.label}
              type="button"
              aria-pressed={chosen}
              className={`flex cursor-pointer flex-col gap-1 rounded-lg border p-2 text-left ${
                chosen ? 'border-green-600 ring-2 ring-green-600' : ''
              }`}
              onClick={() => onSelect(side.value, side.credit)}
            >
              <span className="text-sm font-medium">{side.label}</span>
              <img
                src={side.src}
                alt={side.label}
                className="h-36 w-full rounded-md bg-muted object-contain"
              />
              <span className="font-medium">{chosen ? '✓ Выбрана' : 'Выбрать'}</span>
            </button>
          )
        })}
      </div>
    </section>
  )
}

function FoundPictures(props: {
  found: Found
  selected: string | null
  onSelect: (item: FoundPicture) => void
  onDraw: () => void
}) {
  const { found, selected, onSelect, onDraw } = props
  return (
    <section aria-label="Найденные картинки" className="flex flex-col gap-2 rounded-lg border p-3 text-xs">
      <h3 className="text-sm font-medium">Найдено в Wikimedia Commons: {found.pictures.length}</h3>
      <p className="text-muted-foreground">Запросы: {found.query}</p>
      {found.pictures.length > 0 && (
        <ul className="grid grid-cols-2 gap-2">
          {found.pictures.map((item) => {
            const chosen = item.picture === selected
            return (
              <li
                key={item.page}
                className={`flex min-w-0 flex-col gap-1 rounded-lg border p-2 wrap-break-word ${
                  chosen ? 'border-green-600 ring-2 ring-green-600' : ''
                }`}
              >
                <button
                  type="button"
                  aria-pressed={chosen}
                  className="flex cursor-pointer flex-col gap-1 text-left"
                  onClick={() => onSelect(item)}
                >
                  <img
                    src={item.picture}
                    alt={item.title}
                    className="h-28 w-full rounded-md bg-muted object-contain"
                  />
                  <Score score={item.score} />
                  <span>{item.comment}</span>
                  <span className="font-medium">{chosen ? '✓ Выбрана' : 'Выбрать'}</span>
                </button>
                <a
                  href={item.page}
                  target="_blank"
                  rel="noreferrer"
                  className="text-muted-foreground underline"
                >
                  {[item.author, item.license].filter(Boolean).join(', ') || 'Источник'}
                </a>
              </li>
            )
          })}
        </ul>
      )}
      {found.best < 0 && (
        <div className="flex flex-col items-start gap-2">
          <p className="text-destructive">Ничего подходящего не нашлось. Можно нарисовать картинку.</p>
          <Button type="button" size="sm" onClick={onDraw}>
            Нарисовать по описанию
          </Button>
        </div>
      )}
    </section>
  )
}

function CheckResult({ check, improved }: { check: Check; improved: boolean }) {
  return (
    <section aria-label="Проверка картинки" className="flex flex-col gap-2 rounded-lg border p-3 text-xs">
      <h3 className="text-sm font-medium">Проверка картинки: Gemma посмотрела и оценила</h3>
      <ol className="flex flex-col gap-2">
        {check.attempts.map((attempt, index) => (
          <li key={index} className="flex items-start gap-2">
            {attempt.picture ? (
              <img
                src={attempt.picture}
                alt={`Попытка ${index + 1}`}
                className="size-14 shrink-0 rounded-md object-contain"
              />
            ) : (
              <div className="size-14 shrink-0 rounded-md border border-dashed" />
            )}
            <div className="min-w-0 flex-1 wrap-break-word">
              <div className="flex flex-wrap items-center gap-x-2">
                <Score score={attempt.score} />
                {attempt.model && (
                  <span className="text-muted-foreground">
                    Попытка {index + 1}, {attempt.model}
                  </span>
                )}
                {attempt.model && index === check.best && <span className="font-medium">лучшая</span>}
              </div>
              <p>{attempt.comment}</p>
            </div>
          </li>
        ))}
      </ol>
      {!check.good && (
        <p className="text-destructive">
          {improved
            ? 'Улучшить без ошибок не получилось, поэтому выбрана картинка «До». Можно попробовать ещё раз.'
            : 'Картинка не подходит. Создайте новую или загрузите другое фото.'}
        </p>
      )}
    </section>
  )
}

function Score({ score }: { score: number | null }) {
  if (score === null) return <span className="text-muted-foreground">без оценки</span>
  // С 8 баллов картинка считается хорошей, так же решает сервер
  return (
    <span className={`text-sm font-semibold ${score >= 8 ? 'text-green-700' : 'text-destructive'}`}>
      {score} из 10: {score >= 8 ? 'тот товар' : score >= 4 ? 'есть замечания' : 'не тот товар'}
    </span>
  )
}
