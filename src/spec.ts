import { readFile } from 'node:fs/promises';
import { parse as parseYaml } from 'yaml';

export type JsonSchema = Record<string, unknown>;

export interface MockResponseSpec {
  status: number;
  example?: unknown;
  schema?: JsonSchema;
}

export interface MockRoute {
  method: string;
  path: string;
  regex: RegExp;
  paramNames: string[];
  summary?: string;
  responses: MockResponseSpec[];
}

export interface LoadedSpec {
  title: string;
  version: string;
  routes: MockRoute[];
  doc: Record<string, unknown>;
}

const HTTP_METHODS = new Set(['get', 'post', 'put', 'patch', 'delete', 'head', 'options']);

export function resolveRef(doc: Record<string, unknown>, node: unknown, seen = new Set<string>()): unknown {
  if (!node || typeof node !== 'object') return node;
  const obj = node as Record<string, unknown>;
  if (typeof obj.$ref !== 'string') return obj;
  const ref = obj.$ref;
  if (seen.has(ref) || !ref.startsWith('#/')) return obj;
  seen.add(ref);
  const parts = ref.slice(2).split('/').map((p) => p.replace(/~1/g, '/').replace(/~0/g, '~'));
  let cur: unknown = doc;
  for (const part of parts) {
    if (!cur || typeof cur !== 'object') return obj;
    cur = (cur as Record<string, unknown>)[part];
  }
  return resolveRef(doc, cur, seen);
}

function compilePath(openApiPath: string): { regex: RegExp; paramNames: string[] } {
  const paramNames: string[] = [];
  const escaped = openApiPath
    .split('/')
    .map((seg) => {
      const m = seg.match(/^\{([^}]+)\}$/);
      if (m) {
        paramNames.push(m[1]);
        return '([^/]+)';
      }
      return seg.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    })
    .join('/');
  return {
    regex: new RegExp(`^${escaped || '/'}$`),
    paramNames,
  };
}

export function parseOpenApiDocument(doc: Record<string, unknown>): LoadedSpec {
  const info = (doc.info as Record<string, unknown> | undefined) ?? {};
  const title = typeof info.title === 'string' ? info.title : 'OpenAPI Mock';
  const version = typeof info.version === 'string' ? info.version : '1.0.0';
  const paths = (doc.paths as Record<string, Record<string, unknown>> | undefined) ?? {};
  const routes: MockRoute[] = [];

  for (const [rawPath, pathItemRaw] of Object.entries(paths)) {
    const pathItem = resolveRef(doc, pathItemRaw) as Record<string, unknown> | undefined;
    if (!pathItem || typeof pathItem !== 'object') continue;
    const { regex, paramNames } = compilePath(rawPath);

    for (const [methodKey, opRaw] of Object.entries(pathItem)) {
      const method = methodKey.toLowerCase();
      if (!HTTP_METHODS.has(method)) continue;
      const op = resolveRef(doc, opRaw) as Record<string, unknown> | undefined;
      if (!op || typeof op !== 'object') continue;

      const responsesRaw = (op.responses as Record<string, unknown> | undefined) ?? {};
      const responses: MockResponseSpec[] = [];

      for (const [statusKey, respRaw] of Object.entries(responsesRaw)) {
        const status = statusKey === 'default' ? 200 : Number(statusKey);
        if (!Number.isInteger(status) || status < 100 || status > 599) continue;
        const resp = resolveRef(doc, respRaw) as Record<string, unknown> | undefined;
        const content = (resp?.content as Record<string, Record<string, unknown>> | undefined) ?? {};
        const jsonMedia = content['application/json'] ?? Object.values(content)[0];
        let example = jsonMedia?.example;
        if (example === undefined && jsonMedia?.examples && typeof jsonMedia.examples === 'object') {
          const first = Object.values(jsonMedia.examples as Record<string, unknown>)[0];
          const resolvedFirst = resolveRef(doc, first) as Record<string, unknown> | undefined;
          example = resolvedFirst?.value;
        }
        const schema = jsonMedia?.schema
          ? (resolveRef(doc, jsonMedia.schema) as JsonSchema)
          : undefined;
        responses.push({ status, example, schema });
      }

      responses.sort((a, b) => a.status - b.status);
      routes.push({
        method: method.toUpperCase(),
        path: rawPath,
        regex,
        paramNames,
        summary: typeof op.summary === 'string' ? op.summary : undefined,
        responses,
      });
    }
  }

  return { title, version, routes, doc };
}

export async function loadSpec(specSource: string): Promise<LoadedSpec> {
  let rawText: string;
  if (/^https?:\/\//i.test(specSource)) {
    const res = await fetch(specSource);
    if (!res.ok) {
      throw new Error(`Failed to fetch OpenAPI spec (${res.status}): ${specSource}`);
    }
    rawText = await res.text();
  } else {
    rawText = await readFile(specSource, 'utf-8');
  }

  const trimmed = rawText.trim();
  const doc = (trimmed.startsWith('{') ? JSON.parse(trimmed) : parseYaml(trimmed)) as Record<string, unknown>;
  if (!doc || typeof doc !== 'object') {
    throw new Error(`Invalid OpenAPI document: ${specSource}`);
  }
  return parseOpenApiDocument(doc);
}
