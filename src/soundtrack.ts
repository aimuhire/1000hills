// Procedural ambient score (Web Audio), so no audio files or licensing are involved.
const BAR_SECONDS = 6;
// Am – F – C – G, as MIDI note numbers.
const CHORDS = [
    [57, 60, 64],
    [53, 57, 60],
    [48, 52, 55],
    [55, 59, 62],
];
const CHIME_NOTES = [76, 79, 81, 84, 88];

const hz = (midi: number) => 440 * 2 ** ((midi - 69) / 12);

function impulse(ctx: BaseAudioContext, seconds: number): AudioBuffer {
    const length = Math.floor(ctx.sampleRate * seconds);
    const buffer = ctx.createBuffer(2, length, ctx.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
        const data = buffer.getChannelData(ch);
        for (let i = 0; i < length; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / length) ** 3;
    }
    return buffer;
}

export class Soundtrack {
    private ctx: BaseAudioContext | null = null;
    private master: GainNode | null = null;
    private bus: GainNode | null = null;
    private timer = 0;
    private muted = false;
    private readonly volume = 0.5;
    private level = 1;

    /** Master → output, with a reverb send; fades in over 3 s. */
    private buildGraph(ctx: BaseAudioContext) {
        this.ctx = ctx;
        const master = ctx.createGain();
        master.gain.setValueAtTime(0, ctx.currentTime);
        master.gain.linearRampToValueAtTime(this.muted ? 0 : this.volume, ctx.currentTime + 3);
        master.connect(ctx.destination);

        const reverb = ctx.createConvolver();
        reverb.buffer = impulse(ctx, 3.5);
        const wet = ctx.createGain();
        wet.gain.value = 0.7;
        reverb.connect(wet).connect(master);

        const bus = ctx.createGain();
        bus.connect(master);
        bus.connect(reverb);
        this.master = master;
        this.bus = bus;
    }

    start() {
        const ctx = new AudioContext();
        this.buildGraph(ctx);

        let bar = 0;
        let t = ctx.currentTime + 0.1;
        const schedule = () => {
            while (t < ctx.currentTime + 2) {
                const chord = CHORDS[bar % CHORDS.length];
                this.pad(chord, t);
                this.arpeggio(chord, t);
                t += BAR_SECONDS;
                bar++;
            }
        };
        schedule();
        this.timer = window.setInterval(schedule, 500);
    }

    setMuted(muted: boolean) {
        this.muted = muted;
        this.ramp(0.4);
    }

    /** Fades to a fraction of full volume (e.g. under the closing credits). */
    fade(level: number, seconds: number) {
        this.level = level;
        this.ramp(seconds);
    }

    /** Freezes the score in place (suspending the clock also holds back scheduled notes). */
    pause() {
        if (this.ctx instanceof AudioContext) void this.ctx.suspend();
    }

    resume() {
        if (this.ctx instanceof AudioContext) void this.ctx.resume();
    }

    /**
     * Renders the score faster than real time, e.g. as a video soundtrack: fades in, holds,
     * fades out over the last 3 s, with chimes at the given times (seconds).
     */
    async renderOffline(seconds: number, chimes: number[] = []): Promise<AudioBuffer> {
        const ctx = new OfflineAudioContext(2, Math.ceil(seconds * 44_100), 44_100);
        this.buildGraph(ctx);
        for (let t = 0.1, bar = 0; t < seconds; t += BAR_SECONDS, bar++) {
            const chord = CHORDS[bar % CHORDS.length];
            this.pad(chord, t);
            this.arpeggio(chord, t);
        }
        chimes.forEach((at, i) => this.chime(i, at));
        this.master!.gain.setValueAtTime(this.volume, Math.max(3, seconds - 3));
        this.master!.gain.linearRampToValueAtTime(0, seconds);
        const buffer = await ctx.startRendering();
        this.ctx = this.master = this.bus = null;
        return buffer;
    }

    private ramp(seconds: number) {
        if (!this.ctx || !this.master) return;
        const now = this.ctx.currentTime;
        this.master.gain.cancelScheduledValues(now);
        this.master.gain.setValueAtTime(this.master.gain.value, now);
        this.master.gain.linearRampToValueAtTime(this.muted ? 0 : this.volume * this.level, now + seconds);
    }

    /** Soft bell, used when the camera arrives at a hill. */
    chime(pitchIndex = Math.floor(Math.random() * CHIME_NOTES.length), at?: number) {
        if (!this.ctx || !this.bus) return;
        const t = at ?? this.ctx.currentTime;
        this.note(hz(CHIME_NOTES[pitchIndex % CHIME_NOTES.length]), 'sine', t, 0.002, 2.5, 0.05);
        this.note(hz(CHIME_NOTES[pitchIndex % CHIME_NOTES.length] + 12), 'sine', t, 0.002, 1.2, 0.015);
    }

    stop() {
        window.clearInterval(this.timer);
        const ctx = this.ctx;
        if (!ctx || !this.master) return;
        const now = ctx.currentTime;
        this.master.gain.cancelScheduledValues(now);
        this.master.gain.setValueAtTime(this.master.gain.value, now);
        this.master.gain.linearRampToValueAtTime(0, now + 1.5);
        window.setTimeout(() => void (ctx instanceof AudioContext && ctx.close()), 1600);
        this.ctx = this.master = this.bus = null;
    }

    private pad(chord: number[], t: number) {
        const ctx = this.ctx!;
        const filter = ctx.createBiquadFilter();
        filter.type = 'lowpass';
        filter.frequency.setValueAtTime(500, t);
        filter.frequency.linearRampToValueAtTime(1100, t + BAR_SECONDS / 2);
        filter.frequency.linearRampToValueAtTime(500, t + BAR_SECONDS);
        const env = ctx.createGain();
        env.gain.setValueAtTime(0, t);
        env.gain.linearRampToValueAtTime(0.045, t + 1.8);
        env.gain.setValueAtTime(0.045, t + BAR_SECONDS - 0.5);
        env.gain.linearRampToValueAtTime(0, t + BAR_SECONDS + 1.5);
        filter.connect(env).connect(this.bus!);
        for (const midi of chord) {
            for (const detune of [-7, 7]) {
                const osc = ctx.createOscillator();
                osc.type = 'sawtooth';
                osc.frequency.value = hz(midi);
                osc.detune.value = detune;
                osc.connect(filter);
                osc.start(t);
                osc.stop(t + BAR_SECONDS + 1.6);
            }
        }
        this.note(hz(chord[0] - 12), 'sine', t, 1.5, BAR_SECONDS, 0.09);
    }

    private arpeggio(chord: number[], t: number) {
        const notes = [...chord, chord[0] + 12, chord[1] + 12];
        for (let step = 0; step < 6; step++) {
            if (Math.random() < 0.35) continue;
            const midi = notes[Math.floor(Math.random() * notes.length)] + 12;
            this.note(hz(midi), 'triangle', t + step * (BAR_SECONDS / 6), 0.01, 1.4, 0.025);
        }
    }

    private note(freq: number, type: OscillatorType, t: number, attack: number, decay: number, peak: number) {
        const ctx = this.ctx!;
        const osc = ctx.createOscillator();
        osc.type = type;
        osc.frequency.value = freq;
        const env = ctx.createGain();
        env.gain.setValueAtTime(0, t);
        env.gain.linearRampToValueAtTime(peak, t + attack);
        env.gain.exponentialRampToValueAtTime(0.0001, t + attack + decay);
        osc.connect(env).connect(this.bus!);
        osc.start(t);
        osc.stop(t + attack + decay + 0.1);
    }
}
