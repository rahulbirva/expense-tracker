import React, { useEffect, useRef, useState } from 'react';
import { ArrowUp, Check, Loader2, MessageSquare, Settings2, X } from 'lucide-react';
import { useFinance } from '../context/FinanceContext';
import { expenseApiService } from '../services/apiService';
import {
  resolveEndpointAndModel,
  resolveGrokApiKey,
} from '../services/grokService';
import {
  processFinanceMessage,
  type ChatMessage,
} from '../utils/chatEngine';
import { formatCurrency } from '../utils/formatters';

interface FinanceChatProps {
  isOpen: boolean;
  onClose: () => void;
  onOpen: () => void;
}

const QUICK_PROMPTS = [
  'Set balance to 12500',
  'Spent 340 on coffee UPI',
  'How much balance do I have?',
  'Check my budgets',
];

function getTimeLabel(): string {
  return new Date().toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function FinanceChat({ isOpen, onClose, onOpen }: FinanceChatProps) {
  const {
    transactions,
    budgets,
    settings,
    addTransaction,
    updateBudget,
    syncAfterAiAction,
    openSettingsModal,
  } = useFinance();

  const [messages, setMessages] = useState<ChatMessage[]>([
    {
      id: 'welcome-1',
      role: 'assistant',
      text: 'Ask me to log/edit/delete transactions, adjust your balance (e.g. "add 2000 to my balance"), set budgets, or check spending.',
      timestamp: getTimeLabel(),
    },
  ]);
  const [input, setInput] = useState('');
  const [isLoading, setIsLoading] = useState(false);

  const inputRef = useRef<HTMLInputElement>(null);
  const bottomRef = useRef<HTMLDivElement>(null);

  const apiKey = resolveGrokApiKey(settings.grokApiKey);
  const resolvedApi = resolveEndpointAndModel(apiKey, settings.grokModel);
  const activeModel = resolvedApi.model;

  useEffect(() => {
    if (isOpen) {
      const t = window.setTimeout(() => inputRef.current?.focus(), 60);
      return () => window.clearTimeout(t);
    }
  }, [isOpen]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, isOpen, isLoading]);

  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen, onClose]);

  const sendMessage = async (rawText: string) => {
    const trimmed = rawText.trim();
    if (!trimmed || isLoading) return;

    const userMsg: ChatMessage = {
      id: crypto.randomUUID(),
      role: 'user',
      text: trimmed,
      timestamp: getTimeLabel(),
    };

    const nextHistory = [...messages, userMsg];
    setMessages(nextHistory);
    setInput('');

    // Delegate to backend AI agent (Ollama -> Groq -> deterministic) with Turso tool execution
    setIsLoading(true);
    try {
      const result = await expenseApiService.askAssistant({
        message: trimmed,
        history: messages.slice(-8).map((m) => ({
          role: m.role,
          text: m.text,
        })),
        currency: settings.currency,
        model: activeModel,
        apiKey: apiKey || undefined,
      });

      if (result.mutatingActionExecuted) {
        await syncAfterAiAction(result.updatedBalance);
      }

      setMessages((prev) => [
        ...prev,
        {
          id: crypto.randomUUID(),
          role: 'assistant',
          timestamp: getTimeLabel(),
          text: result.reply,
          loggedTransaction: result.loggedTransaction,
          actionLogs: result.actions,
          stats: result.stats,
        },
      ]);
      return;
    } catch (err) {
      const errMessage =
        err instanceof Error ? err.message : `Unable to reach ${resolvedApi.providerLabel}.`;
      const localResult = processFinanceMessage(trimmed, {
        transactions,
        budgets,
        currency: settings.currency,
      });

      if (localResult.transactionToAdd) {
        addTransaction(localResult.transactionToAdd);
      }
      if (localResult.budgetToUpdate) {
        updateBudget(
          localResult.budgetToUpdate.category,
          localResult.budgetToUpdate.limit
        );
      }

      setMessages((prev) => [
        ...prev,
        {
          id: crypto.randomUUID(),
          role: 'assistant',
          timestamp: getTimeLabel(),
          ...localResult.reply,
          text: `${resolvedApi.providerLabel} unavailable (${errMessage}). Fallback reply:\n${localResult.reply.text}`,
        },
      ]);
      return;
    } finally {
      setIsLoading(false);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    void sendMessage(input);
  };

  return (
    <>
      {/* Floating trigger */}
      {!isOpen && (
        <button
          type="button"
          onClick={onOpen}
          aria-label="Open Tally chat"
          className="fixed bottom-20 right-4 z-40 inline-flex items-center gap-2 rounded-full border border-red-700 bg-red-600 px-4 py-2.5 text-xs font-semibold text-white shadow-md transition hover:bg-red-700 dark:border-red-500 dark:bg-red-600 dark:hover:bg-red-500 sm:bottom-6 sm:right-6"
        >
          <MessageSquare className="h-4 w-4" />
          <span>Quick Chat</span>
        </button>
      )}

      {/* Slide-over Chat Panel */}
      {isOpen && (
        <div
          className="fixed inset-0 z-50 flex justify-end bg-zinc-950/30 backdrop-blur-[1px]"
          onClick={onClose}
          role="presentation"
        >
          <aside
            role="dialog"
            aria-modal="true"
            aria-label="Tally Desk Chat"
            onClick={(e) => e.stopPropagation()}
            className="flex h-full w-full max-w-md flex-col border-l border-slate-200 bg-white shadow-2xl dark:border-zinc-800 dark:bg-[#09090B]"
          >
            {/* Header */}
            <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4 dark:border-zinc-800">
              <div className="flex items-center gap-2.5">
                <div className="flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 bg-slate-50 text-slate-800 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-100">
                  <MessageSquare className="h-4 w-4" />
                </div>
                <div>
                  <h2 className="text-sm font-semibold text-slate-900 dark:text-zinc-100">
                    Tally Desk
                  </h2>
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      openSettingsModal();
                    }}
                    className="inline-flex items-center gap-1.5 text-[11px] text-slate-500 transition hover:text-slate-900 dark:text-zinc-400 dark:hover:text-zinc-100"
                  >
                    <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
                    <span className="inline-flex items-center gap-1">
                      {resolvedApi.providerLabel} ({resolvedApi.model})
                      <Settings2 className="h-3 w-3" />
                    </span>
                  </button>
                </div>
              </div>

              <button
                type="button"
                onClick={onClose}
                aria-label="Close chat"
                className="rounded-lg p-1.5 text-slate-400 transition hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-zinc-800 dark:hover:text-zinc-200"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {/* Messages */}
            <div className="flex-1 space-y-4 overflow-y-auto px-5 py-5">
              {messages.map((msg) => {
                const isUser = msg.role === 'user';
                return (
                  <div
                    key={msg.id}
                    className={`flex flex-col ${isUser ? 'items-end' : 'items-start'}`}
                  >
                    <div
                      className={`max-w-[88%] whitespace-pre-wrap rounded-xl px-3.5 py-2.5 text-[13px] leading-relaxed ${
                        isUser
                          ? 'bg-zinc-900 text-white dark:bg-zinc-100 dark:text-zinc-950'
                          : 'border border-slate-200/90 bg-slate-50 text-slate-800 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-200'
                      }`}
                    >
                      <p>{msg.text}</p>

                      {msg.actionLogs && msg.actionLogs.length > 0 && (
                        <div className="mt-2 flex flex-wrap gap-1.5">
                          {msg.actionLogs.map((act, idx) => (
                            <span
                              key={`${act.tool}-${idx}`}
                              className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2 py-0.5 text-[10px] font-medium text-slate-700 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-300"
                            >
                              {act.mutated && (
                                <Check className="h-3 w-3 text-emerald-600 dark:text-emerald-400" />
                              )}
                              {act.summary}
                            </span>
                          ))}
                        </div>
                      )}

                      {msg.loggedTransaction && (
                        <div className="mt-2.5 rounded-lg border border-slate-200 bg-white p-2.5 text-xs dark:border-zinc-700/80 dark:bg-zinc-950">
                          <div className="flex items-center justify-between gap-3">
                            <span className="inline-flex items-center gap-1 font-medium text-emerald-600 dark:text-emerald-400">
                              <Check className="h-3.5 w-3.5" />
                              Saved to ledger
                            </span>
                            <span
                              className={`font-mono font-semibold tabular-nums ${
                                msg.loggedTransaction.type === 'income'
                                  ? 'text-emerald-600 dark:text-emerald-400'
                                  : 'text-rose-600 dark:text-rose-400'
                              }`}
                            >
                              {formatCurrency(
                                msg.loggedTransaction.type === 'expense'
                                  ? -msg.loggedTransaction.amount
                                  : msg.loggedTransaction.amount,
                                settings.currency,
                                { showSign: true }
                              )}
                            </span>
                          </div>
                          <div className="mt-1.5 flex items-center justify-between text-[11px] text-slate-500 dark:text-zinc-400">
                            <span>
                              {msg.loggedTransaction.category} ·{' '}
                              {msg.loggedTransaction.paymentMethod}
                            </span>
                            <span className="max-w-[140px] truncate">
                              {msg.loggedTransaction.note}
                            </span>
                          </div>
                        </div>
                      )}

                      {msg.stats && msg.stats.length > 0 && (
                        <div className="mt-2.5 divide-y divide-slate-200/70 rounded-lg border border-slate-200 bg-white px-3 py-1 text-xs dark:divide-zinc-800 dark:border-zinc-800 dark:bg-zinc-950">
                          {msg.stats.map((row) => (
                            <div
                              key={row.label}
                              className="flex items-center justify-between gap-3 py-1.5"
                            >
                              <span className="truncate text-slate-500 dark:text-zinc-400">
                                {row.label}
                              </span>
                              <span
                                className={`shrink-0 font-mono font-semibold tabular-nums ${
                                  row.tone === 'positive'
                                    ? 'text-emerald-600 dark:text-emerald-400'
                                    : row.tone === 'negative'
                                      ? 'text-rose-600 dark:text-rose-400'
                                      : 'text-slate-900 dark:text-zinc-100'
                                }`}
                              >
                                {row.value}
                              </span>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>

                    <span className="mt-1 px-1 font-mono text-[10px] text-slate-400 dark:text-zinc-600">
                      {msg.timestamp}
                    </span>
                  </div>
                );
              })}

              {isLoading && (
                <div className="flex items-start">
                  <div className="inline-flex items-center gap-2 rounded-xl border border-slate-200/90 bg-slate-50 px-3.5 py-2.5 text-xs text-slate-500 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-400">
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    Thinking…
                  </div>
                </div>
              )}

              <div ref={bottomRef} />
            </div>

            {/* Quick Prompts */}
            <div className="border-t border-slate-100 px-5 pt-3 dark:border-zinc-900">
              <div className="flex flex-wrap gap-1.5">
                {QUICK_PROMPTS.map((prompt) => (
                  <button
                    key={prompt}
                    type="button"
                    disabled={isLoading}
                    onClick={() => void sendMessage(prompt)}
                    className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] font-medium text-slate-600 transition hover:border-slate-300 hover:bg-slate-100 hover:text-slate-900 disabled:opacity-50 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-400 dark:hover:border-zinc-700 dark:hover:text-zinc-200"
                  >
                    {prompt}
                  </button>
                ))}
              </div>
            </div>

            {/* Input Bar */}
            <form
              onSubmit={handleSubmit}
              className="flex items-center gap-2 p-4"
            >
              <input
                ref={inputRef}
                type="text"
                value={input}
                disabled={isLoading}
                onChange={(e) => setInput(e.target.value)}
                placeholder={`Type "spent 280 lunch UPI" or ask ${resolvedApi.providerLabel}...`}
                aria-label="Message Tally Desk"
                className="flex-1 rounded-lg border border-slate-200 bg-white px-3.5 py-2.5 text-xs text-slate-900 placeholder:text-slate-400 outline-none transition focus:border-zinc-900 disabled:opacity-60 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-100 dark:placeholder:text-zinc-500 dark:focus:border-zinc-400"
              />
              <button
                type="submit"
                disabled={!input.trim() || isLoading}
                aria-label="Send message"
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-red-600 text-white transition hover:bg-red-700 disabled:opacity-40 dark:bg-red-600 dark:hover:bg-red-500"
              >
                {isLoading ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <ArrowUp className="h-4 w-4" />
                )}
              </button>
            </form>
          </aside>
        </div>
      )}
    </>
  );
}
