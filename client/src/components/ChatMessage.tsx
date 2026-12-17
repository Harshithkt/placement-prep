import { useState, type ReactNode } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import rehypeHighlight from 'rehype-highlight';
import { Check, Copy, ThumbsDown, ThumbsUp } from 'lucide-react';
import type { ChatMessage as ChatMsg } from '../api/types';

function CodeBlock({ children, className }: { children?: ReactNode; className?: string }) {
  const [copied, setCopied] = useState(false);
  const rawText = extractText(children);
  const isBlock = Boolean(className) || rawText.includes('\n');

  if (!isBlock) {
    return <code className={className}>{children}</code>;
  }

  const lang = className?.replace(/.*language-/, '').split(' ')[0] || 'code';

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(rawText);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      /* ignore */
    }
  };

  return (
    <div className="relative my-2.5 overflow-hidden rounded-lg border border-line bg-[#181817]">
      <div className="flex items-center justify-between border-b border-white/10 px-3 py-1 text-[11px] text-stone-400">
        <span className="font-mono">{lang}</span>
        <button
          type="button"
          onClick={copy}
          className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-stone-300 hover:bg-white/10"
        >
          {copied ? <Check className="h-3 w-3 text-emerald-400" /> : <Copy className="h-3 w-3" />}
          {copied ? 'Copied' : 'Copy'}
        </button>
      </div>
      <code className={`block overflow-x-auto p-3 text-xs leading-relaxed text-stone-100 ${className ?? ''}`}>
        {children}
      </code>
    </div>
  );
}

function extractText(node: ReactNode): string {
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(extractText).join('');
  if (node && typeof node === 'object' && 'props' in (node as any)) {
    return extractText((node as any).props?.children);
  }
  return '';
}

export function ChatMessage({
  message,
  streaming = false,
  onFeedback,
}: {
  message: ChatMsg;
  streaming?: boolean;
  onFeedback?: (fb: 'up' | 'down' | null) => void;
}) {
  const isUser = message.role === 'user';

  if (isUser) {
    return (
      <div className="flex justify-end">
        <div className="max-w-[82%] rounded-lg border border-line bg-card2 px-3.5 py-2 text-[13.5px] leading-relaxed text-fg sm:max-w-[74%]">
          <div className="whitespace-pre-wrap">{message.content}</div>
        </div>
      </div>
    );
  }

  return (
    <div className="flex items-start gap-3">
      <div className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded border border-line bg-card2 font-mono text-[10px] font-semibold text-fg">
        AI
      </div>

      <div className="min-w-0 flex-1">
        <div className="prose-chat">
          <ReactMarkdown
            remarkPlugins={[remarkGfm]}
            rehypePlugins={[rehypeHighlight]}
            components={{
              pre: ({ children }) => <>{children}</>,
              code: ({ children, className }) => <CodeBlock className={className}>{children}</CodeBlock>,
            }}
          >
            {message.content || (streaming ? '…' : '')}
          </ReactMarkdown>
          {streaming && (
            <span className="inline-block h-3.5 w-1.5 animate-pulse bg-primary align-middle" />
          )}
        </div>

        {!streaming && onFeedback && message._id && !message._id.startsWith('temp-') && (
          <div className="mt-1.5 flex items-center gap-1">
            <button
              type="button"
              onClick={() => onFeedback(message.feedback === 'up' ? null : 'up')}
              aria-label="Helpful"
              className={`rounded p-1 transition ${
                message.feedback === 'up'
                  ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-300'
                  : 'text-muted hover:bg-card2 hover:text-fg'
              }`}
            >
              <ThumbsUp className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => onFeedback(message.feedback === 'down' ? null : 'down')}
              aria-label="Not helpful"
              className={`rounded p-1 transition ${
                message.feedback === 'down'
                  ? 'bg-red-50 text-red-700 dark:bg-red-500/20 dark:text-red-300'
                  : 'text-muted hover:bg-card2 hover:text-fg'
              }`}
            >
              <ThumbsDown className="h-3.5 w-3.5" />
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
