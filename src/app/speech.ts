import { Injectable, signal } from '@angular/core';
import { Lang } from './i18n';

export const langTag = (l: Lang) => (l === 'es' ? 'es-ES' : 'ca-ES');

// browsers don't say a voice's gender, so female voices are recognised by name
// (Edge/Windows, Google, Apple voices for Spanish and Catalan)
const FEMALE =
  /elvira|abril|estrella|irene|laia|lia\b|triana|vera|ximena|helena|laura|herena|joana|alba|m[oó]nica|paulina|marisol|montserrat|google espa|female|mujer|dona/i;
// high-quality voices: Edge "Natural"/"Online", Google neural, iPhone/Mac "Enhanced"/"Premium"
const NATURAL = /natural|neural|online|enhanced|premium|mejorad/i;
// iPhone/Mac novelty voices: robotic, hard for a child to understand
const NOVELTY = /^(eddy|flo|grandma|grandpa|abuela|abuelo|reed|rocko|sandy|shelley|bells|boing|bubbles|cellos|jester|organ|superstar|trinoids|whisper|wobble|zarvox|albert|bad news|good news|fred|junior|kathy|ralph)\b/i;

// clearest voice first: a natural female voice for the exact region, then any natural
// female voice, then any female voice, then any natural voice, then the region, then any
export function bestVoice(all: SpeechSynthesisVoice[], lang: Lang): SpeechSynthesisVoice | undefined {
  const usable = all.filter((v) => !NOVELTY.test(v.name));
  const voices = usable.length ? usable : all;
  const region = (v: SpeechSynthesisVoice) => v.lang.replace('_', '-') === langTag(lang);
  const female = (v: SpeechSynthesisVoice) => FEMALE.test(v.name);
  const natural = (v: SpeechSynthesisVoice) => NATURAL.test(v.name) || NATURAL.test(v.voiceURI);
  return (
    voices.find((v) => female(v) && natural(v) && region(v)) ||
    voices.find((v) => female(v) && natural(v)) ||
    voices.find((v) => female(v) && region(v)) ||
    voices.find(female) ||
    voices.find(natural) ||
    voices.find(region) ||
    voices[0]
  );
}

/** Text-to-speech, plus pauses that can be cut short. halt() cancels whatever is reading. */
@Injectable({ providedIn: 'root' })
export class Speech {
  // some browsers can't read aloud at all
  readonly supported = typeof speechSynthesis !== 'undefined' && typeof SpeechSynthesisUtterance !== 'undefined';
  private readonly allVoices = signal<SpeechSynthesisVoice[]>([]);

  private run = 0; // bumped by halt() to cancel any speech or wait in progress
  private timer?: ReturnType<typeof setTimeout>;
  private release: (() => void) | null = null;

  constructor() {
    if (!this.supported) return;
    const load = () => this.allVoices.set(speechSynthesis.getVoices());
    load();
    speechSynthesis.addEventListener('voiceschanged', load);
  }

  voicesFor(lang: Lang): SpeechSynthesisVoice[] {
    return this.allVoices().filter((v) => v.lang.toLowerCase().replace('_', '-').startsWith(lang));
  }

  /** id of the current run: compare later with isCurrent() to know if halt() was called since */
  get runId(): number {
    return this.run;
  }
  isCurrent(id: number): boolean {
    return id === this.run;
  }

  say(text: string, lang: Lang, rate: number, voice?: SpeechSynthesisVoice): Promise<void> {
    return new Promise((resolve) => {
      if (!this.supported) return resolve();
      const u = new SpeechSynthesisUtterance(text);
      u.lang = langTag(lang);
      u.rate = rate;
      u.pitch = 1; // the voice's natural pitch sounds clearest
      if (voice) u.voice = voice;
      u.onend = u.onerror = () => resolve();
      speechSynthesis.speak(u);
    });
  }

  // a pause that halt() can cut short
  wait(ms: number): Promise<void> {
    return new Promise((resolve) => {
      this.release = resolve;
      this.timer = setTimeout(() => {
        this.release = null;
        resolve();
      }, ms);
    });
  }

  // stops speech and pauses, and invalidates whatever was reading
  halt(): void {
    this.run++;
    if (this.supported) speechSynthesis.cancel();
    clearTimeout(this.timer);
    if (this.release) {
      this.release();
      this.release = null;
    }
  }
}
