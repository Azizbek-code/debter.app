import { Request, Response, NextFunction } from 'express';
import { AIService, stripPendingActionTags } from './ai.service';
import { incrementUsage } from '../subscription/subscription.service';
import * as api from '../../utils/apiResponse';

const aiService = new AIService();

export class AIController {
  async processVoice(req: Request, res: Response, next: NextFunction) {
    try {
      if (!req.file) {
        api.error(res, 'Audio fayl yuklang', 400);
        return;
      }
      const result = await aiService.processVoiceCommand(req.user!.userId, req.file.path);
      await incrementUsage(req.user!.userId, 'ai_calls_count');
      api.success(res, { data: result });
    } catch (error: any) {
      if (error.message?.includes('timeout')) {
        api.error(res, 'Audio tahlili vaqti tugadi, qayta urinib ko\'ring', 408);
      } else {
        api.error(res, `Ovozli buyruqda xatolik: ${error.message || 'Noma\'lum xato'}`, 500);
      }
    }
  }

  async identifyCustomer(req: Request, res: Response, next: NextFunction) {
    try {
      const { name } = req.query as { name: string };
      if (!name) {
        api.error(res, 'Ism parametri kerak', 400);
        return;
      }
      const results = await aiService.identifyCustomer(req.user!.userId, name);
      api.success(res, { data: results });
    } catch (error) {
      next(error);
    }
  }

  async scanReceipt(req: Request, res: Response, next: NextFunction) {
    try {
      if (!req.file) {
        api.error(res, 'Rasm fayl yuklang', 400);
        return;
      }
      const result = await aiService.scanReceipt(req.user!.userId, req.file.path);
      await incrementUsage(req.user!.userId, 'ai_calls_count');
      api.success(res, { data: result });
    } catch (error: any) {
      if (error.message?.includes('timeout')) {
        api.error(res, 'Rasm tahlili vaqti tugadi, qayta urinib ko\'ring', 408);
      } else if (error.statusCode === 429) {
        api.error(res, error.message, 429);
      } else {
        api.error(res, `Rasm tahlilida xatolik: ${error.message || 'Noma\'lum xato'}`, 500);
      }
    }
  }

  async scanLedger(req: Request, res: Response, next: NextFunction) {
    try {
      if (!req.file) {
        api.error(res, 'Daftar rasmi yuklang', 400);
        return;
      }
      const result = await aiService.scanLedger(req.user!.userId, req.file.path);
      await incrementUsage(req.user!.userId, 'ai_calls_count');
      api.success(res, { data: result });
    } catch (error: any) {
      if (error.message?.includes('timeout')) {
        api.error(res, 'Daftar tahlili vaqti tugadi, qayta urinib ko\'ring', 408);
      } else if (error.statusCode === 429) {
        api.error(res, error.message, 429);
      } else {
        api.error(res, `Daftar tahlilida xatolik: ${error.message || 'Noma\'lum xato'}`, 500);
      }
    }
  }

  async confirmBatch(req: Request, res: Response, next: NextFunction) {
    try {
      const { entries } = req.body;
      const results = await aiService.confirmBatchEntries(req.user!.userId, entries);
      api.created(res, { message: `${results.length} ta tranzaksiya saqlandi`, data: results });
    } catch (error) {
      next(error);
    }
  }

  async chat(req: Request, res: Response, next: NextFunction) {
    try {
      const { message } = req.body;

      res.writeHead(200, {
        'Content-Type': 'text/event-stream',
        'Cache-Control': 'no-cache',
        'Connection': 'keep-alive',
        'X-Accel-Buffering': 'no',
      });

      const stream = await aiService.chat(req.user!.userId, message);

      for await (const chunk of stream) {
        const content = chunk.choices[0]?.delta?.content;
        if (content) {
          res.write(`data: ${JSON.stringify({ content: stripPendingActionTags(content), action: chunk.action || undefined })}\n\n`);
        }
      }

      res.write('data: [DONE]\n\n');
      res.end();
    } catch (error) {
      if (!res.headersSent) {
        next(error);
      } else {
        res.write(`data: ${JSON.stringify({ error: 'Stream xatoligi' })}\n\n`);
        res.end();
      }
    }
  }

  async chatSync(req: Request, res: Response, next: NextFunction) {
    try {
      const { message } = req.body;
      const stream = await aiService.chat(req.user!.userId, message);
      let reply = '';
      let action: any = null;
      for await (const chunk of stream) {
        const content = chunk.choices[0]?.delta?.content;
        if (content) reply += content;
        if (chunk.action) action = chunk.action;
      }
      api.success(res, { data: { reply: stripPendingActionTags(reply), action } });
    } catch (error) {
      next(error);
    }
  }

  async generateReminder(req: Request, res: Response, next: NextFunction) {
    try {
      const text = await aiService.generateReminderText(req.body);
      api.success(res, { data: { text } });
    } catch (error) {
      next(error);
    }
  }

  async financialInsight(req: Request, res: Response, next: NextFunction) {
    try {
      const insightText = await aiService.generateFinancialInsight(req.user!.userId);
      const customerInsights = await aiService.getCustomerInsights(req.user!.userId);

      const riskCustomers = customerInsights.customers
        .filter(c => c.risk_level === 'high' || c.risk_level === 'critical')
        .map(c => ({
          id: c.customer_id,
          name: c.customer_name,
          total_debt: c.balance,
        }));

      const insights = insightText.split('\n').filter((line: string) => line.trim().length > 0);
      const recommendations = insights.length > 2 ? insights.splice(2) : [];

      api.success(res, {
        data: {
          insights,
          recommendations,
          risk_customers: riskCustomers,
        },
      });
    } catch (error) {
      next(error);
    }
  }

  async customerInsights(req: Request, res: Response, next: NextFunction) {
    try {
      const insights = await aiService.getCustomerInsights(req.user!.userId);
      api.success(res, { data: insights });
    } catch (error) {
      next(error);
    }
  }

  async voiceAndExecute(req: Request, res: Response, next: NextFunction) {
    try {
      if (!req.file) {
        api.error(res, 'Audio fayl yuklang', 400);
        return;
      }
      const { selected_customer_id } = req.body;
      const result = await aiService.processVoiceAndExecute(
        req.user!.userId,
        req.file.path,
        selected_customer_id
      );
      await incrementUsage(req.user!.userId, 'ai_calls_count');
      api.success(res, { data: result });
    } catch (error: any) {
      if (error.message?.includes('timeout')) {
        api.error(res, 'Audio tahlili vaqti tugadi, qayta urinib ko\'ring', 408);
      } else {
        api.error(res, `Ovozli buyruqda xatolik: ${error.message || 'Noma\'lum xato'}`, 500);
      }
    }
  }

  async confirmVoice(req: Request, res: Response, next: NextFunction) {
    try {
      const { transcription, customer_id, new_customer_name, amount, type } = req.body;
      const result = await aiService.confirmVoiceEntry(req.user!.userId, {
        transcription,
        customer_id,
        new_customer_name,
        amount,
        type,
      });
      api.created(res, { message: 'Tranzaksiya saqlandi', data: result });
    } catch (error) {
      next(error);
    }
  }
}
