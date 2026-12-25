// Помощник «Спросите склад». Модель не видит базу: она может только попросить
// вызвать find_products, а аргументы проверяет и запрос в D1 делает этот код
const MODEL = '@cf/google/gemma-4-26b-a4b-it'
const MAX_CALLS = 3
const MAX_PRODUCTS = 50

const SYSTEM = `Ты помощник склада электротоваров. Отвечай по-русски, коротко и по делу, обычным текстом без Markdown и таблиц.

Правила:
- О товарах ты знаешь только то, что вернула функция find_products. Сначала вызови её, потом отвечай. Названия, цены и остатки бери только из её ответа, ничего не придумывай и не вспоминай.
- Когда упоминаешь товар, вместо названия пиши его номер в двойных квадратных скобках: [[5]]. Страница сама покажет на этом месте название со ссылкой. Само название рядом не пиши. Пример: «[[5]] — 950 ₸, осталось 46 шт».
- Если товаров несколько, пиши каждый с новой строки. Назови все подходящие товары из ответа функции, даже если цена или остаток равны 0.
- Дробные числа пиши через запятую: 14,5.
- В query пиши одно короткое слово в начальной форме без окончания: «автомат», «кабел», «ламп», «розетк». Размеры и номиналы в query не пиши, выбери подходящие товары из ответа сам.
- Если спрашивают сразу о нескольких видах товаров, вызови функцию один раз без условий.
- Вопрос «что заканчивается» — вызови функцию без условий и назови товары, у которых low равно true.
- Итоги бери из поля totals, сам не складывай.
- Если функция ничего не нашла, так и скажи. Если поиск не выполнен, не говори, что товара нет: скажи, что не успел проверить, и попроси спросить отдельно. Не больше ${MAX_CALLS} вызовов на вопрос.
- Менять товары и остатки ты не можешь.`

const LAST_ROUND =
  'Вызовы функции закончились. Ответь на мой вопрос по тому, что уже нашлось. ' +
  'Если что-то из вопроса ты не искал, скажи, что не успел это проверить.'

const TOOL = {
  type: 'function' as const,
  function: {
    name: 'find_products',
    description:
      'Ищет товары на складе. Все условия необязательны и действуют вместе. Без условий возвращает все товары.',
    parameters: {
      type: 'object',
      properties: {
        query: { type: 'string', description: 'Часть названия или категории товара. Нужны все товары — не указывай' },
        max_price: { type: 'number', description: 'Цена не больше, тенге' },
        max_stock: { type: 'number', description: 'Остаток не больше' },
      },
      additionalProperties: false,
    },
  },
}

type FindArgs = { query?: string; max_price?: number; max_stock?: number }

type Found = {
  id: number
  name: string
  category: string
  color: string
  description: string
  price: number
  unit: string
  stock: number
  min_stock: number
  low: number
}

// Строка журнала под ответом
export type AssistantCall = { name: string; args: string; found: number; error?: string }

// --- Функция модели ---

// Модель может прислать что угодно, поэтому берём только известные поля нужного типа
function parseArgs(json: string): FindArgs {
  let raw: unknown
  try {
    raw = JSON.parse(json || '{}')
  } catch {
    throw new Error('аргументы — не JSON')
  }
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new Error('аргументы должны быть объектом')
  }

  const args: FindArgs = {}
  for (const [key, value] of Object.entries(raw)) {
    if (value === null) continue
    if (key === 'query') {
      if (typeof value !== 'string' || value.length > 100) {
        throw new Error('query: нужна строка до 100 символов')
      }
      // «все» — это не название, а просьба искать без условия
      const query = value.trim()
      if (query && !/^(вс[её]( товары)?|товары?|\*)$/i.test(query)) args.query = query
    } else if (key === 'max_price' || key === 'max_stock') {
      if (typeof value !== 'number' || !(value >= 0 && value <= 1_000_000_000)) {
        throw new Error(`${key}: нужно число от 0`)
      }
      args[key] = value
    } else {
      throw new Error(`лишний аргумент ${key.slice(0, 30)}`)
    }
  }
  return args
}

// «лампа» и «лампы» должны находить одно и то же, поэтому окончание не ищем
const withoutEnding = (query: string) => query.toLowerCase().replace(/(?<=[а-яё]{3})[аеёиоуыьюя]+$/, '')

// lower() в SQLite не знает кириллицу, поэтому большие русские и казахские буквы меняем сами
const lower = (column: string) =>
  [...'АБВГДЕЁЖЗИЙКЛМНОПРСТУФХЦЧШЩЪЫЬЭЮЯӘҒҚҢӨҰҮҺІ'].reduce(
    (sql, letter) => `replace(${sql}, '${letter}', '${letter.toLowerCase()}')`,
    `lower(${column})`,
  )

async function findProducts({ query, max_price, max_stock }: FindArgs, env: Env) {
  const { results } = await env.DB.prepare(
    `SELECT p.id, p.name, p.category, p.color, substr(p.description, 1, 200) AS description,
            p.price, p.unit, COALESCE(s.qty, 0) / 100.0 AS stock, p.min_qty / 100.0 AS min_stock,
            COALESCE(s.qty, 0) < p.min_qty AS low
     FROM products p
     LEFT JOIN stock s ON s.product_id = p.id
     WHERE (?1 IS NULL OR instr(${lower('p.name')}, ?1) > 0 OR instr(${lower('p.category')}, ?1) > 0)
       AND (?2 IS NULL OR p.price <= ?2)
       AND (?3 IS NULL OR COALESCE(s.qty, 0) <= ?3 * 100)
     ORDER BY p.category, p.name`,
  )
    .bind(query === undefined ? null : withoutEnding(query), max_price ?? null, max_stock ?? null)
    .all<Found>()
  return results
}

// То, что увидит модель
function describe(products: Found[]) {
  if (products.length === 0) return { found: 0, message: 'Ничего не нашлось' }
  const total = (unit: string) =>
    Math.round(
      products.filter((p) => p.unit === unit).reduce((sum, p) => sum + p.stock * 100, 0),
    ) / 100
  return {
    found: products.length,
    totals: { 'шт': total('шт'), 'м': total('м') },
    products: products.slice(0, MAX_PRODUCTS).map((p) => ({ ...p, low: p.low === 1 })),
  }
}

// --- Разговор с моделью ---

export async function askAssistant(question: string, env: Env) {
  const calls: AssistantCall[] = []
  const known = new Map<number, string>()
  const messages: ChatCompletionMessageParam[] = [
    { role: 'system', content: SYSTEM },
    { role: 'user', content: question },
  ]

  // Последний круг — без функции: после трёх вызовов модель обязана ответить
  let answer = ''
  for (let round = 0; round <= MAX_CALLS; round++) {
    const result = (await env.AI.run(MODEL, {
      messages,
      tools: [TOOL],
      parallel_tool_calls: false,
      tool_choice: calls.length < MAX_CALLS ? 'auto' : 'none',
      chat_template_kwargs: { enable_thinking: false },
      max_completion_tokens: 1500,
      temperature: 0.1,
    })) as ChatCompletionsOutput
    const message = 'choices' in result ? result.choices[0]?.message : undefined
    const toolCalls = (message?.tool_calls ?? []).flatMap(splitCall)
    if (toolCalls.length === 0 || calls.length >= MAX_CALLS) {
      answer = message?.content?.trim() ?? ''
      break
    }

    messages.push({
      role: 'assistant',
      content: message?.content ?? '',
      tool_calls: toolCalls.map(withValidJson),
    })
    for (const call of toolCalls) {
      const content = await runCall(call, calls, known, env)
      messages.push({ role: 'tool', tool_call_id: call.id, content: JSON.stringify(content) })
    }
    if (calls.length >= MAX_CALLS) messages.push({ role: 'user', content: LAST_ROUND })
  }

  // Без данных от функции текст модели не показываем: в нём могут быть выдуманные товары
  if (calls.length > 0 && calls.every((call) => call.error)) {
    throw new Error(`ни один поиск не выполнен: ${JSON.stringify(calls)}`)
  }
  if (calls.length === 0) {
    answer = 'Я отвечаю только на вопросы о товарах на складе: что есть, сколько стоит и сколько осталось.'
  } else if (known.size === 0) {
    answer = 'По этому вопросу на складе ничего не нашлось.'
  } else if (!answer || answer.includes('tool_call')) {
    // Иногда вместо ответа приходит служебная запись вызова
    throw new Error(`модель не дала ответа: ${answer.slice(0, 200)}`)
  }

  // Названия для ссылок берём из базы, а не из текста модели
  const products = [...known].map(([id, name]) => ({ id, name }))
  return { answer, products, calls }
}

const isJson = (value: string) => {
  try {
    JSON.parse(value)
    return true
  } catch {
    return false
  }
}

// Несколько вызовов сразу Workers AI иногда склеивает в один: {"query":"ламп"}{"query":"кабел"}.
// Делаем из него отдельные вызовы, каждый потом проверит parseArgs
function splitCall(call: ChatCompletionMessageToolCall): ChatCompletionMessageToolCall[] {
  if (!('function' in call) || isJson(call.function.arguments)) return [call]
  const parts = call.function.arguments.split(/(?<=\})\s*(?=\{)/)
  if (parts.length === 1) return [call]
  return parts.map((part, index) => ({
    ...call,
    id: `${call.id}-${index}`,
    function: { ...call.function, arguments: part },
  }))
}

// Испорченные аргументы Workers AI не принимает обратно, поэтому в истории их заменяем
function withValidJson(call: ChatCompletionMessageToolCall): ChatCompletionMessageToolCall {
  if (!('function' in call) || isJson(call.function.arguments)) return call
  return { ...call, function: { ...call.function, arguments: '{}' } }
}

async function runCall(
  call: ChatCompletionMessageToolCall,
  calls: AssistantCall[],
  known: Map<number, string>,
  env: Env,
) {
  // Модель может попросить несколько вызовов сразу: лишние не выполняем
  if (calls.length >= MAX_CALLS) return { error: 'Этот поиск не выполнен: вызовы закончились. Скажи, что это не проверено' }

  const name = 'function' in call ? call.function.name : call.type
  const raw = 'function' in call ? call.function.arguments : ''
  const entry: AssistantCall = { name: name.slice(0, 50), args: raw.slice(0, 200), found: 0 }
  calls.push(entry)

  let args: FindArgs
  try {
    if (name !== TOOL.function.name) throw new Error('такой функции нет')
    args = parseArgs(raw)
  } catch (error) {
    entry.error = error instanceof Error ? error.message : String(error)
    return { error: entry.error }
  }
  entry.args = JSON.stringify(args)

  const products = await findProducts(args, env)
  entry.found = products.length
  for (const product of products.slice(0, MAX_PRODUCTS)) known.set(product.id, product.name)
  return describe(products)
}
