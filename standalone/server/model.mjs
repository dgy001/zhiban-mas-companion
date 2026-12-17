import './environment.mjs';

function strictSchema(value) {
  if (Array.isArray(value)) return value.map(strictSchema);
  if (!value || typeof value !== 'object') return value;
  const result = Object.fromEntries(Object.entries(value).filter(([key]) => key !== 'default').map(([key, item]) => [key, strictSchema(item)]));
  if (result.properties) { result.required = Object.keys(result.properties); result.additionalProperties = false; }
  return result;
}

// Only retain a fixed diagnostic category. Providers may echo patient material
// or credentials in error messages, so the raw response is never logged/saved.
async function rejection(res) {
  let data; try { data = await res.json(); } catch { data = {}; }
  const error = data.error || data;
  const detail = `${error.code || ''} ${error.type || ''} ${error.param || ''} ${error.message || ''}`.toLowerCase();
  const category = /context_length|maximum context|context window|too many tokens|input.*too long/.test(detail) ? 'context'
    : /json_schema|response_format|invalid schema|text\.format|additionalproperties|required.*properties/.test(detail) ? 'schema'
    : /reasoning.*effort|unsupported.*effort/.test(detail) ? 'reasoning'
    : /max_output_tokens|max_tokens/.test(detail) ? 'output_limit'
    : /model_not_found|unsupported.*model|model.*not.*exist/.test(detail) ? 'model'
    : /input|content|role/.test(detail) ? 'input' : 'unknown';
  return { status: res.status, category };
}

export function configuration() {
  const apiKey = process.env.OPENAI_API_KEY?.trim();
  const endpoint = process.env.OPENAI_BASE_URL?.trim();
  const model = process.env.STILL_MODEL || 'gpt-6-astra';
  const fail = message => { const error = new Error(message); error.retryable = false; throw error; };
  if (!apiKey) fail('服务器尚未配置 API Key。');
  // Require an explicit endpoint so a key is never sent to a different provider.
  if (!endpoint) fail('服务器尚未配置模型服务地址 OPENAI_BASE_URL。');
  let url;
  try { url = new URL(endpoint); } catch { fail('模型服务地址格式不正确。'); }
  if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password || url.search || url.hash) fail('模型服务地址格式不正确。');
  if (url.protocol !== 'https:' && !['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)) fail('远程模型服务必须使用 HTTPS。');
  return { apiKey, baseURL: endpoint.replace(/\/+$/, ''), model };
}

export async function response(options) {
  let attempt = 0, repair = null, repairs = 0;
  while (true) {
    if (options.signal?.aborted) throw new DOMException('已停止', 'AbortError');
    try {
      const request=repair?{...options,input:[...options.input,{role:'assistant',content:repair.text},{role:'user',content:`上次输出已保存，请修正以下具体问题，返回完整且精简的 JSON。不要重新逐项描述全部材料：${repair.problem}` }]}:options;
      const result = await attemptResponse(request);
      await options.onResult?.(result);
      if (options.validate) {
        try { options.validate(result.text); }
        catch(error) {
          const problem=error.name==='ZodError'?JSON.stringify(error.issues.map(x=>({path:x.path,message:x.message}))).slice(0,3000):error.message;
          repair={text:result.text,problem};repairs++;
          if(repairs>2){error.retryable=false;error.message='结果已保存，但格式或证据核对仍有问题，未发布完整解释。';}
          throw error;
        }
      }
      return result;
    } catch (error) {
      if (options.signal?.aborted || error.retryable === false) throw error;
      attempt++;
      if (attempt >= (options.maxAttempts ?? Infinity)) throw error;
      const delay = Math.min(30_000, 2000 * 2 ** Math.min(attempt-1,4));
      options.onProgress?.({ stage: 'retrying', attempt, characters: 0, reason: error.name || 'Error', message: error.name === 'ZodError' ? '报告结构校验未通过' : error.message?.slice(0, 180) });
      if (options.signal?.aborted) throw new DOMException('已停止', 'AbortError');
      await new Promise((resolve, reject) => {
        const timer = setTimeout(() => { options.signal?.removeEventListener('abort', cancel); resolve(); }, delay);
        const cancel = () => { clearTimeout(timer); reject(new DOMException('已停止', 'AbortError')); };
        options.signal?.addEventListener('abort', cancel, { once: true });
      });
    }
  }
}

async function attemptResponse({ input, instructions, schema, signal, onProgress, model: requestedModel, effort = process.env.STILL_REASONING || 'high', maxTokens = 32768, requestTimeoutMs = 600_000 }) {
  const { apiKey, baseURL, model: defaultModel } = configuration();
  const model = requestedModel || defaultModel;
  const deadline=AbortSignal.timeout(requestTimeoutMs);
  const combined = signal ? AbortSignal.any([signal, deadline]) : deadline;
  // Some compatible providers omit structured-output metadata when forwarding.
  // Include the same schema in the prompt so the required format remains explicit.
  const formatInstructions = schema ? `\n\n请仅返回一个 JSON 对象，不要用 Markdown 代码围栏包装。所有字段必须存在，暂无内容的数组返回 []。字段结构如下（JSON Schema）：\n${JSON.stringify(schema)}` : '';
  const body = { model, input, instructions: (instructions || '') + formatInstructions, reasoning: { effort }, max_output_tokens: maxTokens, store: false, stream: true };
  if (schema) body.text = { format: { type: 'json_schema', name: 'patient_analysis', strict: true, schema: strictSchema(schema) } };
  const send = () => fetch(`${baseURL}/responses`, { method: 'POST', headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal: combined });
  let res = await send(), diagnostic;
  if (!res.ok) diagnostic = await rejection(res);
  if (!res.ok) {
    const help = { 401: '服务器的 API Key 未通过验证', 403: '当前服务拒绝此请求', 413: '材料过大，请减少本次附件', 429: '当前服务请求较多，请稍后重试', 400: '当前模型服务未接受请求格式' };
    const reasons = {context:'此次材料超过模型单次容量，原始资料已保存',schema:'模型拒绝了回答字段格式，病例资料已保存',reasoning:'模型不支持当前推理参数',output_limit:'模型不支持当前输出长度',model:'配置的模型暂不可用',input:'模型拒绝了对话内容格式'};
    const error = new Error(`${res.status===400&&reasons[diagnostic?.category] || help[res.status] || '模型服务暂时无法完成请求'}（HTTP ${res.status}）。`);
    error.providerDiagnostic = diagnostic;
    error.retryable = res.status === 408 || res.status === 429 || res.status >= 500;
    throw error;
  }
  if (!res.headers.get('content-type')?.includes('text/event-stream')) {
    const data = await res.json();
    if (data.status !== 'completed') throw new Error('模型没有完成分析，请重试。');
    const output = data.output?.flatMap(o => o.content || []).filter(c => c.type === 'output_text').map(c => c.text).join('') || data.output_text;
    if (!output) throw new Error('模型未返回分析内容。');
    return { text: output, model: data.model || model, usage: data.usage };
  }
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '', output = '', completed = null, count = 0;
  function consume(line) {
    if (!line.startsWith('data:')) return;
    const raw = line.slice(5).trim();
    if (!raw || raw === '[DONE]') return;
    let event;
    try { event = JSON.parse(raw); } catch { return; }
    if (event.type === 'response.output_text.delta') {
      output += event.delta;
      count += event.delta.length;
      onProgress?.({ stage: 'writing', characters: count, delta: event.delta });
    } else if (event.type === 'response.completed') completed = event.response;
    else if (event.type === 'response.failed' || event.type === 'error') throw new Error('模型服务中断了本次分析，请重试。');
    else if (event.type === 'response.incomplete') throw new Error(`分析输出未完成（${event.response?.incomplete_details?.reason==='max_output_tokens'?'达到输出长度上限':'模型提前结束'}），正在重新整理重点。`);
  }
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    let end;
    while ((end = buffer.indexOf('\n')) !== -1) { consume(buffer.slice(0, end).replace(/\r$/, '')); buffer = buffer.slice(end + 1); }
  }
  buffer += decoder.decode();
  if (buffer.trim()) consume(buffer);
  if (!completed) throw new Error('连接在分析完成前断开，请重试。');
  if (!output) output = completed.output?.flatMap(o => o.content || []).filter(c => c.type === 'output_text').map(c => c.text).join('');
  if (!output) throw new Error('模型未返回可显示的内容。');
  return { text: output, model: completed.model || model, usage: completed.usage };
}
