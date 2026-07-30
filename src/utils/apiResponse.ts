import { Response } from 'express';

interface ApiResponseOptions {
  message?: string;
  data?: any;
  meta?: any;
}

export function success(res: Response, options: ApiResponseOptions = {}, statusCode: number = 200) {
  return res.status(statusCode).json({
    success: true,
    message: options.message || 'Success',
    data: options.data || null,
    meta: options.meta || undefined,
  });
}

export function created(res: Response, options: ApiResponseOptions = {}) {
  return success(res, options, 201);
}

export function error(res: Response, message: string, statusCode: number = 400, details?: any) {
  return res.status(statusCode).json({
    success: false,
    message,
    error: details || undefined,
  });
}

export function notFound(res: Response, message: string = 'Topilmadi') {
  return error(res, message, 404);
}

export function unauthorized(res: Response, message: string = 'Avtorizatsiya talab qilinadi') {
  return error(res, message, 401);
}

export function forbidden(res: Response, message: string = 'Ruxsat berilmagan') {
  return error(res, message, 403);
}

export function validationError(res: Response, errors: any) {
  return res.status(422).json({
    success: false,
    message: 'Validatsiya xatoligi',
    errors,
  });
}
