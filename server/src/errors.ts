export class AppError extends Error {
  readonly statusCode: number
  readonly code: string
  readonly details: Record<string, unknown>
  readonly retryable: boolean

  constructor(statusCode: number, code: string, message: string, details: Record<string, unknown> = {}, retryable = false) {
    super(message)
    this.name = 'AppError'
    this.statusCode = statusCode
    this.code = code
    this.details = details
    this.retryable = retryable
  }
}

export const badRequest = (code: string, message: string, details?: Record<string, unknown>) => new AppError(400, code, message, details)
export const payloadTooLarge = (code: string, message: string, details?: Record<string, unknown>) => new AppError(413, code, message, details)
export const unauthorized = (message = '需要登录') => new AppError(401, 'UNAUTHORIZED', message)
export const forbidden = (message = '当前身份无权执行此操作') => new AppError(403, 'FORBIDDEN', message)
export const notFound = (message = '资源不存在') => new AppError(404, 'NOT_FOUND', message)
export const conflict = (code: string, message: string, details?: Record<string, unknown>) => new AppError(409, code, message, details)
export const tooManyRequests = (message = '请求过于频繁，请稍后再试', details?: Record<string, unknown>) => new AppError(429, 'RATE_LIMITED', message, details, true)
export const preconditionFailed = (message: string, details?: Record<string, unknown>) => new AppError(412, 'VERSION_CONFLICT', message, details)

export function errorBody(error: unknown, requestId: string) {
  if (error instanceof AppError) {
    return {
      code: error.code,
      message: error.message,
      request_id: requestId,
      retryable: error.retryable,
      ...error.details,
    }
  }
  return {
    code: 'INTERNAL_ERROR',
    message: '服务暂时无法完成请求',
    request_id: requestId,
    retryable: true,
  }
}
