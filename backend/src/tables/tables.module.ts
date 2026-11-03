import {Module} from '@nestjs/common';
import {EventLogModule} from '../events/event-log.module.js';
import {TableService} from './table.service.js';
import {TablesController} from './tables.controller.js';

@Module({
  imports: [EventLogModule],
  controllers: [TablesController],
  providers: [TableService],
})
export class TablesModule {}
