import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { z } from 'zod';
import { commands } from './commands.ts';
import { failure } from './io.ts';

export async function serve(root: string, version: string, allowWrite: boolean, allowApp: boolean) {
  const server = new McpServer({ name: 'mdkit', version });
  for (const command of commands) {
    if ((command.write && !allowWrite) || (command.name.startsWith('app.') && !allowApp)) continue;
    // The MCP host pins root and permissions. Tool arguments cannot expand them.
    const inputSchema = 'ifMatch' in command.schema.shape
      ? command.schema.extend({ ifMatch: z.string().min(1).describe('Hash from a previous read of this file') })
      : command.schema;
    server.registerTool('mdkit_' + command.name.replace(/[.-]/g, '_'), {
      description: command.description, inputSchema,
      annotations: { readOnlyHint: !command.write, openWorldHint: false },
    }, async input => {
      try {
        const result = await command.execute(input, root);
        return { content: [{ type: 'text', text: JSON.stringify(result) }], structuredContent: result };
      } catch (e) {
        return { content: [{ type: 'text', text: JSON.stringify(failure(e)) }], isError: true };
      }
    });
  }
  await server.connect(new StdioServerTransport());
}
