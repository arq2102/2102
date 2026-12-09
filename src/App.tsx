import { useState } from 'react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card'
import { Input } from '@/components/ui/input'

type HelloResponse = { message: string; time: string; colo: string }

export default function App() {
  const [name, setName] = useState('')
  const [data, setData] = useState<HelloResponse | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function callWorker() {
    setLoading(true)
    setError(null)
    try {
      const res = await fetch('/api/hello')
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
      setData(await res.json())
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setLoading(false)
    }
  }

  return (
    <main className="mx-auto flex min-h-svh max-w-xl flex-col justify-center gap-6 p-6">
      <div className="flex flex-wrap gap-2">
        <Badge>Vite</Badge>
        <Badge variant="secondary">React</Badge>
        <Badge variant="secondary">shadcn/ui</Badge>
        <Badge variant="outline">Cloudflare Workers</Badge>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Привет{name ? `, ${name}` : ''}!</CardTitle>
          <CardDescription>
            Фронтенд на React + shadcn/ui, API — Worker через @cloudflare/vite-plugin.
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          <Input
            placeholder="Ваше имя"
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
          <Button onClick={callWorker} disabled={loading}>
            {loading ? 'Загрузка…' : 'Вызвать /api/hello'}
          </Button>
          {error && <p className="text-sm text-destructive">Ошибка: {error}</p>}
          {data && (
            <pre className="overflow-x-auto rounded-md bg-muted p-3 text-sm">
              {JSON.stringify(data, null, 2)}
            </pre>
          )}
        </CardContent>
      </Card>
    </main>
  )
}
