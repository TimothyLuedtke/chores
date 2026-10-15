import { Module } from '@nestjs/common';
import { AppConfig } from '../../config/app-config.service.js';
import { ChoresModule } from '../chores/chores.module.js';
import { AI_PROVIDER, type AiProvider } from './ai-provider.js';
import { AnthropicProvider } from './anthropic-provider.js';
import { AssistantController } from './assistant.controller.js';
import { AssistantService } from './assistant.service.js';

/** Picks the provider named by AI_PROVIDER. Adding one means a new case here. */
function createProvider(config: AppConfig): AiProvider | null {
  switch (config.aiProvider) {
    case 'anthropic':
      return new AnthropicProvider(config.aiApiKey as string, config.aiModel ?? undefined);
    case null:
      return null;
  }
}

/** Chores described in words, read by an AI model and turned into proposed changes. */
@Module({
  imports: [ChoresModule],
  controllers: [AssistantController],
  providers: [
    { provide: AI_PROVIDER, inject: [AppConfig], useFactory: createProvider },
    AssistantService,
  ],
})
export class AssistantModule {}
