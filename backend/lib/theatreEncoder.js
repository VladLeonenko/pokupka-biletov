import { createRequire } from 'node:module';
import samples from './theatreExamples.js';

// Run in a separate process. Only this process loads the native CPU runtime.
export async function makeEncoder(root) {
  const load = createRequire(root + '/package.json');
  const { Tokenizer } = load('@huggingface/tokenizers');
  const ort = load('onnxruntime-node');
  const tokenizer = new Tokenizer(load('./tokenizer.json'), {});
  const session = await ort.InferenceSession.create(root + '/model.onnx', {
    intraOpNumThreads: 1,
    interOpNumThreads: 1,
  });
  async function encode(text) {
    const ids = tokenizer.encode(text.toLowerCase().replace(/ё/g, 'е')).ids.slice(0, 96);
    const tensor = (xs) => new ort.Tensor('int64', BigInt64Array.from(xs, BigInt), [1, ids.length]);
    const { last_hidden_state: out } = await session.run({
      input_ids: tensor(ids),
      attention_mask: tensor(ids.map(() => 1)),
      token_type_ids: tensor(ids.map(() => 0)),
    });
    const v = new Float32Array(out.dims[2]);
    for (let i = 0; i < out.data.length; i++) v[i % v.length] += out.data[i];
    const norm = Math.hypot(...v);
    return v.map((x) => x / norm);
  }
  const bank = [];
  for (const [intent, phrases] of Object.entries(samples)) {
    for (const phrase of phrases) bank.push({ intent, vector: await encode(phrase) });
  }
  return async (text) => {
    const v = await encode(text);
    const best = new Map();
    for (const { intent, vector } of bank) {
      const score = v.reduce((sum, x, i) => sum + x * vector[i], 0);
      best.set(intent, Math.max(best.get(intent) || 0, score));
    }
    const [[intent, score], [, second]] = [...best].sort((a, b) => b[1] - a[1]);
    return { intent, score, margin: score - second };
  };
}
if (process.send && process.argv[2] === '--encode') {
  const predict = await makeEncoder(process.argv[3]);
  process.on('disconnect', () => process.exit(0));
  process.on('message', async ({ id, text }) => {
    try {
      process.send({ id, result: await predict(text) });
    } catch {
      process.send({ id });
    }
  });
  process.send({ ready: true });
}
