import { Link } from 'react-router'

export function NotFoundPage() {
  return (
    <main className="mx-auto flex max-w-5xl flex-col gap-4 p-4">
      <Link to="/">← Все товары</Link>
      <h1 className="text-2xl font-semibold">Страница не найдена</h1>
    </main>
  )
}
