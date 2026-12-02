import { useEffect, useRef, useState } from 'react';
import { base44 } from '@/api/base44Client';
import { useAuth } from '@/lib/AuthContext';
import ReactMarkdown from 'react-markdown';
import { MessageCircle, X, Send, Mic, Loader2, Sparkles } from 'lucide-react';

const AGENT = 'asistente_soporte';
const STORE_KEY = 'nf_asistente_conversation';

export default function ChatAssistant() {
  const { user } = useAuth();
  const role = user?.role || 'user';
  const isAdmin = role === 'admin';
  const [open, setOpen] = useState(false);
  const [conversation, setConversation] = useState(null);
  const [messages, setMessages] = useState([]);
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const [listening, setListening] = useState(false);
  const scrollRef = useRef(null);
  const recognitionRef = useRef(null);
  const [isMobile, setIsMobile] = useState(() => typeof window !== 'undefined' && window.innerWidth < 1024);

  useEffect(() => {
    const onResize = () => setIsMobile(window.innerWidth < 1024);
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  useEffect(() => {
    if (!open) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { document.body.style.overflow = prev; };
  }, [open]);

  // Inicializar conversación al abrir
  useEffect(() => {
    if (!open || conversation) return;
    (async () => {
      try {
        let conv = null;
        const stored = localStorage.getItem(STORE_KEY);
        if (stored) {
          try { conv = await base44.agents.getConversation(stored); }
          catch { conv = null; }
        }
        if (!conv) {
          conv = await base44.agents.createConversation({ agent_name: AGENT, metadata: { name: 'Asistente de soporte' } });
          localStorage.setItem(STORE_KEY, conv.id);
        }
        setConversation(conv);
        setMessages(conv.messages || []);
      } catch (e) { console.error(e); }
    })();
  }, [open, conversation]);

  // Suscripción a actualizaciones
  useEffect(() => {
    if (!conversation) return;
    const unsub = base44.agents.subscribeToConversation(conversation.id, (data) => {
      setMessages(data.messages || []);
    });
    return () => unsub();
  }, [conversation]);

  // Auto-scroll
  useEffect(() => {
    if (scrollRef.current) scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
  }, [messages, open]);

  const send = async (text) => {
    const content = (text ?? input).trim();
    if (!content || !conversation || sending) return;
    setInput('');
    setSending(true);
    try {
      const wrapped = `<rol>${role}</rol> ${content}`;
      await base44.agents.addMessage(conversation, { role: 'user', content: wrapped });
    } catch (e) {
      console.error(e);
    } finally {
      setSending(false);
    }
  };

  const toggleVoice = () => {
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SR) { alert('Tu navegador no soporta reconocimiento de voz'); return; }
    if (listening) { recognitionRef.current?.stop(); return; }
    try {
      const rec = new SR();
      rec.lang = 'es-AR';
      rec.interimResults = true;
      rec.continuous = false;
      const base = input ? input.trim() + ' ' : '';
      let finalText = '';
      rec.onresult = (e) => {
        let interim = '';
        for (let i = e.resultIndex; i < e.results.length; i++) {
          const r = e.results[i];
          if (r.isFinal) finalText += r[0].transcript;
          else interim += r[0].transcript;
        }
        setInput(base + finalText + interim);
      };
      rec.onend = () => { setListening(false); recognitionRef.current = null; };
      rec.onerror = () => { setListening(false); recognitionRef.current = null; };
      recognitionRef.current = rec;
      setListening(true);
      rec.start();
    } catch (e) {
      console.error(e);
      setListening(false);
    }
  };

  const stripRole = (c) => (c || '').replace(/^<rol>.*<\/rol>\s*/, '');

  const suggestions = isAdmin
    ? ['¿Cuánto vendí hoy?', '¿Qué es lo que más se vendió este mes?', '¿Qué productos tienen poco stock?', '¿Quiénes deben más fiado?']
    : ['¿Cómo cobro con fiado?', '¿Cómo ingreso mercadería?', '¿Cómo cargo un producto nuevo?', '¿Cómo doy de baja un vencido?'];

  return (
    <>
      {/* Botón flotante */}
      <button
        onClick={() => setOpen((o) => !o)}
        className="fixed bottom-24 lg:bottom-6 right-3 lg:right-6 z-40 h-12 w-12 rounded-full bg-primary text-primary-foreground shadow-lg shadow-primary/30 flex items-center justify-center hover:bg-primary/90 transition-colors"
        aria-label="Asistente IA"
      >
        {open ? <X className="h-6 w-6" /> : <MessageCircle className="h-6 w-6" />}
      </button>

      {/* Panel */}
      {open && (
        <div
          className={
            isMobile
              ? 'fixed inset-0 z-[9999] flex flex-col justify-between bg-card overscroll-contain'
              : 'fixed z-40 bottom-24 right-6 w-[400px] h-[600px] flex flex-col justify-between bg-card border border-border rounded-2xl shadow-2xl overflow-hidden'
          }
          style={isMobile ? { height: '100dvh', touchAction: 'manipulation' } : undefined}
        >
          {/* Encabezado */}
          <div className="shrink-0 flex items-center gap-3 px-4 py-3 border-b border-border bg-primary/10">
            <div className="h-9 w-9 rounded-full bg-primary flex items-center justify-center shrink-0">
              <Sparkles className="h-5 w-5 text-primary-foreground" />
            </div>
            <div className="flex-1 min-w-0">
              <p className="text-sm font-semibold text-foreground">Asistente IA</p>
              <p className="text-[11px] text-muted-foreground truncate">
                {isAdmin ? 'Soporte + consultas de negocio' : 'Soporte de uso'}
              </p>
            </div>
            <button onClick={() => setOpen(false)} className="p-1.5 rounded-lg hover:bg-muted">
              <X className="h-5 w-5 text-muted-foreground" />
            </button>
          </div>

          {/* Mensajes */}
          <div ref={scrollRef} className="flex-1 min-h-0 overflow-y-auto px-3 py-4 space-y-3">
            {messages.length === 0 && (
              <div className="space-y-3">
                <div className="flex justify-start">
                  <div className="max-w-[85%] rounded-2xl rounded-tl-sm bg-muted px-3 py-2 text-sm text-foreground">
                    ¡Hola! Soy el asistente de Infinosky Super. ¿En qué puedo ayudarte?
                  </div>
                </div>
                <div className="flex flex-wrap gap-2">
                  {suggestions.map((s) => (
                    <button
                      key={s}
                      onClick={() => send(s)}
                      className="text-xs text-left px-3 py-1.5 rounded-full border border-border bg-background hover:bg-muted text-foreground"
                    >
                      {s}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {messages.map((m, i) => {
              const isUser = m.role === 'user';
              return (
                <div key={i} className={isUser ? 'flex justify-end' : 'flex justify-start'}>
                  <div
                    className={`max-w-[85%] rounded-2xl px-3 py-2 text-sm ${
                      isUser ? 'rounded-tr-sm bg-primary text-primary-foreground' : 'rounded-tl-sm bg-muted text-foreground'
                    }`}
                  >
                    {isUser ? (
                      <p className="whitespace-pre-wrap">{stripRole(m.content)}</p>
                    ) : (
                      <ReactMarkdown
                        components={{
                          p: ({ children }) => <p className="mb-1 last:mb-0">{children}</p>,
                          ul: ({ children }) => <ul className="list-disc pl-4 mb-1">{children}</ul>,
                          ol: ({ children }) => <ol className="list-decimal pl-4 mb-1">{children}</ol>,
                          li: ({ children }) => <li className="mb-0.5">{children}</li>,
                          strong: ({ children }) => <strong className="font-semibold">{children}</strong>,
                        }}
                      >
                        {m.content || ''}
                      </ReactMarkdown>
                    )}
                    {!isUser && m.tool_calls?.map((tc, idx) => {
                      const pending = ['pending', 'running', 'in_progress'].includes(tc.status);
                      const failed = ['failed', 'error'].includes(tc.status);
                      return (
                        <div key={idx} className="mt-1.5 flex items-center gap-1.5 text-[11px] text-muted-foreground">
                          {pending ? <Loader2 className="h-3 w-3 animate-spin" /> : failed ? <X className="h-3 w-3 text-rose-400" /> : null}
                          <span>{pending ? 'Consultando datos…' : failed ? 'Error en la consulta' : '✓ Datos consultados'}</span>
                        </div>
                      );
                    })}
                  </div>
                </div>
              );
            })}

            {sending && (
              <div className="flex justify-start">
                <div className="rounded-2xl rounded-tl-sm bg-muted px-3 py-2 text-sm text-muted-foreground flex items-center gap-1.5">
                  <Loader2 className="h-3 w-3 animate-spin" /> escribiendo…
                </div>
              </div>
            )}
          </div>

          {/* Entrada */}
          <div className="shrink-0 border-t border-border p-3">
            {listening && (
              <div className="mb-2 flex items-center gap-2 text-xs text-rose-400">
                <span className="h-2 w-2 rounded-full bg-rose-500 animate-pulse" />
                Escuchando…
              </div>
            )}
            <div className="flex items-end gap-2">
              {isAdmin && (
                <button
                  onClick={toggleVoice}
                  className={`h-10 w-10 shrink-0 rounded-full flex items-center justify-center transition-colors ${
                    listening
                      ? 'bg-rose-500 text-white animate-pulse ring-2 ring-rose-300/50'
                      : 'bg-emerald-500/10 text-emerald-400 hover:bg-emerald-500/20'
                  }`}
                  aria-label={listening ? 'Detener voz' : 'Hablar'}
                >
                  <Mic className="h-5 w-5" />
                </button>
              )}
              <textarea
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(); } }}
                rows={1}
                placeholder={isAdmin ? 'Escribí o hablá tu consulta…' : 'Escribí tu duda de uso…'}
                className="flex-1 resize-none rounded-xl bg-background border border-border px-3 py-2 text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-1 focus:ring-primary max-h-32"
              />
              <button
                onClick={() => send()}
                disabled={!input.trim() || sending}
                className="h-10 w-10 shrink-0 rounded-full bg-primary text-primary-foreground flex items-center justify-center disabled:opacity-40"
              >
                <Send className="h-4 w-4" />
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
