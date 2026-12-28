import {createHash,randomBytes,scrypt as derive,timingSafeEqual} from 'node:crypto'
import {promisify,isDeepStrictEqual} from 'node:util'
import {applyBoard,validateBoard,publicBoard} from './board.mjs'

export async function countListings(client, secret, request = fetch) {
  // Keep the entire operation, including streamed bodies, on a single deadline.
  const controller = new AbortController()
  const { signal } = controller
  const errors = new Map(['auth', 'access', 'limit', 'network', 'format']
    .map(code => [code, Object.assign(new Error(code), { code })]))
  const reject = code => { throw errors.get(code) }
  const requireValid = condition => { if (!condition) reject('format') }
  const object = value => value !== null && typeof value === 'object' && !Array.isArray(value)
  let remaining = 8 * 1024 * 1024

  async function read(url, options, maxBytes) {
    signal.throwIfAborted()
    const response = await request(url, {
      ...options, signal, redirect: 'error', cache: 'no-store', credentials: 'omit'
    })
    const { status, body } = response
    if (response.redirected) reject('network')
    if (status === 401 || (status === 400 && options.method === 'POST')) reject('auth')
    if (status === 403) reject('access')
    if (status === 429) reject('limit')
    if (status !== 200) reject('network')
    if (Number(response.headers.get('content-length')) > Math.min(remaining, maxBytes)) reject('limit')
    requireValid(body)
    const reader = body.getReader()
    const chunks = []
    for (;;) {
      signal.throwIfAborted()
      const { done, value } = await reader.read()
      if (done) break
      maxBytes -= value.byteLength
      remaining -= value.byteLength
      if (maxBytes < 0 || remaining < 0) {
        reader.cancel().catch(() => {})
        reject('limit')
      }
      chunks.push(value)
    }
    let data
    try {
      data = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks)))
    } catch { reject('format') }
    requireValid(object(data))
    if ('error' in data || 'errors' in data || 'code' in data || data.success === false)
      reject(options.method === 'POST' ? 'auth' : 'format')
    return data
  }

  async function run() {
    for (const value of [client, secret]) {
      if (typeof value !== 'string' || value.length > 1024 || !value.trim()) reject('auth')
    }
    const auth = await read('https://api.avito.ru/token/', {
      method: 'POST',
      headers: { Accept: 'application/json', 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'client_credentials', client_id: client.trim(), client_secret: secret.trim()
      }).toString()
    }, 16 * 1024)
    const token = auth.access_token
    if (typeof token !== 'string' || token.length > 8192 || !/^[a-zA-Z0-9._~+\/-]+=*$/.test(token) ||
        ('token_type' in auth && !/^bearer$/i.test(auth.token_type)) ||
        ('expires_in' in auth && !(Number(auth.expires_in) > 0))) reject('auth')

    const seen = new Set()
    let pageSize
    for (let page = 1; page <= 25; ++page) {
      const result = await read('https://api.avito.ru/core/v1/items?status=active&per_page=99&page=' + page, {
        method: 'GET', headers: { Accept: 'application/json', Authorization: 'Bearer ' + token }
      }, 2 * 1024 * 1024)
      const { resources, meta = {} } = result
      requireValid(Array.isArray(resources) && object(meta))
      requireValid(!('page' in meta) || meta.page === page)
      const size = 'per_page' in meta ? meta.per_page : 99
      requireValid(Number.isInteger(size) && size > 0 && size <= 99 && resources.length <= size)
      pageSize ??= size
      requireValid(size === pageSize)
      for (const item of resources) {
        requireValid(object(item) && (!('status' in item) || item.status === 'active'))
        const id = item.id
        requireValid((Number.isSafeInteger(id) && id > 0) ||
          (typeof id === 'string' && /^[1-9][0-9]{0,19}$/.test(id)))
        requireValid(!seen.has(String(id)))
        seen.add(String(id))
      }
      // Only trust a filtered total consistent with the returned page.
      if ('total_count' in meta || 'total' in meta) {
        const total = 'total_count' in meta ? meta.total_count : meta.total
        requireValid(Number.isSafeInteger(total) && total >= seen.size)
        requireValid(!('total' in meta) || meta.total === total)
        requireValid(resources.length === size || seen.size === total)
        return total
      }
      if (resources.length < size) {
        // A bare empty list cannot distinguish a valid zero from a malformed reply.
        requireValid(seen.size > 0 || (meta.page === 1 && meta.per_page === size))
        return seen.size
      }
    }
    reject('limit')
  }

  let timer
  const deadline = new Promise((_, fail) => {
    timer = setTimeout(() => fail(errors.get('network')), 15000)
  })
  try {
    return await Promise.race([run(), deadline])
  } catch (error) {
    // Unknown transport and parser errors can contain credentials or response data.
    if ([...errors.values()].includes(error)) throw error
    reject('network')
  } finally {
    clearTimeout(timer)
    controller.abort()
  }
}

// The encrypted store is separate from dashboard snapshots and user accounts.
// Only an owner can set/replace credentials. All readers see counts at most.
const sourceLock=new WeakSet()
const listIssues=['auth','access','limit','network','format']
function publicSource(x){
 return x?.client?{connected:true,total:x.total,at:x.at,issue:x.issue||null}:{connected:false}
}
async function publishSource(store,x){
 const value=x?.client&&!x.issue?x.total:null
 const saved=await mutate(store,'panel',p=>{
   if(!p?.snapshot?.program)return
   const s=p.snapshot
   const before=s.values.avito??null
   if(x?.client)s.services.avito=publicSource(x)
   else delete s.services.avito
   s.values.avito=value
   if(before!==value){
     const only=p.activity&&!inProgress(p.activity)?6:null
     p.activity=queueWork(s,p.activity,only)
   }
   p.version=token(18)
   return p
 })
 if(saved?.activity){resumeWork(store,saved.activity);wakeReaders(store)}
}
async function listings(store,mode,input={},verify=async()=>true){
 if(mode==='status')return publicSource(await store.get('listingSource'))
 check(!sourceLock.has(store),409)
 sourceLock.add(store)
 try{
   const prev=await store.getWithMetadata('listingSource',{type:'json'})
   const old=prev?.data
   const setup=mode==='connect'
   if(!setup&&!old?.client)return {connected:false}
   if(mode==='auto'&&old.checked>ts()-300)return publicSource(old)
   if(mode==='refresh'&&old.checked>ts()-20)return publicSource(old)
   let x={}
   if(mode!=='clear'){
     const {client,secret}=setup?input:old
     check([client,secret].every(s=>typeof s==='string'&&/^[!-~]{1,512}$/.test(s)))
     try{
       const total=await countListings(client,secret)
       x={client,secret,total,at:ts(),checked:ts()}
     }catch(e){
       const issue=listIssues.includes(e.code)?e.code:'network'
       if(setup)return {...publicSource(old),rejected:issue}
       x={...old,checked:ts(),issue}
     }
   }
   check(await verify(),401)
   const ack=await store.setJSON('listingSource',x,prev?{onlyIfMatch:prev.etag}:{onlyIfNew:true})
   check(ack.modified,409)
   if(mode!=='auto')await publishSource(store,x)
   return publicSource(x)
 }finally{sourceLock.delete(store)}
}

// Fixed, read-only calculations. All prose, metric labels and operations are local.
export function runTools(agent,text,snapshot) {
  const q = String(text || '').toLowerCase().replace(/ё/g,'е').replace(/\s+/gu,' ').trim()
  const has = re => re.test(q)
  // Keep customer-facing copy free of unrelated internal measurements.
  const compose = has(/напиш|перепиш|состав|сделай|придум|подготов|дай |создай|сформулир|сгенерир|предложи|сочини|размести|опубликуй|отправь/)
  const deliverable = has(/рекламн.*текст|текст для|слоган|пост |объявлени[еяй]|письм|сообщени|запрос поставщ|скрипт|чек[- ]?лист|список проверок|памятк|сценарий|инструкци|шаблон|вариант.*заголов/)
  if(compose && deliverable && !has(/на основе|по данным|с учетом|сумм|оплат|задолж|долг|показател|статистик|посчитай|статус|проверь|сколько|в процентах|разбивк|из сводк|из таблиц|сводк|по итогам|по цифрам/))
    return {result:'',partial:false,needAI:true}
  const {values = {},services = {},program = {}} = snapshot || {}
  const audit = services.audit || {}, refs = program.refs || {}, avito = services.avito || {}
  const valid = n => Number.isFinite(n) && n >= 0
  const fmt = n => n.toLocaleString('ru-RU',{maximumFractionDigits:2}).replace(/\s/g,' ')
  const pct = (a,b) => fmt(100*a/b)+'%'
  const names = {
    ads:'Рекламные черновики', leads:'Заявки с сайта с датой', telegram:'Подписчики Telegram',
    companies:'Компании в CRM', today:'Контакты на сегодня в CRM', noEmail:'Компании без почты',
    email:'Компании с почтой', drafts:'Ссылки на черновики КП в CRM', potential:'Потенциальные клиенты · строки',
    platform:'CRM · платформа', chassis:'CRM · шасси', paint:'CRM · покраска',
    orders:'Строки с номером заказа', ready:'Строки «Готова»', active:'Строки «В работе»',
    waiting:'Строки в ожидании деталей', empty:'Строки без статуса', other:'Строки с прочими статусами',
    duplicateOrders:'Строки с повторяющимся номером заказа', duplicateTenders:'Строки с повторяющимся номером закупки',
    productionPending:'Готовые строки для сверки с актами за все периоды', confirmed:'Подтверждённые строки за месяц отчёта',
    missingDates:'Готовые строки без корректной даты сдачи', planOnly:'Из них с планом в месяце отчёта',
    produced:'Выпуск платформ за месяц отчёта, шт.', suppliers:'Заполненные позиции справочника поставщиков',
    purchaseLines:'Строки закупок', purchases:'Сумма закупок', unpaid:'Не оплачено по сводке',
    paid:'Закупки за вычетом неоплаты', payouts:'Строки ведомости к выплате', photos:'Строки с пометкой «Добавить фото»',
    avito:'Активные объявления Авито', tenders:'Тендеры · строки с номером закупки',
    repeat:'Повторные продажи · строки', stock:'Склад · материалы без услуг', lowStock:'Ниже минимального запаса',
    stockPending:'Строки для проверки остатка и минимума', shortageRows:'Ниже минимума среди заполненных строк'
  }
  const roles = [
    'ads leads telegram','companies noEmail email today leads','orders empty other duplicateOrders',
    'active waiting produced confirmed productionPending missingDates planOnly','waiting purchaseLines suppliers',
    'purchases unpaid paid payouts','avito photos','tenders duplicateTenders suppliers','repeat today drafts',
    'stock lowStock shortageRows stockPending','ready orders'
  ]
  const status = 'ready active waiting empty other'
  const counts = 'duplicateOrders duplicateTenders productionPending stockPending shortageRows missingDates planOnly'.split(' ')
  const money = ['purchases','unpaid','paid']
  const rows = {}, data = {...values,confirmed:audit.confirmed}
  for (const key of Object.keys(names)) {
    const list = ['missingDates','planOnly'].includes(key) ? audit[key] : refs[key]
    if (Array.isArray(list) && list.length <= 4999 && list.every((r,i) =>
      Number.isInteger(r) && r >= 2 && r <= 5000 && (!i || list[i-1] < r))) {
      if (counts.includes(key)) data[key] = list.length
      if (data[key] === list.length) rows[key] = list
    }
  }
  if (avito.issue || avito.connected === false) data.avito = null
  else data.avito ??= avito.total
  data.telegram ??= services.telegram?.total
  const diff = (a,b) => valid(a) && valid(b) && a>=b ? a-b : null
  data.paid = diff(data.purchases,data.unpaid)
  data.email = diff(data.companies,data.noEmail)
  const denomination = {noEmail:'companies',email:'companies',unpaid:'purchases',paid:'purchases',lowStock:'stock',
    ready:'orders',active:'orders',waiting:'orders',empty:'orders',other:'orders',duplicateOrders:'orders',
    duplicateTenders:'tenders',stockPending:'stock',productionPending:'ready',planOnly:'missingDates'}
  const selected = new Set()
  const add = keys => keys?.split(' ').forEach(k => selected.add(k))
  const match = (re,keys) => {if (has(re)) add(keys)}
  const production = has(/производ|выпуск|сдал|выпуст|произвел|сдач|по акт|с акт|без дат/)
  const tenders = agent===7 || has(/тендер|торг[аи]/)
  const sites = has(/сайт/) && (!has(/заяв|лид/) || has(/доступ|проверь сайт|лежит|работают сайт|отвечают/))
  match(/реклам|креатив|кампани|черновик/,agent===8 || has(/кп|предлож/) ? 'drafts' : 'ads')
  match(/заяв|лид/,'leads')
  match(/телег|telegram|подписчик|(?:^| )тг(?:$|[^а-я])/,'telegram')
  if (!has(/почт|email|e-mail|мейл|имейл/)) match(/компани|клиентск.*баз/,'companies')
  match(/почт|email|e-mail|мейл|имейл/,'noEmail email')
  if (has(/не хватает контакт|без контакт|нет контакт/)) add('companies noEmail')
  else match(/контакт|позвон|звонк/,'today')
  match(/потенциал/,'potential')
  match(/шасси/,'chassis')
  match(/покрас/,'paint')
  if (!production && agent!==3) match(/платформ/,'platform')
  match(/без статус|пуст.*статус|статус.*пуст|нет статус|не указан.*статус/,'empty')
  match(/проч.*статус|друг.*статус|нестандарт.*статус/,'other')
  match(/готов[аыоуе]|готовность|отгруз|выдач/,'ready')
  match(/в работ|в процессе|делают/,'active')
  match(/жд[уеи]|ожида|детал|запчаст|комплектующ/,'waiting')
  match(/дубл|дублик|повтор.*номер|номер.*повтор/,tenders?'duplicateTenders':'duplicateOrders')
  if (has(/статус|разбей.*заказ/) && (!selected.size || has(/все статус|по статус|разби|распредел|групп|свер/))) add('orders '+status)
  if (production || (agent===3 && has(/платформ|акт[аыоу]|дат[ыуа]/))) add('produced confirmed productionPending missingDates planOnly')
  match(/поставщик/,'suppliers')
  match(/не[ -]?оплач|не[ -]?оплат|задолж|долг|осталось оплат/,'unpaid')
  if (!selected.has('unpaid') || has(/оплачен.*и не|и оплач/)) match(/оплач|оплат/,'paid')
  match(/выплат|зарплат|ведомост/,'payouts')
  if (!tenders && has(/закуп|снабжен/)) {
    if (agent===4 || has(/строк|позиц|сколько закупок/)) add('purchaseLines')
    if (agent!==4 || has(/сумм|руб|потрат|стоимо/)) add('purchases')
  }
  match(/авито|avito|активн.*объяв|объяв.*актив/,'avito')
  match(/фот|снимк/,'photos')
  if (tenders) match(/тендер|закуп|торг[аи]/,'tenders')
  match(/повторн.*продаж|возврат клиент/,'repeat')
  if (agent===9 || has(/склад|материал|остатк|запас|товар|миним|дефицит/)) match(/ниже|дефицит|не хват|нехват|заканчива|меньше миним/,'lowStock')
  if (has(/склад|материал|остатк|запас/) && !selected.has('lowStock')) add('stock lowStock stockPending')
  if (selected.has('lowStock') && (!valid(data.lowStock) || has(/строк|список|какие|покажи|номера/))) add('shortageRows stockPending')
  if (!selected.size && !sites && has(/заказ/)) add('orders '+status)
  const matched = selected.size>0 || sites
  const summary = has(/сводк|сводн|отчет|итог|общая картин|статистик|что сейчас|как дела|показател|обзор/)
  if (!matched) add(roles[agent])
  const compare = has(/сравн|разниц|больше|меньше|на сколько|насколько|соотношен|во сколько раз/)
  const scenario = has(/если|увелич|сниз|сократ|уменьш|выраст|вырастет|упад|погаси|погаш|рост на|прибав|убав/)
  const askRows = has(/список|списком|перечисл|перечень|номера строк|номер строк|каки[ех] строк|какие именно|первые|последние|покажи.*строк|найди.*строк|выведи.*строк/)
  const wantsShare = has(/дол[юия]|процент|сколько %/)
  let needAI = (compose && !has(/сводк|отчет|разбивк|итог|статистик/)) || (!matched && !summary) || has(/напиш|состав|созда|сформулир|придум|подготов.*(?:текст|предлож|объяв|письм)|проект|текст|план(?!ов.*дат)|стратег|черновик (?:для|о |на )|совет|рекоменд|объясн|почему|проанализ|как (?:нам|лучше|можно|исправ|сниз|увелич|улучш)|предлож|решени|отправ|публи|удали|заполни|поменяй|обнови|поставь|поручи|свяж|письм|пост |сообщени|описани|заголов|сценари[ий]|иде[ию]|объявление|инструкци|добавь|исправ|проведи анализ|вывод|приоритет|помоги|сделай .*для|таблиц[уы] с |продвиг|расскажи как|что делать|что делать дальше|что (?:нужно|надо|стоит|можно)|подскажи как|как нам|каким образом|улучши|лидер|продающ|слоган|публикац|оптимиз|подготовь (?:пост|кп|рассылку)|сочини|обзвони|позвони|поставить задачу|автоматиз|сделай .*пост|рассылк|настрой|запусти|запланируй|обработай|сгенерируй|ответь клиенту|собери .*для|расставь|исследуй|причин|придумай|дай оцен|оцени|кратко опиши|перепиши|подбери|продума|документ|обоснуй|согласуй|нарисуй|отредактируй/)
  let partial = false
  const lines = [], notes = []
  function missing(msg) {partial=true; lines.push(msg)}
  if (has(/вчера|завтра|динамик|прошл|недел|квартал|по месяц|за год|прогноз|за сегодня|январ|феврал|март|апрел|ма[йя]|июн|июл|август|сентябр|октябр|ноябр|декабр/)) {
    missing('Есть только текущий срез, без разбивки за запрошенный период.')
    needAI = true
  }
  if (has(/не хватает контакт|без контакт|нет контакт|у каких клиент|каких материал|адрес|телефон|названи|поименно|фамили|имена|кто именно|покажи клиентов|номера заказ|номер заказа|какие заказ|какие компани|какие материал|какие поставщик/)) {
    missing('Доступны сводные числа и номера строк, без содержимого ячеек.')
    needAI = true
  }
  if (has(/бюджет|выручк|чек|прибыл|рентабель|конверси|клик|просмотр|охват|стоимость лида|стоимость заявк|расход.*реклам|просроч|срок постав|отгружен|уникальн|штук не хватает|номенклатур|количество.*деталей|сумма выплат|сколько денег.*выплат|по поставщикам|по клиентам|по городам|за месяц(?! отч)/) && !production) {
    missing('Для точного ответа не хватает детализации в сводке.')
    needAI = true
  }
  if (selected.has('produced')) {
    const m = audit.month
    if (Number.isInteger(m) && m>=190001 && m<=999912 && m%100>=1 && m%100<=12)
      lines.push('Месяц отчёта — '+String(m%100).padStart(2,'0')+'.'+Math.floor(m/100))
    else missing('Месяц отчёта не подтверждён.')
  }
  if (sites) {
    const s = services.sites
    if (valid(s?.total) && valid(s.ok) && s.total>0 && s.total>=s.ok) {
      lines.push('Успешные проверки сайтов — '+s.ok+' из '+s.total+' ('+pct(s.ok,s.total)+').')
      const restricted = Array.isArray(s.items) && s.items.length===s.total ?
        s.items.filter(r=>!r?.ok && [401,403].includes(r?.code)).length : null
      if (restricted!==null) lines.push('Ограничен доступ — '+restricted+'. Другие сбои — '+(s.total-s.ok-restricted)+'.')
      else lines.push('Без успешного ответа — '+(s.total-s.ok)+'.')
      if (has(/какие|котор|назов|перечисл/)) missing('Названия сайтов в сводку не включены.')
    } else missing('Нет данных проверки сайтов.')
  }
  const limit = q.match(/(первые|последние|первых|последних|покажи|выведи) (\d{1,4})/)
  const maxRows = Math.min(80,Number(limit?.[2])||20)
  let rowCount = 0, shareCount = 0
  for (const k of selected) {
    const n=data[k], d=denomination[k], total=data[d]
    if (!valid(n)) {missing(names[k]+' — нет подтверждённых данных.');continue}
    let line = names[k]+' — '+fmt(n)+(money.includes(k)?' ₽':'')
    if (d && valid(total) && total>0 && n<=total) {
      line += ' из '+fmt(total)+(money.includes(k)?' ₽':'')+' ('+pct(n,total)+')'
      shareCount++
    } else if (d && valid(total) && n>total) missing('Расхождение — '+names[k]+' превышает итог.')
    lines.push(line)
    if (rows[k] && (askRows || counts.includes(k) || has(/покажи|найди|выведи|проверь|где/))) {
      rowCount++
      if (n>0) {
        const part = limit?.[1].startsWith('послед') ? rows[k].slice(-maxRows) : rows[k].slice(0,maxRows)
        notes.push(names[k]+' · строки '+part.join(', ')+(n>part.length?' (показано '+part.length+' из '+n+')':''))
        if (askRows && n>part.length && (!limit || +limit[2]>maxRows)) partial=true
      }
    }
  }
  if (askRows && !rowCount && !sites) missing('Для этой выборки нет номеров строк.')
  if (wantsShare && !shareCount && !sites && !scenario) missing('Доля не определена без сопоставимой базы больше нуля.')
  if (status.split(' ').every(k=>selected.has(k) && valid(data[k])) && valid(data.orders)) {
    const sum = status.split(' ').reduce((s,k)=>s+data[k],0)
    if (sum===data.orders) lines.push('Сумма по статусам совпадает с числом строк реестра.')
    else missing('Сумма по статусам — '+fmt(sum)+', расхождение с реестром — '+fmt(Math.abs(sum-data.orders))+'.')
  }
  const unit = key => money.includes(key)?'₽':denomination[key]||key
  if (compare && !scenario) {
    const keys = [...selected].filter(k=>valid(data[k]) && !(k==='orders' && selected.size>2))
    if (keys.length===2 && unit(keys[0])===unit(keys[1])) {
      const [a,b]=keys.sort((a,b)=>data[b]-data[a])
      lines.push(data[a]===data[b]?'Значения равны.':names[a]+' больше на '+fmt(data[a]-data[b])+
        (money.includes(a)?' ₽':'')+(data[b]?' ('+fmt(data[a]/data[b])+' раза)':'')+'.')
    } else needAI=true
  }
  if (scenario) {
    const m=q.match(/на (\d+(?:[.,]\d+)?)\s*(%|процент[а-я]*|руб[а-я]*|₽|шт|строк[а-я]*)?/)
    const sign = has(/сниз|сократ|упад|уменьш|убав|погас|погаш/) ? -1 : has(/увелич|выраст|рост на|прибав/) ? 1 : 0
    const keys=[...selected].filter(k=>!counts.includes(k) && valid(data[k]))
    const target = keys.includes('unpaid') && has(/долг|неопл|не опл/)?'unpaid':
      keys.includes('noEmail') && has(/без почт/)?'noEmail':keys.length===1?keys[0]:null
    if (target && m && sign && !has(/тыс|млн|миллион|миллиард|процентн.*пункт|\d \d{3}|\d.*\d+%.*\d/)) {
      const amount=Number(m[1].replace(',','.')), old=data[target]
      const delta=/^(%|процент)/.test(m[2])?old*amount/100:amount
      const next=old+sign*delta
      if (next>=0 && next<=Number.MAX_SAFE_INTEGER && (!valid(data[denomination[target]]) || next <= data[denomination[target]]) && (!/^(руб|₽)/.test(m[2]) || money.includes(target))) {
        lines.push('Расчётный сценарий · '+names[target]+' — '+fmt(old)+' → '+fmt(next)+(money.includes(target)?' ₽':'')+'. Изменение — '+(sign>0?'+':'−')+fmt(delta)+'.')
      } else needAI=true
    } else needAI=true
  }
  if (!matched && !summary && !partial && !has(/данн|цифр|провер|по баз|свод/)) return {result:'',partial:false,needAI:true}
  let result = [...lines,...notes].join('\n')
  if (result.length>4300) {
    result=result.slice(0,4260).replace(/[^\n]*$/,'')+'Список сокращён.'
    partial=true
  }
  return {result,partial,needAI}
}

// Private instructions are separate from shared tasks and scheduled reports.
// The worker receives only one opted-in instruction and calculated evidence.
const orderActive=r=>['queued','reading','working','writing','checking'].includes(r.state)
const orderStep=r=>orderActive(r)&&!r.awaiting&&r.state!=='writing'
const orderOwner=u=>u&&['owner','editor'].includes(u.role)
const orderLog=(doc,r,state)=>{
 r.updated=Date.now()
 if(r.state!==state){
   r.state=state
   r.log.push({state,at:r.updated})
 }
 if(!orderActive(r)){
   for(const k of ['lease','until','tries','awaiting','facts','incomplete','external'])delete r[k]
 }
 r.rev=++doc.rev
 r.cursor=cursor()
}
function orderView(doc,user){
 const mine=(doc?.rows||[]).filter(r=>r.owner===user.id)
 const last=mine.reduce((a,b)=>a.rev>b.rev?a:b,{rev:0,cursor:'empty'})
 return {rev:last.rev,cursor:last.cursor,rows:mine.map(({id,agent,text,state,created,updated,at,log,result,engine,awaiting})=>
  ({id,agent,text,state,created,updated,at,log,result,engine,awaiting:!!awaiting}))}
}
const orderLoops=new WeakMap()
function dispatchState(store){
 if(!orderLoops.has(store))orderLoops.set(store,{busy:false,events:{},jobs:{}})
 return orderLoops.get(store)
}
function dispatchWake(store,doc){
 const w=dispatchState(store)
 wakeReaders(w.events)
 if(doc?.rows.some(r=>r.awaiting))wakeReaders(w.jobs)
 resumeOrders(store,doc)
}
function orderVerify(doc,r){
 if(!r.result?.trim()){
   r.result='Не удалось подготовить результат. Уточните задание и повторите.'
   orderLog(doc,r,'failed')
 }else{
   if(r.external)r.result='Подготовлен только материал для проверки. Изменений и отправок во внешних сервисах не было.\n\n'+r.result
   orderLog(doc,r,r.incomplete||r.external||r.result.includes('[уточнить]')?'partial':'done')
 }
}
function orderFail(doc,r){
 r.result=(r.facts?r.facts+'\n\n':'')+'Не удалось подготовить текст. Уточните задание или повторите позже.'
 orderLog(doc,r,r.facts?'partial':'failed')
}
function resumeOrders(store,doc){
 const w=dispatchState(store)
 if(w.busy||!doc?.rows.some(orderStep))return
 w.busy=true
 let failures=0
 const tick=async()=>{
   try{
     const fresh=await mutate(store,'orders',async d=>{
       if(!d?.rows.some(orderStep))return
       const snapshot=d.rows.some(r=>orderStep(r)&&r.state==='reading')?(await store.get('panel'))?.snapshot:null
       for(const r of d.rows.filter(orderStep)){
         if(r.state==='queued')orderLog(d,r,'reading')
         else if(r.state==='reading'){
           if(!snapshot?.values){
             r.result='Сводка временно недоступна. Повторите после синхронизации.'
             orderLog(d,r,'failed');continue
           }
           try{
             const {result,partial,needAI}=runTools(r.agent,r.text,snapshot)
             r.at=result?snapshot.at:null
             r.external=/(?:^|[^а-я])(?:отправь|разошли|опубликуй|размести|запусти|обзвони|позвони|свяжись|измени|удали|заполни|поменяй|обнови|добавь в|перечисли деньги|оплати|внеси|оформи заказ|купи|забронируй|выстави|загрузи|создай задачу|поставь задачу|выполни команду|открой ссылку)|https?:\/\//i.test(r.text)
             r.incomplete=!!partial
             r.engine='rules'
             r.result=result
             if(needAI||r.external||!result){
               r.awaiting=true;r.facts=result;r.tries=0
             }
             orderLog(d,r,'working')
           }catch{orderFail(d,r)}
         }else if(r.state==='working')orderLog(d,r,'checking')
         else if(r.state==='checking')orderVerify(d,r)
       }
       return d
     })
     failures=0
     w.busy=false
     dispatchWake(store,fresh)
   }catch{
     if(++failures>=4){w.busy=false;return}
     setTimeout(tick,1200).unref()
   }
 }
 // Coalesce concurrent submissions in one storage transaction per stage.
 setTimeout(tick,260).unref()
}
const orderTextValid=t=>typeof t==='string'&&!/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(t)
async function orderRequest(store,user,body,since){
 if(body.op==='list'){
   check(shape(body,['op']))
   let d=await store.get('orders')
   resumeOrders(store,d)
   let view=orderView(d,user)
   if(since===view.cursor){
     await nextChange(dispatchState(store).events,12000)
     d=await store.get('orders');resumeOrders(store,d);view=orderView(d,user)
     if(view.cursor===since)return {unchanged:true,cursor:since}
   }
   return view
 }
 check(orderOwner(user),403)
 if(body.op==='send'){
   check(shape(body,['op','agent','text','nonce'])&&count(body.agent)&&body.agent<11&&
     orderTextValid(body.text)&&body.text.trim().length>=2&&body.text.length<=1200&&
     typeof body.nonce==='string'&&/^[a-zA-Z0-9_-]{16,80}$/.test(body.nonce))
   check(!/(?:bearer\s+\S{12}|-----BEGIN .*PRIVATE KEY|(?:password|пароль|api[_ -]?key|client[_ -]?secret|токен)\s*[:=]\s*\S+)/i.test(body.text))
 }else check(body.op==='cancel'&&shape(body,['op','id'])&&typeof body.id==='string')
 const saved=await mutate(store,'orders',d=>{
   d??={rev:0,rows:[]}
   const mine=d.rows.filter(r=>r.owner===user.id)
   if(body.op==='cancel'){
     const r=mine.find(r=>r.id===body.id)
     check(r,404)
     if(r.state==='cancelled')return
     check(orderActive(r),409)
     orderLog(d,r,'cancelled')
   }else{
     const text=body.text.trim()
     const old=mine.find(r=>r.nonce===body.nonce)
     if(old){check(old.agent===body.agent&&old.text===text,409);return}
     check(mine.filter(orderActive).length<11&&d.rows.filter(orderActive).length<44,429)
     check(mine.filter(r=>r.created>Date.now()-60000).length<20,429)
     const r={owner:user.id,nonce:body.nonce,id:token(15),created:Date.now(),agent:body.agent,text,
       log:[],at:null,result:'',engine:''}
     orderLog(d,r,'queued');d.rows.unshift(r)
     if(mine.length>=30){
       const cut=mine.findLast(x=>!orderActive(x))
       d.rows=d.rows.filter(x=>x!==cut)
     }
   }
   return d
 })
 dispatchWake(store,saved)
 return orderView(saved,user)
}
async function orderWorker(store,body){
 if(body.orders==='claim'){
   check(shape(body,['orders','wait'])&&[true,false,undefined].includes(body.wait))
   const eligible=r=>r.awaiting||r.state==='writing'&&r.until<=Date.now()
   for(let round=0;round<2;round++){
     const doc=await store.get('orders')
     resumeOrders(store,doc)
     if(doc?.rows.some(eligible)){
       const auth=await store.get('auth')
       let job=null
       const saved=await mutate(store,'orders',d=>{
         job=null
         if(!d?.rows.some(eligible))return
         for(const r of d.rows.filter(eligible).reverse()){
           if(!orderOwner(auth?.users.find(u=>u.id===r.owner))){orderLog(d,r,'cancelled');continue}
           if(++r.tries>3){orderFail(d,r);continue}
           r.lease=token(24);r.until=Date.now()+90000;r.engine='local';r.awaiting=false
           r.result=r.facts
           orderLog(d,r,'writing')
           job={id:r.id,agent:r.agent,text:r.text,facts:r.facts,lease:r.lease}
           break
         }
         return d
       })
       dispatchWake(store,saved)
       if(job)return {job}
     }
     if(!body.wait||round)break
     await nextChange(dispatchState(store).jobs,19000)
   }
   return {job:null}
 }
 check(['progress','finish','fail'].includes(body.orders)&&shape(body,['orders','id','lease','result'])&&
   typeof body.id==='string'&&typeof body.lease==='string'&&orderTextValid(body.result)&&body.result.length<=5000)
 let ok=false
 const auth=await store.get('auth')
 const saved=await mutate(store,'orders',d=>{
   ok=false
   const r=d?.rows.find(x=>x.id===body.id)
   if(!r||r.state!=='writing'||!equal(r.lease,body.lease)||r.until<=Date.now())return
   if(!orderOwner(auth?.users.find(u=>u.id===r.owner))){orderLog(d,r,'cancelled');return d}
   ok=true
   if(body.orders==='fail')orderFail(d,r)
   else{
     r.until=Date.now()+90000
     const answer=body.result.trim()
     if(body.orders==='finish'&&!answer)orderFail(d,r)
     else{
       const result=answer&&r.facts?answer+'\n\nПо данным панели\n'+r.facts:answer||r.facts
       if(body.orders==='progress'&&r.result===result)return d
       r.result=result
       orderLog(d,r,body.orders==='finish'?'checking':'writing')
     }
   }
   return d
 })
 if(saved)dispatchWake(store,saved)
 return {ok}
}

const scrypt=promisify(derive)
const token=(n=32)=>randomBytes(n).toString('base64url')
const digest=s=>createHash('sha256').update(s).digest('hex')
const equal=(x,y)=>typeof x==='string' && typeof y==='string' && x.length===y.length &&
  Buffer.byteLength(x)===Buffer.byteLength(y) && timingSafeEqual(Buffer.from(x),Buffer.from(y))
const ts=()=>Math.floor(Date.now()/1000)
const cookie='__Host-sts'
const lifetime=86400*14
const cookieValue=(value='')=>cookie+'='+value+'; Path=/; Max-Age='+(value?lifetime:0)+'; Secure; HttpOnly; SameSite=Lax'
const fail=(status=400)=>{throw Object.assign(new Error('rejected'),{status})}
const check=(v,code=400)=>{if(!v)fail(code)}
const obj=v=>v && typeof v==='object' && !Array.isArray(v)
const shape=(v,keys)=>obj(v)&&Object.keys(v).every(key=>keys.includes(key))
const loginOK=name=>typeof name==='string'&&/^[a-z0-9_-]{3,32}$/.test(name)
const publicUser=({id,name,role})=>({id,name,role})
let hashing=0
const passwordOK=p=>typeof p==='string' && p.length>=12 && p.length<=128 && p.trim().length>=12
const newHash=async(password,salt=token(16))=>{
 check(hashing<4,429)
 hashing++
 try{
 const hash=(await scrypt(password,salt,32,{N:32768,r:8,p:3,maxmem:64*1024*1024})).toString('hex')
 return {hash,salt}
 }finally{hashing--}
}
const userSecret=async(name,password,role)=>({name,id:token(15),role,...await newHash(password)})
const baseHeaders={
 'cache-control':'private, no-store, max-age=0, must-revalidate',
 'vary':'Cookie','referrer-policy':'no-referrer','x-frame-options':'DENY','x-content-type-options':'nosniff',
 'permissions-policy':'camera=(), microphone=(), geolocation=()','x-robots-tag':'noindex, nofollow',
 'content-security-policy':"default-src 'none'; script-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; object-src 'none'; form-action 'self'"
}
const json=(value,code=200,extra={})=>new Response(JSON.stringify(value),{status:code,headers:{...baseHeaders,'content-type':'application/json; charset=utf-8',...extra}})
function html(content){
 const nonce=token(18)
 const policy=baseHeaders['content-security-policy'].replace("script-src 'none'", "script-src 'nonce-"+nonce+"'")
 return new Response(content.replace('<script>', '<script nonce="'+nonce+'">'),{headers:{...baseHeaders,'content-type':'text/html; charset=utf-8','content-security-policy':policy}})
}
const asLiteral=data=>JSON.stringify(data).replaceAll('<','\\u003c').replaceAll('\u2028','\\u2028').replaceAll('\u2029','\\u2029')
const apiErrors={400:'invalid',401:'unauthorized',403:'forbidden',404:'not_found',405:'method',409:'conflict',413:'too_large',429:'limited',503:'unavailable'}
const expired=()=>json({ok:true},200,{'set-cookie':cookieValue(),'clear-site-data':'"cache", "storage"'})
async function readBody(req,limit){
 check((req.headers.get('content-type')||'').split(';')[0].trim()==='application/json')
 check(Number(req.headers.get('content-length')||0)<=limit,413)
 const buf=await req.arrayBuffer()
 check(buf.byteLength<=limit,413)
 let value
 try{value=JSON.parse(new TextDecoder().decode(buf))}catch{fail()}
 check(obj(value));return value
}
async function mutate(store,key,modify){
 for(let attempt=0;attempt<5;attempt++){
   const prev=await store.getWithMetadata(key,{type:'json'})
   const next=await modify(prev?.data??null)
   if(next===undefined)return prev?.data
   const response=await store.setJSON(key,next,prev?{onlyIfMatch:prev.etag}:{onlyIfNew:true})
   if(response.modified)return next
 }
 fail(409)
}
const urlOK=u=>typeof u==='string' && /^https:\/\//.test(u) && u.length<=4096 && !/[\s\\]/.test(u) && !new URL(u).username && !new URL(u).password
const linksOK=list=>Array.isArray(list)&&list.every(row=>Array.isArray(row)&&row.length===2&&typeof row[0]==='string'&&urlOK(row[1]))
function checkResources(r){
 check(shape(r,['docs','sites','chats','tabs','folder'])&&[r.sites,r.chats,r.docs,...r.tabs].every(linksOK)&&urlOK(r.folder))
 check(r.sites.length>=10&&r.chats.length&&r.docs.length>=20&&r.tabs.length===3&&r.tabs[0].length>=5&&r.tabs[1].length>=3&&r.tabs[2].length>=44)
}
const metricKeys='companies today noEmail drafts platform chassis paint tenders leads potential ads photos suppliers purchaseLines repeat purchases unpaid lowStock produced payouts stock orders ready active waiting empty other'.split(' ')
const count=n=>Number.isSafeInteger(n)&&n>=0
function checkSnapshot(v){
 check(shape(v,['at','via','values','catalog','services','agents','specialists','program','model','fast','rerun']) && v.via==='drive' && count(v.at)&&v.at>0&&v.at<=ts()+300)
 check(shape(v.values,[...metricKeys,'telegram','avito'])&&metricKeys.every(k=>Number.isFinite(v.values[k])))
 check(['avito','telegram'].every(k=>v.values[k]==null||count(v.values[k])))
 check(shape(v.catalog,['docs','sites','docsAt','sitesAt','docsError','sitesError'])&&linksOK(v.catalog.docs)&&linksOK(v.catalog.sites))
 check(shape(v.services,['sites','telegram','audit','avito']))
 if(v.services.avito){
   const a=v.services.avito
   check(shape(a,['connected','total','at','issue'])&&a.connected===true&&count(a.total)&&count(a.at)&&a.at>0&&a.at<=ts()+300)
   check(a.issue==null?v.values.avito===a.total:listIssues.includes(a.issue)&&v.values.avito==null)
 }
 if(v.services.audit){
   const a=v.services.audit
   check(shape(a,['month','confirmed','missingDates','planOnly'])&&count(a.month)&&count(a.confirmed)&&a.confirmed<=4998)
   check([a.missingDates,a.planOnly].every(arr=>Array.isArray(arr)&&arr.length<=4998&&arr.every((n,i)=>count(n)&&n>=3&&n<=5000&&(!i||n>arr[i-1]))))
   const missing=new Set(a.missingDates)
   check(a.planOnly.every(n=>missing.has(n)))
 }
 const sites=v.services.sites||{}, tg=v.services.telegram||{}
 check([sites.ok,sites.total,tg.total].every(x=>x==null||count(x)))
 if(sites.items)check(Array.isArray(sites.items)&&sites.items.every(r=>typeof r.name==='string'&&(r.code==null||count(r.code))&&typeof r.ok==='boolean'))
 check(Array.isArray(v.agents)&&v.agents.length===6&&v.agents.every(a=>obj(a)&&(!a.action||(typeof a.action==='string'&&typeof a.reason==='string'&&count(a.process)&&a.process<56&&a.process%10<7))))
 if(Object.hasOwn(v,'specialists')){
   check(Array.isArray(v.specialists)&&v.specialists.length===5&&v.specialists.every(a=>{
     if(a?.error===true)return shape(a,['error'])
     return shape(a,['title','reason','action','process','at'])&&
       [a.title,a.reason,a.action].every(s=>typeof s==='string'&&s.trim()&&s.length<=150)&&
       count(a.at)&&a.at>0&&a.at<=ts()+300&&count(a.process)&&a.process%10<[7,7,6,7,7,6][Math.floor(a.process/10)]
   }))
 }
 if(Object.hasOwn(v,'program'))checkProgram(v.program,v.values)
 check(typeof v.model==='string'&&v.fast===false&&count(v.rerun))
}
// The service accepts only a bounded numeric program. No expressions, URLs,
// user-provided instructions, credentials or external calls enter a job.
const subsets={stockPending:'stock',shortageRows:'stock',productionPending:'ready'}
const groupNames=[...metricKeys,'duplicateOrders','duplicateTenders',...Object.keys(subsets)]
const fields=[...metricKeys,'avito','telegram']
const cursor=()=>token(12)
function checkProgram(p,values){
 check(shape(p,['jobs','refs'])&&shape(p.refs,groupNames)&&Array.isArray(p.jobs)&&p.jobs.length===11)
 for(const [key,arr] of Object.entries(p.refs)){
   check(Array.isArray(arr)&&arr.length<=4999&&arr.every((n,i)=>count(n)&&n>=2&&n<=5000&&(!i||n>arr[i-1])))
   if(Object.hasOwn(subsets,key)){
     const parent=new Set(p.refs[subsets[key]])
     check(arr.every(n=>parent.has(n)))
   }else if(!key.startsWith('duplicate'))check(arr.length===values[key])
 }
 for(const j of p.jobs){
   check(shape(j,['ops','lists','focus'])&&Array.isArray(j.ops)&&j.ops.length>=1&&j.ops.length<=5)
   check(j.focus===null||count(j.focus)&&j.focus<4)
   check(Array.isArray(j.lists)&&j.lists.length<=3&&j.lists.every(k=>groupNames.includes(k)))
   check(j.ops.every(o=>Array.isArray(o)&&o.length===3&&fields.includes(o[1])&&
     (o[0]==='value'?o[2]==='':['percent','difference'].includes(o[0])&&fields.includes(o[2]))))
 }
}
function calculate(values,ops){
 const valid=x=>Number.isFinite(x)&&x>=0
 return ops.map(([op,a,b])=>{
   const x=values[a],y=values[b]
   if(!valid(x))return null
   if(op==='value')return x
   if(!valid(y)||op==='percent'&&!y||x>y&&op==='percent'||x<y&&op==='difference')return null
   const value=op==='percent'?100*x/y:x-y
   return Number.isFinite(value)?Number(value.toFixed(2)):null
 })
}
const underway=row=>['queued','running','checking'].includes(row.state)
const inProgress=work=>!!work?.rows.some(underway)
function queueWork(snapshot,prior,one=null,manual=false){
 const now=Date.now(),id=cursor()
 const rows=snapshot.program.jobs.map((_,i)=>one===null||one===i?{state:'queued',queued:now}:prior.rows[i])
 return {id,cursor:cursor(),at:snapshot.at,created:now,updated:now,manual,one,rows,
   log:[{i:one,state:'queued',at:now}]}
}
function advanceWork(row){
 const {snapshot:s,activity:w}=row
 const {jobs,refs}=s.program
 const now=Date.now()
 const mark=(i,state)=>{
   const r=w.rows[i]
   r.state=state
   if(!underway(r))r.finished=now
   w.log.push({i,state,at:now})
 }
 // Pipeline one new work item per storage transaction. Each stage persists a
 // checkpoint; an interrupted deploy resumes with the unconsumed jobs.
 const next=w.rows.findIndex(r=>r.state==='queued')
 for(let i=0;i<jobs.length;i++){
   const j=jobs[i],r=w.rows[i]
   if(!underway(r))continue
   try{
     if(r.state==='queued'){
       if(i!==next)continue
       r.started=now
       r.focus=j.focus
       r.metrics=calculate(s.values,j.ops)
       mark(i,'running')
     }else if(r.state==='running'){
       r.lists=j.lists.map(key=>Array.isArray(refs[key])?[...refs[key]]:null)
       mark(i,'checking')
     }else{
       check(s.at===w.at&&isDeepStrictEqual(r.metrics,calculate(s.values,j.ops)))
       check(r.lists.every((ns,k)=>ns===null||isDeepStrictEqual(ns,refs[j.lists[k]])))
       const partial=r.metrics.includes(null)||r.lists.includes(null)||r.focus===null
       mark(i,partial?'partial':'done')
     }
   }catch{mark(i,'failed')}
 }
 w.cursor=cursor()
 w.updated=now
 if(!inProgress(w))w.finished=now
 return row
}
const workers=new WeakMap()
function workerState(store){
 if(!workers.has(store))workers.set(store,{busy:false,listeners:new Set()})
 return workers.get(store)
}
function wakeReaders(store){
 const w=workerState(store)
 for(const resolve of [...w.listeners])resolve()
}
function nextChange(store,ms){
 const bag=workerState(store).listeners
 return new Promise(resolve=>{
   const done=()=>{clearTimeout(timer);bag.delete(done);resolve()}
   const timer=setTimeout(done,ms)
   bag.add(done)
 })
}
function resumeWork(store,work){
 const w=workerState(store)
 if(w.busy||!inProgress(work))return
 w.busy=true
 let failures=0
 const tick=async()=>{
   try{
     const updated=await mutate(store,'panel',p=>inProgress(p?.activity)?advanceWork(p):undefined)
     failures=0
     wakeReaders(store)
     if(!inProgress(updated?.activity)){w.busy=false;return}
   }catch{
     if(++failures>=4){w.busy=false;wakeReaders(store);return}
   }
   // Bound write load on the shared store even when many sessions subscribe.
   setTimeout(tick,failures?1600:950).unref()
 }
 setImmediate(tick)
}
async function readWork(store,since,wait){
 let work=(await store.get('panel'))?.activity
 resumeWork(store,work)
 if(wait&&since&&since===work?.cursor){
   await nextChange(store,12000)
   work=(await store.get('panel'))?.activity
 }
 return work?.cursor===since&&since?{unchanged:true,cursor:since}:{activity:work??null}
}
function view(row,now){
 const {program,...snapshot}=row.snapshot
 return {...snapshot,activity:row.activity??null,now,board:publicBoard(row.board),version:row.version}
}

function loggedIn(auth,session){
 const entry=auth?.sessions?.find(s=>s.key===session&&s.exp>ts())
 return entry&&auth.users.find(u=>u.id===entry.id)
}
async function rate(store,ip){
 const now=ts()
 const key='attempts/'+digest(ip||'unknown').slice(0,20)
 await mutate(store,key,prev=>{
   const newer=(prev||[]).filter(t=>t>now-300)
   check(newer.length<15,429)
   return [...newer,now]
 })
}
export async function serve(req,context,store,config){
 try{
   const {origin,pathname:path}=new URL(req.url)
   check(origin===config.origin,404)
   const document=['/','/index.html','/sidebar','/sidebar/'].includes(path)
   const post=req.method==='POST'
   if(document)check(['GET','HEAD'].includes(req.method),405)
   else{
     check(post,405)
     check(req.headers.get('x-panel')==='sts' && (!req.headers.has('origin')||req.headers.get('origin')===origin) &&
       (!req.headers.has('sec-fetch-site')||req.headers.get('sec-fetch-site')==='same-origin'),403)
   }
   if(path==='/api/setup'||path==='/api/sync'){
     const key=(req.headers.get('authorization')||'').match(/^Bearer ([A-Za-z0-9_-]{32,120})$/)?.[1]
     check(key&&equal(digest(key),path==='/api/setup'?config.setupHash:config.syncHash),403)
     const body=await readBody(req,1900000)
     if(path==='/api/setup'){
       if(body.mode==='revision'||body.mode==='templates'){
         check(await store.get('auth'),409)
         const revision=t=>digest(JSON.stringify(t))
         if(body.mode==='revision'){
           check(shape(body,['mode']))
           const current=await store.get('templates')
           check(current,409)
           return json({revision:revision(current)})
         }
         check(shape(body,['mode','expected','templates']))
         const t=body.templates
         check(shape(t,['login','dashboard','sidebar'])&&['login','dashboard','sidebar'].every(k=>typeof t[k]==='string'))
         check(['dashboard','sidebar'].every(k=>['<script>','</script>','__PANEL_USER__','__PANEL_RESOURCES__','__PANEL_SNAPSHOT__'].every(x=>t[k].split(x).length===2)))
         // Only the reviewed bundle is installable with this release.
         check(revision(t)==='923fc74ad3ddbad203d0457f7a32a9abd3bcf9e80d5ddc3a977ef7d2120d1c24',403)
         const saved=await mutate(store,'templates',current=>{
           check(current&&revision(current)===body.expected&&current.login===t.login,409)
           return t
         })
         return json({revision:revision(saved)})
       }
       check(passwordOK(body.password))
       checkResources(body.resources)
       const admin=await userSecret('admin',body.password,'owner')
       check(shape(body.templates,['login','dashboard','sidebar'])&&['login','dashboard','sidebar'].every(k=>typeof body.templates[k]==='string'&&body.templates[k].includes('<script>')))
       check(!await store.get('auth'),409)
       await store.setJSON('templates',body.templates)
       const result=await store.setJSON('auth',{users:[admin],sessions:[],resources:body.resources},{onlyIfNew:true})
       check(result.modified,409)
       return json({ok:true})
     }
     if(Object.hasOwn(body,'orders'))return json(await orderWorker(store,body))
     if(body.readListings===true){
       check(shape(body,['readListings']))
       return json(await listings(store,'auto'))
     }
     if(body.readWork===true){
       check(shape(body,['readWork']))
       const deadline=Date.now()+20500
       let w=(await store.get('panel'))?.activity
       while(inProgress(w)&&Date.now()<deadline){
         resumeWork(store,w)
         await nextChange(store,1500)
         w=(await store.get('panel'))?.activity
       }
       return json({activity:w??null})
     }
     if(!Object.keys(body).length){
       const row=await store.get('panel',{type:'json'})
       const lastUse=await store.get('used')||0
       return json({at:row?.snapshot.at||0,board:row?.board||null,lastUse,reset:!row&&!(await store.get('auth'))})
     }
     check(shape(body,['base','board','snapshot'])&&Object.hasOwn(body,'base'))
     const board=validateBoard(body.board)
     checkSnapshot(body.snapshot)
     const linked=await store.get('listingSource')
     if(linked||body.snapshot.services.avito){
       const sent=body.snapshot.services.avito||{connected:false}
       check(isDeepStrictEqual(sent,publicSource(linked)),409)
       if(!linked?.client)check(body.snapshot.values.avito==null,409)
     }
     const saved=await mutate(store,'panel',row=>{
       check(body.base===(row?.board.rev??null),409)
       if(row){
         check(board.rev===row.board.rev+1||isDeepStrictEqual(board,row.board),409)
         check(body.snapshot.at>=row.snapshot.at,409)
       }
       const s=body.snapshot
       check(!row?.snapshot.program||s.program,409)
       const same=row?.activity&&row.snapshot.at===s.at&&isDeepStrictEqual(row.snapshot.values,s.values)&&isDeepStrictEqual(row.snapshot.program,s.program)
       const activity=!s.program?null:same?row.activity:queueWork(s)
       return {snapshot:s,board,activity,version:token(18)}
     })
     resumeWork(store,saved.activity);wakeReaders(store)
     return json({ok:true,rev:saved.board.rev})
   }
   const auth=await store.get('auth',{type:'json'})
   const sid=(req.headers.get('cookie')||'').match(/(?:^|;\s*)__Host-sts=([A-Za-z0-9_-]{43})(?:;|$)/)?.[1]
   const session=sid?digest(sid):''
   const user=loggedIn(auth,session)
   if(user)await store.touch()
   if(document){
     const templates=await store.get('templates')
     check(templates,503)
     if(!user)return html(templates.login)
     const row=await store.get('panel',{type:'json'})
     check(row,503)
     resumeWork(store,row.activity)
     const slots={USER:publicUser(user),RESOURCES:auth.resources,SNAPSHOT:view(row,ts())}
     const source=path.startsWith('/sidebar')?templates.sidebar:templates.dashboard
     return html(source.replace(/__PANEL_(USER|RESOURCES|SNAPSHOT)__/g,(_,name)=>asLiteral(slots[name])))
   }
   if(path==='/api/login'){
     check(auth,503)
     const p=await readBody(req,2048)
     await rate(store,context.ip)
     const name=typeof p.name==='string'?p.name.trim().toLowerCase():''
     const candidate=auth.users.find(u=>u.name===name)
     const pass=typeof p.password==='string'&&p.password.length<=128?p.password:''
     const hashed=await newHash(pass,(candidate||auth.users[0]).salt)
     check(candidate&&equal(hashed.hash,candidate.hash),401)
     const id=token()
     await mutate(store,'auth',a=>{
       check(a.users.some(u=>u.id===candidate.id&&u.hash===candidate.hash),401)
       const sessions=a.sessions.filter(s=>s.exp>ts())
       const overflow=sessions.filter(s=>s.id===candidate.id).slice(0,-9)
       a.sessions=sessions.filter(s=>!overflow.includes(s))
       a.sessions.push({key:digest(id),id:candidate.id,exp:ts()+lifetime})
       return a
     })
     return json({ok:true},200,{'set-cookie':cookieValue(id)})
   }
   check(!user||req.headers.get('x-sts-user')===user.id,401)
   if(path==='/api/logout'){
     if(user)await mutate(store,'auth',a=>({...a,sessions:a.sessions.filter(s=>s.key!==session)}))
     return expired()
   }
   check(user,401)
   if(path==='/api/orders'){
     const result=await orderRequest(store,user,await readBody(req,8192),req.headers.get('x-since'))
     check(loggedIn(await store.get('auth'),session)?.id===user.id,401)
     return json(result)
   }
   if(path==='/api/activity'){
     const reply=await readWork(store,req.headers.get('x-since'),true)
     check(loggedIn(await store.get('auth'),session)?.id===user.id,401)
     return json(reply)
   }
   if(path==='/api/run'){
     check(['owner','editor'].includes(user.role),403)
     const p=await readBody(req,1024)
     check(shape(p,['index','cursor'])&&(p.index===null||count(p.index)&&p.index<11)&&typeof p.cursor==='string')
     const saved=await mutate(store,'panel',row=>{
       const w=row?.activity
       check(w&&w.cursor===p.cursor&&!inProgress(w),409)
       check(!w.manual||Date.now()-w.created>=10000,429)
       return {...row,activity:queueWork(row.snapshot,w,p.index,true)}
     })
     resumeWork(store,saved.activity);wakeReaders(store)
     return json({activity:saved.activity})
   }
   if(['/api/live','/api/watch','/api/tasks'].includes(path)){
     if(path==='/api/tasks'){
       check(user.role==='owner'||user.role==='editor',403)
       const p=await readBody(req,65536)
       check(shape(p,['ops']))
       let current
       try{
         const saved=await mutate(store,'panel',row=>{
           check(row,503)
           current=row.board
           const board=applyBoard(current,p.ops)
           return board.rev===current.rev?undefined:{...row,board,version:token(18)}
         })
         return json({board:publicBoard(saved.board)})
       }catch(e){if(e.status===409&&current)return json({error:'conflict',board:publicBoard(current)},409);throw e}
     }
     const row=await store.get('panel',{type:'json'})
     check(row,503)
     if(req.headers.get('x-since')===row.version)return json({unchanged:true,version:row.version,now:ts()})
     return json(view(row,ts()))
   }
   const body=await readBody(req,2048)
   const editAuth=change=>mutate(store,'auth',a=>{
     check(loggedIn(a,session)?.id===user.id,401)
     change(a)
     return a
   })
   if(path==='/api/password'){
     await rate(store,context.ip)
     check(passwordOK(body.newPassword)&&typeof body.password==='string'&&body.password!==body.newPassword)
     check(equal((await newHash(body.password,user.salt)).hash,user.hash),403)
     const hashed=await newHash(body.newPassword)
     await editAuth(a=>{
       Object.assign(a.users.find(u=>u.id===user.id),hashed)
       a.sessions=a.sessions.filter(s=>s.id!==user.id)
     })
     return expired()
   }
   check(user.role==='owner',403)
   if(path==='/api/listings'){
     check(['connect','refresh','clear','status'].includes(body.mode))
     check(shape(body,body.mode==='connect'?['mode','client','secret']:['mode']))
     if(body.mode!=='status')await rate(store,'source/'+user.id)
     const stillOwner=async()=>loggedIn(await store.get('auth'),session)?.id===user.id
     const result=await listings(store,body.mode,body,stillOwner)
     check(await stillOwner(),401)
     return json(result)
   }
   if(path==='/api/accounts')return json({users:auth.users.map(publicUser)})
   if(path==='/api/create'){
     const name=typeof body.name==='string'?body.name.toLowerCase().trim():''
     check(loginOK(name)&&['editor','viewer'].includes(body.role))
     const password=token(18)
     const added=await userSecret(name,password,body.role)
     await editAuth(a=>{
       check(a.users.length<31&&!a.users.some(u=>u.name===name),409)
       a.users.push(added)
     })
     return json({name,password})
   }
   if(path==='/api/revoke'){
     await editAuth(a=>{
       check(a.users.some(u=>u.id===body.id&&u.role!=='owner'))
       a.users=a.users.filter(u=>u.id!==body.id)
       a.sessions=a.sessions.filter(s=>s.id!==body.id)
     })
     return json({ok:true})
   }
   fail(404)
 }catch(e){
   const code=Object.hasOwn(apiErrors,e.status)&&Number.isInteger(e.status)?e.status:503
   return json({error:apiErrors[code]},code)
 }
}
