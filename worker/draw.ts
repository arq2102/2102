// Картинку товара рисует Workers AI в два шага:
// 1) языковая модель описывает товар по-английски — так рисунок получается точнее;
// 2) FLUX рисует его по этому описанию
const DESCRIBE_MODEL = '@cf/meta/llama-3.3-70b-instruct-fp8-fast'
const DRAW_MODEL = '@cf/black-forest-labs/flux-2-klein-4b'

const SYSTEM = `You write prompts for an image generator. The user gives a product from an electrical supplies warehouse: name, category, colour and description, usually in Russian. Answer with one English sentence, at most 40 words, describing only how this physical product looks: what it is, shape, colour, visible parts. Products follow European standards. "Автомат" is a DIN-rail miniature circuit breaker. No brands, no text, no background, no explanations.`

export type ProductInfo = {
  name: string
  description: string
  category: string
  color: string
}

async function describe({ name, description, category, color }: ProductInfo, env: Env) {
  const product =
    `${name}, категория: ${category}` +
    (color && `, цвет: ${color}`) +
    (description && `, описание: ${description}`)
  const result = (await env.AI.run(DESCRIBE_MODEL, {
    max_tokens: 120,
    temperature: 0.2,
    messages: [
      { role: 'system', content: SYSTEM },
      { role: 'user', content: product },
    ],
  })) as { response?: string }
  // Без описания рисуем по русскому названию: FLUX его тоже понимает
  return result.response || product
}

// Возвращает готовый JPEG в виде строки base64
export async function drawProduct(product: ProductInfo, env: Env) {
  const form = new FormData()
  form.append(
    'prompt',
    `Product photo for an online store catalogue: ${await describe(product, env)} ` +
      'Single object, centered, filling the frame, plain light grey background, soft shadow, no text, no logos.',
  )
  form.append('width', '512')
  form.append('height', '512')

  // Эта модель принимает только multipart-форму, её собирает Response
  const multipart = new Response(form)
  const { image } = await env.AI.run(DRAW_MODEL, {
    multipart: {
      body: multipart.body!,
      contentType: multipart.headers.get('content-type')!,
    },
  })
  if (!image) throw new Error('Workers AI не вернул картинку')
  return image
}
