// Standalone AudioWorklet module. The DOM declarations omit its global scope.
declare const currentFrame: number
declare class AudioWorkletProcessor { port: MessagePort }
declare function registerProcessor(name: string, processor: typeof AudioWorkletProcessor): void

class MonoPCM extends AudioWorkletProcessor {
  private samples = new Int16Array(320)
  private offset = 0
  private inFlight = 0
  constructor() {
    super()
    this.port.onmessage = () => { this.inFlight-- }
  }
  process(inputs: Float32Array[][]) {
    const channel = inputs[0]?.[0]
    if (!channel) return true
    for (let i = 0; i < channel.length; i++) {
      const sample = Math.min(1, Math.max(-1, channel[i]!))
      this.samples[this.offset++] = Math.round(sample * (sample < 0 ? 32768 : 32767))
      if (this.offset === this.samples.length) {
        if (this.inFlight >= 25) {
          this.port.postMessage({ overrun: true })
          return false
        }
        const start = currentFrame + i + 1 - this.offset
        this.port.postMessage({ start, samples: this.samples }, [this.samples.buffer])
        this.inFlight++
        this.samples = new Int16Array(320)
        this.offset = 0
      }
    }
    return true
  }
}

registerProcessor("opendive-pcm16", MonoPCM)
