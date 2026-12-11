import type {
  ActivityView,
  ApiErrorBody,
  MyRegistrationView,
  PublicUser,
  RegistrationView,
} from '@guihua/contracts';

export interface Observation {
  requestId: string | null;
  instanceId: string | null;
  cache: string | null;
}

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly requestId: string | null,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

export class ApiTimeoutError extends Error {
  constructor() {
    super('请求超时，结果待查询');
    this.name = 'ApiTimeoutError';
  }
}

export interface ApiResult<T> {
  data: T;
  observation: Observation;
}

const REQUEST_TIMEOUT_MS = 8000;

function readObservation(response: Response): Observation {
  return {
    requestId: response.headers.get('X-Request-Id'),
    instanceId: response.headers.get('X-Instance-Id'),
    cache: response.headers.get('X-Cache'),
  };
}

async function request<T>(path: string, init: RequestInit = {}): Promise<ApiResult<T>> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

  let response: Response;
  try {
    response = await fetch(path, {
      ...init,
      credentials: 'same-origin',
      headers: {
        ...(init.body ? { 'Content-Type': 'application/json' } : {}),
        ...(init.headers ?? {}),
      },
      signal: controller.signal,
    });
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') {
      throw new ApiTimeoutError();
    }
    throw new ApiError(0, 'NETWORK_ERROR', '网络请求失败', null);
  } finally {
    clearTimeout(timer);
  }

  const observation = readObservation(response);

  if (response.status === 401) {
    throw new ApiError(401, 'UNAUTHENTICATED', '未登录或登录已过期', observation.requestId);
  }

  if (!response.ok) {
    let body: Partial<ApiErrorBody> = {};
    try {
      body = (await response.json()) as ApiErrorBody;
    } catch {
      // 非 JSON 错误体按通用错误处理。
    }
    throw new ApiError(
      response.status,
      body.code ?? 'INTERNAL_ERROR',
      body.message ?? `请求失败（${response.status}）`,
      body.requestId ?? observation.requestId,
    );
  }

  const data = (await response.json()) as T;
  return { data, observation };
}

export const api = {
  login(userId: string): Promise<ApiResult<PublicUser>> {
    return request<PublicUser>('/api/demo/login', {
      method: 'POST',
      body: JSON.stringify({ userId }),
    });
  },
  me(): Promise<ApiResult<PublicUser>> {
    return request<PublicUser>('/api/me');
  },
  activity(activityId: string): Promise<ApiResult<ActivityView>> {
    return request<ActivityView>(`/api/activities/${activityId}`);
  },
  register(activityId: string): Promise<ApiResult<RegistrationView>> {
    return request<RegistrationView>(`/api/activities/${activityId}/registrations`, {
      method: 'POST',
    });
  },
  mine(activityId: string): Promise<ApiResult<MyRegistrationView | null>> {
    return request<MyRegistrationView | null>(`/api/activities/${activityId}/registration`);
  },
};
