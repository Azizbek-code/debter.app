import { Request, Response } from 'express';
import * as subscriptionService from './subscription.service';
import { success, error } from '../../utils/apiResponse';

export async function getPlans(req: Request, res: Response) {
  try {
    const plans = await subscriptionService.getAllPlans();
    success(res, { data: plans });
  } catch (err: any) {
    error(res, err.message, 500);
  }
}

export async function getMySubscription(req: Request, res: Response) {
  try {
    const limits = await subscriptionService.getUserLimits(req.user!.userId);
    success(res, { data: limits });
  } catch (err: any) {
    error(res, err.message, 500);
  }
}

export async function subscribe(req: Request, res: Response) {
  try {
    const { plan_id, billing_period } = req.body;
    const subscription = await subscriptionService.createSubscription(
      req.user!.userId, plan_id, billing_period
    );
    success(res, { message: 'Obuna muvaffaqiyatli faollashtirildi', data: subscription });
  } catch (err: any) {
    error(res, err.message);
  }
}

export async function cancel(req: Request, res: Response) {
  try {
    const result = await subscriptionService.cancelSubscription(req.user!.userId);
    if (!result) {
      return error(res, 'Faol obuna topilmadi', 404);
    }
    success(res, { message: 'Obuna davr oxirida bekor qilinadi', data: result });
  } catch (err: any) {
    error(res, err.message, 500);
  }
}

export async function verifyPayment(req: Request, res: Response) {
  try {
    const { provider, transaction_id, amount } = req.body;
    const subscription = await subscriptionService.getUserSubscription(req.user!.userId);

    if (!subscription) {
      return error(res, 'Avval obuna tanlang', 400);
    }

    // TODO: Integrate with actual payment providers (Payme, Click, Uzum)
    // For now, record the payment as completed
    const payment = await subscriptionService.recordPayment(
      req.user!.userId, subscription.id, amount, provider, transaction_id
    );

    success(res, { message: 'To\'lov tasdiqlandi', data: payment });
  } catch (err: any) {
    error(res, err.message, 500);
  }
}

export async function getPayments(req: Request, res: Response) {
  try {
    const page = parseInt(req.query.page as string) || 1;
    const limit = parseInt(req.query.limit as string) || 20;

    const { payments, total } = await subscriptionService.getPaymentHistory(
      req.user!.userId, page, limit
    );

    success(res, {
      data: payments,
      meta: { total, page, limit },
    });
  } catch (err: any) {
    error(res, err.message, 500);
  }
}

export async function getUsage(req: Request, res: Response) {
  try {
    const usage = await subscriptionService.getUserUsage(req.user!.userId);
    const limits = await subscriptionService.getUserLimits(req.user!.userId);
    success(res, { data: { usage, limits: limits.limits, plan: limits.plan, features: limits.features, trial: limits.trial } });
  } catch (err: any) {
    error(res, err.message, 500);
  }
}
