/** Lightweight port of rewrite prompts from `lib/services/reply_rewrite_service.dart`. */

export class ReplyRewriteService {
  buildMessages(options: {
    historyApiMessages: Array<{ role: string; content: string }>
    originalReply: string
    instruction: string
    charName: string
    userName: string
  }): Array<{ role: string; content: string }> {
    const name = options.charName.trim() || 'Character'
    const user = options.userName.trim() || 'User'
    const instruction =
      options.instruction.trim() || 'Rewrite this reply more vividly.'

    return [
      ...options.historyApiMessages,
      {
        role: 'assistant',
        content: options.originalReply,
      },
      {
        role: 'user',
        content:
          `Rewrite ${name}'s last reply with this direction:\n${instruction}\n\n` +
          `Stay in FIRST PERSON as ${name} (*I* actions, "dialogue"). ` +
          `Do not speak for ${user}. Output only the rewritten reply.`,
      },
    ]
  }
}

export const replyRewriteService = new ReplyRewriteService()
