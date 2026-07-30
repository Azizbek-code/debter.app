import { Request, Response, NextFunction } from 'express';
import { ZodSchema } from 'zod';
import { validationError } from '../utils/apiResponse';

export function validate(schema: ZodSchema, source: 'body' | 'query' | 'params' | 'full' = 'body') {
  return (req: Request, res: Response, next: NextFunction): void => {
    let data: any;

    if (source === 'full') {
      data = { body: req.body, params: req.params, query: req.query };
    } else {
      data = req[source];
    }

    const result = schema.safeParse(data);

    if (!result.success) {
      const errors = result.error.errors.map((e) => ({
        field: e.path.join('.'),
        message: e.message,
      }));
      validationError(res, errors);
      return;
    }

    if (source === 'full') {
      if (result.data.body) req.body = result.data.body;
      if (result.data.params) req.params = result.data.params;
      if (result.data.query) req.query = result.data.query;
    } else {
      req[source] = result.data;
    }
    next();
  };
}
