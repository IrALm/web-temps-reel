import {Global, Module} from '@nestjs/common';
import {AuthModule} from '../auth/auth.module.js';
import {WsUpgradeRouter} from './ws-upgrade.router.js';

@Global()
@Module({
  imports: [AuthModule],
  providers: [WsUpgradeRouter],
  exports: [WsUpgradeRouter],
})
export class WsUpgradeModule {}
