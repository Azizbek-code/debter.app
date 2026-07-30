import { z } from 'zod';

export const syncSchema = z.object({
  transactions: z.array(
    z.object({
      client_id: z.string().min(1, 'client_id bo\'sh bo\'lmasligi kerak'),
      action: z.enum(['create_debt', 'create_payment', 'create_customer'], {
        errorMap: () => ({ message: 'Noto\'g\'ri action turi' }),
      }),
      payload: z.record(z.any()),
    })
  ).min(1, 'Kamida bitta tranzaksiya kerak'),
});
