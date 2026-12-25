import { Link, useParams } from 'react-router'

// Страница одного товара: /product/5 → id = "5"
export function ProductPage() {
  const { id } = useParams()

  return (
    <main className="mx-auto flex max-w-5xl flex-col gap-4 p-4">
      <Link to="/">← Все товары</Link>
      <h1 className="text-6xl font-semibold">{id}</h1>
    </main>
  )
}
