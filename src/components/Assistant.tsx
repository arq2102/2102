import { useState, type FormEvent } from 'react'
import { Link } from 'react-router'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { api } from '@/lib/api'

type Reply = {
  question: string
  answer: string // товары в тексте стоят как [[номер]]
  products: { id: number; name: string }[]
  calls: { name: string; args: string; found: number; error?: string }[]
}

const MAX_QUESTION = 500

export function Assistant() {
  const [question, setQuestion] = useState('')
  const [reply, setReply] = useState<Reply | null>(null)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)

  async function ask(event: FormEvent) {
    event.preventDefault()
    const text = question.trim()
    if (!text || loading) return
    setLoading(true)
    setReply(null)
    setError('')
    try {
      const result = await api<Omit<Reply, 'question'>>('/assistant', 'POST', { question: text })
      setReply({ ...result, question: text })
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setLoading(false)
    }
  }

  return (
    <section className="flex flex-col gap-2">
      <form className="flex gap-2" onSubmit={(event) => void ask(event)}>
        <Input
          aria-label="Спросите склад"
          placeholder="Спросите склад: какие автоматы дешевле 1000 ₸?"
          maxLength={MAX_QUESTION}
          value={question}
          onChange={(event) => setQuestion(event.target.value)}
        />
        <Button type="submit" disabled={loading || !question.trim()}>
          Спросить
        </Button>
      </form>

      <div role="status" className="flex flex-col gap-2 empty:hidden">
        {loading && <p className="text-sm text-muted-foreground">Ищу на складе…</p>}
        {error && <p className="text-sm text-destructive">{error}</p>}
        {reply && (
          <div className="flex flex-col gap-3 rounded-lg border p-3 text-sm">
            <p className="text-muted-foreground wrap-break-word">{reply.question}</p>
            <p className="wrap-break-word whitespace-pre-line">
              <AnswerText reply={reply} />
            </p>
            {reply.calls.length > 0 && <CallLog calls={reply.calls} />}
          </div>
        )}
      </div>
    </section>
  )
}

// Меняет [[5]] на ссылку с названием товара. Номера, которых не было в ответе базы, пропускает
function AnswerText({ reply }: { reply: Reply }) {
  const names = new Map(reply.products.map((product) => [product.id, product.name]))
  // split со скобками в шаблоне: на нечётных местах стоят номера товаров
  return reply.answer.split(/\[\[(\d+)\]\]/).map((part, index) => {
    if (index % 2 === 0) return part
    const name = names.get(Number(part))
    return (
      name && (
        <Link key={index} to={`/product/${part}`} className="font-medium underline">
          {name}
        </Link>
      )
    )
  })
}

function CallLog({ calls }: { calls: Reply['calls'] }) {
  return (
    <div className="border-t pt-2 text-xs text-muted-foreground">
      <div>Журнал</div>
      <ol className="list-inside list-decimal">
        {calls.map((call, index) => (
          <li key={index} className="wrap-break-word">
            <code>
              {call.name}({call.args})
            </code>{' '}
            — {call.error ? `ошибка: ${call.error}` : `найдено товаров: ${call.found}`}
          </li>
        ))}
      </ol>
    </div>
  )
}
