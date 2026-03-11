import type { AlanBotEngine } from '../../storage/pg/alan-bot-engine.js';
import { createPgChatRoutes } from './shared/pg-chat-routes.js';

export function soulvai2Routes(clawtiEngine: AlanBotEngine) {
  return createPgChatRoutes({
    engine: clawtiEngine,
    prefix: '/soulvai2',
    mode: 'soulvai2-pg',
    logLabel: 'soulvai2',
    serviceKeyEnvNames: ['CLAWTI_SERVICE_KEY', 'ALAN_SERVICE_KEY'],
    mergeWindowEnvName: 'CLAWTI_MERGE_WINDOW_MS',
    mergeLanguageEnvName: 'CLAWTI_MERGE_LANGUAGE',
    messageIdPrefix: 'msg_soulvai2_',
  });
}
