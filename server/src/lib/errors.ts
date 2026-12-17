export class HttpError extends Error {
  constructor(
    public status: number,
    message: string,
    public code: string = 'ERROR',
  ) {
    super(message);
  }
}

export const badRequest = (msg: string, code = 'VALIDATION') => new HttpError(400, msg, code);
export const notFound = (msg = 'Not found', code = 'NOT_FOUND') => new HttpError(404, msg, code);
export const conflict = (msg: string, code = 'CONFLICT') => new HttpError(409, msg, code);
