import type { AlanBotEngine } from '../../storage/pg/alan-bot-engine.js';
import { createPgChatRoutes } from './shared/pg-chat-routes.js';

export function soulvaiRoutes(engine: AlanBotEngine) {
  return createPgChatRoutes({
    engine,
    prefix: '/soulvai',
    mode: 'soulvai-pg',
    logLabel: 'soulvai',
    serviceKeyEnvNames: ['SOULVAI_SERVICE_KEY', 'ALAN_SERVICE_KEY', 'CLAWTI_SERVICE_KEY'],
    mergeWindowEnvName: 'CLAWTI_MERGE_WINDOW_MS',
    mergeLanguageEnvName: 'CLAWTI_MERGE_LANGUAGE',
    messageIdPrefix: 'msg_soulvai_',
    deprecatedHeader: 'Use /soulvai2/* instead',
  });
}
