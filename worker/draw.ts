// Картинку товара Workers AI готовит в три шага:
// 1) Gemma описывает по-английски, как товар выглядит;
// 2) FLUX рисует его по этому описанию;
// 3) Gemma смотрит на готовую картинку и проверяет её. Не подошла — рисует другая модель
const TEXT_MODEL = '@cf/google/gemma-4-26b-a4b-it' // умеет и писать, и смотреть на картинки
const KLEIN = '@cf/black-forest-labs/flux-2-klein-4b' // чистые картинки, умеет менять фото
const SCHNELL = '@cf/black-forest-labs/flux-1-schnell' // лучше знает автоматы и другую модульную технику
const DEV = '@cf/black-forest-labs/flux-2-dev' // самая точная, но в несколько раз дороже
export const GOOD_SCORE = 8

const LOOKS = `How typical products look (European standards):
- Автомат, автоматический выключатель: DIN-rail miniature circuit breaker. Narrow tall white plastic module, much taller than wide, stepped front profile, one small black toggle lever in the middle of the front, screw terminals at the top and bottom. One module per pole: 1 pole (default) = 1 narrow module with 1 lever; двухполюсный = 2 modules side by side with joined levers; трёхполюсный = 3.
- УЗО, дифавтомат: like a circuit breaker but two modules wide, with one lever and a small test button.
- Кабель ВВГнг: a coiled ring of black round cable, one end cut to show solid copper cores in coloured insulation: 3 cores = brown, blue, yellow-green.
- Провод ПВС: a coil of white flexible cable with coloured cores.
- Розетка с заземлением: Schuko wall socket. One square white plastic plate, round recess in the centre with two round holes side by side and two metal grounding clips, one at the top edge and one at the bottom edge of the recess.
- Розетка без заземления: one square white plate, shallow round recess with only two round holes, no metal clips.
- Выключатель одноклавишный: one square white plate filled with one large flat rocker.
- Выключатель двухклавишный: one square white plate filled with two tall rockers side by side, separated by one vertical gap.
- Лампа, лампа светодиодная: E27 LED bulb. White matte round dome on top, white plastic body narrowing down, threaded silver metal screw base at the bottom. Not a table lamp.
- Клеммник WAGO: compact lever-nut splicing connector. Low wide small block of clear transparent plastic, flat orange levers side by side folded down flat on top, one per wire, 3 by default, round wire entry holes in the front face, small metal clamps visible inside. No screws.
- Изолента: roll of glossy PVC electrical tape seen at an angle, cardboard core.
- Щиток, бокс: wall-mounted consumer unit. Wide rectangular white plastic box with a tinted transparent door on the front, behind it one horizontal row of narrow circuit breaker modules. The exact number of modules in the picture does not matter.`

const DESCRIBE = `You write prompts for an image generator. The user gives a product from an electrical supplies warehouse: name, category, colour and description, usually in Russian. Describe how this exact physical product looks: what it is, shape and proportions, colour, how many visible parts and where each one is. If the user names a colour, use it.

${LOOKS}

For other products use your own knowledge of how they really look. Answer with English text only, 40 to 80 words. Describe only the product: no brand names, no numbers printed on it, no background, no people, no explanations.`

// Просим строки, а не JSON: в JSON эта модель часто забывает кавычки
const ANSWER = `

First look at the picture and count the parts, then compare. Answer with exactly four lines and nothing else:
SEEN: in English, what object is really in the picture, its shape, how many parts
PROBLEMS: in English, what is wrong compared with the real product, or "none"
SCORE: one whole number from 0 to 10
COMMENT: на русском языке, одно короткое предложение для кладовщика: что на картинке и что не так`

const CHECK = `You are a strict quality inspector of catalogue pictures for an electrical supplies warehouse. Judge the picture itself, not the intention. Buyers must recognise the product at first glance.

${LOOKS}

Score from 0 to 10:
- 9-10: clearly this product, correct shape and number of parts, clean picture;
- 7-8: this product, only small inaccuracies;
- 4-6: similar, but wrong shape, wrong number of parts, wrong colour or impossible details;
- 0-3: another object.
Also lower the score for blur, cropped product, several products, hands, gibberish text.
If the product data names a colour, that colour is the correct one.${ANSWER}`

export type ProductInfo = {
  name: string
  description: string
  category: string
  color: string
}

type Verdict = { score: number; problems: string; comment: string }

// Одна попытка. jpeg null — модель не нарисовала, score null — проверить не получилось
type Attempt = { model: string; jpeg: string | null; score: number | null; comment: string }

// attempts — все попытки по порядку, best — номер лучшей из них
export type Drawing = { jpeg: string; good: boolean; best: number; attempts: Attempt[] }

type Painter = { model: string; draw: () => Promise<string> }

type Content = string | ({ type: 'text'; text: string } | { type: 'image_url'; image_url: { url: string } })[]

export async function askGemma(system: string, content: Content, env: Env) {
  const result = (await env.AI.run(TEXT_MODEL, {
    messages: [
      { role: 'system', content: system },
      { role: 'user', content },
    ],
    chat_template_kwargs: { enable_thinking: false },
    max_completion_tokens: 500,
    temperature: 0.2,
  })) as ChatCompletionsOutput
  return ('choices' in result && result.choices[0]?.message?.content?.trim()) || ''
}

export const productText = ({ name, description, category, color }: ProductInfo) =>
  name +
  (category && `, категория: ${category}`) +
  (color && `, цвет: ${color}`) +
  (description && `, описание: ${description}`)

const picture = (jpeg: string) => ({
  type: 'image_url' as const,
  image_url: { url: `data:image/jpeg;base64,${jpeg}` },
})

function parseVerdict(answer: string): Verdict {
  const line = (name: string) =>
    answer.match(new RegExp(`^\\W*${name}[\\s*]*:[\\s*]*(.*)$`, 'im'))?.[1].trim().slice(0, 300) ?? ''
  const score = Number.parseInt(line('SCORE'), 10)
  if (!(score >= 0 && score <= 10)) throw new Error(`в проверке нет оценки: ${answer.slice(0, 200)}`)
  const problems = line('PROBLEMS')
  return { score, problems: /^none\b/i.test(problems) ? '' : problems, comment: line('COMMENT') }
}

// Рисует и проверяет, пока картинка не подойдёт. Не подошла ни одна — отдаёт лучшую
async function drawUntilGood(
  painters: Painter[],
  check: (jpeg: string) => Promise<Verdict>,
): Promise<Drawing> {
  const attempts: Attempt[] = []
  let best = -1
  let lastError: unknown
  for (const { model, draw } of painters) {
    let jpeg: string
    try {
      jpeg = await draw()
    } catch (error) {
      // Модель отказалась или сломалась — пробуем следующую
      console.error(`Workers AI (draw): ${error}`)
      lastError = error
      attempts.push({ model, jpeg: null, score: null, comment: 'Модель не нарисовала картинку' })
      continue
    }
    const verdict = await check(jpeg).catch((error) => {
      console.error(`Workers AI (check): ${error}`)
      return null
    })
    const index = attempts.push({
      model,
      jpeg,
      score: verdict?.score ?? null,
      comment: verdict?.comment ?? 'Проверить не получилось, посмотрите сами',
    }) - 1
    if (best < 0 || (verdict?.score ?? -1) > (attempts[best].score ?? -1)) best = index
    // Проверка сломалась — не тратим лимит на новые рисунки, решит человек
    if (!verdict) break
    console.log(`Картинка, попытка ${index + 1}: ${verdict.score}/10 ${verdict.problems}`)
    if (verdict.score >= GOOD_SCORE) break
  }
  const chosen = attempts[best]
  if (!chosen?.jpeg) throw lastError
  return { jpeg: chosen.jpeg, good: (chosen.score ?? 0) >= GOOD_SCORE, best, attempts }
}

export async function checkDrawing(jpeg: string, product: string, env: Env) {
  return parseVerdict(
    await askGemma(CHECK, [{ type: 'text', text: `The product must be: ${product}` }, picture(jpeg)], env),
  )
}

// Проверяет готовую картинку: своё фото или ту, что уже стоит у товара
export async function checkPicture(photo: Uint8Array<ArrayBuffer>, product: ProductInfo, env: Env) {
  // У настоящих марок бывают свои цвета и надписи, за это оценку не снижаем
  const text =
    `${productText(product)}. This may be a real photo: brand markings, printed ratings and ` +
    'the usual variations between manufacturers are fine'
  const verdict = await checkDrawing(toBase64(photo), text, env)
  return { good: verdict.score >= GOOD_SCORE, score: verdict.score, comment: verdict.comment }
}

export const toBase64 = (bytes: Uint8Array) =>
  btoa(Array.from(bytes, (byte) => String.fromCharCode(byte)).join(''))

// Рисует товар по названию и описанию
export async function drawProduct(product: ProductInfo, env: Env) {
  const text = productText(product)
  // Без описания рисуем по русскому названию: FLUX его тоже понимает
  const look = (await askGemma(DESCRIBE, text, env)) || text
  const prompt =
    `Realistic product photo for an online store catalogue. ${look} ` +
    'Single product, whole product in frame, centered, plain light grey background, soft shadow, sharp focus. No text, no logos.'
  return drawUntilGood(
    [
      { model: 'FLUX.2 klein', draw: () => runFlux2(KLEIN, prompt, env) },
      { model: 'FLUX.1 schnell', draw: () => runSchnell(prompt, env) },
      { model: 'FLUX.2 dev', draw: () => runFlux2(DEV, prompt, env) },
    ],
    (jpeg) => checkDrawing(jpeg, text, env),
  )
}

const IMPROVE_PROMPT =
  'Replace the background with a plain light grey studio background and improve the lighting to soft and even. ' +
  'Remove hands, tools and other objects. Do not change the product itself: ' +
  'keep its shape, proportions, colours and markings exactly as in the photo.'

const CHECK_IMPROVED = `You are a strict quality inspector. The first picture is the original photo of a product, the second one is the same photo edited by a neural network. Only the background and the lighting were allowed to change. Compare the product: shape, proportions, colour, number of parts, markings.

Score the second picture from 0 to 10: 9-10 the same product on a clean background; 7-8 the same product with tiny differences; 4-6 parts changed, lost or added, or the background is still messy; 0-3 another product.${ANSWER}`

// Меняет на фото только фон и свет. Фото — JPEG не больше 512×512
export async function improvePhoto(photo: Uint8Array<ArrayBuffer>, env: Env) {
  const original = toBase64(photo)
  const improve = {
    model: 'FLUX.2 klein',
    draw: () => runFlux2(KLEIN, IMPROVE_PROMPT, env, photo),
  }
  return drawUntilGood(
    [improve, improve],
    async (jpeg) =>
      parseVerdict(await askGemma(CHECK_IMPROVED, [picture(original), picture(jpeg)], env)),
  )
}

async function runSchnell(prompt: string, env: Env) {
  const { image } = await env.AI.run(SCHNELL, { prompt: prompt.slice(0, 2048), steps: 8 })
  if (!image) throw new Error('Workers AI не вернул картинку')
  return image
}

async function runFlux2(
  model: typeof KLEIN | typeof DEV,
  prompt: string,
  env: Env,
  photo?: Uint8Array<ArrayBuffer>,
) {
  // Klein за 512 и за 1024 берёт одинаково, а у Dev цена растёт с размером и числом шагов
  const size = model === DEV ? '512' : '1024'
  const form = new FormData()
  form.append('prompt', prompt)
  form.append('width', size)
  form.append('height', size)
  if (model === DEV) form.append('steps', '12')
  if (photo) form.append('input_image_0', new Blob([photo], { type: 'image/jpeg' }), 'photo.jpg')

  // Эти модели принимают только multipart-форму, её собирает Response
  const multipart = new Response(form)
  const { image } = await env.AI.run(model, {
    multipart: {
      body: multipart.body!,
      contentType: multipart.headers.get('content-type')!,
    },
  })
  if (!image) throw new Error('Workers AI не вернул картинку')
  return image
}
