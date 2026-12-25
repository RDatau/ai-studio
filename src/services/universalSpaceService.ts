import { Client, handle_file } from '@gradio/client';
import { resolveHFSpaceTargets, resolveGradioFileUrl, ResolvedHFSpaceTarget } from '../utils/hfSpaceUrl';
import { fetchUrlToBlob } from './huggingFaceService';

export type UniversalFieldKind =
  | 'image'
  | 'video'
  | 'audio'
  | 'file'
  | 'gallery'
  | 'slider'
  | 'number'
  | 'checkbox'
  | 'checkboxgroup'
  | 'dropdown'
  | 'radio'
  | 'textbox'
  | 'colorpicker'
  | 'json';

export interface UniversalChoice {
  label: string;
  value: any;
}

export interface UniversalParameterSchema {
  id: string;
  parameterName: string;
  label: string;
  componentType: string;
  kind: UniversalFieldKind;
  info?: string;
  hasDefault: boolean;
  defaultValue: any;
  min?: number;
  max?: number;
  step?: number;
  choices?: UniversalChoice[];
  multiselect?: boolean;
  multipleFiles?: boolean;
  lines?: number;
  placeholder?: string;
  accordionPath: string[];
  required?: boolean;
  accept?: string;
  pythonType?: string;
  rawConfigId?: number;
  labelSource?: 'gradio' | 'param_name' | 'app_py' | 'placeholder' | 'elem_id' | 'fallback';
  choicesSource?: 'gradio' | 'app_py' | 'html_config' | 'preset_fallback';
}

export interface UniversalReturnSchema {
  index: number;
  label: string;
  componentType: string;
  pythonType?: string;
}

export interface UniversalEndpointSchema {
  apiName: string;
  description?: string;
  parameters: UniversalParameterSchema[];
  returns: UniversalReturnSchema[];
}

export interface LoadedUniversalSpace {
  inputUrl: string;
  target: ResolvedHFSpaceTarget;
  title?: string;
  spaceId?: string;
  gradioVersion?: string;
  endpoints: UniversalEndpointSchema[];
  rawSpaceHost: string;
  usedToken?: string;
  usedTokenIndex: number;
}

export interface UniversalRunOutputItem {
  index: number;
  label: string;
  componentType: string;
  raw: any;
  resolvedUrl?: string;
  resolvedBlob?: Blob;
  pair?: [
    { url?: string; blob?: Blob },
    { url?: string; blob?: Blob }
  ];
  galleryItems?: Array<{ url?: string; blob?: Blob; isVideo?: boolean; caption?: string }>;
}

export interface UniversalRunResult {
  outputs: UniversalRunOutputItem[];
  rawData: any[];
  usedToken?: string;
  usedTokenIndex: number;
  elapsedMs: number;
}

function normalizeChoice(item: any): UniversalChoice {
  if (Array.isArray(item) && item.length >= 2) {
    return { label: String(item[0]), value: item[1] };
  }
  return { label: String(item), value: item };
}

const API_MEDIA_EXCLUDE_RE =
  /(?:width|height|size|count|format|ratio|aspect|prompt|scale|steps|seed|model|res|resolution|quality|type|mode|name|id|fps|duration|frames|length|intent|volume|rate|sr|tokens|cfg|guidance|strength|index|idx|num|max|min|top|pad|crop)/i;

function inferApiComponentFieldKind(
  pythonType?: string,
  parameterName?: string,
  jsonType?: any
): UniversalFieldKind {
  const py = (pythonType || '').toLowerCase();
  const name = (parameterName || '').toLowerCase();

  if (Array.isArray(jsonType?.enum) && jsonType.enum.length > 0) {
    return 'dropdown';
  }

  // Check JSON Schema type (handles Gradio 6 @app.api where component is always "Api")
  const schemaType = typeof jsonType?.type === 'string' ? jsonType.type.toLowerCase() : '';
  const anyOfTypes: string[] = Array.isArray(jsonType?.anyOf)
    ? jsonType.anyOf.map((t: any) => String(t?.type || '').toLowerCase())
    : [];

  if (schemaType === 'boolean' || py === 'bool' || py.includes('bool')) {
    return 'checkbox';
  }
  if (
    schemaType === 'integer' ||
    schemaType === 'number' ||
    /\b(?:int|float)\b/.test(py)
  ) {
    return 'number';
  }
  if (
    schemaType === 'object' ||
    schemaType === 'array' ||
    anyOfTypes.includes('object') ||
    anyOfTypes.includes('array') ||
    /\b(?:dict|list|mapping|sequence|tuple)\b/.test(py)
  ) {
    return 'json';
  }

  // Infer media/file upload inputs from parameter name when python type is str/filepath
  if (py.includes('filepath') || py.includes('file') || schemaType === 'string' || !schemaType) {
    if (name && !API_MEDIA_EXCLUDE_RE.test(name)) {
      if (
        /(?:^|_)(?:image|img|photo|picture|pic|frame|mask|sketch|canvas)(?:_path|_filepath|_file|_url|_uri)?$/i.test(
          name
        ) ||
        /(?:image|img|photo|picture|mask|sketch).*_(?:path|filepath|file)/i.test(name)
      ) {
        return 'image';
      }
      if (
        /(?:^|_)(?:video|vid|clip)(?:_path|_filepath|_file|_url|_uri)?$/i.test(name) ||
        /(?:video|vid).*_(?:path|filepath|file)/i.test(name)
      ) {
        return 'video';
      }
      if (
        /(?:^|_)(?:audio|voice|sound|speech|music|wav|mp3)(?:_path|_filepath|_file|_url|_uri)?$/i.test(
          name
        ) ||
        /(?:audio|voice|sound|speech).*_(?:path|filepath|file)/i.test(name)
      ) {
        return 'audio';
      }
      if (
        /(?:^|_)(?:file|document|doc|pdf|zip|archive)(?:_path|_filepath)?$/i.test(name) ||
        /^(?:upload|input)_path$/i.test(name)
      ) {
        return 'file';
      }
    }
    if (py.includes('filepath') || py.includes('file')) {
      return 'file';
    }
  }

  return 'textbox';
}

function inferFieldKind(
  componentType: string,
  pythonType?: string,
  parameterName?: string,
  jsonType?: any
): UniversalFieldKind {
  const comp = (componentType || '').toLowerCase();
  const py = (pythonType || '').toLowerCase();

  if (comp === 'api') {
    return inferApiComponentFieldKind(pythonType, parameterName, jsonType);
  }
  if (comp === 'imageslider') return 'image';
  if (comp.includes('image')) return 'image';
  if (comp.includes('video')) return 'video';
  if (comp.includes('audio')) return 'audio';
  if (comp.includes('gallery')) return 'gallery';
  if (comp === 'file' || comp === 'uploadbutton' || comp === 'downloadbutton') return 'file';
  if (comp === 'slider') return 'slider';
  if (comp === 'number') return 'number';
  if (comp === 'checkboxgroup') return 'checkboxgroup';
  if (comp === 'checkbox' || comp === 'bool' || comp === 'boolean') return 'checkbox';
  if (comp === 'dropdown') return 'dropdown';
  if (comp === 'radio') return 'radio';
  if (comp === 'colorpicker') return 'colorpicker';
  if (comp === 'json' || comp === 'dataframe' || comp === 'dataset' || comp === 'state') return 'json';
  if (comp === 'textbox' || comp === 'code' || comp === 'markdown' || comp === 'html') return 'textbox';

  if (py.includes('bool')) return 'checkbox';
  if (py.includes('int') || py.includes('float')) return 'number';
  if (py.includes('filepath') || py.includes('file')) return 'file';
  return 'textbox';
}

function parseMinMaxFromDescription(desc?: string): { min?: number; max?: number } {
  if (!desc) return {};
  const match = desc.match(/between\s+(-?\d+(?:\.\d+)?)\s+and\s+(-?\d+(?:\.\d+)?)/i);
  if (!match) return {};
  const min = Number(match[1]);
  const max = Number(match[2]);
  return {
    min: Number.isFinite(min) ? min : undefined,
    max: Number.isFinite(max) ? max : undefined,
  };
}

function buildAccordionMap(
  layoutNode: any,
  componentsById: Map<number, any>,
  currentPath: string[] = [],
  out: Map<number, string[]> = new Map()
): Map<number, string[]> {
  if (!layoutNode || typeof layoutNode !== 'object') return out;
  const nodeId = typeof layoutNode.id === 'number' ? layoutNode.id : undefined;
  let nextPath = currentPath;

  if (nodeId !== undefined) {
    const comp = componentsById.get(nodeId);
    if (comp) {
      const compType = String(comp.type || '').toLowerCase();
      if (compType === 'accordion' || compType === 'tabitem' || compType === 'tab') {
        const label = comp.props?.label || comp.props?.name;
        if (label && typeof label === 'string') {
          nextPath = [...currentPath, label.trim()];
        }
      }
      out.set(nodeId, nextPath);
    }
  }

  if (Array.isArray(layoutNode.children)) {
    for (const child of layoutNode.children) {
      buildAccordionMap(child, componentsById, nextPath, out);
    }
  }

  return out;
}

function extractFileCandidate(obj: any): string | undefined {
  if (!obj) return undefined;
  if (typeof obj === 'string') {
    if (
      obj.startsWith('http://') ||
      obj.startsWith('https://') ||
      obj.startsWith('/file=') ||
      obj.startsWith('/gradio_api/file=') ||
      obj.startsWith('data:')
    ) {
      return obj;
    }
    return undefined;
  }
  if (typeof obj === 'object') {
    return obj.url || obj.path || obj.video?.url || obj.video?.path || obj.image?.url || obj.image?.path;
  }
  return undefined;
}

const GENERIC_GRADIO_NAME_RE =
  /^(?:(?:parameter|param|value|arg|input|output|component|unnamed)_?\d+|\d+(?:st|nd|rd|th))$/i;

function isGenericGradioName(val: unknown): boolean {
  if (typeof val !== 'string') return true;
  const trimmed = val.trim();
  if (!trimmed) return true;
  return GENERIC_GRADIO_NAME_RE.test(trimmed);
}

function humanizeIdentifier(raw: string): string {
  return raw
    .replace(/^[_-]+|[_-]+$/g, '')
    .replace(/[_-]+/g, ' ')
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/\b\w/g, (ch) => ch.toUpperCase());
}

function shortenHint(text: string, maxLen = 56): string {
  const cleaned = text.replace(/\s+/g, ' ').trim();
  if (cleaned.length <= maxLen) return cleaned;
  return `${cleaned.slice(0, maxLen - 1).trim()}…`;
}

function resolveBestParameterLabel(params: {
  propsLabel?: unknown;
  apiLabel?: unknown;
  paramName?: unknown;
  propsKey?: unknown;
  elemId?: unknown;
  placeholder?: unknown;
  info?: unknown;
  componentType: string;
  idx: number;
}): { label: string; labelSource: UniversalParameterSchema['labelSource'] } {
  if (!isGenericGradioName(params.propsLabel)) {
    return { label: String(params.propsLabel).trim(), labelSource: 'gradio' };
  }
  if (!isGenericGradioName(params.apiLabel)) {
    return { label: String(params.apiLabel).trim(), labelSource: 'gradio' };
  }
  if (!isGenericGradioName(params.paramName)) {
    return { label: humanizeIdentifier(String(params.paramName)), labelSource: 'param_name' };
  }
  if (!isGenericGradioName(params.propsKey)) {
    return { label: humanizeIdentifier(String(params.propsKey)), labelSource: 'param_name' };
  }
  if (!isGenericGradioName(params.elemId)) {
    return { label: humanizeIdentifier(String(params.elemId)), labelSource: 'elem_id' };
  }
  if (typeof params.placeholder === 'string' && params.placeholder.trim()) {
    return { label: shortenHint(params.placeholder), labelSource: 'placeholder' };
  }
  if (typeof params.info === 'string' && params.info.trim()) {
    return { label: shortenHint(params.info.split(/[.!?\n]/)[0] || params.info), labelSource: 'placeholder' };
  }
  return {
    label: `${params.componentType || 'Input'} #${params.idx + 1}`,
    labelSource: 'fallback',
  };
}

function extractBalancedSegment(source: string, startIdx: number, openChar: string, closeChar: string): string | null {
  let depth = 0;
  let inQuote: string | null = null;
  for (let i = startIdx; i < source.length; i++) {
    const ch = source[i];
    const prev = i > 0 ? source[i - 1] : '';
    if (inQuote) {
      if (ch === inQuote && prev !== '\\') inQuote = null;
      continue;
    }
    if (ch === '"' || ch === "'") {
      inQuote = ch;
      continue;
    }
    if (ch === openChar) depth++;
    else if (ch === closeChar) {
      depth--;
      if (depth === 0) {
        return source.slice(startIdx + 1, i);
      }
    }
  }
  return null;
}

function extractKwargString(callBody: string, kwarg: string): string | undefined {
  const re = new RegExp(`\\b${kwarg}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`);
  const match = callBody.match(re);
  const val = match?.[1] ?? match?.[2];
  return val && val.trim() ? val.trim() : undefined;
}

function enrichEndpointFromAppPy(endpoint: UniversalEndpointSchema, appPy: string): void {
  const cleanApi = endpoint.apiName.replace(/^\/+/, '');
  const expectedLen = endpoint.parameters.length;
  if (expectedLen === 0) return;

  // Find candidate event handler call blocks: .click(...), .submit(...), .change(...), .then(...)
  const callRegex = /\.(?:click|submit|change|select|upload|input|then|success)\s*\(/g;
  let matchedInputVars: string[] | null = null;
  let matchedFnName: string | null = null;

  let m: RegExpExecArray | null;
  while ((m = callRegex.exec(appPy)) !== null) {
    const openPos = m.index + m[0].length - 1;
    const callBody = extractBalancedSegment(appPy, openPos, '(', ')');
    if (!callBody) continue;

    const apiMatch = callBody.match(/\bapi_name\s*=\s*(?:"([^"]+)"|'([^']+)')/);
    const foundApi = (apiMatch?.[1] ?? apiMatch?.[2] ?? '').replace(/^\/+/, '');

    const inputsKwIdx = callBody.search(/\binputs\s*=\s*\[/);
    if (inputsKwIdx === -1) continue;
    const bracketPos = callBody.indexOf('[', inputsKwIdx);
    const listBody = extractBalancedSegment(callBody, bracketPos, '[', ']');
    if (!listBody) continue;

    const vars = listBody
      .split(',')
      .map((s) => s.replace(/#.*$/, '').trim())
      .filter(Boolean);

    if (vars.length !== expectedLen) continue;

    const fnMatch =
      callBody.match(/\bfn\s*=\s*([A-Za-z_][A-Za-z0-9_]*)/) ||
      callBody.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*,/);
    if (foundApi && foundApi === cleanApi) {
      matchedInputVars = vars;
      matchedFnName = fnMatch?.[1] || null;
      break;
    }
    if (!matchedInputVars && (!cleanApi || /^\/?\d+$/.test(cleanApi) || cleanApi === 'predict')) {
      matchedInputVars = vars;
      matchedFnName = fnMatch?.[1] || null;
    }
  }

  // Fallback: match Python def function by name or any single inputs=[...] list matching length
  let fnArgs: string[] = [];
  if (matchedFnName) {
    const defRegex = new RegExp(`def\\s+${matchedFnName}\\s*\\(`);
    const dm = defRegex.exec(appPy);
    if (dm) {
      const openPos = dm.index + dm[0].length - 1;
      const sigBody = extractBalancedSegment(appPy, openPos, '(', ')');
      if (sigBody) {
        fnArgs = sigBody
          .split(',')
          .map((part) => part.replace(/#.*$/, '').trim().split(':')[0].split('=')[0].trim())
          .filter((name) => name && !name.startsWith('*') && name !== 'self');
      }
    }
  }

  if (!matchedInputVars && fnArgs.length === 0) return;

  // Map variable definitions: var = gr.Component(...)
  const varMeta = new Map<string, { label?: string; placeholder?: string; info?: string }>();
  if (matchedInputVars) {
    for (const varName of matchedInputVars) {
      if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(varName)) continue;
      const assignRe = new RegExp(`\\b${varName}\\s*=\\s*gr\\.[A-Za-z0-9_]+\\s*\\(`);
      const am = assignRe.exec(appPy);
      if (!am) continue;
      const openPos = am.index + am[0].length - 1;
      const body = extractBalancedSegment(appPy, openPos, '(', ')');
      if (!body) continue;
      varMeta.set(varName, {
        label: extractKwargString(body, 'label'),
        placeholder: extractKwargString(body, 'placeholder'),
        info: extractKwargString(body, 'info'),
      });
    }
  }

  endpoint.parameters.forEach((param, idx) => {
    const varName = matchedInputVars?.[idx];
    const fnArg = fnArgs[idx];
    const meta = varName ? varMeta.get(varName) : undefined;

    if (!param.placeholder && meta?.placeholder) {
      param.placeholder = meta.placeholder;
    }
    if (!param.info && meta?.info) {
      param.info = meta.info;
    }

    const needsUpgrade =
      param.labelSource === 'fallback' ||
      param.labelSource === 'placeholder' ||
      isGenericGradioName(param.label);

    if (!needsUpgrade) return;

    if (meta?.label && !isGenericGradioName(meta.label)) {
      param.label = meta.label;
      param.labelSource = 'app_py';
    } else if (fnArg && !isGenericGradioName(fnArg)) {
      param.label = humanizeIdentifier(fnArg);
      param.labelSource = 'app_py';
    } else if (varName && !isGenericGradioName(varName)) {
      param.label = humanizeIdentifier(varName);
      param.labelSource = 'app_py';
    } else if (meta?.placeholder) {
      param.label = shortenHint(meta.placeholder);
      param.labelSource = 'placeholder';
    } else if (meta?.info) {
      param.label = shortenHint(meta.info.split(/[.!?\n]/)[0] || meta.info);
      param.labelSource = 'placeholder';
    }
  });
}

const FREE_TEXT_PARAM_RE =
  /prompt|negative|instruction|desc|caption|query|message|title|path|url|token|key|api|bbox|json|script|cookie|secret|password|email|user/i;

const CHOICE_LIKE_PARAM_RE =
  /aspect|ratio|resolution|res\b|size|quality|effort|mode|preset|style|model|version|sampler|scheduler|format|precision|dtype|tier|strength|level|megapixel/i;

function isCandidateChoiceTextbox(param: UniversalParameterSchema): boolean {
  if (param.kind !== 'textbox') return false;
  if (Array.isArray(param.choices) && param.choices.length > 0) return false;
  if ((param.lines ?? 1) > 1) return false;
  const ident = `${param.parameterName} ${param.label}`;
  if (FREE_TEXT_PARAM_RE.test(ident)) return false;
  if (CHOICE_LIKE_PARAM_RE.test(ident)) return true;
  // Short single-token / compact default like "auto", "low", "4 MP", "1:1"
  if (typeof param.defaultValue === 'string') {
    const dv = param.defaultValue.trim();
    if (dv.length > 0 && dv.length <= 20 && !dv.includes('\n')) {
      return /^(\d+\s*:\s*\d+|\d+\s*(?:mp|px|k)|auto|low|medium|high|none|fast|slow|balanced|standard|default)$/i.test(dv);
    }
  }
  return false;
}

function splitTopLevelItems(body: string): string[] {
  const items: string[] = [];
  let start = 0;
  let parenDepth = 0;
  let bracketDepth = 0;
  let braceDepth = 0;
  let inQuote: string | null = null;

  for (let i = 0; i < body.length; i++) {
    const ch = body[i];
    const prev = i > 0 ? body[i - 1] : '';
    if (inQuote) {
      if (ch === inQuote && prev !== '\\') inQuote = null;
      continue;
    }
    if (ch === '"' || ch === "'") {
      inQuote = ch;
      continue;
    }
    if (ch === '(') parenDepth++;
    else if (ch === ')') parenDepth = Math.max(0, parenDepth - 1);
    else if (ch === '[') bracketDepth++;
    else if (ch === ']') bracketDepth = Math.max(0, bracketDepth - 1);
    else if (ch === '{') braceDepth++;
    else if (ch === '}') braceDepth = Math.max(0, braceDepth - 1);
    else if (ch === ',' && parenDepth === 0 && bracketDepth === 0 && braceDepth === 0) {
      const part = body.slice(start, i).replace(/#.*$/gm, '').trim();
      if (part) items.push(part);
      start = i + 1;
    }
  }
  const tail = body.slice(start).replace(/#.*$/gm, '').trim();
  if (tail) items.push(tail);
  return items;
}

function extractStringLiteral(token: string): string | null {
  const trimmed = token.trim();
  const m = trimmed.match(/^(?:"([^"\r\n]{1,48})"|'([^'\r\n]{1,48})')$/);
  return m ? (m[1] ?? m[2]) : null;
}

function extractLiteralChoicesFromCollection(openChar: string, body: string): string[] | null {
  const items = splitTopLevelItems(body);
  if (items.length < 2 || items.length > 40) return null;

  const out: string[] = [];
  if (openChar === '{') {
    for (const entry of items) {
      const colonIdx = entry.indexOf(':');
      if (colonIdx === -1) return null; // Could be a set, handled below if needed
      const keyStr = extractStringLiteral(entry.slice(0, colonIdx));
      if (!keyStr) return null;
      out.push(keyStr);
    }
    return out.length >= 2 ? out : null;
  }

  for (const entry of items) {
    const str = extractStringLiteral(entry);
    if (!str) return null;
    out.push(str);
  }
  return out.length >= 2 ? out : null;
}

function extractLiteralSetOrListChoices(openChar: string, body: string): string[] | null {
  const asDictOrList = extractLiteralChoicesFromCollection(openChar, body);
  if (asDictOrList) return asDictOrList;
  if (openChar === '{') {
    // Handle Python set literal: {"auto", "1:1", "4:3"}
    const items = splitTopLevelItems(body);
    if (items.length < 2 || items.length > 40) return null;
    const out: string[] = [];
    for (const entry of items) {
      if (entry.includes(':')) return null;
      const str = extractStringLiteral(entry);
      if (!str) return null;
      out.push(str);
    }
    return out.length >= 2 ? out : null;
  }
  return null;
}

function dedupeAndIncludeDefault(choices: string[], defaultValue: unknown): UniversalChoice[] {
  const seen = new Set<string>();
  const normalized: UniversalChoice[] = [];
  const defaultStr = typeof defaultValue === 'string' && defaultValue.trim() ? defaultValue.trim() : null;

  // Check if default exists case-insensitively; if so, prefer the exact default casing so Gradio receives exact match
  for (const raw of choices) {
    const trimmed = raw.trim();
    if (!trimmed) continue;
    const key = trimmed.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    const matchesDefault = defaultStr && key === defaultStr.toLowerCase();
    const val = matchesDefault ? defaultStr : trimmed;
    normalized.push({ label: val, value: val });
  }

  if (defaultStr && !seen.has(defaultStr.toLowerCase())) {
    normalized.unshift({ label: defaultStr, value: defaultStr });
  }

  return normalized;
}

function extractNamedCollectionsFromPython(appPy: string): Map<string, string[]> {
  const collections = new Map<string, string[]>();
  const assignRe = /^([A-Za-z_][A-Za-z0-9_]*)\s*(?::[^=]+)?=\s*([\[({])/gm;
  let m: RegExpExecArray | null;
  while ((m = assignRe.exec(appPy)) !== null) {
    const varName = m[1];
    const openChar = m[2];
    const closeChar = openChar === '[' ? ']' : openChar === '{' ? '}' : ')';
    const openPos = m.index + m[0].length - 1;
    const body = extractBalancedSegment(appPy, openPos, openChar, closeChar);
    if (!body) continue;
    const choices = extractLiteralSetOrListChoices(openChar, body);
    if (choices && choices.length >= 2) {
      collections.set(varName, choices);
    }
  }
  return collections;
}

function extractChoicesFromHtmlOrJs(source: string, param: UniversalParameterSchema): string[] | null {
  const defaultStr = typeof param.defaultValue === 'string' ? param.defaultValue.trim() : '';
  if (!defaultStr) return null;
  const defaultLower = defaultStr.toLowerCase();

  // 1. Look for data-<attr>="value" groups matching parameter name
  const attrMap = new Map<string, string[]>();
  const dataAttrRe = /data-([a-z0-9_-]+)\s*=\s*["']([^"'\r\n]{1,40})["']/gi;
  let dm: RegExpExecArray | null;
  while ((dm = dataAttrRe.exec(source)) !== null) {
    const attrName = dm[1].toLowerCase();
    const val = dm[2].trim();
    if (!val) continue;
    if (!attrMap.has(attrName)) attrMap.set(attrName, []);
    const arr = attrMap.get(attrName)!;
    if (!arr.some((x) => x.toLowerCase() === val.toLowerCase())) {
      arr.push(val);
    }
  }

  const paramTokens = `${param.parameterName} ${param.label}`
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((t) => t.length >= 2);

  let bestHtmlChoices: { score: number; values: string[] } | null = null;
  for (const [attr, values] of attrMap.entries()) {
    if (values.length < 2 || values.length > 30) continue;
    const hasDefault = values.some((v) => v.toLowerCase() === defaultLower);
    if (!hasDefault) continue;
    const nameMatch = paramTokens.some((tok) => attr.includes(tok) || tok.includes(attr));
    const score = (nameMatch ? 10 : 0) + values.length * 0.01;
    if (!bestHtmlChoices || score > bestHtmlChoices.score) {
      bestHtmlChoices = { score, values };
    }
  }
  if (bestHtmlChoices && bestHtmlChoices.score >= 10) {
    return bestHtmlChoices.values;
  }

  // 2. Fallback: look for JS array literals like ["auto", "1:1", ...] or ["4 MP", "8 MP", "16 MP"] containing default
  const jsArrRe = /\[([^\[\]]{4,400})\]/g;
  let jm: RegExpExecArray | null;
  while ((jm = jsArrRe.exec(source)) !== null) {
    const parsed = extractLiteralChoicesFromCollection('[', jm[1]);
    if (!parsed || parsed.length < 2 || parsed.length > 24) continue;
    if (parsed.some((v) => v.toLowerCase() === defaultLower)) {
      return parsed;
    }
  }

  return bestHtmlChoices?.values || null;
}

function enrichChoicesForTextboxParams(
  endpoint: UniversalEndpointSchema,
  appPy: string | null,
  configHtmlBlobs: string[]
): void {
  const pyCollections = appPy ? extractNamedCollectionsFromPython(appPy) : new Map<string, string[]>();
  const combinedHtml = [appPy || '', ...configHtmlBlobs].filter(Boolean).join('\n');

  for (const param of endpoint.parameters) {
    if (!isCandidateChoiceTextbox(param)) continue;

    const paramName = param.parameterName;
    const defaultStr = typeof param.defaultValue === 'string' ? param.defaultValue.trim() : '';
    const defaultLower = defaultStr.toLowerCase();
    const paramTokens = `${paramName} ${param.label}`
      .toLowerCase()
      .split(/[^a-z0-9]+/)
      .filter((t) => t.length >= 3);

    let foundChoices: string[] | null = null;
    let source: UniversalParameterSchema['choicesSource'] | undefined;

    if (appPy) {
      // Strategy A: Literal["a", "b", ...] in parameter annotation
      const litRe = new RegExp(`\\b${paramName}\\s*:\\s*Literal\\s*\\[`);
      const lm = litRe.exec(appPy);
      if (lm) {
        const bracketIdx = appPy.indexOf('[', lm.index);
        const body = extractBalancedSegment(appPy, bracketIdx, '[', ']');
        if (body) {
          const parsed = extractLiteralChoicesFromCollection('[', body);
          if (parsed) {
            foundChoices = parsed;
            source = 'app_py';
          }
        }
      }

      // Strategy B: `if <param> (not) in [...] / (...) / {...}`
      if (!foundChoices && !isGenericGradioName(paramName)) {
        const inRe = new RegExp(`\\b${paramName}\\s+(?:not\\s+)?in\\s+([\\[({])`);
        const im = inRe.exec(appPy);
        if (im) {
          const openChar = im[1];
          const closeChar = openChar === '[' ? ']' : openChar === '{' ? '}' : ')';
          const openPos = im.index + im[0].length - 1;
          const body = extractBalancedSegment(appPy, openPos, openChar, closeChar);
          if (body) {
            const parsed = extractLiteralSetOrListChoices(openChar, body);
            if (parsed) {
              foundChoices = parsed;
              source = 'app_py';
            }
          }
        }
      }

      // Strategy C: Direct reference to a named collection: CONST.get(param) or CONST[param] or param in CONST
      if (!foundChoices && !isGenericGradioName(paramName)) {
        const refPatterns = [
          new RegExp(`([A-Za-z_][A-Za-z0-9_]*)\\s*\\.get\\s*\\(\\s*${paramName}\\b`),
          new RegExp(`([A-Za-z_][A-Za-z0-9_]*)\\s*\\[\\s*${paramName}\\b`),
          new RegExp(`\\b${paramName}\\s+(?:not\\s+)?in\\s+([A-Za-z_][A-Za-z0-9_]*)\\b`),
        ];
        for (const re of refPatterns) {
          const rm = re.exec(appPy);
          if (rm && pyCollections.has(rm[1])) {
            foundChoices = pyCollections.get(rm[1])!;
            source = 'app_py';
            break;
          }
        }
      }

      // Strategy D: Score Python top-level collections by name overlap + default value membership
      if (!foundChoices && pyCollections.size > 0) {
        let best: { score: number; vals: string[] } | null = null;
        for (const [colName, vals] of pyCollections.entries()) {
          const colLower = colName.toLowerCase();
          const hasDefault = defaultLower ? vals.some((v) => v.toLowerCase() === defaultLower) : false;
          const nameHits = paramTokens.filter((t) => colLower.includes(t)).length;
          if (!hasDefault && nameHits === 0) continue;
          const score = (hasDefault ? 10 : 0) + nameHits * 5;
          if (score >= 10 && (!best || score > best.score)) {
            best = { score, vals };
          }
        }
        if (best) {
          foundChoices = best.vals;
          source = 'app_py';
        }
      }
    }

    // Strategy E: HTML data-* attributes or JS arrays in /config HTML components or app.py
    if (!foundChoices && combinedHtml) {
      const fromHtml = extractChoicesFromHtmlOrJs(combinedHtml, param);
      if (fromHtml) {
        foundChoices = fromHtml;
        source = 'html_config';
      }
    }

    // Strategy F: Safe last-resort preset dropdowns for well-known image controls
    if (!foundChoices) {
      const ident = `${paramName} ${param.label}`.toLowerCase();
      if (/aspect|ratio/.test(ident)) {
        foundChoices = ['auto', '1:1', '5:4', '4:3', '3:2', '16:9', '21:9', '4:5', '3:4', '2:3', '9:16'];
        source = 'preset_fallback';
      } else if (/reasoning.*effort|\beffort\b/.test(ident)) {
        foundChoices = ['low', 'medium', 'high'];
        source = 'preset_fallback';
      } else if (/resolution/.test(ident) && /^\d+\s*mp$/i.test(defaultStr)) {
        foundChoices = ['1 MP', '2 MP', '4 MP', '8 MP', '16 MP'];
        source = 'preset_fallback';
      }
    }

    if (foundChoices && foundChoices.length >= 2) {
      const choices = dedupeAndIncludeDefault(foundChoices, param.defaultValue);
      param.kind = 'dropdown';
      param.choices = choices;
      param.choicesSource = source;
      if (typeof param.defaultValue === 'string') {
        const matched = choices.find(
          (c) => String(c.value).toLowerCase() === defaultLower
        );
        if (matched) param.defaultValue = matched.value;
      } else if (choices.length > 0) {
        param.defaultValue = choices[0].value;
      }
    }
  }
}

async function fetchJsonWithOptionalToken(url: string, token?: string): Promise<any> {
  const headers: Record<string, string> = {};
  if (token && token.trim()) {
    headers.Authorization = `Bearer ${token.trim()}`;
  }
  try {
    const resp = await fetch(url, { headers });
    if (resp.ok) {
      return await resp.json();
    }
  } catch {
    // Fall back to proxy if direct browser request fails (CORS, etc.)
  }
  const proxyUrl = `/api/hf-proxy?url=${encodeURIComponent(url)}`;
  const proxyResp = await fetch(proxyUrl, { headers });
  if (!proxyResp.ok) {
    throw new Error(`HTTP ${proxyResp.status} saat membaca ${url}`);
  }
  return await proxyResp.json();
}

export async function inspectUniversalSpace(
  rawUrl: string,
  tokens: string[] = [''],
  onStatus?: (msg: string) => void
): Promise<LoadedUniversalSpace> {
  const trimmed = (rawUrl || '').trim();
  if (!trimmed) {
    throw new Error('Silakan tempel URL Hugging Face Space terlebih dahulu.');
  }

  const target = resolveHFSpaceTargets(trimmed, trimmed);
  const tokenList = Array.isArray(tokens) && tokens.length > 0 ? tokens : [''];
  let lastError: any = null;

  for (let i = 0; i < tokenList.length; i++) {
    const token = tokenList[i];
    try {
      onStatus?.(`Menghubungkan ke ${target.displayLabel}${token ? ` (Token #${i + 1})` : ''}...`);

      const clientOptions: any = { timeout: 60000 };
      if (token && token.trim()) {
        clientOptions.hf_token = token.trim();
      }

      const client = await Client.connect(target.connectTarget, clientOptions);
      const clientConfig: any = (client as any)?.config || {};
      const resolvedRoot =
        typeof clientConfig.root === 'string' && /^https?:\/\//i.test(clientConfig.root)
          ? clientConfig.root.replace(/\/+$/, '')
          : target.spaceHost;

      onStatus?.(`Membaca skema endpoint dari ${target.displayLabel}...`);

      let configData: any = clientConfig && clientConfig.components ? clientConfig : null;
      if (!configData) {
        try {
          configData = await fetchJsonWithOptionalToken(`${resolvedRoot}/config`, token);
        } catch {
          configData = null;
        }
      }

      let apiInfo: any = null;
      try {
        apiInfo = await fetchJsonWithOptionalToken(`${resolvedRoot}/gradio_api/info`, token);
      } catch {
        try {
          apiInfo = await fetchJsonWithOptionalToken(`${resolvedRoot}/info`, token);
        } catch {
          try {
            apiInfo = await (client as any).view_api();
          } catch {
            apiInfo = null;
          }
        }
      }

      if (!apiInfo || (!apiInfo.named_endpoints && !apiInfo.unnamed_endpoints)) {
        throw new Error('Tidak dapat membaca skema API Gradio (/gradio_api/info) dari Space ini.');
      }

      const componentsById = new Map<number, any>();
      if (Array.isArray(configData?.components)) {
        for (const comp of configData.components) {
          if (typeof comp?.id === 'number') {
            componentsById.set(comp.id, comp);
          }
        }
      }

      const accordionMap = buildAccordionMap(configData?.layout, componentsById);

      const depsByApiName = new Map<string, any[]>();
      if (Array.isArray(configData?.dependencies)) {
        for (const dep of configData.dependencies) {
          if (dep?.api_name) {
            const normalizedName = String(dep.api_name).startsWith('/')
              ? String(dep.api_name)
              : `/${dep.api_name}`;
            if (!depsByApiName.has(normalizedName)) {
              depsByApiName.set(normalizedName, []);
            }
            depsByApiName.get(normalizedName)!.push(dep);
          }
        }
      }

      const rawEndpoints: Array<[string, any]> = [];
      if (apiInfo.named_endpoints && typeof apiInfo.named_endpoints === 'object') {
        for (const [name, meta] of Object.entries(apiInfo.named_endpoints)) {
          rawEndpoints.push([name.startsWith('/') ? name : `/${name}`, meta]);
        }
      }
      if (
        rawEndpoints.length === 0 &&
        apiInfo.unnamed_endpoints &&
        typeof apiInfo.unnamed_endpoints === 'object'
      ) {
        for (const [idx, meta] of Object.entries(apiInfo.unnamed_endpoints)) {
          rawEndpoints.push([`/${idx}`, meta]);
        }
      }

      // Filter out purely internal example-loader helpers unless no other endpoints exist
      const meaningful = rawEndpoints.filter(([name]) => {
        const lower = name.toLowerCase();
        return lower !== '/load_example' && lower !== '/lambda';
      });
      const finalRawEndpoints = meaningful.length > 0 ? meaningful : rawEndpoints;

      if (finalRawEndpoints.length === 0) {
        throw new Error('Space ini tidak mengekspos endpoint publik yang dapat dijalankan.');
      }

      const endpoints: UniversalEndpointSchema[] = finalRawEndpoints.map(([apiName, meta]) => {
        const rawParams: any[] = Array.isArray(meta?.parameters) ? meta.parameters : [];
        const depCandidates = depsByApiName.get(apiName) || [];
        const dep =
          depCandidates.find((d) => Array.isArray(d?.inputs) && d.inputs.length === rawParams.length) ||
          depCandidates[0];
        const inputIds: number[] = Array.isArray(dep?.inputs) ? dep.inputs : [];

        const parameters: UniversalParameterSchema[] = rawParams.map((param, idx) => {
          const compId = inputIds[idx];
          const compConfig = typeof compId === 'number' ? componentsById.get(compId) : undefined;
          const props = compConfig?.props || {};
          const componentType = String(param?.component || compConfig?.type || 'Textbox');
          const pythonType = param?.python_type?.type;
          const paramName = String(param?.parameter_name || `arg_${idx}`);
          const kind = inferFieldKind(componentType, pythonType, paramName, param?.type);

          const descRange = parseMinMaxFromDescription(param?.type?.description);
          const min = typeof props.minimum === 'number' ? props.minimum : descRange.min;
          const max = typeof props.maximum === 'number' ? props.maximum : descRange.max;
          const step =
            typeof props.step === 'number'
              ? props.step
              : kind === 'slider'
                ? max !== undefined && min !== undefined && max - min <= 5
                  ? 0.01
                  : 1
                : undefined;

          const rawChoices = Array.isArray(props.choices)
            ? props.choices
            : Array.isArray(param?.type?.enum)
              ? param.type.enum
              : Array.isArray(param?.type?.items?.enum)
                ? param.type.items.enum
                : undefined;

          const choices = rawChoices ? rawChoices.map(normalizeChoice) : undefined;
          const hasDefault = Boolean(param?.parameter_has_default) || props.value !== undefined;
          let defaultValue = param?.parameter_has_default ? param.parameter_default : props.value;

          const isMediaKind =
            kind === 'image' || kind === 'video' || kind === 'audio' || kind === 'file';
          if (isMediaKind && defaultValue === '') {
            defaultValue = null;
          }

          if (defaultValue === undefined) {
            if (kind === 'checkbox') defaultValue = false;
            else if (kind === 'checkboxgroup' || kind === 'gallery') defaultValue = [];
            else if (kind === 'slider') defaultValue = min ?? 0;
            else if (kind === 'number') defaultValue = 0;
            else if ((kind === 'radio' || kind === 'dropdown') && choices && choices.length > 0) {
              defaultValue = props.multiselect ? [] : choices[0].value;
            } else if (isMediaKind) {
              defaultValue = props.file_count === 'multiple' ? [] : null;
            } else {
              defaultValue = '';
            }
          }

          const accordionPath =
            typeof compId === 'number' ? accordionMap.get(compId) || [] : [];

          const isApiComponent = componentType.toLowerCase() === 'api';
          let infoText =
            typeof props.info === 'string' && props.info.trim() ? props.info.trim() : undefined;
          const placeholderText =
            typeof props.placeholder === 'string' && props.placeholder.trim()
              ? props.placeholder.trim()
              : undefined;

          if (!infoText && isApiComponent) {
            const epDesc = typeof meta?.description === 'string' ? meta.description : '';
            if (
              paramName === 'data' &&
              kind === 'json' &&
              /wire-format shim|top-level ["']data["'] key/i.test(epDesc)
            ) {
              infoText = 'Parameter internal Gradio wire-format shim — biarkan kosong/null.';
            } else if (isMediaKind && /^str$/i.test(String(pythonType || '').trim())) {
              infoText = 'Upload file akan dikirim otomatis ke server Space sebagai path.';
            }
          }

          const inferredLines =
            typeof props.lines === 'number'
              ? props.lines
              : isApiComponent &&
                  kind === 'textbox' &&
                  /(?:prompt|svg|code|html|markdown|text|script|partial|body|content|caption|desc)/i.test(
                    paramName
                  )
                ? 3
                : undefined;

          const resolvedLabel = resolveBestParameterLabel({
            propsLabel: props.label,
            apiLabel: param?.label,
            paramName,
            propsKey: compConfig?.key,
            elemId: props.elem_id,
            placeholder: placeholderText,
            info: infoText,
            componentType,
            idx,
          });

          return {
            id: `${apiName}::${paramName}`,
            parameterName: paramName,
            label: resolvedLabel.label,
            labelSource: resolvedLabel.labelSource,
            componentType,
            kind,
            info: infoText,
            hasDefault,
            defaultValue,
            min,
            max,
            step,
            choices,
            multiselect: Boolean(props.multiselect),
            multipleFiles: props.file_count === 'multiple',
            lines: inferredLines,
            placeholder: placeholderText,
            accordionPath,
            required: !hasDefault && isMediaKind,
            pythonType,
            rawConfigId: typeof compId === 'number' ? compId : undefined,
          };
        });

        const rawReturns: any[] = Array.isArray(meta?.returns) ? meta.returns : [];
        const returns: UniversalReturnSchema[] = rawReturns.map((ret, idx) => {
          const retComp = String(ret?.component || 'Unknown');
          const rawRetLabel = ret?.label;
          const cleanRetLabel = !isGenericGradioName(rawRetLabel)
            ? String(rawRetLabel).trim()
            : `${retComp} #${idx + 1}`;
          return {
            index: idx,
            label: cleanRetLabel,
            componentType: retComp,
            pythonType: ret?.python_type?.type,
          };
        });

        return {
          apiName,
          description: typeof meta?.description === 'string' ? meta.description : undefined,
          parameters,
          returns,
        };
      });

      // Automatically enrich generic parameter_N labels and hidden choice-based Textboxes (aspect, resolution, effort, etc.)
      const configHtmlBlobs: string[] = [];
      if (Array.isArray(configData?.components)) {
        for (const comp of configData.components) {
          if (typeof comp?.props?.value === 'string' && comp.props.value.length > 20) {
            const cType = String(comp.type || '').toLowerCase();
            if (cType === 'html' || cType === 'markdown') {
              configHtmlBlobs.push(comp.props.value);
            }
          }
        }
      }
      if (typeof configData?.js === 'string' && configData.js.length > 0) {
        configHtmlBlobs.push(configData.js);
      }

      const hasGenericParams = endpoints.some((ep) =>
        ep.parameters.some(
          (p) =>
            p.labelSource === 'fallback' ||
            p.labelSource === 'placeholder' ||
            isGenericGradioName(p.label)
        )
      );
      const hasChoiceTextboxes = endpoints.some((ep) =>
        ep.parameters.some((p) => isCandidateChoiceTextbox(p))
      );

      let loadedAppPyText: string | null = null;
      if (hasGenericParams || hasChoiceTextboxes) {
        try {
          onStatus?.('Mencari nama kolom & pilihan dropdown dari app.py...');
          const appPyRes = await fetchSpaceAppPy(trimmed, token);
          loadedAppPyText = appPyRes.content;
          for (const ep of endpoints) {
            if (hasGenericParams) {
              enrichEndpointFromAppPy(ep, loadedAppPyText);
            }
          }
        } catch {
          // Non-fatal: continue with /config HTML/JS + safe fallbacks
        }
      }

      if (hasChoiceTextboxes) {
        for (const ep of endpoints) {
          enrichChoicesForTextboxParams(ep, loadedAppPyText, configHtmlBlobs);
        }
      }

      // Prefer non-trivial generation/prediction endpoints first
      endpoints.sort((a, b) => {
        const score = (ep: UniversalEndpointSchema) => {
          const n = ep.apiName.toLowerCase();
          if (/\/(generate|infer|edit|upscale|predict|run)$/.test(n)) return 0;
          if (ep.parameters.length > 0 && ep.returns.length > 0) return 1;
          return 2;
        };
        return score(a) - score(b);
      });

      return {
        inputUrl: trimmed,
        target,
        title: configData?.title || target.displayLabel,
        spaceId: configData?.space_id,
        gradioVersion: configData?.version,
        endpoints,
        rawSpaceHost: resolvedRoot,
        usedToken: token,
        usedTokenIndex: i,
      };
    } catch (e: any) {
      lastError = e;
      continue;
    }
  }

  throw new Error(
    lastError?.message || 'Gagal memuat Space Gradio. Pastikan URL valid dan Space sedang Running.'
  );
}

export async function fetchSpaceAppPy(
  rawUrl: string,
  token?: string
): Promise<{ content: string; sourceUrl: string }> {
  const target = resolveHFSpaceTargets(rawUrl, rawUrl);
  const repoPath = target.connectTarget.includes('.hf.space') ? null : target.connectTarget;
  if (!repoPath || !repoPath.includes('/')) {
    throw new Error('app.py hanya bisa diambil dari URL repo Hugging Face (huggingface.co/spaces/user/repo atau user/repo).');
  }

  const candidateUrls = [
    `https://huggingface.co/spaces/${repoPath}/raw/main/app.py`,
    `https://huggingface.co/spaces/${repoPath}/raw/master/app.py`,
  ];

  const headers: Record<string, string> = {};
  if (token && token.trim()) {
    headers.Authorization = `Bearer ${token.trim()}`;
  }

  for (const url of candidateUrls) {
    try {
      const resp = await fetch(url, { headers });
      if (resp.ok) {
        return { content: await resp.text(), sourceUrl: url };
      }
    } catch {
      // Try proxy
    }
    try {
      const proxyResp = await fetch(`/api/hf-proxy?url=${encodeURIComponent(url)}`, { headers });
      if (proxyResp.ok) {
        return { content: await proxyResp.text(), sourceUrl: url };
      }
    } catch {
      // Continue
    }
  }

  throw new Error('File app.py tidak ditemukan atau Space bersifat private.');
}

function serializeValueForGradio(param: UniversalParameterSchema, value: any): any {
  if (param.kind === 'image' || param.kind === 'video' || param.kind === 'audio' || param.kind === 'file') {
    if (param.multipleFiles) {
      if (!Array.isArray(value) || value.length === 0) return [];
      return value.map((item) => (item instanceof Blob ? handle_file(item) : item));
    }
    if (!value) return null;
    if (value instanceof Blob) return handle_file(value);
    return value;
  }

  if (param.kind === 'gallery') {
    if (!Array.isArray(value) || value.length === 0) return [];
    return value.map((item) => {
      if (item instanceof Blob) return { image: handle_file(item) };
      if (item?.image instanceof Blob) return { ...item, image: handle_file(item.image) };
      return item;
    });
  }

  if (param.kind === 'slider' || param.kind === 'number') {
    if (value === '' || value === null || value === undefined) return param.defaultValue ?? 0;
    const num = Number(value);
    return Number.isFinite(num) ? num : (param.defaultValue ?? 0);
  }

  if (param.kind === 'checkbox') {
    return Boolean(value);
  }

  if (param.kind === 'json') {
    if (typeof value === 'string') {
      const trimmed = value.trim();
      if (!trimmed) return null;
      try {
        return JSON.parse(trimmed);
      } catch {
        return value;
      }
    }
    return value;
  }

  return value;
}

function isApiStringPathParam(param: UniversalParameterSchema): boolean {
  const isMedia =
    param.kind === 'image' ||
    param.kind === 'video' ||
    param.kind === 'audio' ||
    param.kind === 'file';
  if (!isMedia) return false;
  return (
    param.componentType.toLowerCase() === 'api' &&
    /^str$/i.test(String(param.pythonType || '').trim())
  );
}

function isJsonDeltaStreamEndpoint(endpoint: UniversalEndpointSchema): boolean {
  const hasApiParam = endpoint.parameters.some((p) => p.componentType.toLowerCase() === 'api');
  if (!hasApiParam) return false;
  const desc = endpoint.description || '';
  return /["']add["']\s*:/.test(desc) && /\b(?:yield|stream|streaming)\b/i.test(desc);
}

async function uploadBlobForApiPath(
  blob: Blob,
  space: LoadedUniversalSpace,
  client: Client,
  token?: string
): Promise<any> {
  const headers: Record<string, string> = {};
  if (token && token.trim()) {
    headers.Authorization = `Bearer ${token.trim()}`;
  }

  // 1. Prefer Space's custom raw-body POST /upload route (used by Gradio 6 gr.Server studios like Unlimited-SVG)
  try {
    const resp = await fetch(`${space.rawSpaceHost}/upload`, {
      method: 'POST',
      headers,
      body: blob,
    });
    if (resp.ok) {
      const data = await resp.json().catch(() => null);
      if (data && typeof data.path === 'string' && data.path.trim()) {
        return data.path.trim();
      }
    }
  } catch {
    // Fall through to standard Gradio upload_files
  }

  // 2. Fallback to Gradio's built-in upload_files endpoint returning server file path string
  try {
    const uploadRes = await client.upload_files(space.rawSpaceHost, [blob]);
    const firstPath = uploadRes?.files?.[0];
    if (typeof firstPath === 'string' && firstPath.trim()) {
      return firstPath.trim();
    }
  } catch {
    // Fall through to handle_file
  }

  // 3. Final fallback: Gradio FileData object
  return handle_file(blob);
}

export async function runUniversalEndpoint(params: {
  space: LoadedUniversalSpace;
  endpoint: UniversalEndpointSchema;
  values: Record<string, any>;
  tokens: string[];
  onStatus?: (msg: string) => void;
}): Promise<UniversalRunResult> {
  const { space, endpoint, values, tokens, onStatus } = params;
  const tokenList = Array.isArray(tokens) && tokens.length > 0 ? tokens : [''];
  const startIndex = (space.usedTokenIndex || 0) % tokenList.length;
  const deltaStream = isJsonDeltaStreamEndpoint(endpoint);

  let lastError: any = null;

  for (let attempt = 0; attempt < tokenList.length; attempt++) {
    const i = (startIndex + attempt) % tokenList.length;
    const token = tokenList[i];
    const started = performance.now();

    try {
      onStatus?.(`Menghubungkan ke ${space.target.displayLabel} (Token #${i + 1})...`);
      const clientOptions: any = { timeout: 300000 };
      if (token && token.trim()) {
        clientOptions.hf_token = token.trim();
      }

      const client = await Client.connect(space.target.connectTarget, clientOptions);

      const payload: Record<string, any> = {};
      for (const param of endpoint.parameters) {
        const val =
          values[param.parameterName] !== undefined
            ? values[param.parameterName]
            : param.defaultValue;

        if (isApiStringPathParam(param)) {
          if (val instanceof Blob) {
            onStatus?.(`Mengunggah ${param.label} ke ${space.target.displayLabel}...`);
            payload[param.parameterName] = await uploadBlobForApiPath(val, space, client, token);
          } else if (typeof val === 'string') {
            payload[param.parameterName] = val;
          } else {
            payload[param.parameterName] = '';
          }
          continue;
        }

        payload[param.parameterName] = serializeValueForGradio(param, val);
      }

      onStatus?.(`Menjalankan ${endpoint.apiName} pada ${space.target.displayLabel}...`);

      let rawData: any[];
      if (deltaStream) {
        let accumulated = '';
        let lastChunk: any = null;
        let tokenCount = 0;

        for await (const msg of client.submit(endpoint.apiName, payload) as AsyncIterable<any>) {
          if (msg?.type === 'status' && msg?.stage === 'error') {
            throw new Error(msg?.message || 'Space mengembalikan error saat streaming.');
          }
          if (msg?.type !== 'data' || !Array.isArray(msg.data)) continue;
          const chunkRaw = msg.data[0];
          lastChunk = chunkRaw;

          let parsed: any = null;
          if (typeof chunkRaw === 'string') {
            try {
              parsed = JSON.parse(chunkRaw);
            } catch {
              parsed = null;
            }
          } else if (chunkRaw && typeof chunkRaw === 'object') {
            parsed = chunkRaw;
          }

          if (parsed && typeof parsed === 'object') {
            if (typeof parsed.error === 'string' && parsed.error.trim()) {
              throw new Error(parsed.error.trim());
            }
            if (typeof parsed.add === 'string') {
              accumulated += parsed.add;
            }
            if (typeof parsed.tokens === 'number') {
              tokenCount = parsed.tokens;
              if (tokenCount % 50 === 0 || parsed.done) {
                onStatus?.(`Menerima stream output (${tokenCount} token)...`);
              }
            }
          }
        }

        rawData = [accumulated || lastChunk];
      } else {
        const response = await client.predict(endpoint.apiName, payload);
        rawData = Array.isArray(response.data) ? response.data : [response.data];
      }

      onStatus?.('Memproses hasil output dari Space...');

      const outputs: UniversalRunOutputItem[] = await Promise.all(
        rawData.map(async (rawVal, idx) => {
          const retMeta = endpoint.returns[idx];
          const componentType = retMeta?.componentType || 'Unknown';
          const compLower = componentType.toLowerCase();
          const label = retMeta?.label || `Output ${idx + 1}`;

          const outItem: UniversalRunOutputItem = {
            index: idx,
            label,
            componentType,
            raw: rawVal,
          };

          if (compLower === 'imageslider' && Array.isArray(rawVal) && rawVal.length >= 2) {
            const url0 = extractFileCandidate(rawVal[0]);
            const url1 = extractFileCandidate(rawVal[1]);
            const full0 = url0 ? resolveGradioFileUrl(url0, client, space.rawSpaceHost) : undefined;
            const full1 = url1 ? resolveGradioFileUrl(url1, client, space.rawSpaceHost) : undefined;
            let blob0: Blob | undefined;
            let blob1: Blob | undefined;
            await Promise.all([
              full0 ? fetchUrlToBlob(full0, token).then((b) => { blob0 = b; }).catch(() => {}) : Promise.resolve(),
              full1 ? fetchUrlToBlob(full1, token).then((b) => { blob1 = b; }).catch(() => {}) : Promise.resolve(),
            ]);
            outItem.pair = [{ url: full0, blob: blob0 }, { url: full1, blob: blob1 }];
            return outItem;
          }

          if (compLower.includes('gallery') && Array.isArray(rawVal)) {
            const items = await Promise.all(
              rawVal.map(async (entry) => {
                const candidate = extractFileCandidate(entry);
                const fullUrl = candidate
                  ? resolveGradioFileUrl(candidate, client, space.rawSpaceHost)
                  : undefined;
                let blob: Blob | undefined;
                if (fullUrl) {
                  blob = await fetchUrlToBlob(fullUrl, token).catch(() => undefined);
                }
                const isVideo = Boolean(
                  entry?.video ||
                  (fullUrl && /\.(mp4|webm|mov)(\?|$)/i.test(fullUrl)) ||
                  blob?.type.startsWith('video/')
                );
                return {
                  url: fullUrl,
                  blob,
                  isVideo,
                  caption: typeof entry?.caption === 'string' ? entry.caption : undefined,
                };
              })
            );
            outItem.galleryItems = items;
            return outItem;
          }

          const candidateUrl = extractFileCandidate(rawVal);
          if (candidateUrl) {
            const fullUrl = resolveGradioFileUrl(candidateUrl, client, space.rawSpaceHost);
            outItem.resolvedUrl = fullUrl;
            if (
              compLower.includes('image') ||
              compLower.includes('video') ||
              compLower.includes('audio') ||
              compLower === 'file'
            ) {
              outItem.resolvedBlob = await fetchUrlToBlob(fullUrl, token).catch(() => undefined);
            }
          }

          return outItem;
        })
      );

      return {
        outputs,
        rawData,
        usedToken: token,
        usedTokenIndex: i,
        elapsedMs: Math.round(performance.now() - started),
      };
    } catch (e: any) {
      console.warn(`Universal Space attempt #${i + 1} failed:`, e?.message || e);
      lastError = e;
      continue;
    }
  }

  throw new Error(lastError?.message || 'Semua token Hugging Face gagal menjalankan endpoint ini.');
}
