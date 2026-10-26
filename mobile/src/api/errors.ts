export type ApiErrorKind = 'configuration' | 'network' | 'http' | 'response';

export class ApiRequestError extends Error {
  constructor(
    message: string,
    public readonly kind: ApiErrorKind,
    public readonly status?: number,
  ) {
    super(message);
    this.name = 'ApiRequestError';
  }
}