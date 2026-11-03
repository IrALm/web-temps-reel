import {
  Body,
  Controller,
  ForbiddenException,
  Get,
  HttpCode,
  Patch,
  Post,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import {FileInterceptor} from '@nestjs/platform-express';
import {updateRestaurantSchema, type UpdateRestaurant} from '@resto/shared';
import type {AuthenticatedUser} from '../auth/auth.service.js';
import {CurrentUser, Public} from '../auth/session.guard.js';
import {ZodValidationPipe} from '../common/zod-validation.pipe.js';
import {MAX_LOGO_BYTES, RestaurantService, type UploadedImage} from './restaurant.service.js';

@Controller('restaurant')
export class RestaurantController {
  constructor(private readonly restaurant: RestaurantService) {}

  /** Public : la page de connexion affiche le nom et le logo du restaurant. */
  @Public()
  @Get()
  config() {
    return this.restaurant.config();
  }

  @Patch()
  update(
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe(updateRestaurantSchema)) body: UpdateRestaurant,
  ) {
    this.requireManager(user);
    return this.restaurant.update(body);
  }

  /** Téléverse un logo ; il n'est appliqué qu'au PATCH suivant (le responsable valide d'abord l'aperçu). */
  @Post('logo')
  @HttpCode(201)
  @UseInterceptors(FileInterceptor('logo', {limits: {fileSize: MAX_LOGO_BYTES, files: 1}}))
  uploadLogo(@CurrentUser() user: AuthenticatedUser, @UploadedFile() file?: UploadedImage) {
    this.requireManager(user);
    return this.restaurant.saveLogo(file);
  }

  private requireManager(user: AuthenticatedUser): void {
    if (user.role !== 'manager') {
      throw new ForbiddenException('Seul le responsable peut modifier les réglages du restaurant');
    }
  }
}
