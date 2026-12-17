/**
 * Post-generation lettering verification for AI artwork.
 *
 * Both image routes ask the image model for text-free artwork (member wording
 * is printed afterwards by the client-side exact-caption overlay, never by
 * the model). The image models still bake lettering into scenes — signs,
 * labels and pseudo-words, frequently misspelled — and until now nothing
 * checked the result: the format check proved the bytes were a JPEG, not
 * that the artwork was free of garbled text.
 *
 * This module reads the rendered lettering back with the vision model that
 * ships on the same Cloudflare Workers AI binding the image routes already
 * use (no new provider, no paid service) and compares it, word by word,
 * against the wording the design intended. Both live routes intend NO
 * lettering, so any legible word is a failure; the comparator also supports
 * an intended wording so a future text-bearing design can verify spelling
 * instead of merely detecting presence.
 *
 * Verification fails closed: if the vision model cannot be run or returns
 * nothing parseable, the artwork is "unavailable" for verification and the
 * routes refuse to present it as a finished, verified result.
 */
import { bounded } from './agents/workerMeta.js';

export const IMAGE_TEXT_MODEL = '@cf/meta/llama-3.2-11b-vision-instruct';

/** Bounded correction policy shared by both image routes: the first render
 * plus at most two corrective regenerations per member request. */
export const MAX_IMAGE_GENERATIONS = 3;

const TRANSCRIPTION_MESSAGES = Object.freeze([
  {
    role: 'system',
    content: 'You are a lettering transcription checker for generated artwork. ' +
      'You output only the lettering you can read in the image, exactly as it ' +
      'appears, and nothing else. If the image contains no letters, words or ' +
      'numbers anywhere, your entire reply must be the single word NONE — no ' +
      'explanation, no description, no extra words.',
  },
  {
    role: 'user',
    content: 'Transcribe every letter, word and number visibly written ' +
      'anywhere in this image — on signs, labels, screens, books, clothing, ' +
      'posters or any other surface — exactly as spelled, one line per line ' +
      'of lettering. Do not correct spelling, do not guess unclear letters, ' +
      'and do not describe the image. If the image contains no letters, ' +
      'words or numbers at all, reply with exactly: NONE',
  },
]);

// Words that name written marks, for recognising a no-lettering reply.
const LETTERING_NOUN = '(?:letters?|words?|numbers?|text|lettering|writing|characters?|symbols?)';
const LETTERING_NOUN_PHRASE =
  '(?:visible\\s+)?' + LETTERING_NOUN +
  '(?:\\s*(?:,\\s*|\\s+or\\s+|\\s+and\\s+)(?:visible\\s+)?' + LETTERING_NOUN + ')*';
// One sentence that asserts the image has no lettering. The vision model
// does not reliably emit the bare NONE sentinel: left to itself it answers
// a clean image with a sentence ("There is no text in this image.",
// "No visible text."), and every word of that sentence used to be read as
// transcribed lettering — so a perfectly clean render was refused, the
// retry regenerated the same way, and after three attempts the member got
// "no image was accepted" for an image that never had any lettering. Each
// pattern below matches only an assertion of absence; anything else — a
// description, a quoted word, a transcription — is not a match, so the
// check still fails closed on any reply that might list lettering.
const NO_LETTERING_SENTENCES = Object.freeze([
  /^none$/i,
  /^(?:answer|transcription|result)\s*:\s*none[.!]?$/i,
  new RegExp(
    '^(?:there (?:is|are)|it (?:has|contains|shows))?\\s*no\\s+' + LETTERING_NOUN_PHRASE +
    '(?:\\s+(?:visible|present|found|shown|detected|in (?:the|this) image|on (?:the|any) (?:surface|sign|poster|book|screen)|anywhere))?[.!]?$', 'i'),
  new RegExp(
    '^(?:the|this)\\s+image\\s+(?:contains|has|shows|includes)\\s+no\\s+' + LETTERING_NOUN_PHRASE + '[.!]?$', 'i'),
  new RegExp(
    '^no\\s+' + LETTERING_NOUN_PHRASE + '\\s+(?:are|is)\\s+(?:visible|present|found|shown|detected)[.!]?$', 'i'),
  new RegExp(
    '^i\\s+(?:can ?not|do ?n[o\']t|don\'t|cannot)\\s+see\\s+any\\s+(?:visible\\s+)?' + LETTERING_NOUN + '\\b[.!]?$', 'i'),
  new RegExp('^(?:not|without)\\s+any\\s+(?:visible\\s+)?' + LETTERING_NOUN + '\\b[.!]?$', 'i'),
]);

/**
 * True when a vision-model reply asserts, in whole, that the image has no
 * lettering — the bare NONE sentinel, a markdown- or label-wrapped NONE, a
 * "NONE — no text" prefix, or one or more sentences that each assert
 * absence. Anything else returns false so the reply is treated as a
 * transcription and compared word by word (fail closed).
 */
export function isNoLetteringReply(text) {
  if (typeof text !== 'string') return false;
  const cleaned = text.trim()
    .replace(/^[`"'*_#\s]+|[`"'*_#\s]+$/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleaned) return false;
  if (/^none[.!]?$/i.test(cleaned)) return true;
  const prefixed = cleaned.match(/^none\s*[-–—:,]\s*(.+)$/i);
  if (prefixed) return isNoLetteringReply(prefixed[1]);
  const sentences = cleaned.split(/(?<=[.!?])\s+/).map(sentence => sentence.trim()).filter(Boolean);
  if (sentences.length === 0) return false;
  return sentences.every(sentence =>
    NO_LETTERING_SENTENCES.some(pattern => pattern.test(sentence)));
}

/** Case/punctuation-insensitive word list for spelling comparison. */
export function normalizeImageWords(text) {
  if (typeof text !== 'string') return [];
  return text
    .toLowerCase()
    .replace(/[‘’]/g, "'")
    .replace(/[^a-z0-9']+/g, ' ')
    .split(/\s+/)
    .map(word => word.replace(/^'+|'+$/g, ''))
    .filter(Boolean);
}

function wordCounts(words) {
  const counts = new Map();
  for (const word of words) counts.set(word, (counts.get(word) || 0) + 1);
  return counts;
}

/**
 * Compare the lettering read back from a generated image with the wording
 * the design intended (empty string = the design must contain no lettering
 * at all). A rendered word that is not in the intended wording is how a
 * misspelling shows up ("HEPL" instead of "HELP"); an intended word that
 * never rendered is a missing word. Either one fails verification.
 */
export function findRenderedTextProblems(renderedText, intendedText = '') {
  const rendered = wordCounts(normalizeImageWords(renderedText));
  const intended = wordCounts(normalizeImageWords(intendedText));
  const unexpected = [];
  const missing = [];
  for (const [word, count] of rendered) {
    const allowed = intended.get(word) || 0;
    for (let index = allowed; index < count; index++) unexpected.push(word);
  }
  for (const [word, count] of intended) {
    const present = rendered.get(word) || 0;
    for (let index = present; index < count; index++) missing.push(word);
  }
  return {
    ok: unexpected.length === 0 && missing.length === 0,
    unexpected,
    missing,
  };
}

/**
 * Interpret the vision model's reply. Returns the transcribed lettering, or
 * null when the reply is not a usable transcription. A reply of "NONE" (the
 * instructed no-lettering sentinel) transcribes to an empty string — as does
 * any reply that asserts in whole that there is no lettering, in the model's
 * own words (see isNoLetteringReply): the model often answers a clean image
 * with a sentence instead of the bare sentinel, and that sentence is not
 * lettering in the image.
 */
export function parseRenderedTextTranscription(result) {
  const raw = result?.response;
  if (typeof raw !== 'string') return null;
  const text = raw.trim();
  if (!text) return null;
  if (isNoLetteringReply(text)) return '';
  return text;
}

/**
 * Read the lettering in a generated JPEG (base64, no data-URL prefix) with
 * the Workers AI vision model and compare it with the intended wording.
 * Returns one of:
 *   { state: 'clean', renderedText }                 — safe to present
 *   { state: 'problems', renderedText, problems }    — lettering is wrong
 *   { state: 'unavailable' }                         — could not verify
 */
export async function verifyImageLettering(env, imageBase64, intendedText = '') {
  if (typeof env?.AI?.run !== 'function' || typeof imageBase64 !== 'string' || !imageBase64)
    return { state: 'unavailable' };
  let result;
  try {
    result = await bounded(env.AI.run(IMAGE_TEXT_MODEL, {
      messages: TRANSCRIPTION_MESSAGES,
      image: 'data:image/jpeg;base64,' + imageBase64,
      max_tokens: 220,
      temperature: 0,
    }), 60000);
  } catch {
    return { state: 'unavailable' };
  }
  const renderedText = parseRenderedTextTranscription(result);
  if (renderedText === null) return { state: 'unavailable' };
  const problems = findRenderedTextProblems(renderedText, intendedText);
  if (!problems.ok) return { state: 'problems', renderedText, problems };
  return { state: 'clean', renderedText };
}
