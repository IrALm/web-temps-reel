import { Module } from '@nestjs/common';
import { EventEmitterModule } from '@nestjs/event-emitter';
import { ThrottlerModule } from '@nestjs/throttler';
import { PrismaModule } from './prisma/prisma.module.js';
import { EventLogModule } from './events/event-log.module.js';
import { OrderModule } from './order/order.module.js';
import { ChatModule } from './chat/chat.module.js';
import { AuthModule } from './auth/auth.module.js';
import { RealtimeModule } from './realtime/realtime.module.js';
import { WsUpgradeModule } from './realtime/ws-upgrade.module.js';
import { MenuModule } from './menu/menu.module.js';
import { TablesModule } from './tables/tables.module.js';
import { RestaurantModule } from './restaurant/restaurant.module.js';

@Module({
  imports: [
    EventEmitterModule.forRoot(),
    // Limites appliquées uniquement là où `ThrottlerGuard` est posé (login).
    ThrottlerModule.forRoot([{ttl: 60_000, limit: 5}]),
    PrismaModule,
    WsUpgradeModule,
    EventLogModule,
    OrderModule,
    ChatModule,
    AuthModule,
    RealtimeModule,
    MenuModule,
    TablesModule,
    RestaurantModule,
  ],
})
export class AppModule {}
