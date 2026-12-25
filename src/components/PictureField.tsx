import { useRef, useState } from 'react'
import { ProductImage } from '@/components/dashboard'
import { Button } from '@/components/ui/button'
import { api, type Product } from '@/lib/api'

type Source = { photo: string; square: string }
type Kind = 'own' | 'improved' | 'drawn'
// Что сказала модель, которая посмотрела на картинку. score null — проверка не удалась
type Check = { score: number | null; good: boolean; comment: string; attempts: number }
type Prepared = { picture: string; check: Check }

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
async function readPhoto(file: File): Promise<Source> {
  const photo = await createImageBitmap(file).catch(() => {
    throw new Error('Не удалось открыть файл. Подойдёт фото JPG, PNG или WebP')
  })
  const longest = Math.max(photo.width, photo.height)
  const scale = Math.min(1, 1024 / longest)
  return {
    photo: toJpeg(photo, photo.width * scale, photo.height * scale, scale),
    // Для ИИ нужен квадрат 512×512: фото помещается в него целиком
    square: toJpeg(photo, 512, 512, 512 / longest),
  }
}

// Выбор картинки. Результат живёт только на странице, пока не нажали «Сохранить»
export function PictureField(props: {
  product: Product | null
  info: { name: string; description: string; category: string; color: string }
  value: string | null // новая картинка или null — оставить прежнюю
  busy: boolean
  onChange: (picture: string | null) => void
  onBusyChange: (busy: boolean) => void
}) {
  const { product, info, value, busy, onChange, onBusyChange } = props
  const fileInput = useRef<HTMLInputElement>(null)
  const [source, setSource] = useState<Source | null>(null)
  const [kind, setKind] = useState<Kind | null>(null)
  const [check, setCheck] = useState<Check | null>(null)
  const [error, setError] = useState('')

  async function run(nextKind: Kind, getPicture: () => Promise<{ picture: string; check?: Check }>) {
    onBusyChange(true)
    setError('')
    try {
      const next = await getPicture()
      onChange(next.picture)
      setCheck(next.check ?? null)
      setKind(nextKind)
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      onBusyChange(false)
    }
  }

  const upload = (file: File) =>
    run('own', async () => {
      const next = await readPhoto(file)
      setSource(next)
      return { picture: next.photo }
    })

  const improve = (photo: string) =>
    run('improved', () => api<Prepared>('/images/improve', 'POST', { photo }))

  function draw() {
    if (!info.name.trim()) {
      setError('Сначала введите название товара')
      return
    }
    void run('drawn', () => api<Prepared>('/images/draw', 'POST', info))
  }

  function reset() {
    onChange(null)
    setSource(null)
    setKind(null)
    setCheck(null)
    setError('')
  }

  return (
    <div className="flex gap-3">
      <div className="flex w-32 shrink-0 flex-col gap-1">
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
          {source ? 'Загрузить другое фото' : 'Загрузить своё фото'}
        </Button>
        {source && kind !== 'own' && (
          <Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => void run('own', async () => ({ picture: source.photo }))}>
            Оставить моё фото как есть
          </Button>
        )}
        {source && (
          <Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => void improve(source.square)}>
            {kind === 'improved' ? 'Улучшить ещё раз' : 'Улучшить моё фото через ИИ'}
          </Button>
        )}
        <Button type="button" size="sm" variant="outline" disabled={busy} onClick={draw}>
          {kind === 'drawn' ? 'Создать ещё раз' : 'Создать по описанию'}
        </Button>
        {value && (
          <Button type="button" size="sm" variant="ghost" disabled={busy} onClick={reset}>
            {product ? 'Вернуть прежнюю' : 'Убрать картинку'}
          </Button>
        )}
        {check && !busy && <CheckResult check={check} />}
        {error && <p className="text-xs text-destructive">{error}</p>}
      </div>
    </div>
  )
}

function CheckResult({ check }: { check: Check }) {
  if (check.score === null) {
    return <p className="text-xs text-muted-foreground">ИИ не смог проверить картинку, посмотрите сами</p>
  }
  return (
    <p className={`text-xs wrap-break-word ${check.good ? 'text-green-700' : 'text-destructive'}`}>
      Проверка ИИ: {check.score} из 10. {check.comment}
      {!check.good && ' Лучше создать ещё раз или загрузить своё фото.'}
    </p>
  )
}
