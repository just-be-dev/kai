import { createRoot } from "react-dom/client";
import { useAgent } from "agents/react";
import { useAgentChat } from "@cloudflare/ai-chat/react";
import { useState, useEffect, useRef, useCallback } from "react";
import type { UIMessage } from "ai";
import "./styles.css";

function Chat() {
  const agent = useAgent({
    agent: "OrchestratorAgent",
    name: "kai-chat",
  });

  const { messages, sendMessage, clearHistory, status } = useAgentChat({
    agent,
  });

  const [input, setInput] = useState("");
  const messagesEndRef = useRef<HTMLDivElement>(null);

  const scrollToBottom = useCallback(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, []);

  useEffect(() => {
    if (messages.length > 0) scrollToBottom();
  }, [messages, scrollToBottom]);

  const isStreaming = status === "streaming" || status === "submitted";

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!input.trim() || isStreaming) return;
    const message = input;
    setInput("");
    await sendMessage({ role: "user", parts: [{ type: "text", text: message }] });
  };

  return (
    <div className="chat-container">
      <div className="chat-header">
        <h1>Kai</h1>
        <p>Personal assistant</p>
      </div>

      <div className="messages">
        {messages.length === 0 && (
          <div className="empty-state">
            <h2>Hello!</h2>
            <p>Ask me about your emails, calendar, or tasks.</p>
          </div>
        )}

        {messages.map((m: UIMessage) => (
          <div key={m.id} className={`message ${m.role}`}>
            <span className="message-role">{m.role}</span>
            {m.parts?.map((part, i) => {
              if (part.type === "text") {
                return (
                  <div key={i} className="message-content">
                    {part.text}
                  </div>
                );
              }
              if (part.type.startsWith("tool-")) {
                const toolPart = part as { type: string; toolCallId: string; state: string } & Record<string, unknown>;
                return (
                  <div key={i} className="tool-call">
                    <span className="tool-name">{toolPart.type.replace("tool-", "")}</span>
                    {toolPart.state === "output-available" && <span> — done</span>}
                  </div>
                );
              }
              return null;
            })}
          </div>
        ))}

        {isStreaming && (
          <div className="status-indicator">Kai is thinking...</div>
        )}
        <div ref={messagesEndRef} />
      </div>

      <div className="input-area">
        <form className="input-form" onSubmit={handleSubmit}>
          <input
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="Message Kai..."
            disabled={isStreaming}
          />
          <button type="submit" disabled={isStreaming || !input.trim()}>
            Send
          </button>
        </form>
      </div>
    </div>
  );
}

const root = createRoot(document.getElementById("root")!);
root.render(<Chat />);
