import { Request, Response, NextFunction } from 'express';
import { GalleryService } from './gallery.service';
import * as api from '../../utils/apiResponse';

const galleryService = new GalleryService();

export class GalleryController {
  async getUploadUrl(req: Request, res: Response, next: NextFunction) {
    try {
      const { fileName, contentType, customerId } = req.body;

      if (!fileName || !contentType) {
        api.error(res, 'fileName va contentType majburiy', 400);
        return;
      }

      const result = await galleryService.generateUploadUrl(
        req.user!.userId,
        fileName,
        contentType,
        customerId
      );

      api.success(res, { data: result });
    } catch (error) {
      next(error);
    }
  }

  async confirm(req: Request, res: Response, next: NextFunction) {
    try {
      const { imageKey, imageUrl, customerId } = req.body;

      if (!imageKey || !imageUrl) {
        api.error(res, 'imageKey va imageUrl majburiy', 400);
        return;
      }

      const image = await galleryService.confirmUpload(
        req.user!.userId,
        imageKey,
        imageUrl,
        customerId
      );

      api.created(res, { message: 'Rasm saqlandi', data: image });
    } catch (error) {
      next(error);
    }
  }

  async list(req: Request, res: Response, next: NextFunction) {
    try {
      const customerId = req.query.customerId as string | undefined;
      const page = parseInt(req.query.page as string || '1');
      const limit = parseInt(req.query.limit as string || '20');

      const result = await galleryService.list(req.user!.userId, customerId, page, limit);
      api.success(res, { data: result.images, meta: { total: result.total, page: result.page, limit: result.limit } });
    } catch (error) {
      next(error);
    }
  }

  async delete(req: Request, res: Response, next: NextFunction) {
    try {
      await galleryService.delete(req.user!.userId, req.params.id as string);
      api.success(res, { message: 'Rasm o\'chirildi' });
    } catch (error) {
      next(error);
    }
  }
}
