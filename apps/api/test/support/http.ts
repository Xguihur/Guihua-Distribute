export interface HttpResponse<T = unknown> {
  status: number;
  headers: Headers;
  body: T;
}

export class HttpClient {
  private cookies = new Map<string, string>();

  constructor(
    private readonly baseUrl: string,
    private readonly allowedOrigin = 'http://localhost:5173',
  ) {}

  get cookieHeader(): string {
    return [...this.cookies.entries()].map(([name, value]) => `${name}=${value}`).join('; ');
  }

  seedCookie(name: string, value: string): void {
    this.cookies.set(name, value);
  }

  adoptCookies(source: HttpClient): void {
    for (const [name, value] of source.cookies) {
      this.cookies.set(name, value);
    }
  }

  clone(): HttpClient {
    const copy = new HttpClient(this.baseUrl, this.allowedOrigin);
    for (const [name, value] of this.cookies) {
      copy.seedCookie(name, value);
    }
    return copy;
  }

  private capture(response: Response): void {
    const setCookies = response.headers.getSetCookie?.() ?? [];
    for (const raw of setCookies) {
      const [pair, ...attributes] = raw.split(';');
      const index = pair.indexOf('=');
      if (index <= 0) {
        continue;
      }
      const name = pair.slice(0, index).trim();
      const value = pair.slice(index + 1).trim();
      const expired = attributes.some((attribute) => /expires=Thu, 01 Jan 1970/i.test(attribute));
      if (expired) {
        this.cookies.delete(name);
      } else {
        this.cookies.set(name, value);
      }
    }
  }

  async request<T = unknown>(
    method: string,
    requestPath: string,
    options: {
      body?: unknown;
      headers?: Record<string, string>;
      origin?: string;
      cookie?: string;
      timeoutMs?: number;
    } = {},
  ): Promise<HttpResponse<T>> {
    const headers: Record<string, string> = { ...(options.headers ?? {}) };
    if (options.body !== undefined) {
      headers['Content-Type'] = 'application/json';
    }
    if (method === 'POST' || method === 'PUT' || method === 'DELETE') {
      if (options.origin !== 'none') {
        headers.Origin = options.origin ?? this.allowedOrigin;
      }
    }
    const cookie = options.cookie ?? this.cookieHeader;
    if (cookie) {
      headers.Cookie = cookie;
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), options.timeoutMs ?? 20000);

    let response: Response;
    try {
      response = await fetch(new URL(requestPath, this.baseUrl), {
        method,
        headers,
        body: options.body === undefined ? undefined : JSON.stringify(options.body),
        signal: controller.signal,
      });
    } finally {
      clearTimeout(timer);
    }

    this.capture(response);
    const text = await response.text();
    let body: unknown = null;
    if (text) {
      try {
        body = JSON.parse(text);
      } catch {
        body = text;
      }
    }
    return { status: response.status, headers: response.headers, body: body as T };
  }

  get<T = unknown>(requestPath: string, options?: Parameters<HttpClient['request']>[2]) {
    return this.request<T>('GET', requestPath, options);
  }

  post<T = unknown>(requestPath: string, options?: Parameters<HttpClient['request']>[2]) {
    return this.request<T>('POST', requestPath, options);
  }
}

export function expectApiError(body: unknown, code: string): void {
  if (
    typeof body !== 'object' ||
    body === null ||
    !('code' in body) ||
    body.code !== code ||
    !('requestId' in body)
  ) {
    throw new Error(`期望业务错误 ${code}，实际为 ${JSON.stringify(body)}`);
  }
}

