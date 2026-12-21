//! A host pins the workspace and capabilities for the entire stdio session.
//! Discovery and invocation deliberately share the same permission filter.
use crate::{
    Error, Language, VERSION,
    commands::{COMMANDS, Command, Surface},
    failure,
};
use rmcp::{
    ErrorData, RoleServer, ServerHandler, ServiceExt,
    model::{
        CallToolRequestParams, CallToolResponse, CallToolResult, ContentBlock, Implementation,
        ListToolsResult, PaginatedRequestParams, ServerCapabilities, ServerConfig, Tool,
        ToolAnnotations,
    },
    service::{RequestContext, ServerInitializeError},
};
use serde_json::Value;
use std::{path::PathBuf, sync::Arc};
use tokio::sync::Mutex;

#[derive(Default)]
struct Server {
    root: PathBuf,
    write: bool,
    app: bool,
    changes: Arc<Mutex<()>>,
}

impl Server {
    fn commands(&self) -> impl Iterator<Item = &'static Command> + '_ {
        COMMANDS
            .iter()
            .filter(|c| (!c.write || self.write) && (c.method.is_none() || self.app))
    }

    async fn invoke(&self, request: CallToolRequestParams) -> CallToolResult {
        let name = request.name;
        let Some(command) = self.commands().find(|c| c.tool_name() == name) else {
            return rejected(format!("Tool {name} not found"));
        };
        let mut args = Value::Object(request.arguments.unwrap_or_default());
        if let Err(error) = command.validate(&mut args, Language::English, Surface::Mcp) {
            return rejected(format!(
                "Input validation error: Invalid arguments for tool {name}: {}",
                error.message
            ));
        }
        let root = self.root.clone();
        // A second edit in this server must observe the first edit's new hash.
        // Keep the guard in the worker even if the client cancels its future.
        let guard = if command.write {
            Some(self.changes.clone().lock_owned().await)
        } else {
            None
        };
        let result = tokio::task::spawn_blocking(move || {
            let _guard = guard;
            command.run(Some(&root), args, Language::English)
        })
        .await
        .unwrap_or_else(|_| Err(Error::new("IO_ERROR", "Command execution failed")));
        match result {
            Ok(value) => {
                let mut result = CallToolResult::structured(value);
                result.is_error = None;
                result
            }
            Err(error) => {
                CallToolResult::error(vec![ContentBlock::text(failure(&error).to_string())])
            }
        }
    }
}

fn rejected(message: String) -> CallToolResult {
    CallToolResult::error(vec![ContentBlock::text(format!(
        "MCP error -32602: {message}"
    ))])
}

impl ServerHandler for Server {
    fn get_info(&self) -> ServerConfig {
        ServerConfig::new(
            ServerCapabilities::builder()
                .enable_tools()
                .enable_tool_list_changed()
                .build(),
        )
        .with_server_info(Implementation::new("mdkit", VERSION))
    }

    async fn list_tools(
        &self,
        _: Option<PaginatedRequestParams>,
        _: RequestContext<RoleServer>,
    ) -> Result<ListToolsResult, ErrorData> {
        Ok(ListToolsResult::with_all_items(
            self.commands()
                .map(|command| {
                    Tool::new(
                        command.tool_name(),
                        Language::English.description(command.name),
                        command.schema(Surface::Mcp),
                    )
                    .with_annotations(
                        ToolAnnotations::new()
                            .read_only(!command.write)
                            .open_world(false),
                    )
                })
                .collect(),
        ))
    }

    async fn call_tool(
        &self,
        request: CallToolRequestParams,
        _: RequestContext<RoleServer>,
    ) -> Result<CallToolResponse, ErrorData> {
        Ok(self.invoke(request).await.into())
    }
}

pub fn serve(root: PathBuf, write: bool, app: bool) -> crate::Result<()> {
    let server = Server {
        root,
        write,
        app,
        ..Server::default()
    };
    crate::runtime()?.block_on(async {
        let service = match server.serve(rmcp::transport::stdio_pipes()).await {
            Ok(service) => service,
            // EOF is a normal shutdown even when a client only probed discovery.
            Err(ServerInitializeError::ConnectionClosed(_)) => return Ok(()),
            Err(e) => return Err(Error::new("PROTOCOL_ERROR", e.to_string())),
        };
        service
            .waiting()
            .await
            .map_err(|e| Error::new("PROTOCOL_ERROR", e.to_string()))?;
        Ok(())
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn permissions_control_discovery_and_invocation_together() {
        for (write, app, count) in [
            (false, false, 10),
            (true, false, 16),
            (false, true, 13),
            (true, true, 23),
        ] {
            let server = Server {
                write,
                app,
                ..Server::default()
            };
            assert_eq!(server.commands().count(), count);
            for cmd in COMMANDS {
                let visible = server.commands().any(|c| c.name == cmd.name);
                assert_eq!(
                    visible,
                    (!cmd.write || write) && (!cmd.name.starts_with("app.") || app)
                );
                if !visible {
                    let request = CallToolRequestParams::new(cmd.tool_name());
                    let result = crate::runtime().unwrap().block_on(server.invoke(request));
                    assert_eq!(result.is_error, Some(true));
                    assert!(
                        serde_json::to_string(&result.content)
                            .unwrap()
                            .contains("not found")
                    );
                }
            }
        }
    }
}
