import type { AlanBotEngine } from '../../storage/pg/alan-bot-engine.js';
import { createPgChatRoutes } from './shared/pg-chat-routes.js';

export function ssRoutes(engine: AlanBotEngine) {
  return createPgChatRoutes({
    engine,
    prefix: '/ss',
    mode: 'ss-pg',
    logLabel: 'ss',
    serviceKeyEnvNames: ['SS_SERVICE_KEY', 'ALAN_SERVICE_KEY'],
    mergeWindowEnvName: 'SS_MERGE_WINDOW_MS',
    mergeLanguageEnvName: 'SS_MERGE_LANGUAGE',
    messageIdPrefix: 'msg_ss_',
    deprecatedHeader: 'Use /ss/*',
  });
}
