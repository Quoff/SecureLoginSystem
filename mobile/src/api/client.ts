import { API_BASE_URL } from './config';
import { ApiRequestError } from './errors';

type ApiRequestOptions = Omit<RequestInit, 'headers'> & {
  headers?: Record<string, string>;
};

function getMessage(payload: unknown, status: number): string {
  if (
    typeof payload === 'object' &&
    payload !== null &&
    'message' in payload &&
    typeof payload.message === 'string'
  ) {
    return payload.message;
  }

  return `The server returned an error (${status}).`;
}

export async function apiRequest<T>(
  path: string,
  options: ApiRequestOptions = {},
): Promise<T> {
  if (!path.startsWith('/')) {
    throw new ApiRequestError('API paths must start with /.', 'configuration');
  }

  let response: Response;
  try {
    response = await fetch(`${API_BASE_URL}${path}`, {
      ...options,
      credentials: options.credentials ?? 'include',
      headers: {
        Accept: 'application/json',
        ...options.headers,
      },
    });
  } catch {
    throw new ApiRequestError(
      'Could not reach the library server. Check your connection and try again.',
      'network',
    );
  }

  let payload: unknown;
  try {
    const body = await response.text();
    payload = body ? JSON.parse(body) : null;
  } catch {
    if (response.ok) {
      throw new ApiRequestError('The server returned an unreadable response.', 'response');
    }
  }

  if (!response.ok) {
    throw new ApiRequestError(getMessage(payload, response.status), 'http', response.status);
  }

  return payload as T;
}