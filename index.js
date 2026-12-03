/**
 * Host half of the API-key balance strip.
 *
 * Serves the money available to this installation as JSON on one exact route
 * under the local Web origin, and exposes the same reading to the agent as the
 * `api_balance` tool.
 *
 * Two sources, in this order:
 *   1. the DeepSeek API key configured for the `deepseek-official` route
 *      (`DEEPSEEK_API_KEY` by default) through `GET /user/balance`;
 *   2. when no API key is configured, the signed-in DeepSeek account wallet.
 *
 * The API key never leaves this process: only balance figures are returned.
 */

import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';

/** Exact path the Client half polls. */
const BALANCE_PATH = '/plugin-api/api-balance';
/** Settings page endpoint: the low-balance threshold. */
const SETTINGS_PATH = '/plugin-api/balance-settings';

const DEFAULT_BASE_URL = 'https://api.deepseek.com';
const DEFAULT_KEY_REF = 'DEEPSEEK_API_KEY';
/** A balance changes slowly; several open pages share one upstream read. */
const CACHE_TTL_MS = 15000;
const REQUEST_TIMEOUT_MS = 8000;
/** In-memory spend history: enough for a day of polling. */
const HISTORY_LIMIT = 2000;
/** Daily history: samples persisted on disk and aggregated per local day. */
const SAMPLE_KEEP_DAYS = 60;
const SAMPLE_MIN_GAP_MS = 60000;
const SAMPLE_LIMIT = 8000;
const HISTORY_DAYS = 14;

/**
 * DeepSeek peak/off-peak tariff (official 2026-08-16 schedule).
 *
 * Peak: Beijing time, Monday to Friday, 09:00-12:00 and 14:00-18:00; every
 * other moment (weekends, Chinese statutory holidays, nights) is off-peak at
 * exactly half the peak rate. Prices below are CNY per 1M tokens at the peak
 * rate: cache-hit input, cache-miss input, output.
 */
const CN_OFFSET_MS = 8 * 3600 * 1000;
const PEAK_WINDOWS = [
  [9, 12],
  [14, 18],
];
const TARIFF_PRICES = [
  { model: 'deepseek-flash', peak: [0.006, 0.3, 1.2] },
  { model: 'deepseek-v4-pro', peak: [0.044, 1.32, 3.96] },
];
/** Default amount below which the strip warns, per funded wallet. */
const DEFAULT_THRESHOLD = 5;
const MAX_BODY = 16 * 1024;

function settingsPath() {
  const home = process.env.DSH_HOME || path.join(homedir(), '.dsh');
  const profile = process.env.DSH_PROFILE || 'default';
  return path.join(home, 'balance', `${profile}.json`);
}

function samplesPath() {
  const home = process.env.DSH_HOME || path.join(homedir(), '.dsh');
  const profile = process.env.DSH_PROFILE || 'default';
  return path.join(home, 'balance', `${profile}-history.json`);
}

function loadSamples() {
  try {
    const raw = JSON.parse(readFileSync(samplesPath(), 'utf8'));
    const samples = Array.isArray(raw && raw.samples) ? raw.samples : [];
    return samples.filter(
      (sample) => sample && typeof sample.at === 'number' && sample.totals && typeof sample.totals === 'object',
    );
  } catch {
    // No history yet: the file appears after the first successful read.
    return [];
  }
}

function saveSamples(samples) {
  const file = samplesPath();
  mkdirSync(path.dirname(file), { recursive: true });
  const temporary = file + '.tmp';
  writeFileSync(temporary, JSON.stringify({ samples }) + '\n', 'utf8');
  renameSync(temporary, file);
}

function dayKey(at) {
  const date = new Date(at);
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${date.getFullYear()}-${month}-${day}`;
}

function round2(value) {
  return Math.round(value * 100) / 100;
}

function cnParts(at) {
  const shifted = new Date(at + CN_OFFSET_MS);
  return {
    weekday: shifted.getUTCDay(),
    hour: shifted.getUTCHours(),
    minute: shifted.getUTCMinutes(),
  };
}

function isPeakAt(at) {
  const parts = cnParts(at);
  if (parts.weekday === 0 || parts.weekday === 6) return false;
  const hours = parts.hour + parts.minute / 60;
  return PEAK_WINDOWS.some(([from, to]) => hours >= from && hours < to);
}

function nextTariffSwitch(now) {
  const start = isPeakAt(now);
  for (let minutes = 1; minutes <= 3 * 24 * 60; minutes += 1) {
    const at = now + minutes * 60000;
    if (isPeakAt(at) !== start) return at;
  }
  return undefined;
}

/** Calendar date in DeepSeek's reference timezone (Asia/Shanghai). */
function cnDayKey(at) {
  const date = new Date(at + CN_OFFSET_MS);
  const month = String(date.getUTCMonth() + 1).padStart(2, '0');
  const day = String(date.getUTCDate()).padStart(2, '0');
  return `${date.getUTCFullYear()}-${month}-${day}`;
}

/** The current window, the next seven days, and the rate card. */
function tariffSnapshot() {
  const now = Date.now();
  const peak = isPeakAt(now);
  const until = nextTariffSwitch(now);
  const days = [];
  const shifted = new Date(now + CN_OFFSET_MS);
  for (let index = 0; index < 7; index += 1) {
    const dayStart = Date.UTC(
      shifted.getUTCFullYear(),
      shifted.getUTCMonth(),
      shifted.getUTCDate() + index,
    ) - CN_OFFSET_MS;
    let peakHours = 0;
    for (let hour = 0; hour < 24; hour += 1) {
      if (isPeakAt(dayStart + hour * 3600000)) peakHours += 1;
    }
    days.push({ date: cnDayKey(dayStart), weekday: cnParts(dayStart).weekday, peakHours });
  }
  return {
    now: { peak, until },
    days,
    currency: 'USD',
    updated: '2026-08-16',
    prices: TARIFF_PRICES.map((entry) => ({
      model: entry.model,
      peak: entry.peak,
      offpeak: entry.peak.map((value) => Math.round((value / 2) * 10000) / 10000),
    })),
  };
}

function loadSettings() {
  try {
    const raw = JSON.parse(readFileSync(settingsPath(), 'utf8'));
    const threshold = Number(raw && raw.threshold);
    if (Number.isFinite(threshold) && threshold >= 0) return { threshold };
  } catch {
    // Missing or malformed settings fall back to the default.
  }
  return { threshold: DEFAULT_THRESHOLD };
}

function saveSettings(settings) {
  const file = settingsPath();
  mkdirSync(path.dirname(file), { recursive: true });
  const temporary = file + '.tmp';
  writeFileSync(temporary, JSON.stringify(settings, null, 2) + '\n', 'utf8');
  renameSync(temporary, file);
}

async function readJson(req) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > MAX_BODY) throw new Error('body too large');
    chunks.push(chunk);
  }
  if (chunks.length === 0) return {};
  return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}

function respond(res, status, body, method) {
  const text = JSON.stringify(body);
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    'content-length': Buffer.byteLength(text),
  });
  if (method === 'HEAD') res.end();
  else res.end(text);
}

export const inject = ['webServer'];

function accountClient() {
  return {
    version: '1.0.0',
    locale: 'en',
    timezoneOffsetSeconds: -new Date().getTimezoneOffset() * 60,
  };
}

function asNumber(value) {
  const parsed = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

function money(value) {
  return asNumber(value).toFixed(2);
}

async function resolveApiKey(ctx, ref) {
  const credentials = ctx.get('credentials');
  if (credentials) {
    try {
      const resolved = await credentials.resolve(ref);
      if (resolved && typeof resolved.value === 'string' && resolved.value.trim()) {
        return resolved.value.trim();
      }
    } catch {
      // Fall through to the ambient environment.
    }
  }
  const ambient = process.env[ref];
  return typeof ambient === 'string' && ambient.trim() ? ambient.trim() : undefined;
}

async function readApiKeyBalance(key) {
  const baseURL = (process.env.DEEPSEEK_BASE_URL || DEFAULT_BASE_URL).replace(/\/+$/, '');
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    const response = await fetch(`${baseURL}/user/balance`, {
      headers: { accept: 'application/json', authorization: `Bearer ${key}` },
      signal: controller.signal,
    });
    if (response.status === 401 || response.status === 403) {
      return { ok: false, code: 'invalid-key', source: 'api-key' };
    }
    if (!response.ok) {
      return { ok: false, code: 'http', status: response.status, source: 'api-key' };
    }
    const data = await response.json();
    const infos = Array.isArray(data && data.balance_infos) ? data.balance_infos : [];
    return {
      ok: true,
      source: 'api-key',
      available: data.is_available !== false,
      wallets: infos.map((wallet) => ({
        currency: wallet.currency,
        total: wallet.total_balance,
        granted: wallet.granted_balance,
        toppedUp: wallet.topped_up_balance,
      })),
      fetchedAt: Date.now(),
    };
  } catch (error) {
    const timedOut = Boolean(error && error.name === 'AbortError');
    return { ok: false, code: timedOut ? 'timeout' : 'network', source: 'api-key' };
  } finally {
    clearTimeout(timer);
  }
}

async function readAccountBalance(ctx) {
  const account = ctx.get('deepseekAccount');
  if (!account) return { ok: false, code: 'not-configured' };
  let state;
  try {
    state = await account.getState();
  } catch {
    return { ok: false, code: 'not-configured' };
  }
  if (!state || state.status !== 'credential-stored') {
    return { ok: false, code: 'not-configured' };
  }
  try {
    const details = await account.getBalance(accountClient());
    if (!details || details.status !== 'ready') {
      return { ok: false, code: 'account-failed' };
    }
    const totals = new Map();
    const add = (wallet, bonus) => {
      if (!wallet || !wallet.currency) return;
      const entry = totals.get(wallet.currency) || {
        currency: wallet.currency,
        total: 0,
        granted: 0,
        toppedUp: 0,
      };
      entry.total += asNumber(wallet.balance);
      if (bonus) entry.granted += asNumber(wallet.balance);
      else entry.toppedUp += asNumber(wallet.balance);
      totals.set(wallet.currency, entry);
    };
    for (const wallet of details.value || []) add(wallet, false);
    for (const wallet of details.bonusWallets || []) add(wallet, true);
    const wallets = [...totals.values()].map((wallet) => ({
      currency: wallet.currency,
      total: money(wallet.total),
      granted: money(wallet.granted),
      toppedUp: money(wallet.toppedUp),
    }));
    return { ok: true, source: 'account', available: true, wallets, fetchedAt: Date.now() };
  } catch {
    return { ok: false, code: 'account-failed' };
  }
}

async function accountLinks(ctx) {
  const account = ctx.get('deepseekAccount');
  if (!account) return undefined;
  try {
    const state = await account.getState();
    const links = state && state.links;
    if (!links || (!links.topUpUrl && !links.usageUrl)) return undefined;
    return { topUpUrl: links.topUpUrl, usageUrl: links.usageUrl };
  } catch {
    return undefined;
  }
}

function describeFailure(result) {
  switch (result.code) {
    case 'not-configured':
      return 'No DeepSeek API key is configured and no DeepSeek account is signed in.';
    case 'invalid-key':
      return 'The configured DeepSeek API key was rejected.';
    case 'account-failed':
      return 'The DeepSeek account balance could not be read.';
    case 'timeout':
      return 'The balance request timed out.';
    case 'network':
      return 'The balance request failed: network error.';
    case 'http':
      return `The balance request failed with HTTP ${result.status}.`;
    default:
      return 'The balance is unavailable.';
  }
}

function describeBalance(result) {
  if (!result.ok) return describeFailure(result);
  const wallets = (result.wallets || []).map((wallet) => {
    const parts = [`${wallet.currency} ${wallet.total}`];
    if (wallet.granted !== undefined && Number(wallet.granted) > 0) {
      parts.push(`bonus ${wallet.granted}`);
    }
    if (wallet.toppedUp !== undefined && Number(wallet.toppedUp) > 0) {
      parts.push(`topped up ${wallet.toppedUp}`);
    }
    return parts.join(', ');
  });
  const where = result.source === 'account' ? 'DeepSeek account' : 'DeepSeek API key';
  const when = new Date(result.fetchedAt || Date.now()).toISOString().slice(11, 16);
  return `${where}: ${wallets.length > 0 ? wallets.join('; ') : 'no wallets reported'} (read at ${when} UTC).`;
}

export function apply(ctx) {
  const keyRef = process.env.DSH_BALANCE_API_KEY_REF || DEFAULT_KEY_REF;
  let settings = loadSettings();

  let cache;
  let pending;
  /** Samples of the summed balance per currency, oldest first. */
  const history = [];
  /** The same samples persisted across restarts, for the daily chart. */
  let samples = loadSamples();

  function record(wallets) {
    const totals = {};
    for (const wallet of wallets || []) {
      totals[wallet.currency] = (totals[wallet.currency] || 0) + asNumber(wallet.total);
    }
    const now = Date.now();
    history.push({ at: now, totals });
    if (history.length > HISTORY_LIMIT) history.splice(0, history.length - HISTORY_LIMIT);

    const last = samples[samples.length - 1];
    const changed =
      !last ||
      Object.keys(totals).some((currency) => Math.abs((last.totals[currency] || 0) - totals[currency]) > 0.0001);
    if (last && !changed && now - last.at < SAMPLE_MIN_GAP_MS) return;
    samples.push({ at: now, totals });
    const cutoff = now - SAMPLE_KEEP_DAYS * 86400000;
    samples = samples.filter((sample) => sample.at >= cutoff);
    if (samples.length > SAMPLE_LIMIT) samples.splice(0, samples.length - SAMPLE_LIMIT);
    try {
      saveSamples(samples);
    } catch {
      // The chart is best-effort: a read-only home must not break the strip.
    }
  }

  /** Spend and top-ups per local day, derived from the balance deltas. */
  function dailyHistory(days) {
    const byDay = new Map();
    let previous;
    for (const sample of samples) {
      const key = dayKey(sample.at);
      if (previous) {
        for (const currency of Object.keys(sample.totals)) {
          if (!(currency in previous.totals)) continue;
          const delta = previous.totals[currency] - sample.totals[currency];
          if (Math.abs(delta) <= 0.004) continue;
          const entry = byDay.get(key) || { date: key, spent: {}, topup: {} };
          if (delta > 0) {
            entry.spent[currency] = round2((entry.spent[currency] || 0) + delta);
          } else {
            entry.topup[currency] = round2((entry.topup[currency] || 0) - delta);
          }
          byDay.set(key, entry);
        }
      }
      previous = sample;
    }
    const out = [];
    const now = new Date();
    for (let i = days - 1; i >= 0; i -= 1) {
      const date = new Date(now.getFullYear(), now.getMonth(), now.getDate() - i);
      const key = dayKey(date.getTime());
      const entry = byDay.get(key);
      out.push({ date: key, spent: entry ? entry.spent : {}, topup: entry ? entry.topup : {} });
    }
    return out;
  }

  function spentSinceStart(wallets) {
    if (history.length < 2) return [];
    const first = history[0].totals;
    const spent = [];
    for (const wallet of wallets || []) {
      const start = first[wallet.currency];
      if (start === undefined) continue;
      const delta = start - asNumber(wallet.total);
      if (delta > 0.004) {
        spent.push({ currency: wallet.currency, amount: delta.toFixed(2) });
      }
    }
    return spent;
  }

  async function collect() {
    const key = await resolveApiKey(ctx, keyRef);
    const result = key ? await readApiKeyBalance(key) : await readAccountBalance(ctx);
    if (result.ok) {
      const links = await accountLinks(ctx);
      if (links) result.links = links;
    }
    return result;
  }

  async function readBalance() {
    if (cache && Date.now() - cache.at < CACHE_TTL_MS) return cache.value;
    if (pending) return pending;
    pending = (async () => {
      try {
        const value = await collect();
        cache = { at: Date.now(), value };
        if (value.ok) record(value.wallets);
        return value;
      } catch {
        return { ok: false, code: 'internal' };
      } finally {
        pending = undefined;
      }
    })();
    return pending;
  }

  async function snapshot() {
    const value = await readBalance();
    if (!value.ok) return value;
    return {
      ...value,
      threshold: settings.threshold,
      since: history.length > 0 ? history[0].at : undefined,
      spent: spentSinceStart(value.wallets),
      history: dailyHistory(HISTORY_DAYS),
      tariff: tariffSnapshot(),
    };
  }

  async function handler(req, res) {
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.writeHead(405, { allow: 'GET, HEAD' });
      res.end();
      return;
    }
    const body = JSON.stringify(await snapshot());
    res.writeHead(200, {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
      'content-length': Buffer.byteLength(body),
    });
    if (req.method === 'HEAD') res.end();
    else res.end(body);
  }

  async function settingsHandler(req, res) {
    if (req.method === 'GET' || req.method === 'HEAD') {
      respond(res, 200, { ok: true, threshold: settings.threshold }, req.method);
      return;
    }
    if (req.method !== 'POST') {
      respond(res, 405, { ok: false, code: 'method' }, req.method);
      return;
    }
    let body;
    try {
      body = await readJson(req);
    } catch {
      respond(res, 400, { ok: false, code: 'body' }, req.method);
      return;
    }
    const threshold = Number(body && body.threshold);
    if (!Number.isFinite(threshold) || threshold < 0 || threshold > 100000) {
      respond(res, 400, { ok: false, code: 'threshold' }, req.method);
      return;
    }
    settings = { threshold: Math.round(threshold * 100) / 100 };
    try {
      saveSettings(settings);
    } catch {
      respond(res, 500, { ok: false, code: 'store' }, req.method);
      return;
    }
    respond(res, 200, { ok: true, threshold: settings.threshold }, req.method);
  }

  ctx.effect(() => ctx.webServer.register({ kind: 'exact', path: BALANCE_PATH, handler }));
  ctx.effect(() => ctx.webServer.register({ kind: 'exact', path: SETTINGS_PATH, handler: settingsHandler }));

  const definition = {
    name: 'api_balance',
    description:
      'Report the money available for model usage: the DeepSeek API key balance when a key is configured, otherwise the signed-in DeepSeek account wallet. Returns the amounts per currency and when they were read.',
    parameters: { type: 'object', properties: {}, required: [], additionalProperties: false },
    output: {
      schema: { type: 'string' },
      render: (_args, value) => [{ type: 'text', text: String(value) }],
    },
    async execute() {
      return describeBalance(await snapshot());
    },
  };
  ctx.inject(['tools'], (child) => {
    child.effect(() => child.tools.register(definition));
  });
}
