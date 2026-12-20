import { fork } from 'node:child_process';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const modelDir = '/opt/biletvsem/theatre-minilm-2c4055b1';

// Keep native inference and its memory outside the HTTP server. No database or API credentials.
export function createTheatreAI(root = modelDir) {
  let worker,
    retryAfter = 0,
    seq = 0,
    ready = false;
  const waiting = new Map();
  function start() {
    if (worker || Date.now() < retryAfter || !existsSync(root + '/model.onnx')) return;
    const child = fork(fileURLToPath(new URL('./theatreEncoder.js', import.meta.url)), ['--encode', root], {
      env: { NODE_ENV: 'production' },
      execArgv: [],
      stdio: ['ignore', 'ignore', 'ignore', 'ipc'],
    });
    worker = child;
    const startup = setTimeout(() => child.kill(), 15000);
    startup.unref();
    child.on('message', ({ ready: loaded, id, result }) => {
      if (child !== worker) return;
      if (loaded) {
        clearTimeout(startup);
        ready = true;
        return;
      }
      waiting.get(id)?.(result);
    });
    const close = () => {
      if (child !== worker) return;
      clearTimeout(startup);
      worker = null;
      ready = false;
      retryAfter = Date.now() + 60000;
      for (const finish of waiting.values()) finish(null);
    };
    child.once('error', close);
    child.once('exit', close);
  }
  start();
  return {
    stop() {
      worker?.kill();
    },
    async predict(text) {
      start();
      if (!ready || waiting.size >= 6) return null;
      return new Promise((resolve) => {
        const id = ++seq;
        const finish = (value) => {
          waiting.delete(id);
          clearTimeout(timer);
          resolve(value);
        };
        const timer = setTimeout(() => finish(null), 250);
        waiting.set(id, finish);
        worker.send({ id, text }, (err) => {
          if (err) finish(null);
        });
      });
    },
  };
}

// Only accepted intents can select an existing response. Never interpret model text as a command.
export async function interpret(text, predict) {
  if (
    !predict ||
    text.length > 360 ||
    text.split(/\s+/).length < 3 ||
    /@|https?:|\d{3}|телефон|заказ|менеджер|оператор|оплат|банк|карт[ауые]|возврат|вернуть|(?:^|\s)цен[ауые]|стоит|рубл|бюджет|брон|в наличии|рядом|сосед|гарант|выкуп|билет|паспорт|почт|скидк|дешев|позвон|ошибк|жалоб|спасибо|льгот|пустят|ребенку|концерт|футбол|матч|стадион/.test(
      text,
    )
  )
    return null;
  let result;
  try {
    result = await predict(text);
  } catch {
    return null;
  }
  if (!result || !(result.score >= 0.58 && result.margin >= 0.035)) return null;
  const guards = {
    laugh: /хохот|посме|смешн|смех|комед|весел|развеят|повесел|настроени|легк|отвлеч/,
    couple: /свидани|романти|годовщин|любим|девушк|женой|супруг/,
    music: /опер[аеуы]|арии|арию|вокал|пение|певц/,
    drama: /драм|глубок|задум|смысл|серьезн|психолог/,
    ballet: /балет|хореограф/,
    starter: /впервые|ни разу|перв|нович|начать/,
    family: /семь|семей|дет[ье]|ребен|сыном|дочк/,
    view: /вид|обзор|меша|загор|перекр|голов/,
    dance: /танц|движен|хореограф|кордебалет|рисунок/,
    faces: /лиц|мимик|эмоци|вблизи|разглядеть|бинокл/,
    prepare: /опер[еуыа]|либретто/,
    story: /сюжет|истори|смысл|спойлер|речь|про что|о чем/,
    cast: /кто|артист|актер|исполнит|играет/,
    length: /долго|сколько|времени|антракт|перерыв|длится/,
  };
  if (!Object.hasOwn(guards, result.intent) || !guards[result.intent].test(text)) return null;
  if (
    /не (?:хочу|нуж|надо|люблю|интерес)|только не (?!спойлер)|без (?:музык|драм|комед|балет|детей)/.test(text)
  )
    return null;
  return result.intent;
}

export const adviceByIntent = {
  dance:
    'Чтобы видеть рисунок танца целиком, я бы начал с центра амфитеатра или бельэтажа. С небольшого возвышения проще следить за всем кордебалетом.',
  faces:
    'Если хочется разглядеть мимику, я бы начал с центральной части партера. В самом первом ряду иногда приходится смотреть снизу вверх.',
  view: 'Я бы посмотрел центральные места в рядах с подъёмом. На балконе стоит проверить высоту перил, в боковой ложе — угол к сцене.',
  prepare:
    'Перед оперой удобно прочитать краткое либретто по действиям и послушать пару арий. Тогда в зале будет легче следить за героями, даже если они поют на другом языке.',
};
export const tastes = {
  laugh: ['комедия', 'Для лёгкого вечера я бы выбрал комедию.'],
  music: ['опера', 'Если хочется послушать голоса, присмотритесь к опере.'],
  drama: ['драма', 'Для вечера с разговором после спектакля я бы предложил эти истории.'],
  ballet: ['балет', 'Вот с каких балетов можно начать.'],
  couple: ['свидание', 'Для свидания я бы присмотрелся к этим постановкам.'],
  starter: ['первый раз', 'Для первого похода предлагаю начать со знакомого сюжета.'],
  family: ['семейный', ''],
};
