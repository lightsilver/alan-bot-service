import type { AlanBotEngine } from '../../storage/pg/alan-bot-engine.js';
import { createPgChatRoutes } from './shared/pg-chat-routes.js';

export function clawtiRoutes(clawtiEngine: AlanBotEngine) {
  return createPgChatRoutes({
    engine: clawtiEngine,
    prefix: '/clawti',
    mode: 'clawti-pg',
    logLabel: 'clawti',
    serviceKeyEnvNames: ['CLAWTI_SERVICE_KEY', 'ALAN_SERVICE_KEY'],
    mergeWindowEnvName: 'CLAWTI_MERGE_WINDOW_MS',
    mergeLanguageEnvName: 'CLAWTI_MERGE_LANGUAGE',
    messageIdPrefix: 'msg_clawti_',
    deprecatedHeader: 'Use /soulvai2/* instead',
  });
}
