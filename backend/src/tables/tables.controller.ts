import {
  Body,
  Controller,
  ForbiddenException,
  Get,
  HttpCode,
  Param,
  ParseIntPipe,
  Patch,
  Post,
} from '@nestjs/common';
import {
  reserveTableSchema,
  seatTableSchema,
  updateGuestsSchema,
  type ReserveTable,
  type SeatTable,
  type UpdateGuests,
  type UserRole,
} from '@resto/shared';
import type {AuthenticatedUser} from '../auth/auth.service.js';
import {CurrentUser} from '../auth/session.guard.js';
import {ZodValidationPipe} from '../common/zod-validation.pipe.js';
import {TableService} from './table.service.js';

/**
 * Le service en salle (installer, ajuster, libérer, réserver) revient au
 * serveur et au responsable ; la cuisine consulte la salle sans la modifier.
 */
function canManageTables(role: UserRole): boolean {
  return role === 'waiter' || role === 'manager';
}

@Controller('tables')
export class TablesController {
  constructor(private readonly tables: TableService) {}

  @Get()
  list() {
    return this.tables.list();
  }

  @Post(':number/seat')
  @HttpCode(200)
  seat(
    @CurrentUser() user: AuthenticatedUser,
    @Param('number', ParseIntPipe) number: number,
    @Body(new ZodValidationPipe(seatTableSchema)) body: SeatTable,
  ) {
    this.requireManager(user);
    return this.tables.seat(number, body);
  }

  @Patch(':number/guests')
  updateGuests(
    @CurrentUser() user: AuthenticatedUser,
    @Param('number', ParseIntPipe) number: number,
    @Body(new ZodValidationPipe(updateGuestsSchema)) body: UpdateGuests,
  ) {
    this.requireManager(user);
    return this.tables.updateGuests(number, body.guests);
  }

  @Post(':number/release')
  @HttpCode(200)
  release(@CurrentUser() user: AuthenticatedUser, @Param('number', ParseIntPipe) number: number) {
    this.requireManager(user);
    return this.tables.release(number);
  }

  @Post(':number/reserve')
  @HttpCode(200)
  reserve(
    @CurrentUser() user: AuthenticatedUser,
    @Param('number', ParseIntPipe) number: number,
    @Body(new ZodValidationPipe(reserveTableSchema)) body: ReserveTable,
  ) {
    this.requireManager(user);
    return this.tables.reserve(number, body);
  }

  @Post(':number/cancel-reservation')
  @HttpCode(200)
  cancelReservation(
    @CurrentUser() user: AuthenticatedUser,
    @Param('number', ParseIntPipe) number: number,
  ) {
    this.requireManager(user);
    return this.tables.cancelReservation(number);
  }

  private requireManager(user: AuthenticatedUser): void {
    if (!canManageTables(user.role)) {
      throw new ForbiddenException('La cuisine consulte la salle mais ne gère pas les tables');
    }
  }
}
