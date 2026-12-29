// Runs mili-tts (https://github.com/kevinzhow/mili-tts) off the page's thread.
// in:  { type: 'load', voice } | { type: 'speak', id, voice, text }
// out: { type: 'progress', voice, done } | { type: 'ready', voice } | { type: 'loadError', voice, message }
//      { type: 'audio', id, audio, sampleRate } | { type: 'speakError', id, message }
import init, * as glue from './bin/simd-cd0c0c9bce.js';

// File names carry a hash of their contents, so a cached file is always the right one.
const WASM = { name: 'bin/simd-a54f30ebb6.wasm', size: 3413575 };
const YOMI = { name: 'bin/yomi-7dc78a5d8e.gguf', size: 1969088 };
const VOICES = {
  suqing: { name: 'bin/suqing-4bb9cca9b5.gguf', size: 5054720 },
  luchuan: { name: 'bin/luchuan-52a472d3fd.gguf', size: 5054720 },
  linxi: { name: 'bin/linxi-da0a7b9c4b.gguf', size: 5054688 },
};

let engine = null; // promise of the wasm with its polyphone model
const models = new Map(); // voice -> index of its model in the wasm

const openCache = async () => (self.caches ? caches.open('mili-tts').catch(() => null) : null);

async function download(file, onBytes) {
  const url = new URL(file.name, import.meta.url).href;
  const cache = await openCache();
  let response = cache && await cache.match(url);
  if (!response) {
    response = await fetch(url);
    if (!response.ok) throw new Error(`${file.name}: ${response.status}`);
    if (cache) cache.put(url, response.clone()).catch(() => {});
  }

  const bytes = new Uint8Array(file.size);
  const reader = response.body.getReader();
  let length = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    bytes.set(value, length);
    length += value.length;
    onBytes(length);
  }
  if (length !== file.size) throw new Error(`${file.name}: incomplete`);
  return bytes;
}

async function startEngine(onWasm, onYomi) {
  const [wasm, yomi] = await Promise.all([download(WASM, onWasm), download(YOMI, onYomi)]);
  await init({ module_or_path: wasm });
  const mili = new glue.Mili();
  mili.load_yomi(yomi);
  return mili;
}

async function loadVoice(voice) {
  if (models.has(voice)) return;
  const file = VOICES[voice];
  if (!file) throw new Error(`unknown voice ${voice}`);
  const wanted = engine ? [file] : [file, WASM, YOMI];
  const total = wanted.reduce((sum, f) => sum + f.size, 0);
  const got = wanted.map(() => 0);
  const track = (i) => (length) => {
    got[i] = length;
    postMessage({ type: 'progress', voice, done: got.reduce((a, b) => a + b, 0) / total });
  };

  if (!engine) {
    engine = startEngine(track(1), track(2));
    engine.catch(() => { engine = null; });
  }
  const [mili, bytes] = await Promise.all([engine, download(file, track(0))]);

  // The model is written straight into the wasm memory; nothing may await between these lines.
  const at = glue.reserve(bytes.length);
  new Uint8Array(glue.wasm_memory().buffer, at, bytes.length).set(bytes);
  const model = mili.load_voice();
  mili.speak(['<bos>', 'a', '<eos>'], new Uint8Array([0, 1, 0]), model, 0, 1, 0, 0).free(); // warm up
  models.set(voice, model);
}

async function speak(voice, text) {
  const mili = await engine;
  const parts = JSON.parse(mili.read(text)).map(({ symbols, tones }) => {
    const speech = mili.speak(symbols, Uint8Array.from(tones), models.get(voice), 0, 1, 0, 0);
    const audio = speech.audio();
    speech.free();
    return audio;
  });
  const audio = new Float32Array(parts.reduce((sum, p) => sum + p.length, 0));
  let at = 0;
  for (const part of parts) {
    audio.set(part, at);
    at += part.length;
  }
  if (!audio.length) throw new Error('nothing to read');
  return { audio, sampleRate: mili.sample_rate() };
}

const messageOf = (error) => String((error && error.message) || error);

onmessage = async ({ data }) => {
  if (data.type === 'load') {
    try {
      await loadVoice(data.voice);
      postMessage({ type: 'ready', voice: data.voice });
    } catch (error) {
      postMessage({ type: 'loadError', voice: data.voice, message: messageOf(error) });
    }
  } else if (data.type === 'speak') {
    try {
      const { audio, sampleRate } = await speak(data.voice, data.text);
      postMessage({ type: 'audio', id: data.id, audio, sampleRate }, [audio.buffer]);
    } catch (error) {
      postMessage({ type: 'speakError', id: data.id, message: messageOf(error) });
    }
  }
};
