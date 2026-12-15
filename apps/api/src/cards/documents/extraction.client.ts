import Anthropic from '@anthropic-ai/sdk';
import { Injectable } from '@nestjs/common';

export const EXTRACTION_CLIENT = 'EXTRACTION_CLIENT';

export interface ExtractionResult {
  text: string;
  inputTokens: number;
  outputTokens: number;
  cacheReadInputTokens?: number;
  cacheCreationInputTokens?: number;
}

export interface ExtractionClient {
  extract(file: { data: Buffer; mimeType: string }, instructions: string): Promise<ExtractionResult>;
}

const MODEL = 'claude-sonnet-5-5';
const MAX_TOKENS = 8192;

type ImageMedia = 'image/jpeg' | 'image/png' | 'image/gif' | 'image/webp';

/* One non-chat Claude call: the file as a document (PDF) or image block, the
   fixed instructions as a cached system prompt, a single JSON answer. */
@Injectable()
export class AnthropicExtractionClient implements ExtractionClient {
  private client = new Anthropic();

  async extract(file: { data: Buffer; mimeType: string }, instructions: string): Promise<ExtractionResult> {
    const data = file.data.toString('base64');
    const fileBlock: Anthropic.Messages.ContentBlockParam = file.mimeType === 'application/pdf'
      ? { type: 'document', source: { type: 'base64', media_type: 'application/pdf', data } }
      : { type: 'image', source: { type: 'base64', media_type: file.mimeType as ImageMedia, data } };

    const response = await this.client.messages.create({
      model: MODEL,
      max_tokens: MAX_TOKENS,
      thinking: { type: 'adaptive' },
      output_config: { effort: 'low' },
      system: [{ type: 'text', text: instructions, cache_control: { type: 'ephemeral' } }],
      messages: [{ role: 'user', content: [fileBlock, { type: 'text', text: 'Return the JSON object only.' }] }],
    });

    const text = response.content.filter((b): b is Anthropic.Messages.TextBlock => b.type === 'text').map((b) => b.text).join('\n');
    return {
      text,
      inputTokens: response.usage.input_tokens,
      outputTokens: response.usage.output_tokens,
      cacheReadInputTokens: response.usage.cache_read_input_tokens ?? 0,
      cacheCreationInputTokens: response.usage.cache_creation_input_tokens ?? 0,
    };
  }
}
