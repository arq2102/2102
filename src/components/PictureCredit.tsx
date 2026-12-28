import type { Credit } from '@/lib/api'

// Подпись под картинкой из интернета: автор, лицензия и ссылка на источник
export function PictureCredit({ credit }: { credit: Credit | null }) {
  if (!credit?.imageSource) return null
  return (
    <div className="text-xs wrap-break-word text-muted-foreground">
      <p>Автор: {credit.imageAuthor || 'не указан'}</p>
      <p>Лицензия: {credit.imageLicense || 'не указана'}</p>
      <a href={credit.imageSource} target="_blank" rel="noreferrer" className="underline">
        Источник: Wikimedia Commons
      </a>
    </div>
  )
}
