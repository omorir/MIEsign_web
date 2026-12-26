// 計測の始まりと終わりの合図の音（元: App/Audio/CueSound.cs。取扱説明書「計測の手順」）。音はその場で作り、ファイルは使わない。
// 始まりは上がる2音、終わりは下がる2音。映像の向きによって音を変えることはない（盲検）。

const SampleRate = 44100;
const ToneSec = 0.16, GapSec = 0.06, Volume = 0.35;

export class CueSound {
  constructor() {
    this._ctx = null;
    this._start = null;
    this._end = null;
    /** 最後に鳴らした合図（確かめるため）。 */
    this.lastCue = null;
  }

  /** 音を鳴らせるようにする。ブラウザは利用者の操作の中でしか音を出させないので、ボタンを押したときに呼ぶ。 */
  unlock() {
    try {
      if (!this._ctx) {
        const AC = window.AudioContext || window.webkitAudioContext;
        if (!AC) return;
        try {
          this._ctx = new AC({ sampleRate: SampleRate });
        } catch {
          this._ctx = new AC(); // 古い Safari は sampleRate を指定できない（音は自動で変換される）
        }
        this._start = this._makeBuffer(660, 990);
        this._end = this._makeBuffer(990, 660);
      }
      if (this._ctx.state === 'suspended') this._ctx.resume().catch(() => {});
    } catch {
      this._ctx = null;
    }
  }

  playStart() { this._play(this._start, 'start'); }
  playEnd() { this._play(this._end, 'end'); }

  _play(buffer, name) {
    this.lastCue = name;
    if (!this._ctx || !buffer) return;
    try {
      if (this._ctx.state === 'suspended') this._ctx.resume().catch(() => {});
      const src = this._ctx.createBufferSource();
      src.buffer = buffer;
      src.connect(this._ctx.destination);
      src.start();
    } catch {
      // 音が出なくても計測は続けられる
    }
  }

  /** 2つの音を続けた短い音を作る（音の始まりと終わりはなめらかにして、ぷつっという音を防ぐ）。 */
  static samples(firstHz, secondHz) {
    const tone = Math.trunc(ToneSec * SampleRate), gap = Math.trunc(GapSec * SampleRate);
    const data = new Float32Array(tone * 2 + gap);
    CueSound._tone(data, 0, tone, firstHz);
    CueSound._tone(data, tone + gap, tone, secondHz);
    return data;
  }

  static _tone(data, offset, length, hz) {
    const fade = Math.max(1, Math.trunc(length / 8));
    for (let i = 0; i < length; i++) {
      const env = Math.min(1, Math.min(i, length - 1 - i) / fade);
      data[offset + i] = Volume * env * Math.sin(2 * Math.PI * hz * i / SampleRate);
    }
  }

  _makeBuffer(firstHz, secondHz) {
    const samples = CueSound.samples(firstHz, secondHz);
    const buffer = this._ctx.createBuffer(1, samples.length, SampleRate);
    buffer.copyToChannel(samples, 0);
    return buffer;
  }
}
