// Dictado por voz usando el reconocimiento del propio navegador (Chrome / Safari).
// Es gratis, no sube audio a ningún lado y devuelve el texto de lo que se habló.
// Se usa igual que un grabador: start(), stop(), onstop y después se lee `.texto`.
// El texto se manda al servidor, donde la IA lo convierte en datos (marca, patente, etc.).

export const dictadoSoportado = () =>
  typeof window !== 'undefined' && !!(window.SpeechRecognition || window.webkitSpeechRecognition);

export class Dictado {
  constructor({ idioma = 'es-AR' } = {}) {
    this.idioma = idioma;
    this.state = 'inactive';
    this.texto = '';
    this.error = '';
    this.onstop = null;
    this.onparcial = null; // (textoParcial) => void, opcional
    this.ondataavailable = null; // compatibilidad con MediaRecorder (no se usa)
    this._bloques = [];      // texto confirmado de sesiones anteriores
    this._sesion = [];       // frases confirmadas de la sesión actual
    this._provisorio = '';   // lo último que se está escuchando
    this._rec = null;
    this._activo = false;
  }

  start() {
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SR) throw new Error('Este navegador no permite dictar por voz. Abrí la app en Google Chrome (Android o computadora) o en Safari (iPhone).');
    this._activo = true;
    this.state = 'recording';
    this._iniciar(SR);
  }

  _iniciar(SR) {
    const rec = new SR();
    rec.lang = this.idioma;
    rec.continuous = true;
    rec.interimResults = true;
    rec.maxAlternatives = 1;
    this._sesion = [];
    this._provisorio = '';

    rec.onresult = (e) => {
      const finales = [];
      let provisorio = '';
      for (let i = 0; i < e.results.length; i++) {
        const t = (e.results[i][0]?.transcript || '').trim();
        if (!t) continue;
        if (e.results[i].isFinal) {
          // Chrome en Android a veces repite la frase anterior completa: la reemplazamos
          const ultima = finales[finales.length - 1];
          if (ultima && t.toLowerCase().startsWith(ultima.toLowerCase())) finales[finales.length - 1] = t;
          else finales.push(t);
        } else {
          provisorio += (provisorio ? ' ' : '') + t;
        }
      }
      this._sesion = finales;
      this._provisorio = provisorio;
      if (this.onparcial) this.onparcial(this._armar(true));
    };

    rec.onerror = (e) => {
      if (e.error === 'not-allowed' || e.error === 'service-not-allowed') {
        this.error = 'No hay permiso para usar el micrófono. Tocá el candado de la barra de direcciones y permití el micrófono.';
        this._activo = false;
      } else if (e.error === 'network') {
        this.error = 'El dictado necesita internet. Revisá la conexión.';
        this._activo = false;
      } else if (e.error === 'audio-capture') {
        this.error = 'No se encontró micrófono.';
        this._activo = false;
      }
      // 'no-speech' y 'aborted' no son errores reales: se sigue escuchando
    };

    rec.onend = () => {
      // Guardamos lo de esta sesión (incluido lo provisorio, que a veces no llega a confirmarse)
      const sesion = [...this._sesion];
      if (this._provisorio) sesion.push(this._provisorio);
      if (sesion.length) this._bloques.push(sesion.join(' '));
      this._sesion = [];
      this._provisorio = '';
      // El celular corta solo después de un silencio: si el usuario no tocó "detener", seguimos
      if (this._activo) {
        try { this._iniciar(window.SpeechRecognition || window.webkitSpeechRecognition); return; } catch { /* sigue abajo */ }
      }
      this._terminar();
    };

    this._rec = rec;
    rec.start();
  }

  _armar(conProvisorio) {
    const partes = [...this._bloques, ...this._sesion];
    if (conProvisorio && this._provisorio) partes.push(this._provisorio);
    return partes.join(' ').replace(/\s+/g, ' ').trim();
  }

  _terminar() {
    if (this.state === 'inactive') return;
    this.texto = this._armar(false);
    this.state = 'inactive';
    if (this.onstop) this.onstop();
  }

  stop() {
    this._activo = false;
    if (this._rec) {
      try { this._rec.stop(); } catch { this._terminar(); }
      // Por si el navegador no avisa que terminó
      setTimeout(() => {
        if (this.state !== 'inactive') {
          const sesion = [...this._sesion];
          if (this._provisorio) sesion.push(this._provisorio);
          if (sesion.length) this._bloques.push(sesion.join(' '));
          this._sesion = []; this._provisorio = '';
          this._terminar();
        }
      }, 2000);
    } else {
      this._terminar();
    }
  }
}
